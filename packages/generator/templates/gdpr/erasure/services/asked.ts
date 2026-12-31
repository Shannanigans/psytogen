import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { isOpen, mayCancel } from "../request.ts";
import { ASK_REFUSED, mayAsk } from "../rule.ts";
import { requestOf } from "../tables/erasureRequest.ts";

export const asked = service({
	name: "asked",
	description:
		"Reads the caller's own request to be erased: its state, when they asked and when it runs, whether it still leads to an erasure (open) and whether they may cancel it; null where they made none.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (caller.user === undefined || !mayAsk(caller)) {
				return yield* refuse(ASK_REFUSED.reason, ASK_REFUSED.next);
			}
			const held = yield* requestOf(caller.user.id);
			if (held === undefined) return null;
			return {
				state: held.state,
				askedAt: held.asked_at,
				runsAt: held.runs_at,
				open: isOpen(held.state),
				mayCancel: mayCancel(held.state),
			};
		}),
});
