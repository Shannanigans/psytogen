import { flow, inStep, step, wait } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { roleOf } from "../../Auth/repository.ts";
import type { Deps } from "../deps.ts";
import { make } from "../services/make.ts";
// psytogen:imports

export const NAME = "{{Module}}.{{flow}}";

// A person's text is personal(…), so an erasure takes it.
export const Input = Schema.Struct({ id: Schema.String });
export type Input = typeof Input.Type;

export const definition = (deps: Deps) =>
	flow(
		NAME,
		(input) =>
			Effect.gen(function* () {
				const recorded = yield* step(
					"create",
					inStep(make, { id: input.id }, roleOf),
					// A refusal is the domain's answer: `final` ends the flow on it
					// rather than holding it for a `retry`.
					{ attempts: 1, final: true },
				);
				yield* wait("pause", deps.pause);
				return { id: input.id, recorded };
			}),
		// Change `version` with any change to the body that a waiting run would
		// not replay.
		{
			version: "1",
			input: Input,
			waits: { retry: { answer: "{{retryAnswer}}" } },
			migrations: {
				// psytogen:migrations
			},
		},
	);
