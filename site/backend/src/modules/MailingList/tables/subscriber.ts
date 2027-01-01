import {
	JournalStore,
	query,
	repository,
	type StatementRefusals,
	type StoreReads,
	stageStatement,
	type Writes,
} from "@psytogen/flow";
import { marksOf, person, personal } from "@psytogen/flow/personal";
import { Effect, Schema } from "effect";
import { mailboxOf } from "../address.ts";

/** The one place an address is held: `id` is its entry's, random, `email` as typed and `mailbox` its `mailboxOf`. */
export const Subscriber = Schema.Struct({
	id: person(Schema.String),
	email: personal(Schema.String),
	mailbox: personal(Schema.String),
	asked: Schema.Date,
	confirmed: Schema.Boolean,
});
export type Subscriber = typeof Subscriber.Type;

export const marks = marksOf(Subscriber);

export const now = repository(
	(): Effect.Effect<number, never, JournalStore> =>
		Effect.gen(function* () {
			const store: StoreReads = yield* JournalStore;
			return yield* Effect.orDie(store.clock);
		}),
);

export const readSubscriber = repository(
	(
		id: string,
	): Effect.Effect<
		Pick<Subscriber, "email" | "asked"> | undefined,
		never,
		JournalStore
	> =>
		Effect.gen(function* () {
			const [row] = yield* query(
				(sql) =>
					sql<
						Pick<Subscriber, "email" | "asked">
					>`SELECT email, asked FROM "subscriber" WHERE id = ${id}`,
			);
			return row;
		}),
);

/** Kept only where the press `id` is given a mail for an entry of its own: nothing tells the caller whether it was. */
export const insertSubscriber = repository(
	(
		id: string,
		email: string,
		asked: number,
	): Effect.Effect<void, never, Writes> =>
		stageStatement(
			(sql) =>
				sql`INSERT INTO "subscriber" (id, email, mailbox, asked, confirmed) SELECT ${id}, ${email}, ${mailboxOf(email)}, ${new Date(asked)}::timestamptz, false WHERE EXISTS (SELECT 1 FROM "confirmation" WHERE id = ${id} AND entry = ${id}) ON CONFLICT DO NOTHING`,
		),
);

export const confirmSubscriber = repository(
	(
		id: string,
		refusals: StatementRefusals,
	): Effect.Effect<void, never, Writes> =>
		stageStatement(
			(sql) => sql`UPDATE "subscriber" SET confirmed = true WHERE id = ${id}`,
			refusals,
		),
);

export const deleteSubscriber = repository(
	(id: string): Effect.Effect<void, never, Writes> =>
		stageStatement((sql) => sql`DELETE FROM "subscriber" WHERE id = ${id}`),
);

/** The whole list, where its last sending, or its oldest entry if later, is no later than `silent`; and each entry left unconfirmed since `unconfirmed`. */
export const deleteOverdue = repository(
	(at: {
		readonly silent: number;
		readonly unconfirmed: number;
	}): Effect.Effect<void, never, Writes> =>
		stageStatement(
			(sql) =>
				sql`DELETE FROM "subscriber" WHERE (NOT confirmed AND asked <= ${new Date(at.unconfirmed)}) OR (SELECT greatest((SELECT max(at) FROM "sending"), (SELECT min(asked) FROM "subscriber"))) <= ${new Date(at.silent)}`,
		),
);
