import { flow } from "@psytogen/flow";
import { Effect, Schema } from "effect";

export const NAME = "Claims.pipeline";

export const Input = Schema.Struct({ id: Schema.String });
export type Input = typeof Input.Type;

export const definition = () =>
	flow(
		NAME,
		(_input: Input, { waitFor }) =>
			Effect.gen(function* () {
				return yield* waitFor("decision");
			}),
		{
			version: "1",
			input: Input,
			waits: { decision: { answer: "anyone" }, retry: { answer: "anyone" } },
		},
	);
