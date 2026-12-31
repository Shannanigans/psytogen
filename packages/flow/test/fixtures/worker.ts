import type { PostgresStore, StepAnswer, Write, Writes } from "@psytogen/flow";
import { stage, workerMain } from "@psytogen/flow";
import { Effect } from "effect";
import { mark } from "./counter.ts";
import { fakeModel, PAUSE_MS } from "./fake.ts";
import { ticketFlow } from "./flows/ticket.ts";

const WAIT_MS = Number(process.env.WAIT_MS ?? 8000);
const MODE = process.env.MODE ?? "resume";
const TICKET = process.env.TICKET ?? "ticket-1";

const answer =
	(step: string) =>
	(ticketId: string): Effect.Effect<StepAnswer<string>, never, Writes> =>
		Effect.gen(function* () {
			const result = yield* Effect.promise(() => fakeModel(step));
			yield* stage({
				entityId: ticketId,
				facts: [
					{ type: `answer_${step.toLowerCase()}_recorded`, answer: result },
				],
			});
			return { result };
		});

const ticket = ticketFlow({
	answerA: answer("A"),
	answerB: answer("B"),
	wait: WAIT_MS,
});

const pauseAfterFact = (store: PostgresStore): PostgresStore => ({
	...store,
	append: (writes: ReadonlyArray<Write>) =>
		store.append(writes).pipe(
			Effect.tap(() =>
				writes.some((write) =>
					write.facts.some(
						(fact) =>
							fact.type === "step_completed" &&
							fact.step === process.env.PAUSE_AFTER_FACT,
					),
				)
					? Effect.promise(async () => {
							mark(`pause-k5 ${process.env.PAUSE_AFTER_FACT}`);
							await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
						})
					: Effect.void,
			),
		),
});

mark(`harness boot mode=${MODE}`);
workerMain({
	flows: [ticket],
	start:
		MODE === "start"
			? [
					{
						flow: ticket,
						id: `f:${TICKET}`,
						input: { ticketId: TICKET },
					},
				]
			: [],
	untilIdle: true,
	store: pauseAfterFact,
	onEvent: (event) => {
		const detail =
			event.type === "flow-done"
				? ` ${JSON.stringify(event.result)}`
				: event.type === "flow-failed"
					? ` ${event.error}`
					: "";
		const id = "id" in event ? ` ${event.id}` : "";
		mark(`harness ${event.type}${id}${detail}`);
	},
});
