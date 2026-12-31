import { Data, Effect } from "effect";
import type { SqlError } from "effect/sql";
import type { StoreReads } from "./door.js";
import {
	FLOW_KINDS,
	flowMarkKey,
	flowMarksText,
	KIND_TEXTS,
} from "./engine-text.js";
import { flowPeopleIn, flowsByName } from "./flow-people.js";
import {
	joined,
	keepPeople,
	PEOPLE_LOCK,
	personIdOf,
	personOf,
	type StreamPeople,
	UNNAMED,
} from "./people.js";
import type { Fact, FactRow, StoreModules } from "./store.js";
import {
	markedKinds,
	modulesOf,
	peopleOf,
	StoreError,
	sqlOf,
	toFact,
} from "./store.js";

const BACKFILL_PAGE = 5_000;

export interface Backfilled {
	readonly kind: string;
	readonly read: number;
}

export type Marks = Pick<StoreModules, "facts" | "flows">;

const reaching = (store: StoreReads, { facts }: Marks) =>
	Effect.gen(function* () {
		const sql = sqlOf(store);
		if (sql === undefined) {
			return yield* Effect.fail(
				new StoreError({
					cause: new Error(
						"whose data a stream holds is kept in a database alone",
					),
				}),
			);
		}
		const kinds = yield* Effect.try({
			try: () => markedKinds(facts),
			catch: (cause) => new StoreError({ cause }),
		});
		return { sql, kinds };
	});

export const notBackfilled = (
	store: StoreReads,
	marks: Marks,
): Effect.Effect<ReadonlyArray<string>, StoreError> =>
	Effect.gen(function* () {
		const { sql, kinds } = yield* reaching(store, marks);
		const rows = yield* sql<{ readonly kind: string }>`SELECT k.kind
			FROM unnest(${[...kinds.keys(), ...KIND_TEXTS.keys()]}::text[],
				${[...[...kinds.values()].map(({ text }) => text), ...KIND_TEXTS.values()]}::text[]) AS k (kind, marks)
			WHERE NOT EXISTS (SELECT 1 FROM person_marks AS m
				WHERE m.kind = k.kind AND m.marks = k.marks)
			AND EXISTS (SELECT 1 FROM facts WHERE facts.kind = k.kind)
			UNION ALL SELECT f.flow FROM unnest(${marks.flows.map(({ name }) => name)}::text[],
				${marks.flows.map(({ name }) => flowMarkKey(name))}::text[],
				${marks.flows.map(flowMarksText)}::text[]) AS f (flow, kind, marks)
			WHERE NOT EXISTS (SELECT 1 FROM person_marks AS m
				WHERE m.kind = f.kind AND m.marks = f.marks)
			AND EXISTS (SELECT 1 FROM instances WHERE instances.flow = f.flow)
			ORDER BY kind`;
		return rows.map(({ kind }) => kind);
	}).pipe(
		Effect.catchTag("SqlError", (cause) =>
			Effect.fail(new StoreError({ cause })),
		),
	);

export class PeopleUnread extends Data.TaggedError("PeopleUnread")<{
	readonly kinds: ReadonlyArray<string>;
}> {
	override get message(): string {
		return `whose personal data the facts of ${this.kinds.join(", ")} hold is not known of every one; next: stop every server of older code, then run psytogen backfill`;
	}
}

export const peopleKnown = (store: StoreReads) =>
	Effect.gen(function* () {
		const modules = modulesOf(store);
		if (
			modules === undefined ||
			sqlOf(store) === undefined ||
			modules.flows.length + markedKinds(modules.facts).size === 0
		) {
			return yield* Effect.fail(
				new StoreError({
					cause: new Error(
						"a person's streams are found and erased on a store postgresStore opened, given the modules' marked facts, their rebuilds and their flows; next: open it as the server does",
					),
				}),
			);
		}
		const { sql, kinds } = yield* reaching(store, modules);
		const due = yield* notBackfilled(store, modules);
		if (due.length > 0) {
			return yield* Effect.fail(new PeopleUnread({ kinds: due }));
		}
		return { modules, sql, kinds };
	});

export const PERSON_PAGE = 100;

export interface PersonStream {
	readonly id: string;
	readonly holds: boolean;
}

export interface PersonStreams {
	readonly streams: ReadonlyArray<PersonStream>;
	readonly next?: string;
}

