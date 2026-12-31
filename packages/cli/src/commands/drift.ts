import { TEXT_OR_JSON, type TextOrJson } from "../inputs.js";
import { runDrift } from "../run.js";
import type { CommandRecord } from "./index.js";
import { oneOf, UsageError } from "./parse.js";

export type DriftParsed = {
	help: false;
	command: "drift";
	root: string;
	psytogen: string | undefined;
	keep: boolean;
	format: TextOrJson;
};

export const driftCommand = {
	name: "drift",
	summary:
		"replay the recipe beside the project; list each file it changed or lacks",
	options: ["psytogen", "keep", "format"],
	parse(values, args): DriftParsed {
		const [root = ".", ...more] = args;
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		return {
			help: false,
			command: "drift",
			root,
			psytogen: values.psytogen,
			keep: values.keep === true,
			format: oneOf("format", values.format ?? "text", TEXT_OR_JSON),
		};
	},
	run: runDrift,
} satisfies CommandRecord<DriftParsed>;
