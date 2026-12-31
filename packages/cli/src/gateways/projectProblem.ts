import { gateway } from "@psytogen/flow";
import { Effect } from "effect";
import { newProblem } from "../generate.js";
import type { NewProject } from "../inputs.js";

export const projectProblem = gateway(
	(project: NewProject) => Effect.sync(() => newProblem(project)),
	{ sends: false, reaches: "the file system" },
);
