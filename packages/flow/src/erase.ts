import type { PgClient } from "@effect/sql-pg";
import { Data, Effect } from "effect";
import type { SqlError } from "effect/sql";
import { deliveryAt } from "./delivery.js";
import {
	carriesMemory,
	ENGINE_TEXT,
	engineEmptied,
	instancesRead,
	isShared,
	type MarkedFlow,
	namesSomebody,
	type Place,
	placeOf,
	type Takes as TakesOfEngine,
	turnAfter,
} from "./engine-text.js";
import { boundOf, currentSegment } from "./flow.js";
import {
	carriedOf,
	flowsByName,
	type MarkedFlows,
	startedOf,
} from "./flow-people.js";
import {
	BadFlowId,
	deliveryNameOf,
	flowIdOf,
	inboxed,
	isRequestId,
	type PartyId,
	partyIn,
} from "./id.js";
import { journalFact, over } from "./lifecycle.js";
import {
	PEOPLE_LOCK,
	PERSON_ERASED,
	personIdOf,
	personOf,
	UNNAMED,
} from "./people.js";
import { peopleKnown } from "./person-streams.js";
import { emptied, type Takes } from "./personal.js";
import { lockTables, type ReadModelRebuild, refoldIds } from "./read-model.js";
import { REQUEST_SAID, type Request, requestOf, STANDING } from "./request.js";
import { laid } from "./snapshot.js";
import {
	type Fact,
	type FactRow,
	type MarkedKinds,
	type Store,
	StoreError,
	storableJson,
	toFact,
	upcasted,
	visible,
} from "./store.js";

export const ERASE_PAGE = 500;

export interface Erased {
	readonly emptied: number;
	readonly left?: { readonly facts: number; readonly why: string };
	readonly undelivered?: { readonly facts: number; readonly why: string };
	readonly kept?: MemoryKept;
}

export interface MemoryKept {
	readonly id: string;
	readonly why: string;
}

export class NotErased extends Data.TaggedError("NotErased")<{
	readonly id: string;
	readonly reason: string;
}> {
	override get message(): string {
		return `${this.id} is not erased: ${this.reason}`;
	}
}

class NothingHeld extends Data.TaggedError("NothingHeld") {}

export const pageOf = (
	sql: PgClient.PgClient,
	id: string,
	kinds: MarkedKinds,
	after: number,
	limit = ERASE_PAGE,
) =>
	sql<FactRow>`SELECT entity_id, seq, kind, payload, recorded_at, version FROM facts
		WHERE entity_id = ${id}::text AND seq > ${after}::int4
		AND kind = ANY(${[...kinds.keys()]}::text[])
		ORDER BY seq LIMIT ${limit}::int4`;

const readRow = (kinds: MarkedKinds, row: FactRow) => {
	const { module, peopleIn } = kinds.get(row.kind) as NonNullable<
		ReturnType<MarkedKinds["get"]>
	>;
	const { payload, current } = upcasted(toFact(row), module);
	return {
		seq: row.seq,
		version: current,
		payload,
		people: peopleIn(payload),
		Fact: module.Fact,
	};
};

const readRows = (kinds: MarkedKinds, rows: ReadonlyArray<FactRow>) =>
	Effect.try({
		try: () => rows.map((row) => readRow(kinds, row)),
		catch: (cause) => new StoreError({ cause }),
	});

const firstNamed = (sql: PgClient.PgClient, id: string, kinds: MarkedKinds) =>
	Effect.gen(function* () {
		for (let after = 0; ; ) {
			const rows = yield* pageOf(sql, id, kinds, after);
			for (const { people } of yield* readRows(kinds, rows)) {
				for (const person of people.keys()) {
					if (person !== UNNAMED) return person;
				}
			}
			const last = rows.at(-1);
			if (last === undefined || rows.length < ERASE_PAGE) return undefined;
			after = last.seq;
		}
	});

