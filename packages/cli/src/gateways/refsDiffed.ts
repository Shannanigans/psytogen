import { gateway } from "@psytogen/flow";
import { Effect } from "effect";
import { type DiffOptions, diffRefs } from "../diff.js";

export const refsDiffed = gateway(
	(root: string, refA: string, refB: string, options: DiffOptions) =>
		Effect.promise(() =>
			diffRefs(root, refA, refB, { ...options, signals: process }),
		),
	{ sends: true, reaches: "git" },
);
