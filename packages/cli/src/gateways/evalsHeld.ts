import { gateway } from "@psytogen/flow";
import type { Manifest, UnacceptedEval } from "@psytogen/mapper";
import { Effect } from "effect";
import { declaredEvals, heldEvals } from "../view-evals.js";

export const evalsHeld = gateway(
	(root: string, manifest: Manifest, unaccepted: readonly UnacceptedEval[]) =>
		Effect.promise(() => {
			const declared = declaredEvals(manifest, unaccepted);
			return heldEvals({ root, declared: () => declared });
		}),
	{ sends: false, reaches: "the file system" },
);
