import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { readIn } from "../retrieval.ts";
import { mayRead, QUERY_REFUSED, SCOPE_REFUSED } from "../rule.ts";
import { covers, scopeOf } from "../scope.ts";

export const query = service({
	name: "query",
	description:
		"Answers the documents the corpus's read rule admits its caller to; refuses a caller it admits to none, and in a flow one it no longer admits to every document the flow's start recorded.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			const { within } = yield* readIn(caller.flow);
			const scope = scopeOf(mayRead, caller, { agent: false });
			if (scope.documents === "none") {
				return yield* refuse(QUERY_REFUSED.reason, QUERY_REFUSED.next);
			}
			if (within !== undefined && !covers(scope, within)) {
				return yield* refuse(SCOPE_REFUSED.reason, SCOPE_REFUSED.next);
			}
			return scope;
		}),
});
