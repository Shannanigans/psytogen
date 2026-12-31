import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";

/** The placeholder the module's logic replaces. */
export const get = service({
	name: "get",
	description: "Answers the id it is given.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			return { id };
		}),
});
