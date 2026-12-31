import type { PostgresStore } from "@psytogen/flow";

type Sql = PostgresStore["sql"];

export const createShelf = (sql: Sql) =>
	sql`CREATE TABLE IF NOT EXISTS shelf (id text PRIMARY KEY, seq integer NOT NULL)`;

export const projectShelf =
	(sql: Sql) => (written: ReadonlyArray<{ entityId: string; seq: number }>) => {
		for (const fact of written) {
			sql`SELECT id, seq FROM shelf WHERE id = ${fact.entityId}`;
			sql`INSERT INTO shelf (id, seq) VALUES (${fact.entityId}, ${fact.seq}) ON CONFLICT (id) DO UPDATE SET seq = EXCLUDED.seq`;
		}
	};
