import type { PostgresStore } from "@psytogen/flow";

export const clearShelves = (sql: PostgresStore["sql"]) =>
	sql`DELETE FROM "Shelf"`;
