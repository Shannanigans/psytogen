import {
	type JournalStore,
	type PostgresStore,
	type Projection,
	query,
	readFact,
	repository,
	type Fact as Stored,
} from "@psytogen/flow";
import { decode, dimsOf } from "@psytogen/runtime";
import { Effect } from "effect";
import type { Prisma } from "../../../../generated/prisma/client.ts";
import { nextOf, type Page, type Paged } from "../../Journal/page.ts";
import { isHeld, type Stage } from "../decide.ts";
import { documentId, entityId, Fact, upcast, versions } from "../facts.ts";
import { {{readModel}}ReadModel } from "../readModels.ts";
import { type Held, next } from "../repository.ts";
import type { Scope } from "../scope.ts";

export type Row = Prisma.{{Module}}IndexUncheckedCreateInput;

export type ChunkRow = Prisma.{{Module}}ChunkModel & {
	embedding: string;
};

type Sql = PostgresStore["sql"];

export function row(held: Held): Row {
	const { state } = held;
	return {
		id: held.id,
		seq: held.seq,
		state,
		by: state.by,
		stage: state.stage,
		title: state.title,
		model: state.model,
	};
}

export function chunkRows(held: Held, fact: Fact): ChunkRow[] | undefined {
	switch (fact.type) {
		case "{{Module}}Embedded":
			return fact.chunks.flatMap((each) => {
				const chunk = held.state.chunks[each.index];
				if (chunk === undefined) return [];
				return [
					{
						document_id: held.id,
						chunk: each.index,
						text: chunk.text,
						embedding: `[${decode(each.vector).join(",")}]`,
					},
				];
			});
		case "{{Module}}Replaced":
			return [];
		default:
			return undefined;
	}
}

function save(sql: Sql, held: Held, chunks: ChunkRow[] | undefined) {
	return Effect.gen(function* () {
		if (!isHeld(held.state.stage)) {
			yield* sql`DELETE FROM {{index}} WHERE id = ${held.id}`;
			return;
		}
		const values = row(held);
		const columns = { ...values, state: sql.json(values.state) };
		const moved =
			yield* sql`INSERT INTO {{index}} ${sql.insert(columns)} ON CONFLICT (id) DO UPDATE SET ${sql.update(columns, ["id"])} WHERE {{index}}.seq < EXCLUDED.seq RETURNING id`;
		if (moved.length === 0 || chunks === undefined) return;
		yield* sql`DELETE FROM {{chunk}} WHERE document_id = ${held.id}`;
		for (const chunk of chunks) {
			yield* sql`INSERT INTO {{chunk}} (document_id, chunk, text, embedding) VALUES (${chunk.document_id}, ${chunk.chunk}, ${chunk.text}, ${chunk.embedding}::halfvec)`;
		}
	});
}

export function project{{Module}}Index(sql: Sql): Projection {
	return (written) =>
		Effect.forEach(
			written,
			(fact) =>
				Effect.gen(function* () {
					const read = readFact(fact, Fact, { versions, upcast });
					if (read === undefined) return;
					const [held] =
						yield* sql<Held>`SELECT id, seq, state FROM {{index}} WHERE id = ${fact.entityId}`;
					const folded = next(held, fact);
					if (folded !== undefined) {
						yield* save(sql, folded, chunkRows(folded, read));
					}
				}),
			{ discard: true },
		);
}

export interface Listed {
	readonly id: string;
	readonly title: string;
	readonly stage: Stage;
	readonly seq: number;
}

export const list{{Module}}Index = repository(
	(
		scope: Scope,
		page: Page,
	): Effect.Effect<Paged<Listed>, never, JournalStore> =>
		Effect.gen(function* () {
			if (scope.documents === "none") return { items: [] };
			const rows = yield* query((sql) => {
				const owned =
					scope.documents === "owned" ? sql`"by" = ${scope.by} AND` : sql``;
				return sql<Listed>`SELECT id, title, stage, seq FROM {{index}} WHERE ${owned} id > ${entityId(page.before ?? "")} ORDER BY id LIMIT ${page.limit}`;
			});
			const items = rows.map((each) => ({ ...each, id: documentId(each.id) }));
			return { items, ...nextOf(items, page.limit) };
		}),
);

export const dims = repository(() => dimsOf("{{chunk}}"));

export const rebuild{{Module}}Index = {
	readModel: {{readModel}}ReadModel,
	kinds: Object.keys(versions),
	refold: (sql: Sql, facts: ReadonlyArray<Stored>) =>
		Effect.gen(function* () {
			const folded = new Map<string, { held: Held; chunks?: ChunkRow[] }>();
			for (const fact of facts) {
				const read = readFact(fact, Fact, { versions, upcast });
				const before = folded.get(fact.entityId);
				const held = next(before?.held, fact);
				if (read === undefined || held === undefined) continue;
				const chunks = chunkRows(held, read) ?? before?.chunks;
				folded.set(fact.entityId, {
					held,
					...(chunks === undefined ? {} : { chunks }),
				});
			}
			for (const { held, chunks } of folded.values()) {
				yield* save(sql, held, chunks);
			}
			return folded.size;
		}),
};
