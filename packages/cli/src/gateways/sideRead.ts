import { gateway } from "@psytogen/flow";
import { Effect } from "effect";
import { type MappingFlags, mappedSide } from "../against.js";

export const sideRead = gateway(
	(root: string, ref: string, flags: MappingFlags) =>
		Effect.promise(() => mappedSide(root, ref, flags)),
	{ sends: false, reaches: "git" },
);
