import { partyIn } from "@psytogen/flow";
import { runEnd } from "../run.js";
import type { CommandRecord } from "./index.js";
import { oneFlowId, UsageError } from "./parse.js";

export type EndParsed = {
	help: false;
	command: "end";
	flowId: string;
	reason: string;
	by: string | undefined;
	database: string | undefined;
};

export const endCommand = {
	name: "end",
	summary: "end a flow instance for good, recording who ended it and why",
	usage:
		"psytogen end <flow id> --reason <text> [--by <party id>] [--database <url>]",
	options: ["reason", "by", "database"],
	parse(values, args): EndParsed {
		const [flowId, ...more] = args;
		if (flowId === undefined || more.length > 0) {
			throw new UsageError(oneFlowId("end", args, endCommand.usage));
		}
		if (values.reason === undefined || values.reason === "") {
			throw new UsageError(`end needs --reason <text>: ${endCommand.usage}`);
		}
		if (values.by !== undefined && partyIn(values.by) === undefined) {
			throw new UsageError(
				`end's --by must be a party id, <kind>:<name> such as user:<id>: ${endCommand.usage}`,
			);
		}
		return {
			help: false,
			command: "end",
			flowId,
			reason: values.reason,
			by: values.by,
			database: values.database,
		};
	},
	run: runEnd,
} satisfies CommandRecord<EndParsed>;
