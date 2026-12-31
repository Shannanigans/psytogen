import { flow, inStep, step } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import type { Deps } from "../deps.ts";
import { join } from "../services/join.ts";
// psytogen:imports

export const NAME = "Waitlist.join";

export const Input = Schema.Struct({
	id: Schema.String,
});
export type Input = typeof Input.Type;

export const JOINED = { joined: true } as const;

export const definition = (_deps: Deps) =>
	flow(
		NAME,
		(input) =>
			Effect.gen(function* () {
				yield* step("join", inStep(join, { id: input.id }), {
					attempts: 1,
					final: true,
				});
				return JOINED;
			}),
		// Change `version` with any change to the body that a waiting run would
		// not replay.
		{
			version: "1",
			input: Input,
			waits: { retry: { answer: "anyone" } },
			migrations: {
				// psytogen:migrations
			},
		},
	);
