import { continueAs, flow, inStep, step, wait } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import type { Deps } from "../deps.ts";
import { Counts, goesOn, judge, Left, type Tried } from "../issue.ts";
import { mailIssue } from "../services/mailIssue.ts";
import { noteSending } from "../services/noteSending.ts";
import { remove } from "../services/remove.ts";
import { takeBatch } from "../services/takeBatch.ts";
import { takeTurn } from "../services/takeTurn.ts";
// psytogen:imports

export const NAME = "MailingList.issue";

/** One run of the body is one round over a batch; `left` is what the last round did not send, and `rests` how often it rested for it. */
export const Input = Schema.Struct({
	id: Schema.String,
	after: Schema.String,
	left: Schema.Array(Left),
	rests: Schema.Number,
	counts: Counts,
});
export type Input = typeof Input.Type;

const RESTS = ["1 minute", "10 minutes", "1 hour", "3 hours"] as const;

export const definition = (_deps: Deps) =>
	flow(
		NAME,
		({ id, after, left, rests, counts }, { waitFor }) =>
			Effect.gen(function* () {
				const batch = yield* step(
					"batch",
					inStep(takeBatch, { id, after, left }),
				);
				if (batch.entries.length === 0) {
					yield* step(
						"finish",
						inStep(noteSending, {
							id,
							after: batch.after,
							left: [],
							stage: "done",
							trouble: null,
							counts,
						}),
					);
					return counts;
				}
				const tried: Tried[] = [];
				for (const { entry, since } of batch.entries) {
					if (goesOn(tried)) {
						const at = yield* step("turn", inStep(takeTurn, { id, entry }), {
							key: entry,
						});
						const mailed = yield* step(
							"mail",
							inStep(mailIssue, { id, entry, since: since ?? at }),
							{ key: entry },
						);
						tried.push({ entry, since, at, ...mailed });
					} else {
						tried.push({
							entry,
							since,
							at: 0,
							came: "untried",
							again: false,
						});
					}
				}
				const round = judge(tried, counts);
				for (const entry of round.drop) {
					yield* step("drop", inStep(remove, { id: entry, why: "refused" }), {
						key: entry,
					});
				}
				const noted = {
					id,
					after: batch.after,
					left: round.left,
					trouble: round.trouble ?? null,
					counts: round.counts,
				};
				const next = {
					id,
					after: batch.after,
					left: round.left,
					counts: round.counts,
				};
				if (round.left.length === 0) {
					yield* step(
						"note",
						inStep(noteSending, { ...noted, stage: "sending" }),
					);
					return yield* step("close", continueAs({ ...next, rests: 0 }));
				}
				const rest = RESTS[rests];
				if (rest !== undefined) {
					yield* step(
						"pause",
						inStep(noteSending, { ...noted, stage: "resting" }),
					);
					yield* wait("rest", rest);
					return yield* step(
						"close",
						continueAs({ ...next, rests: rests + 1 }),
					);
				}
				yield* step(
					"stop",
					inStep(noteSending, { ...noted, stage: "stopped" }),
				);
				const answer = yield* waitFor("again", { within: "7 days" });
				if ("timedOut" in answer) {
					yield* step(
						"abandon",
						inStep(noteSending, { ...noted, stage: "done" }),
					);
					return round.counts;
				}
				return yield* step("close", continueAs({ ...next, rests: 0 }));
			}),
		// Change `version` with any change to the body that a waiting run would
		// not replay.
		{
			version: "1",
			input: Input,
			waits: {
				again: { answer: "anyone" },
				retry: { answer: "anyone" },
			},
			migrations: {
				// psytogen:migrations
			},
		},
	);
