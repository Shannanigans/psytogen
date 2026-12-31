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
export const {{Name}} = Schema.Struct({
	id: Schema.String,
	text: Schema.String,
	by: Schema.NullOr(person(Schema.String)),
});
export type {{Name}} = typeof {{Name}}.Type;

export const marks = marksOf({{Name}});

const HELD: StatementRefusals = {
	held: {
		reason: "{{table}} holds one of the ids given already",
		next: "add the rows under ids it does not hold",
		kind: "conflict",
	},
};

export const read{{Name}} = repository(
	(id: string): Effect.Effect<{{Name}} | undefined, never, JournalStore> =>
		Effect.gen(function* () {
			const [row] = yield* query(
				(sql) => sql<{{Name}}>`SELECT id, text, by FROM "{{table}}" WHERE id = ${id}`,
			);
			return row;
		}),
);

export const insert{{Name}} = repository(
	(rows: ReadonlyArray<{{Name}}>): Effect.Effect<void, never, Writes> =>
		stageStatement((sql) => sql`INSERT INTO "{{table}}" ${sql.insert(rows)}`, HELD),
);
