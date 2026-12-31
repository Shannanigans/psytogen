import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { deps } from "../deps.ts";
import { isOpen, mayCancel } from "../request.ts";
import { ASK_REFUSED, mayAsk } from "../rule.ts";
import { fileNow, requestOf } from "../tables/erasureRequest.ts";

// psytogen:imports

export const ask = service({
	name: "ask",
	description:
		"Records that the caller asks to be erased, their account and all that is theirs, which is done once a waiting period is over; answers when it runs. Until then they may cancel it. Asked already, it changes nothing.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (caller.user === undefined || !mayAsk(caller)) {
				return yield* refuse(ASK_REFUSED.reason, ASK_REFUSED.next);
			}
			const held = yield* requestOf(caller.user.id);
			const waits = held !== undefined && mayCancel(held.state);
			if (held !== undefined && isOpen(held.state) && !waits) {
				return { state: held.state, runsAt: held.runs_at };
			}
			const request = waits
				? held
				: yield* fileNow(caller.user.id, held, deps.waiting);
			// psytogen:asked
			return { state: request.state, runsAt: request.runs_at };
		}),
});
