import { flow, inStep, ReactionInput, step } from "@psytogen/flow";
import { Effect } from "effect";
import type { Deps } from "../deps.ts";
import { {{flow}}Take } from "../services/{{flow}}Take.ts";
// psytogen:imports

export const NAME = "{{Module}}.{{flow}}";

export const definition = (_deps: Deps) =>
	flow(
		NAME,
		(input) =>
			Effect.gen(function* () {
				return yield* step("take", inStep({{flow}}Take, input));
			}),
		// Change `version` with any change to the body that a waiting run would
		// not replay.
		{
			version: "1",
			input: ReactionInput,
			waits: { retry: { answer: "{{retryAnswer}}" } },
			migrations: {
				// psytogen:migrations
			},
			on: {{on}},
		},
	);
