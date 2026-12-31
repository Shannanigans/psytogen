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
export const LedgerEntryArchive = Schema.Struct({
	id: Schema.String,
	text: Schema.String,
	by: Schema.NullOr(person(Schema.String)),
});
export type LedgerEntryArchive = typeof LedgerEntryArchive.Type;

export const marks = marksOf(LedgerEntryArchive);

const HELD: StatementRefusals = {
	held: {
		reason: "ledger_entry_archive holds one of the ids given already",
		next: "add the rows under ids it does not hold",
		kind: "conflict",
	},
};

export const readLedgerEntryArchive = repository(
	(
		id: string,
	): Effect.Effect<LedgerEntryArchive | undefined, never, JournalStore> =>
		Effect.gen(function* () {
			const [row] = yield* query(
				(sql) =>
					sql<LedgerEntryArchive>`SELECT id, text, by FROM "ledger_entry_archive" WHERE id = ${id}`,
			);
			return row;
		}),
);

export const insertLedgerEntryArchive = repository(
	(
		rows: ReadonlyArray<LedgerEntryArchive>,
	): Effect.Effect<void, never, Writes> =>
		stageStatement(
			(sql) => sql`INSERT INTO "ledger_entry_archive" ${sql.insert(rows)}`,
			HELD,
		),
);
