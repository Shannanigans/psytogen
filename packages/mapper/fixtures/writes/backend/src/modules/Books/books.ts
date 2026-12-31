import type { PostgresStore } from "@psytogen/flow";

type Sql = PostgresStore["sql"];

export const record = (sql: Sql, id: string) =>
	sql`INSERT INTO "Ledger" (id) VALUES (${id})`;

export const erase = (sql: Sql, id: string) =>
	sql`DELETE FROM "Ledger" WHERE id = ${id}`;

export const recount = (sql: Sql, id: string) =>
	sql`UPDATE "Tally" SET "ledgerId" = ${id}`;
