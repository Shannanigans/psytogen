import { flow, step, wait } from "@psytogen/flow";
import { type Duration, Effect, Schema } from "effect";

export const NAME = "Order.fulfil";

export const Input = Schema.Struct({ id: Schema.String });
export type Input = typeof Input.Type;

export const definition = (pause: Duration.Input = "1 hour") =>
	flow(
		NAME,
		(input: Input, { waitFor }) =>
			Effect.gen(function* () {
				yield* step("create", Effect.succeed({ result: input.id }));
				yield* wait("pause", pause);
				return yield* waitFor("paid");
			}),
		{
			version: "1",
			input: Input,
			waits: { paid: { answer: "anyone" }, retry: { answer: "anyone" } },
		},
	);
