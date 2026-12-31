import { service } from "@psytogen/flow";
import { Effect, Struct } from "effect";
import { signal } from "../../Journal/services/signal.ts";

const FLOW = "Order.triage";

export const triageSignal = service({
	name: "triageSignal",
	description:
		"Sends the triage on one Order a signal on a wait it lists, when the wait's answer admits the caller.",
	input: signal.input.mapFields(Struct.omit(["flow"])),
	run: (input) =>
		Effect.gen(function* () {
			return yield* signal.run({ ...input, flow: FLOW });
		}),
});
