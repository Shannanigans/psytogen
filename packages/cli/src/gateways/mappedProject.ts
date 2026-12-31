import { gateway } from "@psytogen/flow";
import { Effect } from "effect";
import { type PipelineOptions, runPipeline } from "../pipeline.js";

export const mappedProject = gateway(
	(root: string, options: PipelineOptions) =>
		Effect.promise(() => runPipeline(root, options)),
	{ sends: false, reaches: "the file system" },
);
