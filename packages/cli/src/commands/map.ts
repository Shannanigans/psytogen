import { runMap } from "../run.js";
import type { CommandRecord } from "./index.js";
import { type MappingParsed, mappingOf } from "./parse.js";

export const mapCommand = {
	name: "map",
	summary: "write the manifest, its text render and site map, or its page",
	with: ["mapping-options", "settings"],
	options: [
		"service",
		"include",
		"external",
		"reader",
		"format",
		"out",
		"around",
	],
	parse: (values, args) => mappingOf("map", values, args),
	run: runMap,
} satisfies CommandRecord<MappingParsed>;
