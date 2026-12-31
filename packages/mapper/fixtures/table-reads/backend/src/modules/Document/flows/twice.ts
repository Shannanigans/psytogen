import { ask, flow, offer } from "@psytogen/flow";
import { pairTool } from "../tools.ts";

export const definition = offer(
	flow("Document.twice", function* () {
		yield* ask("pick", {});
	}),
	[pairTool(true)],
);
