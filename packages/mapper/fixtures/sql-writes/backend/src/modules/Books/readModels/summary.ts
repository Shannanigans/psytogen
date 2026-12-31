import type { PostgresStore } from "@psytogen/flow";

type Sql = PostgresStore["sql"];

export const currentSummary = (sql: Sql, id: string, seq: number) => {
	sql`SELECT id, seq FROM summary WHERE id = ${id}`;
	return sql`INSERT INTO summary (id, seq) VALUES (${id}, ${seq})
		ON CONFLICT (id) DO UPDATE SET seq = EXCLUDED.seq`;
};