export const ownersOf = (
	sql: PgClient.PgClient,
	id: string,
	person: string,
	kinds: MarkedKinds,
) =>
	Effect.gen(function* () {
		const rows = yield* sql<{
			readonly person: string;
			readonly holds: boolean;
		}>`SELECT person, holds FROM person_streams
			WHERE entity_id = ${id}::text AND person IN (${UNNAMED}::text, ${person}::text)`;
		const own = rows.find((row) => row.person === person);
		if (own === undefined) return [];
		const unnamed = rows.some((row) => row.person === UNNAMED && row.holds);
		return [
			...(own.holds ? [person] : []),
			...(unnamed && (yield* firstNamed(sql, id, kinds)) === person
				? [UNNAMED]
				: []),
		];
	});

export const heldBy = (
	kinds: MarkedKinds,
	rows: ReadonlyArray<FactRow>,
	owners: ReadonlyArray<string>,
) =>
	Effect.map(readRows(kinds, rows), (facts) =>
		facts.flatMap((fact, at) =>
			owners.some((owner) => fact.people.get(owner) === true)
				? [{ ...fact, row: rows[at] as FactRow }]
				: [],
		),
	);

export const takingOf =
	(owners: ReadonlyArray<string>, takes: Takes = () => true): Takes =>
	(owner, asked) =>
		owners.includes(owner ?? UNNAMED) && takes(owner, asked);

const emptyFacts = (
	sql: PgClient.PgClient,
	id: string,
	owners: ReadonlyArray<string>,
	kinds: MarkedKinds,
) =>
	Effect.gen(function* () {
		const done = new Map<string, number>();
		for (let after = 0; ; ) {
			const rows = yield* pageOf(sql, id, kinds, after);
			const held = yield* heldBy(kinds, rows, owners);
			if (held.length > 0) {
				const payloads = held.map(
					({ Fact, payload }) =>
						storableJson(emptied(Fact, payload, takingOf(owners))) as string,
				);
				yield* sql`UPDATE facts SET payload = e.payload::jsonb, version = e.version, erased_at = now()
					FROM unnest(${held.map(({ seq }) => seq)}::int4[], ${payloads}::text[],
						${held.map(({ version }) => version)}::int4[]) AS e (seq, payload, version)
					WHERE facts.entity_id = ${id}::text AND facts.seq = e.seq`;
			}
			for (const { row } of held) {
				done.set(row.kind, (done.get(row.kind) ?? 0) + 1);
			}
			const last = rows.at(-1);
			if (last === undefined || rows.length < ERASE_PAGE) return done;
			after = last.seq;
		}
	});

const rootOf = ({ readModel }: ReadModelRebuild): string =>
	readModel.tables[0] ?? "";

const reading = (
	rebuilds: ReadonlyArray<ReadModelRebuild>,
	kinds: ReadonlySet<string>,
) =>
	rebuilds
		.filter((each) => each.kinds.some((kind) => kinds.has(kind)))
		.sort((a, b) => (rootOf(a) < rootOf(b) ? -1 : 1));

/** The row is held first: a follower that read the text before the erasure may be writing it. */
const refold = (
	sql: PgClient.PgClient,
	id: string,
	rebuilds: ReadonlyArray<ReadModelRebuild>,
	emptied: ReadonlySet<string>,
) =>
	Effect.gen(function* () {
		const models = reading(rebuilds, emptied).filter(
			(each) => each.refold !== undefined,
		);
		for (const model of models) {
			const held =
				yield* sql`SELECT 1 FROM ${sql(rootOf(model))} WHERE id = ${id}::text FOR UPDATE`;
			if (held.length === 0) yield* refoldIds(sql, model, [id]);
			yield* refoldIds(sql, model, [id]);
		}
	});

const snapshotsOf = (
	sql: PgClient.PgClient,
	id: string,
	rebuilds: ReadonlyArray<ReadModelRebuild>,
) =>
	Effect.gen(function* () {
		const snapshots = rebuilds.filter((each) => each.refold === undefined);
		if (snapshots.length === 0) return [];
		const rows = yield* sql<{
			readonly kind: string;
		}>`SELECT DISTINCT kind FROM facts WHERE entity_id = ${id}::text AND erased_at IS NOT NULL`;
		return reading(snapshots, new Set(rows.map(({ kind }) => kind)));
	});

interface Unfinished {
	readonly owners: ReadonlyArray<string>;
	readonly snapshots: ReadonlyArray<ReadModelRebuild>;
	readonly after: number;
}

