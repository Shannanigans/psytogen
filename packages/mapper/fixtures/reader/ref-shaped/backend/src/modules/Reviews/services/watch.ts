import { service } from "@psytogen/flow";
import { Effect, Schema, Stream } from "effect";

export const watch = service({
	name: "watch",
	description: "Watches the reviews.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			return Stream.make("watch");
		}),
});
