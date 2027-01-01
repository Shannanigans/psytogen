import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { linkTo } from "../gateways/links.ts";
import { mail } from "../gateways/mail.ts";
import { confirmation } from "../messages.ts";
import { LINK_LASTS_MS } from "../periods.ts";
import { load } from "../repository.ts";
import { touchConfirmation } from "../tables/confirmation.ts";
import { now, readSubscriber } from "../tables/subscriber.ts";

/** Nothing it answers or fails with names the address: a step's answer and error are kept for good. */
export const mailLink = service({
	name: "mailLink",
	description:
		"Mails an entry's address the link that confirms it and the link that takes it off, and answers what came of it.",
	input: Schema.Struct({ press: Schema.String, id: Schema.String }),
	run: ({ press, id }) =>
		Effect.gen(function* () {
			const held = yield* readSubscriber(id);
			const { state } = yield* load(id);
			if (held === undefined || state.stage !== "asked") return "gone";
			yield* touchConfirmation(press, yield* now());
			const came = yield* mail({
				to: held.email,
				key: press,
				...confirmation({
					confirm: yield* linkTo("confirm", id),
					leave: yield* linkTo("leave", id),
					until: held.asked.getTime() + LINK_LASTS_MS,
				}),
			});
			return came === "held" ? "unreachable" : came;
		}),
});
