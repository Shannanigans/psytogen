import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";

export const add = service({
	name: "add",
	description: "Adds a review.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			return "add";
		}),
});
