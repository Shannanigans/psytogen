import { Caller, partyOf, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { begin } from "../../Journal/registry.ts";
import { signal } from "../../Journal/services/signal.ts";
import { digestOf, Name, Subject, Text } from "../issue.ts";
import { isHeld } from "../repository.ts";
import { ISSUE_REFUSED, mayIssue } from "../rule.ts";
import { takeTurns } from "../tables/confirmation.ts";
import {
	insertSending,
	readSending,
	resumeSending,
	rewriteSending,
} from "../tables/sending.ts";
import { now } from "../tables/subscriber.ts";

const FLOW = "MailingList.issue";

const OTHER_WORDS = {
	reason:
		"an issue of this name has gone out, or may have, or is done, with another subject or text",
	next: "give the subject and text it was sent with; another name is another issue, which everybody is mailed",
	kind: "conflict",
} as const;

const ANOTHER_UNDER_WAY = {
	reason: "an issue is being sent and is not done yet",
	next: "run its own command again until it is, then this one",
	kind: "conflict",
} as const;

export const issueStart = service({
	name: "issueStart",
	description:
		"Begins the sending of an issue to every confirmed address, or has one that stopped go on, with another subject or text where no mail of it can have gone out, and answers whether it began it.",
	input: Schema.Struct({ id: Name, subject: Subject, text: Text }),
	run: ({ id, subject, text }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayIssue(caller)) {
				return yield* refuse(ISSUE_REFUSED.reason, ISSUE_REFUSED.next);
			}
			const digest = digestOf(subject, text);
			const held = yield* readSending(id);
			if (held !== undefined && held.digest !== digest) {
				yield* rewriteSending(
					{ id, subject, digest, text },
					{ none: OTHER_WORDS },
				);
			}
			if (held === undefined) {
				yield* takeTurns();
				yield* insertSending(
					{ id, subject, digest, text, began: yield* now() },
					{ none: ANOTHER_UNDER_WAY },
				);
				yield* begin(
					FLOW,
					{
						id,
						after: "",
						left: [],
						rests: 0,
						counts: { sent: 0, refused: 0, unknown: 0 },
					},
					partyOf(caller),
				);
				return { begun: true };
			}
			const failing = yield* isHeld(FLOW, id);
			if (failing) {
				yield* signal.run({ flow: FLOW, id, name: "retry", payload: null });
			} else if (held.stage === "stopped") {
				yield* signal.run({ flow: FLOW, id, name: "again", payload: null });
				yield* resumeSending(id);
			}
			return { begun: false };
		}),
});
