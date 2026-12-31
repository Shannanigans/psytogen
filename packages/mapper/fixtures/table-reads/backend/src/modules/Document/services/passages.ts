import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { passagesOf } from "../repository.ts";

export const passages = service({
	name: "passages",
	description: "Reads a document's passages.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			return yield* passagesOf("Document-1");
		}),
});