class FactsEmptied extends Data.TaggedError("FactsEmptied")<{
	readonly rest: Unfinished;
}> {}

const heldAfter = (
	sql: PgClient.PgClient,
	id: string,
	kinds: MarkedKinds,
	seq: number,
) =>
	Effect.gen(function* () {
		const held = new Set<string>();
		for (let after = seq; ; ) {
			const rows = yield* pageOf(sql, id, kinds, after);
			for (const { people } of yield* readRows(kinds, rows)) {
				for (const [owner, holds] of people) if (holds) held.add(owner);
			}
			const last = rows.at(-1);
			if (last === undefined || rows.length < ERASE_PAGE) return held;
			after = last.seq;
		}
	});

const holdNothing = (
	sql: PgClient.PgClient,
	id: string,
	owners: ReadonlyArray<string>,
) =>
	sql`UPDATE person_streams SET holds = false
		WHERE entity_id = ${id}::text AND person = ANY(${owners}::text[])`;

const dropSnapshots = (
	sql: PgClient.PgClient,
	id: string,
	person: string,
	kinds: MarkedKinds,
	{ owners, snapshots, after }: Unfinished,
) =>
	Effect.gen(function* () {
		for (const model of snapshots) {
			yield* sql.withTransaction(
				Effect.andThen(lockTables(sql, model), refoldIds(sql, model, [id])),
			);
		}
		yield* sql.withTransaction(
			Effect.gen(function* () {
				// An append keeps its people under these rows, so none lands between the look and the update.
				yield* sql`SELECT 1 FROM person_streams
					WHERE entity_id = ${id}::text AND person = ANY(${owners}::text[])
					ORDER BY person COLLATE "C" FOR UPDATE`;
				const later = yield* sql`SELECT 1 FROM facts
					WHERE entity_id = ${id}::text AND seq > ${after}::int4
					AND kind = ${PERSON_ERASED}::text AND payload->>'person' = ${person}::text LIMIT 1`;
				if (later.length > 0) return;
				const held = yield* heldAfter(sql, id, kinds, after);
				yield* holdNothing(
					sql,
					id,
					owners.filter((owner) => !held.has(owner)),
				);
			}),
		);
	});

const recorded = (
	store: Store,
	sql: PgClient.PgClient,
	id: string,
	person: string,
	by: PartyId,
) =>
	Effect.gen(function* () {
		yield* sql`SELECT pg_advisory_xact_lock_shared(${PEOPLE_LOCK[0]}::int4, ${PEOPLE_LOCK[1]}::int4)`;
		const [fact] = yield* store
			.append([{ entityId: id, facts: [{ type: PERSON_ERASED, person, by }] }])
			.pipe(Effect.catchTag("StaleWrite", Effect.die));
		return fact as Fact;
	});

const OPEN =
	"the flow is not over and may read them again; next: erase it again once it is";

const AGENT_OPEN =
	"the agent goes on, and may read them again; next: end the person's streams, which has it go on without them, then erase it again";

const UNDELIVERED =
	"the delivery had not finished with them, and makes no call for them from now on; one already under way may still arrive";

const MEMORY =
	"the always-on agent has one memory of everybody, its own, which no erasure takes; what they told it may remain there for as long as its summary keeps it, and may be forgotten as the summary is condensed";

export const memoryKept = (
	store: Store,
	flows: MarkedFlows,
	id: string,
): Effect.Effect<MemoryKept | undefined, StoreError> =>
	Effect.gen(function* () {
		if (!isShared(id)) return undefined;
		const at = yield* currentSegment(store, inboxed(id) ?? id);
		const [start] = yield* store.load(at, { upTo: 1 });
		const flow = flows.get(String(start?.payload.flow));
		return start !== undefined &&
			flow !== undefined &&
			carriesMemory(start.payload, flow)
			? { id: at, why: MEMORY }
			: undefined;
	});

export interface Belonging {
	readonly flow: MarkedFlow | undefined;
	readonly by: string | undefined;
	readonly for?: string | undefined;
	readonly segment?: { readonly id: string; readonly over: boolean };
	readonly request?: Request;
}

