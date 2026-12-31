import { tool, unavailable } from "@psytogen/flow";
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
	run: () =>
		Effect.succeed(
			unavailable("refunds need a person", "ask the person to wait"),
		),
});
