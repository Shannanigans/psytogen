import { tool } from "@psytogen/flow";
import { Effect, Schema } from "effect";

export const lookup = tool({
	name: "lookup",
	description: "Looks up an order by its id.",
	input: Schema.Struct({ order: Schema.String }),
	run: ({ order }) => Effect.succeed({ order, status: "shipped" }),
});

export const refund = tool({
	name: "refund",
	description: "Refunds an order.",
	input: Schema.Struct({ order: Schema.String }),
	run: ({ order }) => Effect.succeed({ refunded: order }),
});

export const delegate = tool({
	name: "delegate",
	description: "Hands one task to another agent and waits for its answer.",
	input: Schema.Struct({ agent: Schema.String, task: Schema.String }),
	run: ({ agent, task }) => Effect.succeed({ agent, task }),
});

export const STAFF_TOOLS = [lookup, refund, delegate];

export const talk = () => undefined;

export const roleOf = () => undefined;
