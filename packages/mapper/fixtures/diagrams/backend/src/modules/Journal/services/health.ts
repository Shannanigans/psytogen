import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";

export const health = service({
	name: "health",
	description: "Answers ok while the server runs.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			return { ok: true };
		}),
});
