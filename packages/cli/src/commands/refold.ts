import { runRefold } from "../run.js";
import type { CommandRecord } from "./index.js";
import { UsageError } from "./parse.js";

export type RefoldParsed = {
	help: false;
	command: "refold";
	apply: boolean;
	database: string | undefined;
};

export const refoldCommand = {
	name: "refold",
	summary: "work out again, from the journals, each instance's row found wrong",
	options: ["apply", "database"],
	parse(values, args): RefoldParsed {
		if (args.length > 0) {
			throw new UsageError(`unexpected argument "${args[0]}"`);
		}
		return {
			help: false,
			command: "refold",
			apply: values.apply ?? false,
			database: values.database,
		};
	},
	run: runRefold,
} satisfies CommandRecord<RefoldParsed>;
