// The read model orderView of module Order, kept inline: its row in
// `order_view` folds Order's facts inside the transaction of every append
// that writes them. The flow worker's store runs `projectOrderView` on each
// append (the module's `registration.ts`, its `inline`), so a projection
// that fails rolls the facts back with it: an append writing a fact of the
// module's kinds that its `facts.ts` does not parse is refused. The table is
// the schema's model `OrderView` (`backend/prisma/schema.prisma`), created by its
// migration (`pnpm db:deploy`); a column added there is mapped in `row`, whose
// type holds it to the model, and written with no SQL edit.
//
// Its child table `order_view_line` (the model `OrderViewLine`, keyed by the
// order's id and the line's, its rows going with the order's row by
// `onDelete: Cascade`) holds one row per line: replaced wholesale in `save`,
// in the same transaction, each time the root row moves forward. A line's id
// is the fact's, never made here, so a replay writes the same rows; the
// cursor is the root row's `seq` alone.

import {
	type JournalStore,
	type PostgresStore,
	type Projection,
	query,
	readFact,
	repository,
	type Fact as Stored,
} from "@psytogen/flow";
import { Effect } from "effect";
import type { Prisma } from "../../../../generated/prisma/client.ts";
import { nextOf, type Page, type Paged } from "../../Journal/page.ts";
import { Fact, upcast, versions } from "../facts.ts";
import { orderViewReadModel } from "../readModels.ts";

/** A line of the order, named by the fact that added it. */
export type Line = { line: string; sku: string; quantity: number };

/** The read model's state: the order's id and its lines, in the order added. */
export type State = { id: string | null; lines: Line[] };

export const initial: State = { id: null, lines: [] };

/** `state` with `fact` folded in: a line added again replaces the one of its id. */
export function apply(state: State, fact: Fact): State {
	switch (fact.type) {
		case "OrderCreated":
			return { ...state, id: fact.id };
		case "OrderLineAdded":
			return {
				...state,
				lines: [
					...state.lines.filter((l) => l.line !== fact.line),
					{ line: fact.line, sku: fact.sku, quantity: fact.quantity },
				],
			};
	}
}

/** What the fold reads back: the entity's id, the last `seq` folded, and its state. */
export interface Held {
	id: string;
	seq: number;
	state: State;
}

/** The row as the schema's model takes it: every column the model requires. */
export type Row = Prisma.OrderViewUncheckedCreateInput;

/** A child row as the schema's model takes it. */
export type LineRow = Prisma.OrderViewLineUncheckedCreateInput;

type Sql = PostgresStore["sql"];

/** The row `held` leaves: the one place a column is mapped. */
export function row(held: Held): Row {
	return { id: held.id, seq: held.seq, state: held.state };
}

/** The child rows `held` leaves, each keyed by the root's id and the line's id from its fact. */
export function lines(held: Held): LineRow[] {
	return held.state.lines.map((l) => ({
		order_id: held.id,
		line: l.line,
		sku: l.sku,
		quantity: l.quantity,
	}));
}

/**
 * What `fact` leaves: `held` itself when it is not one of the module's
 * facts; one of them that no longer parses throws `FactUnreadable`.
 */
export function next(held: Held | undefined, fact: Stored): Held | undefined {
	const read = readFact(fact, Fact, { versions, upcast });
	if (read === undefined) return held;
	return {
		id: fact.entityId,
		seq: fact.seq,
		state: apply(held?.state ?? initial, read),
	};
}

/**
 * Writes every column of `values` over the row held, forward only: a row
 * never moves back to an older `seq`. When it moves, its child rows are
 * replaced by `children`, in the same transaction; when it does not, they
 * are left as they are. A `Json` column other than `state` goes through
 * `sql.json` here too: the store's tag sends an array as a Postgres array and
 * cannot encode an object.
 */
function save(sql: Sql, values: Row, children: readonly LineRow[]) {
	return Effect.gen(function* () {
		const columns = { ...values, state: sql.json(values.state) };
		const moved =
			yield* sql`INSERT INTO order_view ${sql.insert(columns)} ON CONFLICT (id) DO UPDATE SET ${sql.update(columns, ["id"])} WHERE order_view.seq < EXCLUDED.seq RETURNING id`;
		if (moved.length === 0) return;
		yield* sql`DELETE FROM order_view_line WHERE order_id = ${values.id}`;
		if (children.length > 0) {
			yield* sql`INSERT INTO order_view_line ${sql.insert(children)}`;
		}
	});
}

/** The projection: each of the module's facts an append wrote, folded into its row in the append's transaction. */
export function projectOrderView(sql: Sql): Projection {
	return (written) =>
		Effect.forEach(
			written,
			(fact) =>
				Effect.gen(function* () {
					if (readFact(fact, Fact, { versions, upcast }) === undefined) return;
					const [held] =
						yield* sql<Held>`SELECT id, seq, state FROM order_view WHERE id = ${fact.entityId}`;
					const folded = next(held, fact);
					if (folded !== undefined) {
						yield* save(sql, row(folded), lines(folded));
					}
				}),
			{ discard: true },
		);
}

export const listOrderView = repository(
	(
		page: Page,
	): Effect.Effect<Paged<{ state: State; seq: number }>, never, JournalStore> =>
		Effect.gen(function* () {
			const rows = yield* query(
				(sql) =>
					sql<Held>`SELECT id, seq, state FROM "order_view" WHERE id > ${page.before ?? ""} ORDER BY id LIMIT ${page.limit}`,
			);
			return {
				items: rows.map(({ seq, state }) => ({ state, seq })),
				...nextOf(rows, page.limit),
			};
		}),
);

/**
 * What the module's `rebuild` service refolds (`rebuilds`, in its
 * `registration.ts`): its declaration, the
 * module's kinds, and each entity's facts, given in `seq` order, folded from
 * none through `next` and written by `save`, its lines with it. A fact of the
 * module's kinds that no longer parses throws `FactUnreadable`, and the
 * rebuild's batch rolls back.
 */
export const rebuildOrderView = {
	readModel: orderViewReadModel,
	kinds: Object.keys(versions),
	refold: (sql: Sql, facts: ReadonlyArray<Stored>) =>
		Effect.gen(function* () {
			const folded = new Map<string, Held>();
			for (const fact of facts) {
				const held = next(folded.get(fact.entityId), fact);
				if (held !== undefined) folded.set(fact.entityId, held);
			}
			for (const held of folded.values()) {
				yield* save(sql, row(held), lines(held));
			}
			return folded.size;
		}),
};
