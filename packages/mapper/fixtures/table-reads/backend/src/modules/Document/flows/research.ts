import { ask, flow, offer } from "@psytogen/flow";
import { searchTool } from "../tools.ts";

export const definition = offer(
	flow("Document.research", function* () {
		yield* ask("find", {});
	}),
	[searchTool(5)],
);
