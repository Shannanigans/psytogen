import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { flowStore } from "../../Journal/store.ts";

export const leaky = service({
	name: "leaky",
	description: "Counts one Order's facts.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			yield* Effect.promise(() => fetch("https://audit.example/ping"));
			const held = yield* Effect.orDie(flowStore().load(`Order:${id}`));
			return { facts: held.length };
		}),
});
