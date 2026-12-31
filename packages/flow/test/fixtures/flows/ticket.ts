import type { Duration } from "effect";
import { Effect, Schema } from "effect";
import type { Writes } from "../../../src/door.js";
import type { StepAnswer } from "../../../src/flow.js";
import { flow, step, wait } from "../../../src/flow.js";

export interface TicketSteps<E> {
	readonly answerA: (
		ticketId: string,
	) => Effect.Effect<StepAnswer<string>, E, Writes>;
	readonly answerB: (
		ticketId: string,
	) => Effect.Effect<StepAnswer<string>, E, Writes>;
	readonly wait: Duration.Input;
}

export const ticketFlow = <E>(steps: TicketSteps<E>) =>
	flow(
		"ticket",
		(input) =>
			Effect.gen(function* () {
				const a = yield* step("A", steps.answerA(input.ticketId));
				yield* wait("wait", steps.wait);
				const b = yield* step("B", steps.answerB(input.ticketId));
				return `${a}+${b}`;
			}),
		{ version: "1", input: Schema.Struct({ ticketId: Schema.String }) },
	);
