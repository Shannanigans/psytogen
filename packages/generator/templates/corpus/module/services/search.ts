import { Caller, refuse, service, spend } from "@psytogen/flow";
import { refuseAndTell, unheldOf, unheldWords } from "@psytogen/runtime";
import { Effect, Schema } from "effect";
import { MOST } from "../../Journal/page.ts";
import { embed } from "../../../providers/models/gateways/embed.ts";
import { dims } from "../readModels/{{readModel}}.ts";
import { nearest, type Retrieved, readIn } from "../retrieval.ts";
import { mayRead } from "../rule.ts";
import { scopeOf } from "../scope.ts";

export const SEARCH_K = 5;

export const search = service({
	name: "search",
	description:
		"Searches the corpus: the passages nearest a query, each with its document, chunk and text.",
	input: Schema.Struct({
		query: Schema.String,
		k: Schema.optional(
			Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: MOST })),
		),
	}),
	run: ({ query, k }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			const scope = scopeOf(mayRead, caller, yield* readIn(caller.flow));
			if (scope.documents === "none") {
				return { query, sources: [] } satisfies Retrieved;
			}
			const embedded = yield* embed([query], "the query's embedding").pipe(
				Effect.catchTag("ModelCallFailed", () =>
					refuse(
						"the query could not be embedded",
						"search again later",
						"unavailable",
					),
				),
			);
			if (embedded.cost !== undefined) yield* spend(embedded.cost);
			const unheld = unheldOf(embedded.vectors, 1, yield* dims());
			if (unheld !== undefined) {
				return yield* refuseAndTell(
					`{{Module}}: a search's query could not be embedded: ${unheldWords(unheld, "{{chunk}}")}`,
					"the query could not be embedded",
					"search again later",
					"unavailable",
				);
			}
			const vector = embedded.vectors[0] ?? [];
			const sources = yield* nearest({
				text: query,
				vector,
				model: embedded.model,
				k: k ?? SEARCH_K,
				scope,
			});
			return { query, sources } satisfies Retrieved;
		}),
});
