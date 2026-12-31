import { flow } from "@psytogen/flow";
import { Effect, Schema } from "effect";

export const NAME = "Support.handoff";

export const Input = Schema.Struct({ id: Schema.String });
export type Input = typeof Input.Type;

export const definition = () =>
	flow(
		NAME,
		(_input: Input, { waitFor }) =>
			Effect.gen(function* () {
				return yield* waitFor("report");
			}),
		{
			version: "1",
			input: Input,
			waits: { report: { answer: "flow" } },
		},
	);
