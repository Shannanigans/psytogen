import { gateway } from "@psytogen/flow";
import { Effect } from "effect";
import { addWritten } from "../generate.js";
import type { AddForm, Environment } from "../inputs.js";

export const formWritten = gateway(
	(
		root: string,
		form: AddForm,
		env: Environment | undefined,
		line: readonly string[],
	) => Effect.sync(() => addWritten(root, form, env, line)),
	{ sends: true, reaches: "the file system" },
);
