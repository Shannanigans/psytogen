import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";

/** The placeholder the module's logic replaces; it takes the fact that started the reaction, by its place. */
export const {{flow}}Take = service({
	name: "{{flow}}Take",
	description:
		"Takes the fact that started the reaction, by its entity, seq and kind, and answers them.",
	input: Schema.Struct({
		entityId: Schema.String,
		seq: Schema.Number,
		kind: Schema.String,
	}),
	run: ({ entityId, seq, kind }) =>
		Effect.gen(function* () {
			return { entityId, seq, kind };
		}),
});
