import {
	type JournalStore,
	query,
	repository,
	stageStatement,
	type Writes,
} from "@psytogen/flow";
import { marksOf, person, personal } from "@psytogen/flow/personal";
import { Effect, Schema } from "effect";
import { normalise } from "../address.ts";

/** The one place an address is held: `id` is its entry's, random, and `address` is `email` normalised. */
export const Address = Schema.Struct({
	id: person(Schema.String),
	email: personal(Schema.String),
	address: personal(Schema.String),
});
export type Address = typeof Address.Type;

export const marks = marksOf(Address);

export const holdsEntry = repository(
	(id: string): Effect.Effect<boolean, never, JournalStore> =>
		Effect.gen(function* () {
			const rows = yield* query(
				(sql) => sql<{ id: string }>`SELECT id FROM "address" WHERE id = ${id}`,
			);
			return rows.length > 0;
		}),
);

/** An address held already keeps its row, and nothing says so: the caller must not learn it. */
export const insertAddress = repository(
	(id: string, email: string): Effect.Effect<void, never, Writes> =>
		stageStatement(
			(sql) =>
				sql`INSERT INTO "address" (id, email, address) VALUES (${id}, ${email.trim()}, ${normalise(email)}) ON CONFLICT DO NOTHING`,
		),
);

export const deleteAddress = repository(
	(email: string): Effect.Effect<void, never, Writes> =>
		stageStatement(
			(sql) => sql`DELETE FROM "address" WHERE address = ${normalise(email)}`,
		),
);
