import { Caller, partyOf, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { inbox as inboxOf } from "../../Journal/inbox.ts";
import { INBOX_REFUSED, mayReadInbox } from "../rule.ts";

export const inbox = service({
	name: "inbox",
	description:
		"Answers the caller's own inbox, where a message to them lands, an agent's reply and a request's notification among them: its newest messages, newest last, each by its number with who sent it and what it says, a request's notification with what came of it where it notified them and its rule names them or their role; the number they have read up to; and how many they have not read.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayReadInbox(caller)) {
				return yield* refuse(INBOX_REFUSED.reason, INBOX_REFUSED.next);
			}
			return yield* inboxOf(partyOf(caller), caller.user?.role);
		}),
});
