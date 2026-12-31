import { continueAs, flow, inStep, step, wait } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import type { Deps } from "../deps.ts";
import { ROUND_WITHIN } from "../schedule.ts";
import { round } from "../services/round.ts";
// psytogen:imports

export const NAME = "Backup.schedule";

export const Input = Schema.Struct({});
export type Input = typeof Input.Type;

const ROUNDS = Array.from({ length: 100 }, (_, at) => at + 1);

export const definition = (deps: Deps) =>
	flow(
		NAME,
		() =>
			Effect.gen(function* () {
				for (const each of ROUNDS) {
					const { rest } = yield* step("round", inStep(round, {}), {
						key: each,
						timeout: ROUND_WITHIN,
					});
					yield* wait("rest", deps.rest(rest), { key: each });
				}
				return yield* step("close", continueAs({}));
			}),
		// Change `version` with any change to the body that a waiting run would
		// not replay.
		{
			version: "1",
			input: Input,
			waits: {
				retry: { answer: "role:admin" },
			},
			migrations: {
				// psytogen:migrations
			},
		},
	);
