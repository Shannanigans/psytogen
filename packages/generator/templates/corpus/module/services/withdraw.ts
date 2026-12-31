import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { decide } from "../decide.ts";
import { append, load, ownerOf } from "../repository.ts";
import { CHANGE_REFUSED, mayChange } from "../rule.ts";

export const withdraw = service({
	name: "withdraw",
	description:
		"Withdraws one document: from its commit no read, list or search answers it, and its id is never taken again.",
	input: Schema.Struct({ id: Schema.String.check(Schema.isMinLength(1)) }),
	run: ({ id }) =>
		Effect.gen(function* () {
			if (!mayChange(yield* Caller, { owner: yield* ownerOf(id) })) {
				return yield* refuse(CHANGE_REFUSED.reason(id), CHANGE_REFUSED.next);
			}
			const document = yield* load(id);
			const facts = yield* Effect.try({
				try: () => decide(document.state, { type: "withdraw" }),
				catch: (error) => ({
					reason: error instanceof Error ? error.message : String(error),
					next: "withdraw a document that is held",
					kind: "conflict" as const,
				}),
			});
			yield* append(id, facts, document.seq);
			return { id };
		}),
});
