import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { linkTo } from "../gateways/links.ts";
import { mail } from "../gateways/mail.ts";
import type { Came } from "../issue.ts";
import { issued } from "../messages.ts";
import { REPEAT_DROPPED_MS } from "../periods.ts";
import { readSending } from "../tables/sending.ts";
import { now, readConfirmed } from "../tables/subscriber.ts";
import { isFirstTry } from "../turns.ts";

/** Nothing it answers or fails with names the address: a step's answer and error are kept for good. */
export const mailIssue = service({
	name: "mailIssue",
	description:
		"Mails an issue to one entry's address, where it is on the list at that moment, and answers what came of it and whether an earlier try was cut short.",
	input: Schema.Struct({
		id: Schema.String,
		entry: Schema.String,
		since: Schema.Number,
	}),
	run: ({ id, entry, since }) =>
		Effect.gen(function* () {
			const again = !isFirstTry(id, entry);
			const answer = (came: Came) => ({ came, again });
			const to = yield* readConfirmed(entry);
			const sending = yield* readSending(id);
			if (to === undefined || sending === undefined || sending.text === null) {
				return answer("gone");
			}
			if ((yield* now()) >= since + REPEAT_DROPPED_MS) {
				return answer("expired");
			}
			const came = yield* mail({
				to,
				key: `${id}.${entry}`,
				...issued({
					subject: sending.subject,
					text: sending.text,
					leave: yield* linkTo("leave", entry),
				}),
			});
			return answer(came);
		}),
});
