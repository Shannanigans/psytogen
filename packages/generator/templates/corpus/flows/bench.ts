import { flow, inStep, step } from "@psytogen/flow";
import { personal } from "@psytogen/flow/personal";
import { Effect, Schema } from "effect";
import { roleOf } from "{{roleOf}}";
import type { Deps } from "../deps.ts";
import { entityId } from "../facts.ts";
import { Scope } from "../scope.ts";
import { query } from "../services/query.ts";
import { search } from "../services/search.ts";
// psytogen:imports

export const NAME = "{{Module}}.bench";

export const K = 3;

export const Input = Schema.Struct({
	id: Schema.String,
	documents: Schema.Array(Schema.String),
	queries: Schema.Array(
		Schema.Struct({ id: Schema.String, text: personal(Schema.String) }),
	),
	scope: Scope,
});
export type Input = typeof Input.Type;

export const definition = (_deps: Deps) =>
	flow(
		NAME,
		(input) =>
			Effect.gen(function* () {
				const read = yield* step(
					"corpus",
					Effect.succeed({
						result: input.documents.length,
						reads: input.documents.map((document) => entityId(document)),
					}),
				).pipe(Effect.catchTag("StepRefused", () => Effect.succeed(undefined)));
				const found: Record<string, readonly string[]> = {};
				if (read === undefined) return { found, ended: "refused" as const };
				for (const each of input.queries) {
					const retrieved = yield* step(
						"query",
						inStep(search, { query: each.text, k: K }, roleOf, {
							whose: "starter",
						}),
						{ key: each.id },
					).pipe(
						Effect.catchTag("StepRefused", () => Effect.succeed(undefined)),
					);
					if (retrieved === undefined) {
						return { found, ended: "refused" as const };
					}
					found[each.id] = retrieved.sources.map(
						(source) => `${source.document}#${source.chunk}`,
					);
				}
				return { found };
			}),
		{
			version: "1",
			input: Input,
			may: () => inStep(query, {}, roleOf),
			waits: { retry: { answer: "{{retryAnswer}}" } },
			migrations: {
				// psytogen:migrations
			},
		},
	);
