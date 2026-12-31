import { gateway } from "@psytogen/flow";
import { Effect } from "effect";
import type { Environment } from "../inputs.js";
import type { RecipeCommand } from "../recipe.js";
import { replayedBeside } from "../replay.js";

export const recipeReplayed = gateway(
	(
		root: string,
		commands: readonly RecipeCommand[],
		release: string | undefined,
		env: Environment | undefined,
		keep: boolean,
	) =>
		Effect.promise(() =>
			replayedBeside(root, commands, release, env, keep, process),
		),
	{ sends: true, reaches: "the file system" },
);
