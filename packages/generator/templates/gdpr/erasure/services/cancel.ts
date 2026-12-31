import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { mayCancel } from "../request.ts";
import { ASK_REFUSED, mayAsk } from "../rule.ts";
import { moveRequest, requestOf } from "../tables/erasureRequest.ts";

// psytogen:imports

export const cancel = service({
	name: "cancel",
	description:
		"Cancels the caller's own request to be erased, while it waits; one that has begun to run is not cancelled.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (caller.user === undefined || !mayAsk(caller)) {
				return yield* refuse(ASK_REFUSED.reason, ASK_REFUSED.next);
			}
			const held = yield* requestOf(caller.user.id);
			if (held === undefined || !mayCancel(held.state)) {
				return yield* refuse(
					"no request of yours to be erased is waiting",
					"read your request to see where it stands",
					"conflict",
				);
			}
			// psytogen:cancelling
			const { state } = yield* moveRequest(held, "cancel");
			return { state };
		}),
});
