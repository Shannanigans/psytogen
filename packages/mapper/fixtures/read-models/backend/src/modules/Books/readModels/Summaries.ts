import { type PostgresStore, query } from "@psytogen/flow";

export function refresh(sql: PostgresStore["sql"]) {
	return sql`INSERT INTO "Summary" (id) VALUES ('all') ON CONFLICT (id) DO UPDATE SET id = EXCLUDED.id`;
}

export function listSummaries() {
	return query((sql) => sql`SELECT id FROM "Summary"`);
}
