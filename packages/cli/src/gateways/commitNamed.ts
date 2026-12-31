import { gateway } from "@psytogen/flow";
import { Effect } from "effect";
import { baseOf } from "../against.js";

export const commitNamed = gateway(
	(root: string, against: string | undefined) =>
		Effect.sync(() => baseOf(root, against)),
	{ sends: false, reaches: "git" },
);
