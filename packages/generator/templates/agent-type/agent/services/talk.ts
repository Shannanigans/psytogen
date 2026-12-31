import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { load } from "../repository.ts";
import { mayTalk, TALK_REFUSED } from "../rule.ts";
import { callersOf } from "../state.ts";

export const talk = service({
	name: "talk",
	description:
		"Answers the tools agent `id` offers a conversation with its caller, refusing a caller its callers do not hold, and every caller of a retired or unknown agent, in the same words.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			const { state } = yield* load(id);
			if (!mayTalk(caller, { callers: callersOf(state) })) {
				return yield* refuse(TALK_REFUSED.reason(id), TALK_REFUSED.next);
			}
			return state.tools;
		}),
});
