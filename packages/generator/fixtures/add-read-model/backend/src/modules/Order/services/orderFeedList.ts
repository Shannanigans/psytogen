import { Caller, refuse, service } from "@psytogen/flow";
import { Effect } from "effect";
import { PageInput, pageOf } from "../../Journal/page.ts";
import { listOrderFeed } from "../readModels/orderFeed.ts";
import { LIST_ALL_REFUSED, mayListAll } from "../rule.ts";

export const orderFeedList = service({
	name: "orderFeedList",
	description:
		"Lists the rows of the read model orderFeed by key, a page at a time (before: the next a full page answers): each Order's state and the seq of the last fact folded into it.",
	input: PageInput,
	run: (page) =>
		Effect.gen(function* () {
			if (!mayListAll(yield* Caller)) {
				return yield* refuse(LIST_ALL_REFUSED.reason, LIST_ALL_REFUSED.next);
			}
			return yield* listOrderFeed(pageOf(page));
		}),
});
