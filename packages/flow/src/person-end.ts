import { Effect } from "effect";
import { MESSAGE_WAIT, RENEW_WAIT } from "./constants.js";
import { type MemoryKept, memoryKept } from "./erase.js";
import { currentSegment, endFlow, messageFact } from "./flow.js";
import { flowsByName } from "./flow-people.js";
import {
	agentAt,
	inboxed,
	inboxOf,
	isRequestId,
	type PartyId,
	requestFlow,
} from "./id.js";
import type { InstanceRead } from "./instances.js";
import { over } from "./lifecycle.js";
import { withdrawRequest } from "./messages.js";
import { personOf } from "./people.js";
import {
	type PeopleUnread,
	type PersonStreams,
	peopleKnown,
	personStreams,
} from "./person-streams.js";
import { type Store, StoreError } from "./store.js";

export interface PersonStreamsEnded extends PersonStreams {
	readonly ended: ReadonlyArray<string>;
	readonly withdrawn: ReadonlyArray<string>;
	readonly left: ReadonlyArray<{ readonly id: string; readonly why: string }>;
	readonly kept: ReadonlyArray<MemoryKept>;
}

const AGENT =
	"it is always on, and its flow takes no message to go on without them; next: end it with psytogen end";
const HELD =
	"it is an always-on agent, told to go on without them, and is held; next: resume it with psytogen resume, end them again once it has run, and erase them then";
const RENEWING =
	"it is an always-on agent, told to go on without them, and has not yet; next: end them again once a worker has run it, and erase them then";
const GRANTED =
	"the request has been granted, and its call is about to run; next: end them again once it has";
const MOVED = "it moved while it was read; next: end them again";

const renewed = (
	store: Store,
	{ sql, modules }: Effect.Success<ReturnType<typeof peopleKnown>>,
	{ id, flow, life, bounds }: InstanceRead,
	person: string,
	by: PartyId,
): Effect.Effect<string | undefined, StoreError> =>
	Effect.gen(function* () {
		const why = life.state === "held" ? HELD : RENEWING;
		const inbox = inboxOf(id);
		const after = yield* store.highest(inbox);
		const waiting = yield* store.load(inbox, {
			after: Math.max(
				bounds.get(MESSAGE_WAIT) ?? 0,
				bounds.get(RENEW_WAIT) ?? 0,
			),
		});
		const told =
			waiting.findLast(
				({ payload }) =>
					payload.name === RENEW_WAIT &&
					(payload.payload as { readonly without?: unknown } | null)
						?.without === person,
			)?.seq ?? 0;
		const typed = waiting.some(
			({ seq, payload }) =>
				seq > told &&
				payload.name === MESSAGE_WAIT &&
				personOf(payload.from as string | undefined) === person,
		);
		if (!typed) {
			if (told > 0) return why;
			const held = yield* sql`SELECT 1 FROM person_streams
				WHERE entity_id = ${id}::text AND person = ${person}::text AND holds`;
			if (held.length === 0) return undefined;
		}
		const takes = modules.flows.find(({ name }) => name === flow);
		if (takes === undefined || !Object.hasOwn(takes.waits, RENEW_WAIT)) {
			return AGENT;
		}
		return yield* store
			.append([
				{
					entityId: inbox,
					facts: [
						messageFact(inbox, RENEW_WAIT, { without: person }, by, undefined),
					],
					after,
				},
			])
			.pipe(
				Effect.as(why),
				Effect.catchTag("StaleWrite", () => Effect.succeed(MOVED)),
			);
	}).pipe(
		Effect.catchTag("SqlError", (cause) =>
			Effect.fail(new StoreError({ cause })),
		),
	);

export const endPersonStreams = (
	store: Store,
	{
		person: named,
		by,
		reason,
		after,
	}: {
		readonly person: string;
		readonly by: PartyId;
		readonly reason: string;
		readonly after?: string | undefined;
	},
): Effect.Effect<PersonStreamsEnded, PeopleUnread | StoreError> =>
	Effect.gen(function* () {
		const page = yield* personStreams(store, { person: named, after });
		const person = personOf(named);
		const ended: Array<string> = [];
		const withdrawn: Array<string> = [];
		const left: Array<{ readonly id: string; readonly why: string }> = [];
		const kept: Array<MemoryKept> = [];
		const running = (id: string) =>
			Effect.gen(function* () {
				const [row] = yield* store.rows([yield* currentSegment(store, id)]);
				return row === undefined || over(row.life) ? undefined : row;
			});
		const ends = (row: InstanceRead) =>
			personOf(row.by) === person && agentAt(row.id) === undefined;

		const endOne = (id: string) =>
			Effect.gen(function* () {
				const why = yield* endFlow(store, id, { by, reason }).pipe(
					Effect.map((end) => {
						ended.push(end.entityId);
						return undefined;
					}),
					Effect.catchTags({
						NotEnded: (error) => Effect.succeed(error.reason),
						StaleWrite: () => Effect.succeed(MOVED),
					}),
				);
				if (why === undefined) return;
				const still = yield* running(id);
				if (still !== undefined) left.push({ id: still.id, why });
			});

		const withdrawOne = (request: string) =>
			Effect.gen(function* () {
				const flow = yield* running(requestFlow(request) ?? request);
				if (flow !== undefined && ends(flow)) return;
				const was = yield* withdrawRequest(store, request, { by, reason }).pipe(
					Effect.catchTag("StaleWrite", () => Effect.succeed(MOVED)),
				);
				if (was === "open") withdrawn.push(request);
				if (was === "granted") left.push({ id: request, why: GRANTED });
				if (was === MOVED) left.push({ id: request, why: MOVED });
			});

		const rows = new Map(
			(yield* store.rows(page.streams.map(({ id }) => id))).map((row) => [
				row.id,
				row,
			]),
		);
		const agents = new Set<string>();
		for (const { id } of page.streams) {
			const row = rows.get(id);
			const agent = isRequestId(id) ? undefined : agentAt(inboxed(id) ?? id);
			if (isRequestId(id)) yield* withdrawOne(id);
			else if (agent !== undefined) agents.add(agent);
			else if (row === undefined || over(row.life)) continue;
			else if (ends(row)) yield* endOne(id);
		}
		const known = yield* peopleKnown(store);
		const flows = flowsByName(known.modules.flows);
		for (const agent of agents) {
			if (person === undefined) continue;
			const row = yield* running(agent);
			const why = row && (yield* renewed(store, known, row, person, by));
			if (row !== undefined && why !== undefined) {
				left.push({ id: row.id, why });
				continue;
			}
			const memory = yield* memoryKept(store, flows, agent);
			if (memory !== undefined) kept.push(memory);
		}
		return { ...page, ended, withdrawn, left, kept };
	});
