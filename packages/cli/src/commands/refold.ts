import { TEXT_OR_JSON, type TextOrJson } from "../inputs.js";
import { runRefold } from "../run.js";
import type { CommandRecord } from "./index.js";
import { oneOf, UsageError } from "./parse.js";

export type RefoldParsed = {
	help: false;
	command: "refold";
	apply: boolean;
	database: string | undefined;
	format: TextOrJson;
};

export const refoldCommand = {
	name: "refold",
	summary: "work out again, from the journals, each instance's row found wrong",
	options: ["apply", "database", "format"],
	parse(values, args): RefoldParsed {
		if (args.length > 0) {
			throw new UsageError(`unexpected argument "${args[0]}"`);
		}
		return {
			help: false,
			command: "refold",
			apply: values.apply ?? false,
			database: values.database,
			format: oneOf("format", values.format ?? "text", TEXT_OR_JSON),
		};
	},
	run: runRefold,
} satisfies CommandRecord<RefoldParsed>;
