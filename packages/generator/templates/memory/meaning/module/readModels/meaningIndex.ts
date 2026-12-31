import {
	type PostgresStore,
	type Projection,
	query,
	readFact,
	repository,
	type Fact as Stored,
} from "@psytogen/flow";
import {
	decode,
	dimsOf,
	type MemoryFound,
	type MemoryQuery,
	memoryOf,
	nearestIn,
} from "@psytogen/runtime";
import { Effect } from "effect";
import { entityId, Fact, upcast, versions } from "../facts.ts";
import { meaningIndexReadModel } from "../readModels.ts";

type Sql = PostgresStore["sql"];

type Indexed = Extract<Fact, { type: "MemoryIndexed" }>;

const DAY = 86_400_000;

function indexedOf(fact: Stored): Indexed | undefined {
	const read = readFact(fact, Fact, { versions, upcast });
	return read?.type === "MemoryIndexed" ? read : undefined;
}

function save(sql: Sql, id: string, seq: number, fact: Indexed) {
	return Effect.gen(function* () {
		const [held] = yield* sql<{
			seq: number;
			model: string | null;
		}>`SELECT seq, model FROM meaning_index WHERE id = ${id}`;
		if (held !== undefined && held.seq >= seq) return;
		const model = fact.model ?? held?.model ?? null;
		if (
			held?.model != null &&
			fact.model !== null &&
			held.model !== fact.model
		) {
			yield* sql`UPDATE meaning_chunk SET embedding = NULL WHERE document_id = ${id}`;
		}
		yield* sql`INSERT INTO meaning_index (id, seq, agent, party, day, model) VALUES (${id}, ${seq}, ${fact.agent}, ${fact.party}, ${fact.day}, ${model}) ON CONFLICT (id) DO UPDATE SET seq = EXCLUDED.seq, model = EXCLUDED.model`;
		for (const item of fact.items) {
			const embedding =
				item.vector === null || fact.model === null
					? null
					: `[${decode(item.vector).join(",")}]`;
			yield* sql`INSERT INTO meaning_chunk (document_id, chunk, text, embedding) VALUES (${id}, ${item.chunk}, ${item.text}, ${embedding}::halfvec) ON CONFLICT (document_id, chunk) DO NOTHING`;
		}
	});
}

export function projectMeaningIndex(sql: Sql): Projection {
	return (written) =>
		Effect.forEach(
			written,
			(fact) => {
				const indexed = indexedOf(fact);
				return indexed === undefined
					? Effect.void
					: save(sql, fact.entityId, fact.seq, indexed);
			},
			{ discard: true },
		);
}

export const rebuildMeaningIndex = {
	readModel: meaningIndexReadModel,
	kinds: ["MemoryIndexed"],
	refold: (sql: Sql, facts: ReadonlyArray<Stored>) =>
		Effect.gen(function* () {
			const days = new Set<string>();
			for (const fact of facts) {
				const indexed = indexedOf(fact);
				if (indexed === undefined) continue;
				yield* save(sql, fact.entityId, fact.seq, indexed);
				days.add(fact.entityId);
			}
			return days.size;
		}),
};

const daysOf = (from: string, to: string): string[] => {
	const days: string[] = [];
	const last = Date.parse(`${to}T00:00:00Z`);
	for (let at = Date.parse(`${from}T00:00:00Z`); at <= last; at += DAY) {
		days.push(new Date(at).toISOString().slice(0, 10));
	}
	return days;
};

export const dims = repository(() => dimsOf("meaning_chunk"));

type Item = Omit<MemoryFound, "place"> &
	Omit<MemoryFound["place"], "rank"> & { readonly id: string };

export const nearest = repository(
	(
		asked: Omit<MemoryQuery, "query" | "after"> & {
			readonly vector: ReadonlyArray<number>;
			readonly model: string;
		},
	) =>
		Effect.gen(function* () {
			const { agents, party, k, vector, model } = asked;
			const days = daysOf(asked.from, asked.to);
			if (days.length === 0) return [];
			const rows = yield* nearestIn(
				{ index: "meaning_index", chunk: "meaning_chunk" },
				{
					vector,
					model,
					k,
					documents: agents.flatMap((agent) =>
						days.map((day) => entityId(memoryOf({ agent, party, day }))),
					),
				},
			);
			if (rows.length === 0) return [];
			const at = new Map<string, number>();
			rows.forEach((row, place) => {
				const key = `${row.document}\n${row.text}`;
				if (!at.has(key)) at.set(key, place);
			});
			const items = yield* query(
				(sql) =>
					sql<Item>`
					SELECT m.id, m.agent, m.day, s.kind, s.n, s.at, s.by, s.text
					FROM "memory" m CROSS JOIN LATERAL (
						SELECT 'said' AS kind, e.n::int AS n, coalesce(e.item->>'at', '') AS at, e.item->>'by' AS by, e.item->>'text' AS text
						FROM jsonb_array_elements(m.state->'said') WITH ORDINALITY AS e(item, n)
						UNION ALL
						SELECT 'note', e.n::int, coalesce(e.item->>'at', ''), 'note', e.item->>'text'
						FROM jsonb_array_elements(coalesce(m.state->'notes', '[]')) WITH ORDINALITY AS e(item, n)
					) s
					WHERE m.party = ${party} AND m.agent IN ${sql.in(agents)} AND m.id IN ${sql.in([...new Set(rows.map((row) => row.document))])} AND s.text IN ${sql.in([...new Set(rows.map((row) => row.text))])}`,
			);
			const placed = items.flatMap((item) => {
				const place = at.get(`${item.id}\n${item.text}`);
				return place === undefined ? [] : [{ ...item, place }];
			});
			placed.sort(
				(a, b) =>
					a.place - b.place ||
					(a.kind === b.kind ? b.n - a.n : a.kind < b.kind ? 1 : -1),
			);
			return placed.slice(0, k).map(
				({ agent, day, kind, n, at, by, text, place }): MemoryFound => ({
					day,
					by,
					text,
					place: { rank: rows[place]?.score ?? 0, day, kind, at, agent, n },
				}),
			);
		}),
);
