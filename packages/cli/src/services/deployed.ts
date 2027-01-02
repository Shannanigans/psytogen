import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { deployStood } from "../gateways/deployStood.js";

export const deployed = service({
	name: "deployed",
	description:
		"How a project's deploys stand in its database: the last one and its state, the pause that stands and whom it holds, and the servers heard; nothing written.",
	input: Schema.Struct({ database: Schema.String }),
	run: ({ database }) =>
		Effect.gen(function* () {
			return yield* deployStood(database);
		}),
});
