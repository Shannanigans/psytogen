import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gateway } from "@psytogen/flow";
import { Effect } from "effect";
import { RECIPE } from "../recipe.js";

export const recipeRead = gateway(
	(root: string) =>
		Effect.sync(() => {
			const file = join(root, RECIPE);
			return existsSync(file) ? readFileSync(file, "utf8") : undefined;
		}),
	{ sends: false, reaches: "the file system" },
);
