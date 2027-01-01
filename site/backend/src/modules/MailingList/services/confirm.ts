import { refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { endOf } from "../../Journal/registry.ts";
import { signal } from "../../Journal/services/signal.ts";
import { decide } from "../decide.ts";
import { entryOf } from "../gateways/links.ts";
import { LINK_LASTS_MS } from "../periods.ts";
import { append, load } from "../repository.ts";
import { LINK_SPENT } from "../rule.ts";
import {
	confirmSubscriber,
	now,
	readSubscriber,
} from "../tables/subscriber.ts";

const FLOW = "MailingList.join";

const spent = () =>
	Effect.gen(function* () {
		return yield* refuse(LINK_SPENT.reason, LINK_SPENT.next, "invalid");
	});

export const confirm = service({
	name: "confirm",
	description:
		"Puts the address of the entry a mailed link was made for on the list, once.",
	input: Schema.Struct({ token: Schema.String }),
	run: ({ token }) =>
		Effect.gen(function* () {
			const id = yield* entryOf("confirm", token);
			if (id === undefined) return yield* spent();
			const held = yield* readSubscriber(id);
			const at = yield* now();
			if (held === undefined || at >= held.asked.getTime() + LINK_LASTS_MS) {
				return yield* spent();
			}
			const record = yield* load(id);
			const facts = decide(record.state, { type: "confirm", id });
			if (facts.length === 0) return yield* spent();
			yield* append(id, facts, record.seq);
			yield* confirmSubscriber(id, { none: LINK_SPENT });
			const ended = yield* endOf(FLOW, id);
			if (ended === undefined) {
				yield* signal.run({ flow: FLOW, id, name: "confirmed", payload: null });
			}
			return { confirmed: true };
		}),
});
