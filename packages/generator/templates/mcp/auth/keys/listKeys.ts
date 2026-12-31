import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { PageInput, pageOf } from "../../Journal/page.ts";
import { keysOf } from "../repository.ts";
import { HOLD_KEYS_REFUSED, mayHoldKeys } from "../rule.ts";

export const listKeys = service({
	name: "listKeys",
	description:
		"Lists a user's keys, newest first, a page at a time (before: the next a full page answers): each one's id, name, createdAt and expiresAt, never a hash.",
	input: Schema.Struct({
		user: Schema.String,
		...PageInput.fields,
	}),
	run: ({ user, ...page }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (caller.user === undefined || !mayHoldKeys(caller, { owner: user })) {
				return yield* refuse(HOLD_KEYS_REFUSED.reason, HOLD_KEYS_REFUSED.next);
			}
			const listed = yield* keysOf(user, pageOf(page));
			if (listed === undefined) {
				return yield* refuse(
					"before names no key of this user, so the page after it is not known",
					"read the newest page again",
					"not found",
				);
			}
			return listed;
		}),
});
