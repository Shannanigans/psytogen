import type { Model, ModelReply, StepAnswer, Writes } from "@psytogen/flow";
import { scriptedModel, stage, tool, workerMain } from "@psytogen/flow";
import { Duration, Effect, Schema } from "effect";
import { mark } from "./counter.ts";
import { loopFlow } from "./flows/tools.ts";
import {
	approvalFlow,
	conversationFlow,
	deadlineFlow,
	segmentedFlow,
} from "./flows/waits.ts";

const MODE = process.env.MODE ?? "resume";
const TICKET = process.env.TICKET ?? "ticket-1";

const answer =
	(step: string) =>
	(
		ticketId: string,
		approved?: unknown,
	): Effect.Effect<StepAnswer<string>, never, Writes> =>
		Effect.gen(function* () {
			mark(`start ${step}`);
			const result =
				approved === undefined
					? `answer-${step}`
					: `answer-${step}:${JSON.stringify(approved)}`;
			mark(`return ${step}`);
			yield* stage({
				entityId: ticketId,
				facts: [
					{ type: `answer_${step.toLowerCase()}_recorded`, answer: result },
				],
			});
			return {
				result,
			};
		});

const approval = approvalFlow({ answerA: answer("A"), answerB: answer("B") });

const conversation = conversationFlow({
	reply: (turn: number, message: unknown) =>
		Effect.sync(() => {
			mark(`start reply-${turn}`);
			const result = `${turn}:${String(message)}`;
			mark(`return reply-${turn}`);
			return { result };
		}),
});

const WITHIN_MS = Number(process.env.WITHIN_MS ?? 8000);

const deadline = deadlineFlow(
	{
		after: (end) =>
			Effect.sync(() => {
				mark("start after");
				const result = JSON.stringify(end);
				mark("return after");
				return { result };
			}),
	},
	WITHIN_MS,
);

const CLOSE_PAUSE_MS = Number(process.env.CLOSE_PAUSE_MS ?? 0);

const segmented = segmentedFlow({
	reply: (message: unknown) =>
		Effect.sync(() => {
			mark("start reply");
			const result = `reply:${String(message)}`;
			mark("return reply");
			return { result };
		}),
	closing: Effect.gen(function* () {
		yield* Effect.sync(() => mark("start close"));
		if (CLOSE_PAUSE_MS > 0)
			yield* Effect.sleep(Duration.millis(CLOSE_PAUSE_MS));
		yield* Effect.sync(() => mark("return close"));
	}),
});

const CALL_PAUSE_MS = Number(process.env.CALL_PAUSE_MS ?? 0);

const scripted = scriptedModel(
	JSON.parse(process.env.SCRIPT ?? "[]") as ReadonlyArray<ModelReply>,
);
const callsModel: Model = {
	id: scripted.id,
	call: (request) =>
		Effect.suspend(() => {
			mark("model call");
			return scripted.call(request);
		}),
};

const lookup = tool({
	name: "lookup",
	description: "Looks up an order by its id.",
	input: Schema.Struct({ orderId: Schema.String }),
	run: ({ orderId }) =>
		Effect.gen(function* () {
			mark(`start lookup ${orderId}`);
			if (orderId === "o-2" && CALL_PAUSE_MS > 0) {
				yield* Effect.sleep(Duration.millis(CALL_PAUSE_MS));
			}
			mark(`return lookup ${orderId}`);
			return { orderId, status: "shipped" };
		}),
});

const calls = loopFlow({ model: callsModel, tools: [lookup], turns: 3 });

const chosen =
	process.env.FLOW === "calls"
		? calls
		: process.env.FLOW === "conversation"
			? conversation
			: process.env.FLOW === "deadline"
				? deadline
				: process.env.FLOW === "segmented"
					? segmented
					: approval;

mark(`harness boot mode=${MODE}`);
workerMain({
	flows: [chosen],
	store: (base) => ({
		...base,
		load: (entityId) =>
			Effect.suspend(() => {
				mark(`harness load ${entityId}`);
				return base.load(entityId);
			}),
	}),
	start:
		MODE === "start"
			? [
					{
						flow: chosen,
						id: `f:${TICKET}`,
						input:
							process.env.FLOW === "calls"
								? { orderId: TICKET }
								: chosen === conversation || chosen === deadline
									? null
									: { ticketId: TICKET },
					},
				]
			: [],
	untilIdle: true,
	onEvent: (event) => {
		const detail =
			event.type === "flow-done"
				? ` ${JSON.stringify(event.result)}`
				: event.type === "flow-failed"
					? ` ${event.error}`
					: event.type === "flow-waiting"
						? ` ${event.name}`
						: "";
		const id = "id" in event ? ` ${event.id}` : "";
		mark(`harness ${event.type}${id}${detail}`);
	},
});
