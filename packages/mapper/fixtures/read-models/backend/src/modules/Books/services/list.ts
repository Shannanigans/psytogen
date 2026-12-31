import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { shelves } from "../repository.ts";

export const list = service({
	name: "list",
	description: "Lists the shelves.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			return yield* shelves();
		}),
});
