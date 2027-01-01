import {
	type JournalStore,
	query,
	repository,
	type StatementRefusals,
	stageStatement,
	type Writes,
} from "@psytogen/flow";
import { marksOf } from "@psytogen/flow/personal";
import { Effect, Schema } from "effect";
import { Counts, Stage, Trouble } from "../issue.ts";

/** One row an issue: `id` is the name the operator gave it, `digest` its subject's and text's, and `text` is held only until it is done. `fixed`: a mail of it went out, or may have, so neither changes any more. The list is deleted once the latest `at`, an issue's last mail, is a year old. */
export const Sending = Schema.Struct({
	id: Schema.String,
	subject: Schema.String,
	digest: Schema.String,
	text: Schema.NullOr(Schema.String),
	fixed: Schema.Boolean,
	stage: Stage,
	trouble: Schema.NullOr(Trouble),
	began: Schema.Date,
	at: Schema.NullOr(Schema.Date),
	...Counts.fields,
	unsent: Schema.Number,
});
export type Sending = typeof Sending.Type;

export const marks = marksOf(Sending);

/** Refused while another issue is not done: each address is mailed by one at a time. */
export const insertSending = repository(
	(
		issue: Pick<Sending, "id" | "subject" | "digest"> & {
			readonly text: string;
			readonly began: number;
		},
		refusals: StatementRefusals,
	): Effect.Effect<void, never, Writes> =>
		stageStatement((sql) => {
			const { id, subject, digest, text, began } = issue;
			return sql`INSERT INTO "sending" (id, subject, digest, text, fixed, stage, began, sent, refused, unknown, unsent) SELECT ${id}, ${subject}, ${digest}, ${text}, false, 'sending', ${new Date(began)}::timestamptz, 0, 0, 0, (SELECT count(*) FROM "subscriber" WHERE confirmed AND asked < ${new Date(began)}::timestamptz)::int WHERE NOT EXISTS (SELECT 1 FROM "sending" WHERE stage <> 'done')`;
		}, refusals),
);

export const readSending = repository(
	(id: string): Effect.Effect<Sending | undefined, never, JournalStore> =>
		Effect.gen(function* () {
			const [row] = yield* query(
				(sql) =>
					sql<Sending>`SELECT id, subject, digest, text, fixed, stage, trouble, began, at, sent, refused, unknown, unsent FROM "sending" WHERE id = ${id}`,
			);
			return row;
		}),
);

export const readLastSending = repository(
	(): Effect.Effect<
		Pick<Sending, "id" | "subject" | "stage" | "began"> | undefined,
		never,
		JournalStore
	> =>
		Effect.gen(function* () {
			const [row] = yield* query(
				(sql) =>
					sql<
						Pick<Sending, "id" | "subject" | "stage" | "began">
					>`SELECT id, subject, stage, began FROM "sending" ORDER BY began DESC LIMIT 1`,
			);
			return row;
		}),
);

/** `unsent` is `left` and every address the sending has not come to, past `after`. */
export const updateSending = repository(
	(
		id: string,
		now: Counts & {
			readonly stage: Stage;
			readonly trouble: Trouble | null;
			readonly left: number;
			readonly after: string;
			readonly at: number;
			readonly fixed: boolean;
		},
	): Effect.Effect<void, never, Writes> =>
		stageStatement(
			(sql) =>
				sql`UPDATE "sending" SET fixed = ${now.fixed}, stage = ${now.stage}, trouble = ${now.trouble}, at = CASE WHEN sent < ${now.sent} THEN ${new Date(now.at)}::timestamptz ELSE at END, sent = ${now.sent}, refused = ${now.refused}, unknown = ${now.unknown}, unsent = ${now.left}::int + (SELECT count(*) FROM "subscriber" WHERE confirmed AND asked < began AND "subscriber".id > ${now.after})::int, text = CASE WHEN ${now.stage} = 'done' THEN NULL ELSE text END WHERE id = ${id}`,
		),
);

/** Refused once the issue is fixed or done, whatever was read of it before. */
export const rewriteSending = repository(
	(
		issue: Pick<Sending, "id" | "subject" | "digest"> & {
			readonly text: string;
		},
		refusals: StatementRefusals,
	): Effect.Effect<void, never, Writes> =>
		stageStatement(
			(sql) =>
				sql`UPDATE "sending" SET subject = ${issue.subject}, digest = ${issue.digest}, text = ${issue.text} WHERE id = ${issue.id} AND NOT fixed AND stage <> 'done'`,
			refusals,
		),
);

export const fixSending = repository(
	(id: string): Effect.Effect<void, never, Writes> =>
		stageStatement(
			(sql) =>
				sql`UPDATE "sending" SET fixed = true WHERE id = ${id} AND NOT fixed`,
		),
);

/** In the commit that has the flow go on, or whoever looks next would find it stopped still. */
export const resumeSending = repository(
	(id: string): Effect.Effect<void, never, Writes> =>
		stageStatement(
			(sql) =>
				sql`UPDATE "sending" SET stage = 'sending', trouble = NULL WHERE id = ${id}`,
		),
);