export class FlowNotGiven extends Data.TaggedError("FlowNotGiven")<{
	readonly flow: string;
}> {
	override get message(): string {
		return `the store was opened without ${this.flow}, the flow whose it is; next: open it with every module's flows`;
	}
}

const NOBODYS: Belonging = { flow: undefined, by: undefined };

export const belongingOf = (store: Store, flows: MarkedFlows, id: string) =>
	Effect.gen(function* () {
		if (isRequestId(id)) {
			const request = requestOf(visible(yield* store.load(id)));
			return request === undefined
				? NOBODYS
				: { ...NOBODYS, for: request.opened.for, request };
		}
		const inbox = inboxed(id);
		const flowId = flowIdOf(inbox ?? id);
		if (
			flowId instanceof BadFlowId ||
			(inbox !== undefined && deliveryNameOf(inbox) !== undefined)
		) {
			return NOBODYS;
		}
		const at =
			inbox === undefined ? flowId : yield* currentSegment(store, flowId);
		const [row] = yield* store.rows([at]);
		if (row === undefined) return NOBODYS;
		const flow = flows.get(row.flow);
		if (flow === undefined) return yield* new FlowNotGiven({ flow: row.flow });
		const segment = { id: at, over: over(row.life) };
		return { flow, by: row.by, segment } satisfies Belonging;
	});

interface Reading extends Belonging {
	readonly open: boolean;
	readonly reads: (fact: FactRow) => string | undefined;
	readonly unfinished?: (seq: number) => boolean;
}

const readingOf = (store: Store, flows: MarkedFlows, id: string) =>
	Effect.gen(function* () {
		const belonging: Belonging = yield* belongingOf(store, flows, id).pipe(
			Effect.catchTag("FlowNotGiven", ({ message }) =>
				Effect.fail(new NotErased({ id, reason: message })),
			),
		);
		const { request, segment } = belonging;
		if (request !== undefined) {
			const open = STANDING.has(request.state);
			const why = open
				? `the request ${REQUEST_SAID[request.state]}, and what it asks is read until it is settled; next: erase it again then`
				: undefined;
			return { ...belonging, open, reads: () => why } satisfies Reading;
		}
		const inbox = inboxed(id);
		const unread: Reading = {
			...belonging,
			open: false,
			reads: () => undefined,
		};
		if (inbox !== undefined && deliveryNameOf(inbox) !== undefined) {
			const { taken, at } = yield* deliveryAt(store, inbox);
			return {
				...unread,
				unfinished: (seq) => seq > taken || (at && seq === taken),
			} satisfies Reading;
		}
		if (segment === undefined || segment.over) return unread;
		if (inbox === undefined) {
			const why = isShared(id) ? AGENT_OPEN : OPEN;
			return { ...belonging, open: true, reads: () => why } satisfies Reading;
		}
		const facts = laid(visible(yield* store.load(segment.id))).map(journalFact);
		return {
			...belonging,
			open: true,
			reads: ({ seq, payload }: FactRow) =>
				seq > boundOf(facts, String(payload.name)) ? OPEN : undefined,
		} satisfies Reading;
	});

interface WalkedTo {
	readonly after: number;
	readonly turn: string | undefined;
	readonly start: Pick<Place, "carried" | "unsaid"> | undefined;
}

const NO_TURN_BEGUN = "none";

const turnAt = (sql: PgClient.PgClient, id: string, after: number) =>
	Effect.gen(function* () {
		if (!isShared(id)) return undefined;
		for (let before = after + 1; ; ) {
			const rows = yield* sql<
				Pick<FactRow, "seq" | "payload">
			>`SELECT seq, payload FROM facts
				WHERE entity_id = ${id}::text AND seq < ${before}::int4
				ORDER BY seq DESC LIMIT ${ERASE_PAGE}::int4`;
			for (const { payload } of rows) {
				const turn = turnAfter(NO_TURN_BEGUN, payload);
				if (turn !== NO_TURN_BEGUN) return turn;
			}
			const last = rows.at(-1);
			if (last === undefined || rows.length < ERASE_PAGE) return undefined;
			before = last.seq;
		}
	});

