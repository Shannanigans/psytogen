import { existsSync } from "node:fs";
import { join } from "node:path";
import { gateway } from "@psytogen/flow";
import { Effect } from "effect";

export const testsBeside = gateway(
	(root: string, files: readonly string[]) =>
		Effect.sync(() =>
			files.flatMap((file) => {
				const test = file.replace(/(\.[^./]+)$/, ".test$1");
				return test !== file && existsSync(join(root, test)) ? [test] : [];
			}),
		),
	{ sends: false, reaches: "the file system" },
);
