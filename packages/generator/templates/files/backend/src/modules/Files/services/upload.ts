import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { put } from "../gateways/put.ts";
import { KEEP_REFUSED, mayKeep } from "../rule.ts";

export const upload = service({
	name: "upload",
	description:
		"Keeps a file, sent as its bytes, among the caller's own and answers how a message names it: a person signed in, or an agent for the person it acts for, never an id the input names; its kind read from its first bytes and refused, as a file over MAX_FILE_BYTES is, before the store is reached.",
	input: Schema.Struct({ bytes: Schema.Uint8Array }),
	run: ({ bytes }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayKeep(caller) || caller.user === undefined) {
				return yield* refuse(KEEP_REFUSED.reason, KEEP_REFUSED.next);
			}
			return yield* put(caller.user.id, bytes);
		}),
});