export const walkedTo = (sql: PgClient.PgClient, id: string, after: number) =>
	Effect.gen(function* () {
		const first =
			yield* sql<FactRow>`SELECT entity_id, seq, kind, payload, recorded_at, version FROM facts
				WHERE entity_id = ${id}::text AND seq = 1`;
		const start = (yield* carriedOf(sql, first.map(toFact))).get(id);
		const turn = yield* turnAt(sql, id, after);
		return { after, turn, start } satisfies WalkedTo;
	});

export const walkPage = (
	sql: PgClient.PgClient,
	{ flow, by, for: concerned }: Belonging,
	id: string,
	person: string,
	{ after, turn: before, start }: WalkedTo,
	limit = ERASE_PAGE,
) =>
	Effect.gen(function* () {
		const rows =
			yield* sql<FactRow>`SELECT entity_id, seq, kind, payload, recorded_at, version FROM facts
				WHERE entity_id = ${id}::text AND seq > ${after}::int4
				ORDER BY seq LIMIT ${limit}::int4`;
		const named = rows.map(toFact).filter(namesSomebody);
		const place = {
			...placeOf(
				id,
				flow,
				by,
				yield* startedOf(sql, named.flatMap(instancesRead)),
			),
			...start,
			for: concerned,
			person,
		};
		let turn = before;
		const facts = rows.map((row) => {
			turn = turnAfter(turn, row.payload);
			return { row, at: { ...place, turn } satisfies Place };
		});
		const last = rows.at(-1);
		const next: WalkedTo | undefined =
			last === undefined || rows.length < limit
				? undefined
				: { after: last.seq, turn, start };
		return { facts, next };
	});

export const takingOfPerson =
	(person: string, takes: TakesOfEngine = () => true): TakesOfEngine =>
	(owner, asked) =>
		personOf(owner) === person && takes(owner, asked);

export const holdsOf = (sql: PgClient.PgClient, id: string, person: string) =>
	Effect.map(
		sql<{
			readonly holds: boolean;
		}>`SELECT holds FROM person_streams WHERE entity_id = ${id}::text AND person = ${person}::text`,
		([row]) => row?.holds,
	);

const walkFlow = (
	sql: PgClient.PgClient,
	reading: Reading,
	id: string,
	person: string,
	erasing?: number,
) =>
	Effect.gen(function* () {
		const { reads, unfinished } = reading;
		const takes = takingOfPerson(person);
		const left = { facts: 0, why: OPEN };
		let emptied = 0;
		let undelivered = 0;
		let walked: WalkedTo | undefined = yield* walkedTo(sql, id, 0);
		while (walked !== undefined) {
			const { facts, next }: Effect.Success<ReturnType<typeof walkPage>> =
				yield* walkPage(sql, reading, id, person, walked);
			const taken: Array<{ readonly seq: number; readonly text: string }> = [];
			for (const { row, at } of facts) {
				const place = erasing === undefined ? at : { ...at, erasing };
				const payload = engineEmptied(row.payload, place, takes);
				if (payload === row.payload) continue;
				const why = reads(row);
				if (why === undefined) {
					taken.push({ seq: row.seq, text: storableJson(payload) as string });
					if (unfinished?.(row.seq)) undelivered += 1;
				} else {
					left.facts += 1;
					left.why = why;
				}
			}
			if (taken.length > 0) {
				yield* sql`UPDATE facts SET payload = e.payload::jsonb, erased_at = now()
					FROM unnest(${taken.map(({ seq }) => seq)}::int4[],
						${taken.map(({ text }) => text)}::text[]) AS e (seq, payload)
					WHERE facts.entity_id = ${id}::text AND facts.seq = e.seq`;
				emptied += taken.length;
			}
			walked = next;
		}
		return {
			emptied,
			...(left.facts === 0 ? {} : { left }),
			...(undelivered === 0
				? {}
				: { undelivered: { facts: undelivered, why: UNDELIVERED } }),
		};
	});

class NothingTaken extends Data.TaggedError("NothingTaken")<{
	readonly answer: Erased;
}> {}

