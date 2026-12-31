import { Caller, refuse, service } from "@psytogen/flow";
import { Effect } from "effect";
import { PageInput, pageOf } from "../../Journal/page.ts";
import { mayReadRequests, REQUESTS_REFUSED } from "../rule.ts";
import { openRequests } from "../tables/erasureRequest.ts";

export const requestsList = service({
	name: "requestsList",
	description:
		"Lists the requests to be erased still open, a page at a time (before: the next a full page answers): whose, the state, when it was asked and runs, and what an unfinished erasure left, each with why.",
	input: PageInput,
	run: (page) =>
		Effect.gen(function* () {
			if (!mayReadRequests(yield* Caller)) {
				return yield* refuse(REQUESTS_REFUSED.reason, REQUESTS_REFUSED.next);
			}
			return yield* openRequests(pageOf(page));
		}),
});
