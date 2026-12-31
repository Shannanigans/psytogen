import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type {
	EvalResultsRead,
	ReadEvalCases,
	ReadEvalResults,
} from "./eval-sighting.js";

export const fixtureResults: ReadEvalResults = (root, file) => {
	if (!existsSync(join(root, file))) return null;
	try {
		const held = JSON.parse(readFileSync(join(root, file), "utf8"));
		return { file, ...(held as Omit<EvalResultsRead, "file">) };
	} catch {
		return "unreadable";
	}
};

export const fixtureCases: ReadEvalCases = () => ({ cases: ["recorded"] });
