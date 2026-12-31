import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { commitNamed } from "../gateways/commitNamed.js";

export const against = service({
	name: "against",
	description:
		"The commit the working tree is compared with: the ref psytogen view was given, else the main branch git names, read as a commit id by one call.",
	input: Schema.Struct({
		root: Schema.String,
		against: Schema.optional(Schema.String),
	}),
	run: ({ root, against }) =>
		Effect.gen(function* () {
			return yield* commitNamed(root, against);
		}),
});
