import { gateway } from "@psytogen/flow";
import { Effect } from "effect";
import { newWritten } from "../generate.js";
import type { NewProject } from "../inputs.js";

export const projectWritten = gateway(
	(project: NewProject) => Effect.sync(() => newWritten(project)),
	{ sends: true, reaches: "the file system" },
);
