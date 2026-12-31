import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { decide } from "../decide.ts";
import { append, load, startersOf } from "../repository.ts";
import { mayRead } from "../rule.ts";

export const note = service({
	name: "note",
	description: "Records a note on one Order by its id.",
	input: Schema.Struct({ id: Schema.String, text: Schema.String }),
	run: ({ id, text }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayRead(caller, { starters: yield* startersOf(id) })) {
				return yield* refuse(
					`${id}: the module's rule does not admit this caller`,
					"note an Order you may read",
				);
			}
			const order = yield* load(id);
			if (order.state.id === null) {
				return yield* refuse(
					`${id}: no such Order`,
					"note an Order that exists",
				);
			}
			yield* append(
				id,
				decide(order.state, { type: "note", id, text }),
				order.seq,
			);
			return { id };
		}),
});
