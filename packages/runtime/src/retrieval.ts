import { JournalStore, query, sqlOf } from "@psytogen/flow";
import { Effect } from "effect";
import { cosine, decode, encode } from "./vector.js";

const RRF_K = 60;

export const CANDIDATES = 40;

export interface Source {
	readonly document: string;
	readonly chunk: number;
	readonly seq: number;
	readonly score: number;
	readonly text: string;
}

export interface IndexTables {
	readonly index: string;
	readonly chunk: string;
}

export interface NearestPlace {
	readonly score: number;
	readonly document: string;
	readonly chunk: number;
}

export interface Nearest {
	readonly text?: string | undefined;
	readonly vector: readonly number[];
	readonly model: string;
	readonly k: number;
	readonly found?: readonly string[] | undefined;
	readonly by?: string | undefined;
	readonly documents?: readonly string[] | undefined;
	readonly after?: NearestPlace | undefined;
}

export interface Candidate {
	readonly document: string;
	readonly chunk: number;
	readonly seq: number;
	readonly text: string;
	readonly vector: string;
}

export const dimsOf = (
	table: string,
): Effect.Effect<number | undefined, never, JournalStore> =>
	Effect.gen(function* () {
		const store = yield* JournalStore;
		if (sqlOf(store) === undefined) return undefined;
		const [held] = yield* query(
			(sql) =>
				sql<{
					readonly dims: number;
				}>`SELECT atttypmod AS dims FROM pg_attribute WHERE attrelid = to_regclass(${table}) AND attname = 'embedding' AND NOT attisdropped`,
		);
		return held === undefined || held.dims < 1 ? undefined : held.dims;
	});

export type Unheld =
	| { readonly why: "count"; readonly answered: number; readonly asked: number }
	| { readonly why: "size"; readonly answered: number; readonly held: number }
	| { readonly why: "value" };

export const unheldOf = (
	vectors: ReadonlyArray<ReadonlyArray<number>>,
	asked: number,
	held: number | undefined,
): Unheld | undefined => {
	if (vectors.length !== asked) {
		return { why: "count", answered: vectors.length, asked };
	}
	const other =
		held === undefined
			? undefined
			: vectors.find((each) => each.length !== held);
	if (other !== undefined && held !== undefined) {
		return { why: "size", answered: other.length, held };
	}
	return vectors.every((each) => decode(encode(each)).every(Number.isFinite))
		? undefined
		: { why: "value" };
};

export const unheldWords = (unheld: Unheld, holder: string): string =>
	unheld.why === "count"
		? `the embedder answered ${unheld.answered} vectors for ${unheld.asked} texts`
		: unheld.why === "size"
			? `the embedder answered vectors of ${unheld.answered} values, and ${holder} holds vectors of ${unheld.held}`
			: "the embedder answered a vector holding a value that is no finite number at half precision";

const rounded = (score: number): number => Math.round(score * 1e6) / 1e6;

export function fused<T>(
	rankings: ReadonlyArray<ReadonlyArray<T>>,
	keyOf: (each: T) => string,
): Array<{ readonly item: T; readonly score: number }> {
	const held = new Map<string, { item: T; score: number }>();
	for (const ranking of rankings) {
		ranking.slice(0, CANDIDATES).forEach((item, at) => {
			const key = keyOf(item);
			const before = held.get(key);
			held.set(key, {
				item: before?.item ?? item,
				score: (before?.score ?? 0) + 1 / (RRF_K + at + 1),
			});
		});
	}
	return [...held.values()].map(({ item, score }) => ({
		item,
		score: rounded(score),
	}));
}

export function rankedByCosine(
	candidates: Iterable<Candidate>,
	vector: readonly number[],
	k: number,
): Source[] {
	const found: Source[] = [];
	for (const each of candidates) {
		const stored = decode(each.vector).slice(0, vector.length);
		found.push({
			document: each.document,
			chunk: each.chunk,
			seq: each.seq,
			score: rounded(cosine(vector, stored)),
			text: each.text,
		});
	}
	found.sort(
		(a, b) =>
			b.score - a.score ||
			a.document.localeCompare(b.document) ||
			a.chunk - b.chunk,
	);
	return found.slice(0, k);
}

