import { type JournalStore, query, repository } from "@psytogen/flow";
import { type HeldAsked, type HeldPage, rowsHeld } from "@psytogen/runtime";
import { Effect } from "effect";

export const export{{Name}} = repository(
	(
		person: string,
		{ after = "", limit }: HeldAsked,
	): Effect.Effect<HeldPage, never, JournalStore> =>
		Effect.gen(function* () {
			const theirs = [person, `user:${person}`];
			const rows = yield* query(
				(sql) => sql<{
					readonly id: string;
					readonly [column: string]: unknown;
				}>`
					SELECT * FROM "{{table}}"
					WHERE ({{where}}) AND id > ${after}
					ORDER BY id LIMIT ${limit}`,
			);
			return rowsHeld(person, [{{people}}], rows, limit);
		}),
);
