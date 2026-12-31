import { refuse, service } from "@psytogen/flow";
import { Effect } from "effect";
import { projectProblem } from "../gateways/projectProblem.js";
import { projectWritten } from "../gateways/projectWritten.js";
import { NEW_PROJECT } from "../inputs.js";

export const project = service({
	name: "new",
	description:
		"A new project written into a directory, holding a release's packages and the client it names, its line appended to the project's recipe: the lines new prints.",
	input: NEW_PROJECT,
	run: (input) =>
		Effect.gen(function* () {
			const problem = yield* projectProblem(input);
			if (problem !== undefined) {
				return yield* refuse(
					problem,
					"give an empty directory, or the project's own, and a release of this build",
					"invalid",
				);
			}
			return yield* projectWritten(input);
		}),
});
