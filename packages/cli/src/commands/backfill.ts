import { runBackfill } from "../run.js";
import type { CommandRecord } from "./index.js";
import { UsageError } from "./parse.js";

export type BackfillParsed = {
	help: false;
	command: "backfill";
	database: string | undefined;
};

export const backfillCommand = {
	name: "backfill",
	summary: "read the facts already recorded for whose personal data they hold",
	options: ["database"],
	parse(values, args): BackfillParsed {
		if (args.length > 0) {
			throw new UsageError(`unexpected argument "${args[0]}"`);
		}
		return {
			help: false,
			command: "backfill",
			database: values.database,
		};
	},
	run: runBackfill,
} satisfies CommandRecord<BackfillParsed>;
