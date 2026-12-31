import type { PostgresStore, Projection } from "@psytogen/flow";
import { Effect } from "effect";

export function keepTally(sql: PostgresStore["sql"]): Projection {
	return (written) =>
		Effect.forEach(
			written,
			(fact) =>
				sql`INSERT INTO "Tally" (id, count) VALUES (${fact.entityId}, 1) ON CONFLICT (id) DO UPDATE SET count = "Tally".count + 1`,
			{ discard: true },
		);
}

export function touch(sql: PostgresStore["sql"], book: string) {
	return sql`UPDATE "Tally" SET count = 0 WHERE id = ${book}`;
}
