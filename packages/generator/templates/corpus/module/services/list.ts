import { Caller, service } from "@psytogen/flow";
import { Effect } from "effect";
import { PageInput, pageOf } from "../../Journal/page.ts";
import { list{{Module}}Index } from "../readModels/{{readModel}}.ts";
import { readIn } from "../retrieval.ts";
import { mayRead } from "../rule.ts";
import { scopeOf } from "../scope.ts";

export const list = service({
	name: "list",
	description:
		"Lists the corpus's documents its read rule admits the caller to, by id, a page at a time (before: the next a full page answers): each with its title, its stage and the seq of its last fact; a withdrawn document is in none.",
	input: PageInput,
	run: (page) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			const scope = scopeOf(mayRead, caller, yield* readIn(caller.flow));
			return yield* list{{Module}}Index(scope, pageOf(page));
		}),
});
