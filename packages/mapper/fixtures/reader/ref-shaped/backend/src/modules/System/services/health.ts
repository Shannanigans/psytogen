import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";

export const health = service({
	name: "health",
	description: "Answers the server's health.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			return "health";
		}),
});
