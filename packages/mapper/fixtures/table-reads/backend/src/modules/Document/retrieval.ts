import type { PostgresStore } from "@psytogen/flow";

type Sql = PostgresStore["sql"];

export const passages = (sql: Sql, id: string) =>
	sql`SELECT text FROM chunk_passage WHERE document_id = ${id}`;

export const retrieve = (sql: Sql, id: string, query: string) =>
	sql`WITH q AS (SELECT embedding AS v FROM chunks WHERE id = ${id}),
sem AS (SELECT id, row_number() OVER (ORDER BY embedding <=> (SELECT v FROM q)) AS r
        FROM chunks ORDER BY embedding <=> (SELECT v FROM q) LIMIT 20),
kw AS (SELECT id, row_number() OVER (ORDER BY ts_rank_cd(tsv, websearch_to_tsquery('english', ${query})) DESC) AS r
       FROM chunks WHERE tsv @@ websearch_to_tsquery('english', ${query})
       ORDER BY ts_rank_cd(tsv, websearch_to_tsquery('english', ${query})) DESC LIMIT 20)
SELECT coalesce(sem.id, kw.id) AS id, sem.r AS semantic_rank, kw.r AS keyword_rank,
       round(coalesce(1.0 / (60 + sem.r), 0) + coalesce(1.0 / (60 + kw.r), 0), 5) AS rrf
FROM sem FULL OUTER JOIN kw ON sem.id = kw.id ORDER BY rrf DESC LIMIT 5`;
