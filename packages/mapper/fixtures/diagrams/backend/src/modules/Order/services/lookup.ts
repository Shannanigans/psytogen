import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { load, startersOf } from "../repository.ts";
import { mayRead } from "../rule.ts";

export const REFUSED = {
	reason: (id: string) =>
		`the person you are talking with may not read Order ${id} now`,
	next: "tell them they may not read it now; look it up again only when they ask again",
};

export const lookup = service({
	name: "lookup",
	description:
		"Looks up one Order by its id: its state and the seq of its last fact.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayRead(caller, { starters: yield* startersOf(id) })) {
				return yield* refuse(REFUSED.reason(id), REFUSED.next);
			}
			const order = yield* load(id);
			if (order.seq === 0) {
				return yield* refuse(`no entity ${id}`, "ask the person for its id");
			}
			return { id, state: order.state, seq: order.seq };
		}),
});
