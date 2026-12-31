import type { PgClient } from "@effect/sql-pg";
import { Effect } from "effect";
import type { SqlError } from "effect/sql";
import { Worded } from "./describe.js";
import type { StoreReads } from "./door.js";
import type { Fact, FactRow } from "./store.js";
import { StoreError, sqlOf, toFact } from "./store.js";

export const REBUILD_BATCH = 100;

export interface ReadModelRebuild {
	readonly readModel: {
		readonly name: string;
		readonly module: string;
		readonly kept: readonly string[];
		readonly tables: readonly string[];
		readonly rebuild?: string | undefined;
	};
	readonly kinds: readonly string[];
	readonly clear: (
		sql: PgClient.PgClient,
		ids: readonly string[],
	) => Effect.Effect<unknown, SqlError.SqlError>;
	readonly refold?:
		| ((
				sql: PgClient.PgClient,
				facts: ReadonlyArray<Fact>,
		  ) => Effect.Effect<number, SqlError.SqlError>)
		| undefined;
}

export interface Rebuilt {
	readonly entities: number;
	readonly batches: number;
	readonly deleted: number;
	readonly written: number;
}

export const lockTables = (sql: PgClient.PgClient, model: ReadModelRebuild) =>
	Effect.forEach(
		model.readModel.tables,
		(table) => sql`LOCK TABLE ${sql(table)} IN ACCESS EXCLUSIVE MODE`,
		{ discard: true },
	);

export const refoldIds = (
	sql: PgClient.PgClient,
	model: ReadModelRebuild,
	ids: readonly string[],
): Effect.Effect<
	{ readonly deleted: number; readonly written: number },
	SqlError.SqlError
> =>
	Effect.gen(function* () {
		const [root = ""] = model.readModel.tables;
		const [{ count = 0 } = {}] = yield* sql<{
			count: number;
		}>`SELECT count(*)::int AS count FROM ${sql(root)} WHERE ${sql.in("id", ids)}`;
		yield* model.clear(sql, ids);
		if (model.refold === undefined) return { deleted: count, written: 0 };
		const facts =
			(yield* sql<FactRow>`SELECT entity_id, seq, kind, payload, recorded_at, version FROM facts WHERE ${sql.in("entity_id", ids)} AND ${sql.in("kind", model.kinds)} ORDER BY entity_id, seq`).map(
				toFact,
			);
		return { deleted: count, written: yield* model.refold(sql, facts) };
	});

export const rebuildReadModel = (
	store: StoreReads,
	model: ReadModelRebuild,
	batch: number = REBUILD_BATCH,
): Effect.Effect<Rebuilt, StoreError> => {
	const sql = sqlOf(store);
	if (sql === undefined) {
		return Effect.fail(
			new StoreError({
				cause: new Worded(
					"a rebuild runs on the server's database, never a store without one",
				),
			}),
		);
	}
	const [root = ""] = model.readModel.tables;
	return Effect.gen(function* () {
		const ids = (yield* sql<{
			id: string;
		}>`SELECT entity_id AS id FROM facts WHERE ${sql.in("kind", model.kinds)} UNION SELECT id FROM ${sql(root)} ORDER BY id`).map(
			(r) => r.id,
		);
		let deleted = 0;
		let written = 0;
		for (let at = 0; at < ids.length; at += batch) {
			const done = yield* sql.withTransaction(
				Effect.andThen(
					lockTables(sql, model),
					refoldIds(sql, model, ids.slice(at, at + batch)),
				),
			);
			deleted += done.deleted;
			written += done.written;
		}
		const batches = Math.ceil(ids.length / batch);
		return { entities: ids.length, batches, deleted, written };
	}).pipe(
		Effect.catchTag("SqlError", (cause) =>
			Effect.fail(new StoreError({ cause })),
		),
	);
};
