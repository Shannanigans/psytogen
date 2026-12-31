import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { waiting as waitingOf } from "../../Journal/inbox.ts";
import { INBOX_REFUSED, mayReadInbox } from "../rule.ts";

export const waiting = service({
	name: "waiting",
	description:
		"Answers what waits for the caller's answer: each open request whose rule names them or the role their session holds, notified or not, newest first, a page at a time after the request `before`, each with the call and its input, for whom, the agent's reason in its own words, the flow that asked, since when and whether it notified them; the cursor of the next page, none on the last; and how many wait. Read under the session's own id and role alone; refused to a caller acting through an agent's tool.",
	input: Schema.Struct({ before: Schema.optional(Schema.String) }),
	run: ({ before }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayReadInbox(caller)) {
				return yield* refuse(INBOX_REFUSED.reason, INBOX_REFUSED.next);
			}
			if (caller.agent !== undefined) {
				return yield* refuse(
					"what waits for a person's answer is read by that person, never by an agent's tool",
					"ask the person to look at what waits for them",
				);
			}
			const { user } = caller;
			if (user === undefined) {
				return yield* refuse(INBOX_REFUSED.reason, INBOX_REFUSED.next);
			}
			return yield* waitingOf({ id: user.id, role: user.role }, before);
		}),
});
