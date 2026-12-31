import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { load, startersOf } from "../repository.ts";
import { mayRead } from "../rule.ts";

export const get = service({
	name: "get",
	description:
		"Reads one Order by its id: its state and the seq of its last fact.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayRead(caller, { starters: yield* startersOf(id) })) {
				return yield* refuse(
					`${id}: the module's rule does not admit this caller`,
					"ask for an Order you may read",
				);
			}
			const order = yield* load(id);
			return { state: order.state, seq: order.seq };
		}),
});
