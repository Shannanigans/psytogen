import {
	askUntil,
	FlowContext,
	flow,
	fromLine,
	type Model,
	offer,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { TOOLS } from "./agent.tools.ts";

export const NAME = "Support.agent";

export const Input = Schema.Struct({ id: Schema.String });
export type Input = typeof Input.Type;

const instructions = (page: string): string =>
	`You are the support agent for the order desk. ${page}`;

export const definition = (model: Model<unknown>) =>
	offer(
		flow(
			NAME,
			(input: Input, { waitFor }) =>
				Effect.gen(function* () {
					const { from } = yield* FlowContext;
					for (const i of [1, 2, 3, 4, 5]) {
						const msg = yield* waitFor("msg");
						if (msg.text === "bye") return { turns: i - 1, id: input.id };
						yield* askUntil("turn", model, {
							key: i,
							prompt: `${instructions(from ? fromLine(from) : "")}\n\nPerson: ${msg.text}`,
							tools: TOOLS,
							turns: 5,
						});
					}
				}),
			{
				version: "1",
				input: Input,
				waits: { msg: { answer: "starter" }, retry: { answer: "starter" } },
			},
		),
		TOOLS,
	);
