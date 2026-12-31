import { flow } from "@psytogen/flow";
import { Effect, Schema } from "effect";

export const NAME = "Order.ship";

export const Input = Schema.Struct({ id: Schema.String });
export type Input = typeof Input.Type;

export const definition = () =>
	flow(NAME, (_input: Input) => Effect.gen(function* () {}), {
		version: "1",
		input: Input,
		waits: {
			approval: { answer: "starter" },
			notice: { answer: "anyone" },
		},
	});
