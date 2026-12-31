import {
	type JournalStore,
	query,
	repository,
	type StatementRefusals,
	stageStatement,
	type Writes,
} from "@psytogen/flow";
import { marksOf, person } from "@psytogen/flow/personal";
import { Effect, Schema } from "effect";

/** No erasure of a stream reaches a row: a person's are deleted by the column person(…) marks. */
export const Note = Schema.Struct({
	id: Schema.String,
	text: Schema.String,
	by: Schema.NullOr(person(Schema.String)),
});
export type Note = typeof Note.Type;

export const marks = marksOf(Note);

const HELD: StatementRefusals = {
	held: {
		reason: "note holds one of the ids given already",
		next: "add the rows under ids it does not hold",
		kind: "conflict",
	},
};

export const readNote = repository(
	(id: string): Effect.Effect<Note | undefined, never, JournalStore> =>
		Effect.gen(function* () {
			const [row] = yield* query(
				(sql) => sql<Note>`SELECT id, text, by FROM "note" WHERE id = ${id}`,
			);
			return row;
		}),
);

export const insertNote = repository(
	(rows: ReadonlyArray<Note>): Effect.Effect<void, never, Writes> =>
		stageStatement((sql) => sql`INSERT INTO "note" ${sql.insert(rows)}`, HELD),
);
