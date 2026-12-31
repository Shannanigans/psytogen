import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { decide } from "../decide.ts";
import { append, load } from "../repository.ts";
import { sampleCreate } from "../samples.ts";

export const create = service({
	name: "create",
	description: "Creates one Order by its id, once.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const order = yield* load(id);
			if (order.state.id !== null) return 0;
			const facts = decide(order.state, sampleCreate(id));
			yield* append(id, facts, order.seq);
			return facts.length;
		}),
});
