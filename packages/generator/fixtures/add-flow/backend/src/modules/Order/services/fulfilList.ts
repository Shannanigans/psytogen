import { Caller, refuse, service } from "@psytogen/flow";
import { Effect } from "effect";
import { PageInput, pageOf } from "../../Journal/page.ts";
import { startsBy } from "../../Journal/registry.ts";
import { LIST_REFUSED, mayFollow, mayList } from "../rule.ts";

const FLOW = "Order.fulfil";

export const fulfilList = service({
	name: "fulfilList",
	description:
		"Lists the fulfil flows the caller started that its follow sends them, newest first, a page at a time (before: the next a full page answers): each by its Order's id, with its state, when its current segment started and its last words, once the module's rule admits the caller.",
	input: PageInput,
	run: (page) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (caller.user === undefined || !mayList(caller)) {
				return yield* refuse(LIST_REFUSED.reason, LIST_REFUSED.next);
			}
			return yield* startsBy(FLOW, caller, pageOf(page), mayFollow);
		}),
});
