import { Caller, MOST_SEQ, refuse, service } from "@psytogen/flow";
import { Tracked } from "@psytogen/runtime";
import { Effect, Schema, Stream } from "effect";
import { ownerOf, watch } from "../repository.ts";
import { mayRead, REFUSED } from "../rule.ts";

export const follow = service({
	name: "follow",
	description:
		"Follows one {{Module}} by its id: the seq and kind of each of its facts after `after`, or after `lastEventId` where that is later, then each as it lands.",
	input: Schema.Struct({
		id: Schema.String,
		after: Schema.Int.check(
			Schema.isBetween({ minimum: 0, maximum: MOST_SEQ }),
		),
		lastEventId: Schema.optional(Schema.String),
	}),
	run: ({ id, after, lastEventId }) =>
		Effect.gen(function* () {
			if (!mayRead(yield* Caller, { owner: yield* ownerOf(id) })) {
				return yield* refuse(REFUSED.reason(id), REFUSED.next);
			}
			const last = /^\d{1,10}$/.exec(lastEventId ?? "")?.[0] ?? 0;
			const from = Math.max(after, Number(last));
			return Stream.map(
				yield* watch(id, Math.min(from, MOST_SEQ)),
				(fact) => new Tracked(String(fact.seq), fact),
			);
		}),
});
