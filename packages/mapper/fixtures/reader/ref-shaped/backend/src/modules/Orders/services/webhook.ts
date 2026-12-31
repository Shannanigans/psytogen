import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";

export const webhook = service({
	name: "webhook",
	description: "Takes the orders' webhook.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			return "webhook";
		}),
});
