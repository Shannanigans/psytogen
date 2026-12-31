import type { CheckOutput } from "./check-output.js";
import type { Difference, SightingDifference } from "./diff.js";
import { canonicalJson, type Manifest } from "./manifest.js";

export type DiffSide = {
	ref: string;
	commit: string | null;
	manifest: Manifest;
	declared?: false;
	check?: CheckOutput;
};

export type DiffOutput = {
	version: 1;
	a: DiffSide;
	b: DiffSide;
	differences: Difference[];
	sightingDifferences?: SightingDifference[];
};

export function serialiseDiffOutput(output: DiffOutput): string {
	return canonicalJson(output);
}
