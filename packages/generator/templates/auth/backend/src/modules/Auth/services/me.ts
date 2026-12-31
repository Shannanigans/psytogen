import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { emailOf } from "../repository.ts";
import { ASK_ME_REFUSED, mayAskMe } from "../rule.ts";

export const me = service({
	name: "me",
	description: "Answers the signed-in caller's email.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (caller.user === undefined || !mayAskMe(caller)) {
				return yield* refuse(ASK_ME_REFUSED.reason, ASK_ME_REFUSED.next);
			}
			return yield* emailOf(caller.user.id);
		}),
});
