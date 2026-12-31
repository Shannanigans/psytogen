import type { PostgresStore, Fact as Stored } from "@psytogen/flow";
import { Effect } from "effect";
import type { Prisma } from "../../../../generated/prisma/client.ts";
import { entityId, versions } from "../facts.ts";
import { orderSnapshotReadModel } from "../readModels.ts";
import { type Held, next } from "../repository.ts";

export type Row = Prisma.OrderSnapshotUncheckedCreateInput;

type Sql = PostgresStore["sql"];

export function row(held: Held): Row {
	return { id: held.id, seq: held.seq, state: held.state };
}

export function resume(
	saved: Held | undefined,
	facts: ReadonlyArray<Stored>,
): Held | undefined {
	return facts
		.filter((fact) => saved === undefined || fact.seq > saved.seq)
		.reduce(next, saved);
}

/** A `Json` column other than `state` goes through `sql.json` too. */
function save(sql: Sql, values: Row) {
	const columns = { ...values, state: sql.json(values.state) };
	return sql`INSERT INTO "order_snapshot" ${sql.insert(columns)} ON CONFLICT (id) DO UPDATE SET ${sql.update(columns, ["id"])} WHERE "order_snapshot".seq < EXCLUDED.seq`;
}

/** In one transaction, so it never saves over a row a rebuild's batch deleted. */
export function currentOrderSnapshot(store: PostgresStore, id: string) {
	const sql = store.sql;
	const entity = entityId(id);
	return sql.withTransaction(
		Effect.gen(function* () {
			const [saved] =
				yield* sql<Held>`SELECT id, seq, state FROM "order_snapshot" WHERE id = ${entity}`;
			const folded = resume(
				saved,
				yield* store.load(entity, { after: saved?.seq }),
			);
			if (folded !== undefined && folded !== saved) {
				yield* save(sql, row(folded));
			}
			return folded;
		}),
	);
}

export const rebuildOrderSnapshot = {
	readModel: orderSnapshotReadModel,
	kinds: Object.keys(versions),
};
