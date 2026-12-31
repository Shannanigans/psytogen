import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { keyOwnerOf, removeKey } from "../repository.ts";
import { HOLD_KEYS_REFUSED, mayHoldKeys } from "../rule.ts";

export const revokeKey = service({
	name: "revokeKey",
	description: "Revokes a key by its id: its owner is read first.",
	input: Schema.Struct({
		id: Schema.String,
	}),
	run: ({ id }) =>
		Effect.gen(function* () {
			const owner = yield* keyOwnerOf(id);
			const caller = yield* Caller;
			if (
				owner === undefined ||
				caller.user === undefined ||
				!mayHoldKeys(caller, { owner })
			) {
				return yield* refuse(HOLD_KEYS_REFUSED.reason, HOLD_KEYS_REFUSED.next);
			}
			yield* removeKey(id);
			return { id };
		}),
});
