import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";

export const list = service({
	name: "list",
	description: "Lists the orders.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			return "list";
		}),
});
