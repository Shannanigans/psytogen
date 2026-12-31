import type { PostgresStore } from "@psytogen/flow";

type Sql = PostgresStore["sql"];

export const readTotal = (sql: Sql, id: string) =>
	sql`SELECT count(*) FROM facts WHERE entity_id = ${id}`;