const eraseOfEngine = (
	store: Store,
	sql: PgClient.PgClient,
	flows: MarkedFlows,
	id: string,
	person: string,
	by: PartyId,
) =>
	Effect.gen(function* () {
		if (personOf(person) === undefined) {
			return yield* new NotErased({
				id,
				reason: `${person} names no person, and a flow, a request and a receipt hold a person's text alone; next: name them user:<id>, or by the id alone`,
			});
		}
		const before = yield* readingOf(store, flows, id);
		const holds = yield* holdsOf(sql, id, person);
		if (holds === undefined) return yield* new NothingHeld();
		const kept = yield* memoryKept(store, flows, id);
		const keeping = (answer: Erased): Erased =>
			kept === undefined ? answer : { ...answer, kept };
		if (!holds) return keeping({ emptied: 0 });
		if (before.open && inboxed(id) === undefined) {
			return keeping(yield* walkFlow(sql, before, id, person));
		}
		const done = yield* sql
			.withTransaction(
				Effect.gen(function* () {
					const { recordedAt } = yield* recorded(store, sql, id, person, by);
					const reading = yield* readingOf(store, flows, id);
					const answer: Erased = yield* walkFlow(
						sql,
						reading,
						id,
						person,
						recordedAt.getTime(),
					);
					if (answer.left === undefined) {
						yield* sql`UPDATE person_streams SET holds = false
						WHERE entity_id = ${id}::text AND person = ${person}::text`;
					} else if (answer.emptied === 0) {
						return yield* new NothingTaken({ answer });
					}
					return answer;
				}),
			)
			.pipe(
				Effect.catchTag("NothingTaken", ({ answer }) => Effect.succeed(answer)),
			);
		return keeping(done);
	});

export const eraseStream = (
	store: Store,
	id: string,
	{ person: named, by }: { readonly person: string; readonly by: PartyId },
): Effect.Effect<Erased, NotErased | StoreError> =>
	Effect.gen(function* () {
		const person = personIdOf(named);
		if (person === UNNAMED) {
			return yield* Effect.die(
				new Error("eraseStream: person is empty, which names nobody"),
			);
		}
		if (partyIn(by) === undefined) {
			return yield* Effect.die(
				new Error(
					`eraseStream: by ${JSON.stringify(by)} is no party id; next: name who erases as <kind>:<name>, such as user:<id>`,
				),
			);
		}
		const { modules, sql, kinds } = yield* peopleKnown(store).pipe(
			Effect.catchTag("PeopleUnread", ({ message }) =>
				Effect.fail(new NotErased({ id, reason: message })),
			),
		);
		const { rebuilds } = modules;
		const [first] = yield* store.load(id, { upTo: 1 });
		if (first === undefined) return yield* new NothingHeld();
		if (Object.hasOwn(ENGINE_TEXT, first.kind)) {
			const flows = flowsByName(modules.flows);
			return yield* eraseOfEngine(store, sql, flows, id, person, by);
		}
		const { emptied, rest } = yield* sql
			.withTransaction(
				Effect.gen(function* () {
					const { seq } = yield* recorded(store, sql, id, person, by);
					const owners = yield* ownersOf(sql, id, person, kinds);
					if (owners.length === 0) return yield* new NothingHeld();
					const done = yield* emptyFacts(sql, id, owners, kinds);
					const snapshots = yield* snapshotsOf(sql, id, rebuilds);
					const rest = { owners, snapshots, after: seq - 1 };
					if (snapshots.length === 0) yield* holdNothing(sql, id, owners);
					else if (done.size === 0) return yield* new FactsEmptied({ rest });
					yield* refold(sql, id, rebuilds, new Set(done.keys()));
					const emptied = [...done.values()].reduce((a, b) => a + b, 0);
					return { emptied, rest: { ...rest, after: seq } };
				}),
			)
			.pipe(
				Effect.catchTag("FactsEmptied", ({ rest }) =>
					Effect.succeed({ emptied: 0, rest }),
				),
			);
		if (rest.snapshots.length > 0) {
			yield* dropSnapshots(sql, id, person, kinds, rest);
		}
		return { emptied };
	}).pipe(
		Effect.catchTag("NothingHeld", () => Effect.succeed({ emptied: 0 })),
		Effect.catchTag("SqlError", (cause: SqlError.SqlError) =>
			Effect.fail(new StoreError({ cause })),
		),
	);
