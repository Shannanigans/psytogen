import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";

export const search = service({
	name: "search",
	description: "Searches the products.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			return "search";
		}),
});
