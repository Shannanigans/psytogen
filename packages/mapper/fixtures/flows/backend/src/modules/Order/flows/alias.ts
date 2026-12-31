import { flow as f } from "@psytogen/flow";
import { Effect, Schema } from "effect";

export const NAME = "Order.alias";

export const Input = Schema.Struct({ id: Schema.String });
export type Input = typeof Input.Type;

export const definition = () =>
	f(NAME, (_input: Input) => Effect.gen(function* () {}), {
		version: "1",
		input: Input,
	});
