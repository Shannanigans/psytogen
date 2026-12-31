import type { PostgresStore } from "@psytogen/flow";

export const factOf = (book: string) => ({
	kind: "BookAdded",
	payload: { book },
});

export const appendFact = (sql: PostgresStore["sql"], book: string) =>
	sql`INSERT INTO "Fact" (id, book) VALUES (${book}, ${book})`;
