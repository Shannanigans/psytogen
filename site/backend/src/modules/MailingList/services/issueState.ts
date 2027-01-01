import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { isHeld } from "../repository.ts";
import { ISSUE_REFUSED, mayIssue } from "../rule.ts";
import { readSending } from "../tables/sending.ts";

export const issueState = service({
	name: "issueState",
	description: "Answers how far an issue's sending has come, by counts alone.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayIssue(caller)) {
				return yield* refuse(ISSUE_REFUSED.reason, ISSUE_REFUSED.next);
			}
			const sending = yield* readSending(id);
			if (sending === undefined) {
				return yield* refuse(
					"no issue of this name was begun",
					"send it first",
					"not found",
				);
			}
			const { stage, trouble, sent, refused, unknown, unsent } = sending;
			const held = yield* isHeld("MailingList.issue", id);
			return { stage, trouble, held, sent, refused, unknown, unsent };
		}),
});
