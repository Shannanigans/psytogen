import {
	type JournalStore,
	query,
	repository,
	stageStatement,
	type Writes,
} from "@psytogen/flow";
import { marksOf } from "@psytogen/flow/personal";
import { Effect, Schema } from "effect";
import {
	CONFIRMATIONS_A_DAY,
	LINK_LASTS_MS,
	MAILED_AGAIN_AFTER_MS,
} from "../periods.ts";

/** One mail that confirms an address: `id` is the press that asked for it, `entry` the entry whose link it carries, and `mark` its mailbox's `markOf`, never the address. */
export const Confirmation = Schema.Struct({
	id: Schema.String,
	entry: Schema.String,
	mark: Schema.String,
	at: Schema.Date,
});
export type Confirmation = typeof Confirmation.Type;

export const marks = marksOf(Confirmation);

/** Two presses at one moment are taken one after the other, or both would find no mail sent. */
export const takeTurns = repository(
	(): Effect.Effect<void, never, Writes> =>
		stageStatement(
			(sql) =>
				sql`SELECT pg_advisory_xact_lock(hashtextextended('MailingList.confirmation', 0))`,
		),
);

/** Nothing where the mailbox is on the list, was mailed in the last day or its link is past its days, or where the day's mails are spent. */
export const insertConfirmation = repository(
	(press: {
		readonly id: string;
		readonly mailbox: string;
		readonly mark: string;
		readonly at: number;
	}): Effect.Effect<void, never, Writes> =>
		stageStatement((sql) => {
			const { id, mailbox, mark, at } = press;
			const since = new Date(at - MAILED_AGAIN_AFTER_MS);
			return sql`INSERT INTO "confirmation" (id, entry, mark, at) SELECT ${id}, coalesce((SELECT id FROM "subscriber" WHERE mailbox = ${mailbox}), ${id}), ${mark}, ${new Date(at)}::timestamptz WHERE NOT EXISTS (SELECT 1 FROM "subscriber" WHERE mailbox = ${mailbox} AND (confirmed OR asked <= ${new Date(at - LINK_LASTS_MS)})) AND NOT EXISTS (SELECT 1 FROM "confirmation" WHERE mark = ${mark} AND at > ${since}) AND (SELECT count(*) FROM "confirmation" WHERE at > ${since}) < ${CONFIRMATIONS_A_DAY}`;
		}),
);

export const readConfirmation = repository(
	(
		id: string,
	): Effect.Effect<
		Pick<Confirmation, "entry"> | undefined,
		never,
		JournalStore
	> =>
		Effect.gen(function* () {
			const [row] = yield* query(
				(sql) =>
					sql<
						Pick<Confirmation, "entry">
					>`SELECT entry FROM "confirmation" WHERE id = ${id}`,
			);
			return row;
		}),
);

export const countConfirmations = repository(
	(after: number): Effect.Effect<number, never, JournalStore> =>
		Effect.gen(function* () {
			const [row] = yield* query(
				(sql) =>
					sql<{
						n: number;
					}>`SELECT count(*)::int AS n FROM "confirmation" WHERE at > ${new Date(after)}`,
			);
			return row?.n ?? 0;
		}),
);

/** The day between two mails counts from the last try, not from the press. */
export const touchConfirmation = repository(
	(id: string, at: number): Effect.Effect<void, never, Writes> =>
		stageStatement(
			(sql) =>
				sql`UPDATE "confirmation" SET at = ${new Date(at)} WHERE id = ${id}`,
		),
);

export const deleteConfirmations = repository(
	(until: number): Effect.Effect<void, never, Writes> =>
		stageStatement(
			(sql) => sql`DELETE FROM "confirmation" WHERE at <= ${new Date(until)}`,
		),
);
