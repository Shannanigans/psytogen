import { flow } from "@psytogen/flow";
import { Effect, Schema } from "effect";

export const NAME = "Order.pack";

export const Input = Schema.Struct({ id: Schema.String });
export type Input = typeof Input.Type;

export const definition = () =>
	flow(
		NAME,
		(_input: Input, { waitFor }) =>
			Effect.gen(function* () {
				yield* waitFor("review");
				yield* waitFor("retry");
			}),
		{ version: "1", input: Input },
	);
