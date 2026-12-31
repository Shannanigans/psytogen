import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { databasesNamed } from "../gateways/databasesNamed.js";
import { worktreesListed } from "../gateways/worktreesListed.js";
import { projectRoots, worktreesFrom } from "../worktrees.js";

export const worktrees = service({
	name: "worktrees",
	description:
		"The repository's worktrees as git lists them, each with its branch and the database its own .env names, by host, port and name alone; no connection made.",
	input: Schema.Struct({ root: Schema.String }),
	run: ({ root }) =>
		Effect.gen(function* () {
			const listing = yield* worktreesListed(root);
			const databases = yield* databasesNamed(projectRoots(listing));
			return worktreesFrom(listing, databases);
		}),
});
