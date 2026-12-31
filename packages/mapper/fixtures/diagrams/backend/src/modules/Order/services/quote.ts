import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { rateOf } from "../../../providers/rates/rates.ts";
import { get } from "./get.ts";

export const quote = service({
	name: "quote",
	description: "Reads one Order and today's rate of a currency.",
	input: Schema.Struct({ id: Schema.String, currency: Schema.String }),
	run: ({ id, currency }) =>
		Effect.gen(function* () {
			const order = yield* get.run({ id });
			const rate = yield* rateOf(currency);
			return { ...order, rate };
		}),
});
