import { continueAs, flow, inStep, step, wait } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import type { Deps } from "../deps.ts";
import { due } from "../services/due.ts";
import { eraseRequested } from "../services/erasePerson.ts";
import { keep } from "../services/keep.ts";
import { from1 } from "./walk.from-1.ts";
import { from2 } from "./walk.from-2.ts";
// psytogen:imports

export const NAME = "Erasure.walk";

export const Input = Schema.Struct({
	before: Schema.optional(Schema.String),
	day: Schema.optional(Schema.String),
});
export type Input = typeof Input.Type;

const ROUNDS = Array.from({ length: 100 }, (_, at) => at + 1);

export const definition = (deps: Deps) =>
	flow(
		NAME,
		(input) =>
			Effect.gen(function* () {
				let { before, day } = input;
				for (const round of ROUNDS) {
					const page = yield* step("due", inStep(due, { before }), {
						key: round,
					});
					for (const id of page.ids) {
						yield* step("erase", inStep(eraseRequested, { id }), {
							key: `${round}-${id}`,
						});
					}
					before = page.next;
					if (before === undefined) {
						const kept = yield* step("keep", inStep(keep, { day }), {
							key: round,
						});
						day = kept.day;
						yield* wait("rest", deps.every, { key: round });
					}
				}
				return yield* step("close", continueAs({ before, day }));
			}),
		// Change `version` with any change to the body that a waiting run would
		// not replay.
		{
			version: "3",
			input: Input,
			waits: {
				retry: { answer: "role:admin" },
			},
			migrations: {
				1: from1,
				2: from2,
				// psytogen:migrations
			},
		},
	);
