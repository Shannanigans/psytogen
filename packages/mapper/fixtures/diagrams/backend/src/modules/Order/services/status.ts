import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { totalsOf } from "../repository.ts";
import { get } from "./get.ts";

export const status = service({
	name: "status",
	description:
		"Reads one Order by its id: its state, the seq of its last fact, and the seq its totals hold.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const order = yield* get.run({ id });
			const totals = yield* totalsOf(id);
			return { ...order, totals: totals ?? null };
		}),
});