/**
 * pgvector's HNSW scan gives up after `hnsw.max_scan_tuples`, so a narrowed search ranks its rows
 * exactly, `MATERIALIZED` keeping the planner from the index. A search of the whole keeps the scan,
 * and is not a join, so that the index serves its order.
 */
export const nearestIn = (
	tables: IndexTables,
	{ text, vector, model, k, found, by, documents, after }: Nearest,
): Effect.Effect<ReadonlyArray<Source>, never, JournalStore> =>
	documents?.length === 0 || found?.length === 0
		? Effect.succeed([])
		: query((sql) => {
				const index = sql(tables.index);
				const chunks = sql(tables.chunk);
				const literal = `[${vector.join(",")}]`;
				const owned =
					by === undefined
						? sql`TRUE`
						: sql`c.document_id IN (SELECT id FROM ${index} WHERE "by" = ${by})`;
				const named =
					documents === undefined
						? sql`TRUE`
						: sql`c.document_id IN ${sql.in(documents)}`;
				const staged =
					found === undefined ? sql`TRUE` : sql`e.stage IN ${sql.in(found)}`;
				const past =
					after === undefined
						? sql`TRUE`
						: sql`(score < ${after.score}::float8 OR (score = ${after.score}::float8 AND (document, chunk) > (${after.document}::text, ${after.chunk}::int)))`;
				const sem =
					by === undefined && documents === undefined
						? sql`opt AS MATERIALIZED (SELECT set_config('hnsw.iterative_scan', 'strict_order', true) AS v), sem AS MATERIALIZED (
	SELECT document_id, chunk, row_number() OVER (ORDER BY embedding <=> ${literal}::halfvec, document_id, chunk) AS r
	FROM ${chunks} c WHERE (SELECT v FROM opt) IS NOT NULL AND embedding IS NOT NULL AND (SELECT e.model FROM ${index} e WHERE e.id = c.document_id AND ${staged}) = ${model}
	ORDER BY embedding <=> ${literal}::halfvec LIMIT ${CANDIDATES}
)`
						: sql`pool AS MATERIALIZED (
	SELECT c.document_id, c.chunk, c.embedding <=> ${literal}::halfvec AS d
	FROM ${chunks} c JOIN ${index} e ON e.id = c.document_id
	WHERE ${owned} AND ${named} AND ${staged} AND e.model = ${model} AND c.embedding IS NOT NULL
), sem AS MATERIALIZED (
	SELECT document_id, chunk, row_number() OVER (ORDER BY d, document_id, chunk) AS r
	FROM (SELECT document_id, chunk, d FROM pool ORDER BY d, document_id, chunk LIMIT ${CANDIDATES}) nearest
)`;
				const kw =
					text === undefined
						? sql`kw AS (SELECT document_id, chunk, r FROM sem WHERE FALSE)`
						: sql`kw AS (
	SELECT document_id, chunk, row_number() OVER (ORDER BY ts_rank_cd(tsv, websearch_to_tsquery('english', ${text})) DESC, document_id, chunk) AS r
	FROM ${chunks} c WHERE ${owned} AND ${named} AND EXISTS (SELECT 1 FROM ${index} e WHERE e.id = c.document_id AND ${staged}) AND tsv @@ websearch_to_tsquery('english', ${text})
	ORDER BY r LIMIT ${CANDIDATES}
)`;
				return sql<Source>`WITH ${sem}, ${kw}, fused AS (
	SELECT p.document_id AS document, p.chunk, i.seq, p.text,
		round((coalesce(1.0 / (${RRF_K} + sem.r), 0) + coalesce(1.0 / (${RRF_K} + kw.r), 0))::numeric, 6)::float8 AS score
	FROM sem FULL OUTER JOIN kw ON sem.document_id = kw.document_id AND sem.chunk = kw.chunk
	JOIN ${chunks} p ON p.document_id = coalesce(sem.document_id, kw.document_id) AND p.chunk = coalesce(sem.chunk, kw.chunk)
	JOIN ${index} i ON i.id = p.document_id
)
SELECT document, chunk, seq, text, score FROM fused WHERE ${past}
ORDER BY score DESC, document, chunk
LIMIT ${k}`;
			});
