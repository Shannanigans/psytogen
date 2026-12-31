import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";

export const signOut = service({
	name: "signOut",
	description: "Ends the session.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			return "signOut";
		}),
});
