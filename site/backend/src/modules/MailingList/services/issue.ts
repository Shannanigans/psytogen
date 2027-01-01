import { randomBytes } from "node:crypto";
import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { Email } from "../address.ts";
import { linkTo } from "../gateways/links.ts";
import { mail } from "../gateways/mail.ts";
import { Name, Subject, Text } from "../issue.ts";
import { issued } from "../messages.ts";
import { ISSUE_REFUSED, mayIssue } from "../rule.ts";
import { readLastSending } from "../tables/sending.ts";
import { countConfirmed } from "../tables/subscriber.ts";
import { issueStart } from "./issueStart.ts";
import { issueState } from "./issueState.ts";

/** No entry's id, so the link of a mail nobody on the list gets takes nobody off. */
const NOBODY = "nobody";

export const issue = service({
	name: "issue",
	description:
		"Shows an issue as it would be mailed and to how many, mails it to one address as a preview, sends it to the list, or answers how far its sending has come.",
	input: Schema.Struct({
		id: Name,
		subject: Subject,
		text: Text,
		act: Schema.Literals(["show", "preview", "send", "state"]),
		to: Schema.optionalKey(Email),
	}),
	run: ({ id, subject, text, act, to }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayIssue(caller)) {
				return yield* refuse(ISSUE_REFUSED.reason, ISSUE_REFUSED.next);
			}
			if (act === "send") {
				yield* issueStart.run({ id, subject, text });
				return { act };
			}
			if (act === "state") {
				const state = yield* issueState.run({ id });
				return { act, state };
			}
			const leave = yield* linkTo("leave", NOBODY);
			if (act === "preview") {
				if (to === undefined) {
					return yield* refuse(
						"a preview goes to one address",
						"name it",
						"invalid",
					);
				}
				const came = yield* mail({
					to,
					key: `preview.${randomBytes(16).toString("hex")}`,
					...issued({ subject: `[Preview] ${subject}`, text, leave }),
				});
				return { act, came };
			}
			const addresses = yield* countConfirmed();
			const last = yield* readLastSending();
			return {
				act,
				addresses,
				last:
					last === undefined
						? null
						: { ...last, began: last.began.toISOString() },
				mail: issued({ subject, text, leave }),
			};
		}),
});
