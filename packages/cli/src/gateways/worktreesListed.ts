import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { devNull } from "node:os";
import { isAbsolute, join } from "node:path";
import { gateway } from "@psytogen/flow";
import {
	type Answered,
	type Checkout,
	failedAs,
	readAs,
} from "@psytogen/observatory/model";
import { Effect } from "effect";
import { idOf, type Listed, type Listing, worktreesOf } from "../worktrees.js";

const gitAt = (root: string, args: readonly string[]): string =>
	execFileSync(
		"git",
		["-c", `core.hooksPath=${devNull}`, "-C", root, ...args],
		{
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
		},
	).replace(/\n$/, "");

const realOf = (path: string): string => {
	try {
		return realpathSync(path);
	} catch {
		return path;
	}
};

function checkoutOf(listed: Listed, here: string): Checkout {
	if (listed.prunable || !isAbsolute(listed.path) || !existsSync(listed.path))
		return "gone";
	return realOf(listed.path) === here ? "here" : "elsewhere";
}

export function listingAt(root: string): Answered<Listing> {
	try {
		const here = realOf(gitAt(root, ["rev-parse", "--show-toplevel"]));
		const prefix = gitAt(root, ["rev-parse", "--show-prefix"]);
		return readAs(
			worktreesOf(gitAt(root, ["worktree", "list", "--porcelain", "-z"]))
				.filter((l) => !l.bare)
				.map((l) => ({
					...l,
					id: idOf(l.path),
					checkout: checkoutOf(l, here),
					root: join(l.path, prefix),
				})),
		);
	} catch {
		return failedAs("not inside a git repository: no worktree is listed");
	}
}

export const worktreesListed = gateway(
	(root: string) => Effect.sync(() => listingAt(root)),
	{ sends: false, reaches: "git" },
);
