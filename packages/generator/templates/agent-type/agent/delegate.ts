import { tool } from "@psytogen/flow";
import { Effect, Schema } from "effect";

export const delegate = tool({
	name: "delegate",
	description:
		"Hands one task to another agent, one you may delegate to, and waits for its answer. A person approves it first.",
	input: Schema.Struct({ agent: Schema.String, task: Schema.String }),
	approval: true,
	run: ({ agent, task }) => Effect.succeed({ agent, task }),
});
