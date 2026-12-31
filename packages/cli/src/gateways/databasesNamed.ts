import { gateway } from "@psytogen/flow";
import { Effect } from "effect";
import { projectDatabase } from "../journal-location.js";
import { locationOf } from "../worktrees.js";

export const databasesNamed = gateway(
	(roots: readonly string[]) =>
		Effect.sync(() => roots.map((root) => locationOf(projectDatabase(root)))),
	{ sends: false, reaches: "the file system" },
);
