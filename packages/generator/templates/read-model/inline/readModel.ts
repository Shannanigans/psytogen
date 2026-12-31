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
import { {{name}}ReadModel } from "../readModels.ts";
import { type Held, type Loaded, next } from "../repository.ts";

export type Row = Prisma.{{Name}}UncheckedCreateInput;

type Sql = PostgresStore["sql"];

export function row(held: Held): Row {
	return { id: held.id, seq: held.seq, state: held.state };
}

/** A `Json` column other than `state` goes through `sql.json` too. */
function save(sql: Sql, values: Row) {
	const columns = { ...values, state: sql.json(values.state) };
	return sql`INSERT INTO "{{table}}" ${sql.insert(columns)} ON CONFLICT (id) DO UPDATE SET ${sql.update(columns, ["id"])} WHERE "{{table}}".seq < EXCLUDED.seq`;
}

export function project{{Name}}(sql: Sql): Projection {
	return (written) =>
		Effect.forEach(
			written,
			(fact) =>
				Effect.gen(function* () {
					if (readFact(fact, Fact, { versions, upcast }) === undefined) return;
					const [held] =
						yield* sql<Held>`SELECT id, seq, state FROM "{{table}}" WHERE id = ${fact.entityId}`;
					const folded = next(held, fact);
					if (folded !== undefined) yield* save(sql, row(folded));
				}),
			{ discard: true },
		);
}

export const list{{Name}} = repository(
	(page: Page): Effect.Effect<Paged<Loaded>, never, JournalStore> =>
		Effect.gen(function* () {
			const rows = yield* query(
				(sql) =>
					sql<Held>`SELECT id, seq, state FROM "{{table}}" WHERE id > ${page.before ?? ""} ORDER BY id LIMIT ${page.limit}`,
			);
			return {
				items: rows.map(({ seq, state }) => ({ state, seq })),
				...nextOf(rows, page.limit),
			};
		}),
);

export const rebuild{{Name}} = {
	readModel: {{name}}ReadModel,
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
