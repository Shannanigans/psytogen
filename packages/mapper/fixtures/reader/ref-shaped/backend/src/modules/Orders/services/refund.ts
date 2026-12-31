import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";

export const refund = service({
	name: "refund",
	description: "Refunds an order.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			return "refund";
		}),
});
