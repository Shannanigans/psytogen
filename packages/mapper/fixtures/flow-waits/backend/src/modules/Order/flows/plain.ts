import { flow, wait } from "@psytogen/flow";
import { Effect, Schema } from "effect";

export const NAME = "Order.plain";

export const Input = Schema.Struct({ id: Schema.String });
export type Input = typeof Input.Type;

export const definition = () =>
	flow(
		NAME,
		(_input: Input) =>
			Effect.gen(function* () {
				yield* wait("pause", "1 second");
			}),
		{ version: "1", input: Input },
	);
