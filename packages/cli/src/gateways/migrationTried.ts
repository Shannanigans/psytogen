import { gateway, type Refusal } from "@psytogen/flow";
import { actsOutside, type MigrationForm } from "@psytogen/mapper";
import { Data, Effect } from "effect";
import { openAnyJournal, unreadable } from "../journal-read.js";
import { type Tried, whyOf } from "../plan.js";

class Undone extends Data.TaggedError("Undone")<{ readonly tried: Tried }> {}

const TOO_LONG = "(57014)";

export const migrationTried = gateway(
	(
		databaseUrl: string,
		within: Exclude<MigrationForm, { form: "loose" }>["within"],
		ms: number,
	): Effect.Effect<Tried, Refusal> =>
		Effect.scoped(
			Effect.gen(function* () {
				const outside = actsOutside(within);
				if (outside !== undefined) return { outside };
				const { store } = yield* openAnyJournal(databaseUrl);
				const { sql } = store;
				const all = [
					...within,
					{ text: "SET CONSTRAINTS ALL IMMEDIATE", words: "COMMIT" },
				];
				const last = performance.now() + ms;
				return yield* sql
					.withTransaction(
						Effect.gen(function* () {
							for (const [at, { text, words }] of all.entries()) {
								const left = Math.ceil(last - performance.now());
								if (left <= 0)
									return yield* new Undone({ tried: { within: ms } });
								yield* sql`SELECT set_config('statement_timeout', ${String(left)}, true)`;
								yield* sql.unsafe(text).pipe(
									Effect.catch((error) => {
										const why = whyOf(error);
										return Effect.fail(
											why === undefined
												? error
												: new Undone({
														tried: why.endsWith(TOO_LONG)
															? { within: ms }
															: {
																	why,
																	statement: words,
																	at: at + 1,
																	of: all.length,
																},
													}),
										);
									}),
								);
							}
							return yield* new Undone({ tried: "went through" });
						}),
					)
					.pipe(
						Effect.catchTag("Undone", ({ tried }) => Effect.succeed(tried)),
					);
			}),
		).pipe(Effect.catch(unreadable(databaseUrl))),
	{ sends: false, reaches: "Postgres" },
);
