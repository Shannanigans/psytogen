import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { endAccessOf } from "../repository.ts";

export const endAccess = service({
	name: "endAccess",
	description:
		"Ends an account's sessions, its keys and its reset links but the one being used, before its password is reset and after. It asks no rule and no surface offers it: Auth's own code runs it.",
	input: Schema.Struct({
		id: Schema.String,
		using: Schema.optional(Schema.String),
	}),
	run: ({ id, using }) =>
		Effect.gen(function* () {
			yield* endAccessOf(id, using ?? null);
		}),
});
