import { type PostgresStore, type Projection, query } from "@psytogen/flow";
import { Effect } from "effect";

export function projectShelf(sql: PostgresStore["sql"]): Projection {
	return (written) =>
		Effect.forEach(
			written,
			(fact) =>
				sql`INSERT INTO "Shelf" (id) VALUES (${fact.entityId}) ON CONFLICT (id) DO UPDATE SET id = EXCLUDED.id`,
			{ discard: true },
		);
}

export function listShelves() {
	return query((sql) => sql`SELECT id FROM "Shelf"`);
}
