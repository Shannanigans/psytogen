import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";

export const list = service({
	name: "list",
	description: "Answers the id it is given.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			return { id };
		}),
});
