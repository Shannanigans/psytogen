import {
	type PostgresStore,
	type Projection,
	readFact,
	type Fact as Stored,
} from "@psytogen/flow";
import { Effect } from "effect";
import type { Prisma } from "../../../../generated/prisma/client.ts";
import { Fact, upcast, versions } from "../facts.ts";
import { memoryReadModel } from "../readModels.ts";
import { type Held, next } from "../repository.ts";

export type Row = Prisma.MemoryUncheckedCreateInput;

type Sql = PostgresStore["sql"];

export function row(held: Held): Row {
	return {
		id: held.id,
		seq: held.seq,
		state: held.state,
		agent: held.state.agent ?? "",
		party: held.state.party ?? "",
		day: held.state.day ?? "",
	};
}

function save(sql: Sql, values: Row) {
	const columns = { ...values, state: sql.json(values.state) };
	return sql`INSERT INTO "memory" ${sql.insert(columns)} ON CONFLICT (id) DO UPDATE SET ${sql.update(columns, ["id"])} WHERE "memory".seq < EXCLUDED.seq`;
}

export function projectMemory(sql: Sql): Projection {
	return (written) =>
		Effect.forEach(
			written,
			(fact) =>
				Effect.gen(function* () {
					if (readFact(fact, Fact, { versions, upcast }) === undefined) return;
					const [held] =
						yield* sql<Held>`SELECT id, seq, state FROM "memory" WHERE id = ${fact.entityId}`;
					const folded = next(held, fact);
					if (folded !== undefined) yield* save(sql, row(folded));
				}),
			{ discard: true },
		);
}

export const rebuildMemory = {
	readModel: memoryReadModel,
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
