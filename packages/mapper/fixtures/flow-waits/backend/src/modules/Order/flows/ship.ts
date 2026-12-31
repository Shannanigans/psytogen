import { flow, guard, pass } from "@psytogen/flow";
import { Effect, Schema } from "effect";

export const NAME = "Order.ship";

export const Input = Schema.Struct({ id: Schema.String });
export type Input = typeof Input.Type;

const REVIEW = "review";

export const definition = () =>
	flow(
		NAME,
		(_input: Input, { waitFor }) =>
			Effect.gen(function* () {
				yield* waitFor("approval");
				yield* guard(REVIEW, Effect.succeed(pass));
			}),
		{
			version: "1",
			input: Input,
			waits: {
				approval: { answer: "role:admin" },
				review: { answer: "anyone" },
			},
		},
	);
