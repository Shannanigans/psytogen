import { Caller, refuse, service } from "@psytogen/flow";
import { Effect } from "effect";
import { PageInput, pageOf } from "../../Journal/page.ts";
import { isDue } from "../request.ts";
import { mayRunWalk, WALK_REFUSED } from "../rule.ts";
import { isWalk } from "../standing.ts";
import { openRequests } from "../tables/erasureRequest.ts";

export const due = service({
	name: "due",
	description:
		"Reads a page of the open requests to be erased, for the walk: the ids of those due, and where the next page begins. It names nobody, since the walk's journal outlives them.",
	input: PageInput,
	run: (page) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!isWalk(caller) && !mayRunWalk(caller)) {
				return yield* refuse(WALK_REFUSED.reason, WALK_REFUSED.next);
			}
			const { items, next } = yield* openRequests(pageOf(page));
			const now = new Date();
			return {
				ids: items.filter((each) => isDue(each, now)).map(({ id }) => id),
				...(next === undefined ? {} : { next }),
			};
		}),
});
