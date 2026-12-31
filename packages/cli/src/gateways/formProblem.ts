import { gateway } from "@psytogen/flow";
import { Effect } from "effect";
import { addProblem } from "../generate.js";
import type { AddForm } from "../inputs.js";

export const formProblem = gateway(
	(root: string, form: Exclude<AddForm, { kind: "ways-of-working" }>) =>
		Effect.sync(() => addProblem(root, form)),
	{ sends: false, reaches: "the file system" },
);
