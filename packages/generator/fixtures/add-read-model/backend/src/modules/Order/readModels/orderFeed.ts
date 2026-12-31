import {
	describeUnquoted,
	type FeedReader,
	type JournalStore,
	type NewFact,
	type PostgresStore,
	query,
	repository,
	type Fact as Stored,
} from "@psytogen/flow";
import { Cause, Effect } from "effect";
import type { Prisma } from "../../../../generated/prisma/client.ts";
import { nextOf, type Page, type Paged } from "../../Journal/page.ts";
import { versions } from "../facts.ts";
import { orderFeedReadModel } from "../readModels.ts";
import { type Held, type Loaded, next } from "../repository.ts";
import type { State } from "../state.ts";

export type Row = Prisma.OrderFeedUncheckedCreateInput;

type Sql = PostgresStore["sql"];

type Landed = ReadonlyArray<Stored>;

export function row(held: Held): Row {
	return { id: held.id, seq: held.seq, state: held.state };
}

const KINDS = Object.keys(versions);

export function advance(
	held: ReadonlyMap<string, Held>,
	facts: ReadonlyArray<Stored>,
): Map<string, Held> {
	const moved = new Map<string, Held>();
	for (const fact of facts) {
		const was = moved.get(fact.entityId) ?? held.get(fact.entityId);
		if (was !== undefined && fact.seq <= was.seq) continue;
		const after = next(was, fact);
		if (after !== undefined && after !== was) moved.set(fact.entityId, after);
	}
	return moved;
}

/** A `Json` column other than `state` goes through `sql.json` too. */
function save(sql: Sql, values: Row) {
	const columns = { ...values, state: sql.json(values.state) };
	return sql`INSERT INTO "order_feed" ${sql.insert(columns)} ON CONFLICT (id) DO UPDATE SET ${sql.update(columns, ["id"])} WHERE "order_feed".seq < EXCLUDED.seq`;
}

interface Pending {
	entity_id: string;
	seq: number;
	kind: string;
	payload: NewFact;
	recorded_at: Date;
	version: number;
	held: number | null;
	state: State | null;
}

export function catchUpOrderFeed(sql: Sql, landed: Landed) {
	return Effect.gen(function* () {
		const ids = [...new Set(landed.map((fact) => fact.entityId))];
		if (ids.length === 0) return;
		const pending =
			yield* sql<Pending>`SELECT f.entity_id, f.seq, f.kind, f.payload, f.recorded_at, f.version, r.seq AS held, r.state FROM unnest(${ids}::text[]) AS e(id) LEFT JOIN "order_feed" r ON r.id = e.id JOIN facts f ON f.entity_id = e.id AND f.seq > COALESCE(r.seq, 0) WHERE f.kind IN ${sql.in(KINDS)} ORDER BY f.entity_id, f.seq`;
		const held = new Map<string, Held>();
		for (const p of pending) {
			if (p.held !== null && p.state !== null && !held.has(p.entity_id)) {
				held.set(p.entity_id, { id: p.entity_id, seq: p.held, state: p.state });
			}
		}
		const facts = pending.map((p) => ({
			entityId: p.entity_id,
			seq: p.seq,
			kind: p.kind,
			payload: p.payload,
			recordedAt: p.recorded_at,
			version: p.version,
		}));
		for (const folded of advance(held, facts).values()) {
			yield* save(sql, row(folded));
		}
	});
}

export function passOrderFeed(sql: Sql, landed: Landed) {
	return catchUpOrderFeed(sql, landed).pipe(
		Effect.tapCause((cause) =>
			Effect.sync(() =>
				console.error(
					`read model orderFeed: ${describeUnquoted(Cause.squash(cause))}`,
				),
			),
		),
	);
}

export const followOrderFeed: FeedReader = {
	name: "orderFeed",
	kinds: KINDS,
	from: "start",
	take: passOrderFeed,
};

export const listOrderFeed = repository(
	(page: Page): Effect.Effect<Paged<Loaded>, never, JournalStore> =>
		Effect.gen(function* () {
			const rows = yield* query(
				(sql) =>
					sql<Held>`SELECT id, seq, state FROM "order_feed" WHERE id > ${page.before ?? ""} ORDER BY id LIMIT ${page.limit}`,
			);
			return {
				items: rows.map(({ seq, state }) => ({ state, seq })),
				...nextOf(rows, page.limit),
			};
		}),
);

export const rebuildOrderFeed = {
	readModel: orderFeedReadModel,
	kinds: Object.keys(versions),
	refold: (sql: Sql, facts: ReadonlyArray<Stored>) =>
		Effect.gen(function* () {
			const folded = new Map<string, Held>();
			for (const fact of facts) {
				const held = next(folded.get(fact.entityId), fact);
				if (held !== undefined) folded.set(fact.entityId, held);
			}
			for (const held of folded.values()) yield* save(sql, row(held));
			return folded.size;
		}),
};
