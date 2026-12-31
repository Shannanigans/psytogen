import { Caller, partyOf, refuse, service } from "@psytogen/flow";
import { weightProblem } from "@psytogen/runtime";
import { Effect, Schema } from "effect";
import { answer as answered } from "../../Journal/inbox.ts";
import { MAX_SIGNAL_BYTES } from "../../Journal/limits.ts";
import { INBOX_REFUSED, mayReadInbox } from "../rule.ts";

export const answer = service({
	name: "answer",
	description:
		"Answers a request an agent made for a call that needs a person, by anyone its rule names, by id or by the role their session holds: granted, the call runs once under them and the conversation that asked is told its answer; declined, with an optional reason, the conversation is told that. Refused in the same words whether a request is not there or its rule names neither them nor their role, to one its agent type no longer names, to a reason weighing more than MAX_SIGNAL_BYTES, and once the request is answered, withdrawn or run.",
	input: Schema.Struct({
		request: Schema.String,
		granted: Schema.Boolean,
		reason: Schema.optional(Schema.String),
	}),
	run: ({ request, granted, reason }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayReadInbox(caller)) {
				return yield* refuse(INBOX_REFUSED.reason, INBOX_REFUSED.next);
			}
			if (caller.agent !== undefined) {
				return yield* refuse(
					"a request is answered by a person, never by an agent's tool",
					"ask the person to answer it from their inbox",
				);
			}
			const person = partyOf(caller);
			const role = caller.user?.role;
			if (granted) {
				return yield* answered(request, { granted: true }, person, role);
			}
			const heavy = weightProblem(reason ?? "", MAX_SIGNAL_BYTES);
			if (heavy !== undefined) {
				return yield* refuse(heavy.reason, heavy.next, "invalid");
			}
			yield* answered(
				request,
				{ granted: false, reason: reason ?? "" },
				person,
				role,
			);
		}),
});
