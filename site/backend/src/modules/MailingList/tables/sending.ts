import { repository, stageStatement, type Writes } from "@psytogen/flow";
import { marksOf } from "@psytogen/flow/personal";
import { type Effect, Schema } from "effect";

/** One row each time the list is sent something. The list is deleted once the latest is a year old. */
export const Sending = Schema.Struct({
	id: Schema.String,
	at: Schema.Date,
});
export type Sending = typeof Sending.Type;

export const marks = marksOf(Sending);

export const insertSending = repository(
	(id: string, at: number): Effect.Effect<void, never, Writes> =>
		stageStatement(
			(sql) =>
				sql`INSERT INTO "sending" (id, at) VALUES (${id}, ${new Date(at)}) ON CONFLICT (id) DO UPDATE SET at = excluded.at`,
		),
);
