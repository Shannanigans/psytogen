import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";

/** The placeholder the module's logic replaces. */
export const ping = service({
	name: "ping",
	description: "Answers ok.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			return { ok: true };
		}),
});
