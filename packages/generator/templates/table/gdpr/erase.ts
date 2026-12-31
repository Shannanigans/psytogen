import {
	type JournalStore,
	query,
	repository,
	stageStatement,
	type Writes,
} from "@psytogen/flow";
import { Effect } from "effect";

export const erase{{Name}} = repository(
	(person: string): Effect.Effect<number, never, JournalStore | Writes> =>
		Effect.gen(function* () {
			const theirs = [person, `user:${person}`];
			const [held] = yield* query(
				(sql) => sql<{ readonly rows: number }>`
					SELECT count(*)::int AS rows FROM "{{table}}"
					WHERE {{where}}`,
			);
			yield* stageStatement(
				(sql) => sql`
					DELETE FROM "{{table}}"
					WHERE {{where}}`,
			);
			return held?.rows ?? 0;
		}),
);
