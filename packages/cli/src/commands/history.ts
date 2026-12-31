import { personIn } from "../resume.js";
import { runHistory } from "../run.js";
import type { CommandRecord } from "./index.js";
import { oneFlowId, UsageError } from "./parse.js";

export type HistoryParsed = {
	help: false;
	command: "history";
	flowId: string;
	out: string | undefined;
	from: string | undefined;
	by: string | undefined;
	database: string | undefined;
};

export const historyCommand = {
	name: "history",
	summary:
		"a flow instance's recorded history from its journal, as an eval reads it",
	usage:
		"psytogen history <flow id> [--from <next>] [--out <file>] [--by user:<id>] [--database <url>]",
	options: ["from", "out", "by", "database"],
	parse(values, args): HistoryParsed {
		const [flowId, ...more] = args;
		if (flowId === undefined || more.length > 0) {
			throw new UsageError(oneFlowId("history", args, historyCommand.usage));
		}
		if (values.by !== undefined && personIn(values.by) === undefined) {
			throw new UsageError(
				`history's --by must be a person's party id, user:<id>, recorded in the case as who recorded it: ${historyCommand.usage}`,
			);
		}
		if (values.from !== undefined && values.out !== undefined) {
			throw new UsageError(
				`history's --out writes the history whole from its first fact, so it takes no --from: ${historyCommand.usage}`,
			);
		}
		return {
			help: false,
			command: "history",
			flowId,
			out: values.out,
			from: values.from,
			by: values.by,
			database: values.database,
		};
	},
	run: runHistory,
} satisfies CommandRecord<HistoryParsed>;
