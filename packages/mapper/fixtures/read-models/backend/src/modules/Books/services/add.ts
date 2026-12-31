import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { addBook } from "../repository.ts";

export const add = service({
	name: "add",
	description: "Adds a book.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			return yield* addBook("a book");
		}),
});
