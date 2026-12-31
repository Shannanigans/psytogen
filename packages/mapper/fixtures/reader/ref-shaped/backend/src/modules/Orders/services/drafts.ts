import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";

export const drafts = service({
	name: "drafts",
	description: "Lists the drafts.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			return "drafts";
		}),
});
