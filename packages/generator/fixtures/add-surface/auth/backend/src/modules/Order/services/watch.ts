import { service } from "@psytogen/flow";
import { Effect, Schema, Stream } from "effect";

/** The placeholder the module's logic replaces. */
export const watch = service({
	name: "watch",
	description: "Sends the id it is given once.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			return Stream.make({ id });
		}),
});
