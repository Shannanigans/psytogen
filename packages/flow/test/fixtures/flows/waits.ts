import { type Duration, Effect, Schema } from "effect";
import type { Writes } from "../../../src/door.js";
import type { GuardAnswer, StepAnswer, WaitEnd } from "../../../src/flow.js";
import { continueAs, flow, guard, step, waitFor } from "../../../src/flow.js";

export interface ApprovalSteps<E> {
	readonly answerA: (
		ticketId: string,
	) => Effect.Effect<StepAnswer<string>, E, Writes>;
	readonly answerB: (
		ticketId: string,
		approved: unknown,
	) => Effect.Effect<StepAnswer<string>, E, Writes>;
}

export const approvalFlow = <E>(steps: ApprovalSteps<E>) =>
	flow(
		"approval",
		(input) =>
			Effect.gen(function* () {
				const a = yield* step("A", steps.answerA(input.ticketId));
				const approved = yield* waitFor<unknown>("approval");
				const b = yield* step("B", steps.answerB(input.ticketId, approved));
				return { a, b, approved };
			}),
		{
			version: "1",
			input: Schema.Struct({ ticketId: Schema.String }),
			waits: { approval: { answer: "anyone", payload: Schema.Unknown } },
		},
	);

export interface GuardedSteps<E> {
	readonly check: Effect.Effect<GuardAnswer, E>;
	readonly after: Effect.Effect<StepAnswer<string>, E>;
}

export const guardedFlow = <E>(steps: GuardedSteps<E>) =>
	flow(
		"guarded",
		() =>
			Effect.gen(function* () {
				yield* guard("review", steps.check);
				return yield* step("B", steps.after);
			}),
		{
			version: "1",
			input: Schema.Struct({ ticketId: Schema.String }),
			waits: { review: { answer: "anyone", payload: Schema.Unknown } },
		},
	);

export interface RetriedSteps<E> {
	readonly flaky: Effect.Effect<StepAnswer<string>, E>;
	readonly attempts: number;
	readonly final?: true | undefined;
}

export const retriedFlow = <E>(steps: RetriedSteps<E>) =>
	flow(
		"retried",
		() =>
			Effect.gen(function* () {
				const flaky = yield* step("flaky", steps.flaky, {
					attempts: steps.attempts,
					final: steps.final,
				});
				const approved = yield* waitFor<unknown>("approval");
				return { flaky, approved };
			}),
		{
			version: "1",
			input: Schema.Struct({ ticketId: Schema.String }),
			waits: { approval: { answer: "anyone", payload: Schema.Unknown } },
		},
	);

export interface ConversationSteps<E> {
	readonly reply: (
		turn: number,
		message: unknown,
	) => Effect.Effect<StepAnswer<string>, E>;
}

export const conversationFlow = <E>(steps: ConversationSteps<E>, turns = 3) =>
	flow(
		"conversation",
		() =>
			Effect.gen(function* () {
				const replies: Array<string> = [];
				for (let turn = 1; turn <= turns; turn++) {
					const message = yield* waitFor<unknown>("note");
					replies.push(
						yield* step("reply", steps.reply(turn, message), { key: turn }),
					);
				}
				return replies;
			}),
		{
			version: "1",
			input: Schema.Null,
			waits: { note: { answer: "anyone", payload: Schema.Unknown } },
		},
	);

export interface DeadlineSteps<E> {
	readonly after: (end: WaitEnd) => Effect.Effect<StepAnswer<string>, E>;
}

export const deadlineFlow = <E>(
	steps: DeadlineSteps<E>,
	within: Duration.Input,
) =>
	flow(
		"deadline",
		() =>
			Effect.gen(function* () {
				const end = yield* waitFor("msg", { within });
				const after = yield* step("after", steps.after(end));
				return { end, after };
			}),
		{
			version: "1",
			input: Schema.Null,
			waits: { msg: { answer: "anyone", payload: Schema.Unknown } },
		},
	);

export interface SegmentedSteps<E> {
	readonly reply: (message: unknown) => Effect.Effect<StepAnswer<string>, E>;
	readonly closing: Effect.Effect<void, E>;
}

export const segmentedFlow = <E>(steps: SegmentedSteps<E>) =>
	flow(
		"segmented",
		(input) =>
			Effect.gen(function* () {
				const message = yield* waitFor<unknown>("note");
				const reply = yield* step("reply", steps.reply(message));
				if (input.segment === 2) return { summary: input.summary, reply };
				const next = yield* step(
					"close",
					Effect.gen(function* () {
						const close = yield* continueAs({ segment: 2, summary: reply });
						yield* steps.closing;
						return close;
					}),
				);
				return { continued: next };
			}),
		{
			version: "1",
			input: Schema.Struct({
				segment: Schema.optional(Schema.Number),
				summary: Schema.optional(Schema.String),
			}),
			waits: { note: { answer: "anyone", payload: Schema.Unknown } },
		},
	);
