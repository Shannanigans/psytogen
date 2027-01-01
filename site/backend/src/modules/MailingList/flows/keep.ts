import { continueAs, flow, inStep, step, wait } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import type { Deps } from "../deps.ts";
import { LOOKS_EVERY_MS } from "../periods.ts";
import { tidy } from "../services/tidy.ts";
// psytogen:imports

export const NAME = "MailingList.keep";

export const Input = Schema.Struct({});
export type Input = typeof Input.Type;

export const definition = (_deps: Deps) =>
	flow(
		NAME,
		() =>
			Effect.gen(function* () {
				yield* step("tidy", inStep(tidy, {}));
				yield* wait("rest", LOOKS_EVERY_MS);
				return yield* step("close", continueAs({}));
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
