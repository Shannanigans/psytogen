import { service } from "@psytogen/flow";
import { admitSignal, SignalInput } from "@psytogen/runtime";
import { Effect, Schema } from "effect";
import { MAX_SIGNAL_BYTES } from "../limits.ts";
import { holding, send } from "../registry.ts";

export const signal = service({
	name: "signal",
	description:
		"Sends the flow on an entity, or the flow now holding its thread, a signal on a wait its waits list, when the wait's answer admits the caller.",
	input: Schema.Struct({ flow: Schema.String, ...SignalInput.fields }),
	run: (input) =>
		Effect.gen(function* () {
			return yield* admitSignal(input, {
				maxBytes: MAX_SIGNAL_BYTES,
				holding,
				send,
			});
		}),
});
