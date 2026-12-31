import {
	type JournalStore,
	query,
	repository,
	stageStatement,
	type Writes,
} from "@psytogen/flow";
import { marksOf, person } from "@psytogen/flow/personal";
import type { HeldPage, Unerased } from "@psytogen/runtime";
import { Effect, Schema } from "effect";

export const ErasureRemainder = Schema.Struct({
	person: person(Schema.String),
});
export type ErasureRemainder = typeof ErasureRemainder.Type;

export const marks = marksOf(ErasureRemainder);

export const remainders = repository(
	({
		after = "",
		limit,
	}: {
		readonly after?: string | undefined;
		readonly limit: number;
	}): Effect.Effect<
		{ readonly items: readonly string[]; readonly next?: string | undefined },
		never,
		JournalStore
	> =>
		Effect.map(
			query(
				(sql) =>
					sql<ErasureRemainder>`SELECT person FROM "erasure_remainder" WHERE person > ${after} ORDER BY person LIMIT ${limit}`,
			),
			(rows) => {
				const items = rows.map((row) => row.person);
				return {
					items,
					next: items.length === limit ? items.at(-1) : undefined,
				};
			},
		),
);

export const settleRemainder = repository(
	(
		whose: string,
		{ whenOver }: { readonly whenOver: ReadonlyArray<Unerased> },
	): Effect.Effect<undefined, never, Writes> =>
		Effect.gen(function* () {
			if (whenOver.length === 0) {
				yield* stageStatement(
					(sql) => sql`DELETE FROM "erasure_remainder" WHERE person = ${whose}`,
				);
			} else {
				yield* stageStatement(
					(sql) =>
						sql`INSERT INTO "erasure_remainder" (person) VALUES (${whose}) ON CONFLICT (person) DO NOTHING`,
				);
			}
			return undefined;
		}),
);

export const exportRemainder = repository(
	(whose: string): Effect.Effect<HeldPage, never, JournalStore> =>
		Effect.map(
			query(
				(sql) =>
					sql<ErasureRemainder>`SELECT person FROM "erasure_remainder" WHERE person = ${whose}`,
			),
			(rows) => ({
				items: rows.map(() => ({
					id: "remainder",
					data: { left: "text of theirs in a flow still open" },
				})),
			}),
		),
);
