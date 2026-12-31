import { Caller, refuse, service } from "@psytogen/flow";
import { countUnwritten } from "@psytogen/runtime";
import { Effect, Schema } from "effect";
import * as limits from "../../Journal/limits.ts";
import { Email } from "../address.ts";
import { LEAVE_REFUSED, mayLeave } from "../rule.ts";
import { deleteAddress } from "../tables/address.ts";

/** Every press is answered alike: no answer may say whether an address was held. */
export const leave = service({
	name: "leave",
	description:
		"Takes an address off the waitlist for whoever types it, answering alike whether or not it was there.",
	input: Schema.Struct({ email: Email }),
	run: ({ email }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayLeave(caller)) {
				return yield* refuse(LEAVE_REFUSED.reason, LEAVE_REFUSED.next);
			}
			countUnwritten(caller, limits);
			yield* deleteAddress(email);
			return { left: true };
		}),
});
