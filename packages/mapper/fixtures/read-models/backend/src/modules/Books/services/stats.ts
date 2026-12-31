import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { summaries } from "../repository.ts";

export const stats = service({
	name: "stats",
	description: "Lists the summaries.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			return yield* summaries();
		}),
});