export const personStreams = (
	store: StoreReads,
	{
		person: named,
		after = "",
	}: { readonly person: string; readonly after?: string | undefined },
): Effect.Effect<PersonStreams, PeopleUnread | StoreError> =>
	Effect.gen(function* () {
		const person = personOf(named);
		if (person === undefined) {
			return yield* Effect.die(
				new Error(
					`personStreams: ${JSON.stringify(named)} names no person; next: name them user:<id>, or by the id alone`,
				),
			);
		}
		const { sql } = yield* peopleKnown(store);
		const streams =
			yield* sql<PersonStream>`SELECT entity_id AS id, holds OR coalesce((
				SELECT nobody.holds FROM person_streams AS nobody
				WHERE nobody.entity_id = theirs.entity_id AND nobody.person = ${UNNAMED}::text
			), false) AS holds
			FROM person_streams AS theirs
			WHERE person = ${person}::text AND entity_id > ${after}::text
			ORDER BY entity_id LIMIT ${PERSON_PAGE}::int4`;
		const last = streams.at(-1);
		return last === undefined || streams.length < PERSON_PAGE
			? { streams }
			: { streams, next: last.id };
	}).pipe(
		Effect.catchTag("SqlError", (cause) =>
			Effect.fail(new StoreError({ cause })),
		),
	);

interface PageRow extends FactRow {
	readonly tx: string;
	readonly id: string;
}

export const backfillPeople = (
	store: StoreReads,
	marks: Marks,
	{ page = BACKFILL_PAGE } = {},
): Effect.Effect<ReadonlyArray<Backfilled>, StoreError> =>
	Effect.gen(function* () {
		const { sql, kinds } = yield* reaching(store, marks);
		const done: Array<Backfilled> = [];
		const backfill = (
			kind: string,
			peopleIn: (
				facts: ReadonlyArray<Fact>,
			) => Effect.Effect<StreamPeople, StoreError | SqlError.SqlError>,
		) =>
			Effect.gen(function* () {
				let read = 0;
				let after = { tx: "0", id: "0" };
				for (;;) {
					const rows = yield* sql.withTransaction(
						Effect.gen(function* () {
							yield* sql`SELECT pg_advisory_xact_lock(${PEOPLE_LOCK[0]}::int4, ${PEOPLE_LOCK[1]}::int4)`;
							const rows =
								yield* sql<PageRow>`SELECT entity_id, seq, kind, payload, recorded_at, version,
						tx::text AS tx, id::text AS id FROM facts
					WHERE kind = ${kind}::text
					AND (facts.tx, facts.id) > (${after.tx}::bigint, ${after.id}::bigint)
					ORDER BY facts.tx, facts.id LIMIT ${page}::int4`;
							const streams = yield* peopleIn(rows.map(toFact));
							if (streams.size > 0) yield* keepPeople(sql, streams);
							return rows;
						}),
					);
					read += rows.length;
					const last = rows.at(-1);
					if (last === undefined || rows.length < page) break;
					after = last;
				}
				done.push({ kind, read });
			});
		for (let named = page; named === page; ) {
			named = yield* sql.withTransaction(
				Effect.gen(function* () {
					yield* sql`SELECT pg_advisory_xact_lock(${PEOPLE_LOCK[0]}::int4, ${PEOPLE_LOCK[1]}::int4)`;
					const rows = yield* sql<{
						readonly entity_id: string;
						readonly person: string;
						readonly holds: boolean;
					}>`DELETE FROM person_streams WHERE ctid = ANY(ARRAY(
							SELECT ctid FROM person_streams WHERE person LIKE 'user:_%' LIMIT ${page}::int4))
						RETURNING entity_id, person, holds`;
					yield* keepPeople(
						sql,
						joined(
							rows.map(({ entity_id, person, holds }) => [
								entity_id,
								new Map([[personIdOf(person), holds]]),
							]),
						),
					);
					return rows.length;
				}),
			);
		}
		const isDone = (kind: string, text: string) =>
			sql`INSERT INTO person_marks (kind, marks) VALUES (${kind}::text, ${text}::text)
				ON CONFLICT (kind) DO UPDATE SET marks = EXCLUDED.marks`;
		for (const [kind, { text }] of [...kinds].sort(([a], [b]) =>
			a < b ? -1 : 1,
		)) {
			yield* backfill(kind, (facts) =>
				Effect.try({
					try: () => peopleOf(kinds, facts),
					catch: (cause) => new StoreError({ cause }),
				}),
			);
			yield* isDone(kind, text);
		}
		const flows = flowsByName(marks.flows);
		const byEngine = (kind: string) =>
			backfill(kind, (facts) =>
				Effect.map(flowPeopleIn(sql, flows, facts), ({ people }) => people),
			);
		for (const [kind, text] of KIND_TEXTS) {
			yield* byEngine(kind);
			yield* isDone(kind, text);
		}
		if (marks.flows.length > 0) {
			for (const kind of FLOW_KINDS) yield* byEngine(kind);
			for (const flow of marks.flows) {
				yield* isDone(flowMarkKey(flow.name), flowMarksText(flow));
			}
		}
		return done;
	}).pipe(
		Effect.catchTag("SqlError", (cause) =>
			Effect.fail(new StoreError({ cause })),
		),
	);
