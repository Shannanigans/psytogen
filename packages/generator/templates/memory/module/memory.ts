import { query, repository, type Store, visible } from "@psytogen/flow";
import {
	type AgentTypeMemory,
	type MemoryFound,
	type MemoryQuery,
	memoryOf,
} from "@psytogen/runtime";
import { Effect } from "effect";
import { decide } from "./decide.ts";
import { entityId } from "./facts.ts";
import { append, fold, load } from "./repository.ts";
import { initial } from "./state.ts";

export const dayOf: AgentTypeMemory["dayOf"] = (store: Store, key) =>
	Effect.map(Effect.orDie(store.load(entityId(memoryOf(key)))), (held) => {
		const { said, calls, notes, summary } = visible(held).reduce(fold, initial);
		return {
			entity: entityId(memoryOf(key)),
			day: { said, calls, notes, summary },
		};
	});

export const keep: AgentTypeMemory["keep"] = (key, kept, vectors) =>
	Effect.gen(function* () {
		const { state, seq } = yield* load(memoryOf(key));
		yield* append(
			memoryOf(key),
			decide(state, { type: "keep", key, kept, vectors }),
			seq,
		);
	});

export const summarise: AgentTypeMemory["summarise"] = (key, summary) =>
	Effect.gen(function* () {
		const { state, seq } = yield* load(memoryOf(key));
		const facts = decide(state, { type: "summarise", summary });
		if (facts.length > 0) yield* append(memoryOf(key), facts, seq);
	});

export const note: AgentTypeMemory["note"] = (key, kept, vectors) =>
	Effect.gen(function* () {
		const { state, seq } = yield* load(memoryOf(key));
		yield* append(
			memoryOf(key),
			decide(state, { type: "note", key, note: kept, vectors }),
			seq,
		);
	});

type Found = Omit<MemoryFound, "place"> & MemoryFound["place"];

export const search = repository((asked: MemoryQuery) =>
	Effect.gen(function* () {
		const { agents, party, from, to, k, after } = asked;
		const words = asked.query ?? null;
		const rows = yield* query((sql) =>
			after === undefined
				? sql<Found>`
					WITH items AS (
						SELECT m.agent, m.day, 'said' AS kind, s.n::int AS n, coalesce(s.item->>'at', '') AS at, s.item->>'by' AS by, s.item->>'text' AS text
						FROM "memory" m CROSS JOIN LATERAL jsonb_array_elements(m.state->'said') WITH ORDINALITY AS s(item, n)
						WHERE m.party = ${party} AND m.agent IN ${sql.in(agents)} AND m.day BETWEEN ${from} AND ${to}
						UNION ALL
						SELECT m.agent, m.day, 'note', s.n::int, coalesce(s.item->>'at', ''), 'note', s.item->>'text'
						FROM "memory" m CROSS JOIN LATERAL jsonb_array_elements(coalesce(m.state->'notes', '[]')) WITH ORDINALITY AS s(item, n)
						WHERE m.party = ${party} AND m.agent IN ${sql.in(agents)} AND m.day BETWEEN ${from} AND ${to}
					), ranked AS (
						SELECT agent, day, kind, n, at, by, text, CASE WHEN ${words}::text IS NULL THEN 0 ELSE round(ts_rank_cd(to_tsvector('english', text), websearch_to_tsquery('english', ${words}))::numeric, 6)::float8 END AS rank
						FROM items WHERE ${words}::text IS NULL OR to_tsvector('english', text) @@ websearch_to_tsquery('english', ${words})
					)
					SELECT agent, day, kind, n, at, by, text, rank FROM ranked
					ORDER BY rank DESC, day DESC, kind DESC, at DESC, agent DESC, n DESC LIMIT ${k}`
				: sql<Found>`
					WITH items AS (
						SELECT m.agent, m.day, 'said' AS kind, s.n::int AS n, coalesce(s.item->>'at', '') AS at, s.item->>'by' AS by, s.item->>'text' AS text
						FROM "memory" m CROSS JOIN LATERAL jsonb_array_elements(m.state->'said') WITH ORDINALITY AS s(item, n)
						WHERE m.party = ${party} AND m.agent IN ${sql.in(agents)} AND m.day BETWEEN ${from} AND ${to}
						UNION ALL
						SELECT m.agent, m.day, 'note', s.n::int, coalesce(s.item->>'at', ''), 'note', s.item->>'text'
						FROM "memory" m CROSS JOIN LATERAL jsonb_array_elements(coalesce(m.state->'notes', '[]')) WITH ORDINALITY AS s(item, n)
						WHERE m.party = ${party} AND m.agent IN ${sql.in(agents)} AND m.day BETWEEN ${from} AND ${to}
					), ranked AS (
						SELECT agent, day, kind, n, at, by, text, CASE WHEN ${words}::text IS NULL THEN 0 ELSE round(ts_rank_cd(to_tsvector('english', text), websearch_to_tsquery('english', ${words}))::numeric, 6)::float8 END AS rank
						FROM items WHERE ${words}::text IS NULL OR to_tsvector('english', text) @@ websearch_to_tsquery('english', ${words})
					)
					SELECT agent, day, kind, n, at, by, text, rank FROM ranked
					WHERE (rank, day, kind, at, agent, n) < (${after.rank}::float8, ${after.day}::text, ${after.kind}::text, ${after.at}::text, ${after.agent}::text, ${after.n}::int)
					ORDER BY rank DESC, day DESC, kind DESC, at DESC, agent DESC, n DESC LIMIT ${k}`,
		);
		return rows.map(
			({ agent, day, kind, n, at, by, text, rank }): MemoryFound => ({
				day,
				by,
				text,
				place: { rank, day, kind, at, agent, n },
			}),
		);
	}),
);
