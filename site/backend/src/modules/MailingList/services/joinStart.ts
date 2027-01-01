import { randomBytes } from "node:crypto";
import { Caller, partyOf, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { begin } from "../../Journal/registry.ts";
import { Email, mailboxOf } from "../address.ts";
import { markOf } from "../gateways/links.ts";
import { JOIN_REFUSED, mayJoin } from "../rule.ts";
import { insertConfirmation, takeTurns } from "../tables/confirmation.ts";
import { insertSubscriber, now } from "../tables/subscriber.ts";

const FLOW = "MailingList.join";

/** Every press writes and answers alike: nothing here may say whether an address is held. */
export const joinStart = service({
	name: "joinStart",
	description:
		"Holds an address until the link mailed to it is used, and begins the flow that mails it at most once a day, answering every press alike.",
	input: Schema.Struct({ email: Email }),
	run: ({ email }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayJoin(caller)) {
				return yield* refuse(JOIN_REFUSED.reason, JOIN_REFUSED.next);
			}
			const id = randomBytes(16).toString("hex");
			yield* begin(FLOW, { id }, partyOf(caller));
			const at = yield* now();
			const mailbox = mailboxOf(email);
			const mark = yield* markOf(mailbox);
			yield* takeTurns();
			yield* insertConfirmation({ id, mailbox, mark, at });
			yield* insertSubscriber(id, email, at);
			return { asked: true };
		}),
});
