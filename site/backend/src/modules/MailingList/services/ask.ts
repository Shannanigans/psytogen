import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { decide } from "../decide.ts";
import { CONFIRMATIONS_A_DAY, MAILED_AGAIN_AFTER_MS } from "../periods.ts";
import { append, load } from "../repository.ts";
import {
	countConfirmations,
	readConfirmation,
} from "../tables/confirmation.ts";
import { now } from "../tables/subscriber.ts";

export const ask = service({
	name: "ask",
	description:
		"Records that an entry was asked for, inside the flow of the press that asked, and answers the entry its mail is for, or none where no mail is due.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const due = yield* readConfirmation(id);
			if (due === undefined) {
				const since = (yield* now()) - MAILED_AGAIN_AFTER_MS;
				if ((yield* countConfirmations(since)) >= CONFIRMATIONS_A_DAY) {
					console.error(
						`mailing list: ${CONFIRMATIONS_A_DAY} confirmation mails in a day, the most sent; a press was answered and not mailed`,
					);
				}
				return null;
			}
			if (due.entry !== id) return due.entry;
			// docs:step
			const record = yield* load(id);
			const facts = decide(record.state, { type: "ask", id });
			if (facts.length > 0) yield* append(id, facts, record.seq);
			return id;
			// docs:end
		}),
});
