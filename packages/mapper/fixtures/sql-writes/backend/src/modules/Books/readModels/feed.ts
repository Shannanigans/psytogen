import type { PostgresStore } from "@psytogen/flow";

type Sql = PostgresStore["sql"];

export const followFeed = (sql: Sql, id: string) =>
	sql`INSERT INTO feed (id) VALUES (${id})`;
