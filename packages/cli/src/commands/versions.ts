import { TEXT_OR_JSON, type TextOrJson } from "../inputs.js";
import { runVersions } from "../run.js";
import type { CommandRecord } from "./index.js";
import { oneOf, UsageError } from "./parse.js";

export type VersionsParsed = {
	help: false;
	command: "versions";
	root: string;
	format: TextOrJson;
	database: string | undefined;
};

export const versionsCommand = {
	name: "versions",
	summary:
		"the journal's facts and each flow's open and failed instances by version",
	options: ["database", "format"],
	parse(values, args): VersionsParsed {
		const [root = ".", ...more] = args;
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		return {
			help: false,
			command: "versions",
			root,
			format: oneOf("format", values.format ?? "text", TEXT_OR_JSON),
			database: values.database,
		};
	},
	run: runVersions,
} satisfies CommandRecord<VersionsParsed>;
