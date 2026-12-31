import { Effect, Schema } from "effect";
import { tool } from "../../../src/tool.js";

const lookup = tool({
	name: "lookup",
	description: "Look an order up",
	input: Schema.Struct({ orderId: Schema.String }),
	run: ({ orderId }) =>
		Effect.sync(() => ({ order: orderId, status: "shipped" })),
});

export const TOOLS = [lookup];
