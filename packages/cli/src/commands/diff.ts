import { runDiff } from "../run.js";
import type { CommandRecord } from "./index.js";
import { type MappingParsed, mappingOf } from "./parse.js";

export const diffCommand = {
	name: "diff",
	summary:
		"the manifest at two commits and the difference from a to b, as a map",
	with: ["mapping-options", "settings"],
	usage: "psytogen diff <ref-a> <ref-b> [root]",
	options: ["service", "include", "external", "reader", "format", "out"],
	parse: (values, args): MappingParsed =>
		mappingOf("diff", values, args, diffCommand.usage),
	run: runDiff,
} satisfies CommandRecord<MappingParsed>;
