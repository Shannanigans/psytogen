import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";

export const create = service({
	name: "create",
	description: "Creates an order.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			return "create";
		}),
});
