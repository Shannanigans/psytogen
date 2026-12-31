import { Caller, flowOn, partyOf, refuse, service } from "@psytogen/flow";
import { countUnwritten } from "@psytogen/runtime";
import { Effect, Schema } from "effect";
import * as limits from "../../Journal/limits.ts";
import { begin } from "../../Journal/registry.ts";
import { Email } from "../address.ts";
import { CREATE_REFUSED, mayCreate } from "../rule.ts";
import { insertAddress } from "../tables/address.ts";

const FLOW = "Waitlist.join";

/** Every press is answered alike: no answer may say whether an address is held. */
export const joinStart = service({
	name: "joinStart",
	description:
		"Puts an address on the waitlist, unless it is there, and begins the flow that records its entry, answering every press alike.",
	input: Schema.Struct({
		id: Schema.String.check(Schema.isPattern(/^[0-9a-f]{32}$/)),
		email: Email,
	}),
	run: ({ id, email }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayCreate(caller)) {
				return yield* refuse(CREATE_REFUSED.reason(id), CREATE_REFUSED.next);
			}
			const begun = yield* begin(FLOW, { id }, partyOf(caller));
			if (begun) yield* insertAddress(id, email);
			else countUnwritten(caller, limits);
			return { id: flowOn(FLOW, id), started: true };
		}),
});
