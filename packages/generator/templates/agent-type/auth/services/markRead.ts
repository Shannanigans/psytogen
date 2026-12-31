import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { markRead as mark } from "../../Journal/inbox.ts";
import { INBOX_REFUSED, mayReadInbox } from "../rule.ts";

export const markRead = service({
	name: "markRead",
	description:
		"Marks the caller's own inbox read up to message `upTo`, refusing a number past its newest message; a number at or below the mark changes nothing.",
	input: Schema.Struct({
		upTo: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
	}),
	run: ({ upTo }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayReadInbox(caller)) {
				return yield* refuse(INBOX_REFUSED.reason, INBOX_REFUSED.next);
			}
			if (!(yield* mark(upTo))) {
				return yield* refuse(
					`your inbox holds no message ${upTo}`,
					"read up to a message it holds",
					"invalid",
				);
			}
		}),
});
