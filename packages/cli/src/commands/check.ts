import { runCheck } from "../run.js";
import type { CommandRecord } from "./index.js";
import { type MappingParsed, mappingOf } from "./parse.js";

export const checkCommand = {
	name: "check",
	summary:
		"run the extractor, the reader and the checker; print every deviation",
	with: ["mapping-options", "settings"],
	options: ["service", "include", "external", "reader", "format", "out"],
	parse: (values, args) => mappingOf("check", values, args),
	run: runCheck,
} satisfies CommandRecord<MappingParsed>;
