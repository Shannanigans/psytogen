import { runTrace } from "../run.js";
import { TRACE_FORMATS, type TraceFormat } from "../trace.js";
import type { CommandRecord } from "./index.js";
import { oneFlowId, oneOf, UsageError } from "./parse.js";

export type TraceParsed = {
	help: false;
	command: "trace";
	flowId: string;
	format: TraceFormat;
	out: string | undefined;
	database: string | undefined;
};

export const traceCommand = {
	name: "trace",
	summary:
		"a flow instance's trace, read from its journal: OTLP/JSON or a span tree",
	usage:
		"psytogen trace <flow id> [--out <file>] [--format otlp|json] [--database <url>]",
	options: ["out", "format", "database"],
	parse(values, args): TraceParsed {
		const [flowId, ...more] = args;
		if (flowId === undefined || more.length > 0) {
			throw new UsageError(oneFlowId("trace", args, traceCommand.usage));
		}
		return {
			help: false,
			command: "trace",
			flowId,
			format: oneOf("format", values.format ?? "otlp", TRACE_FORMATS),
			out: values.out,
			database: values.database,
		};
	},
	run: runTrace,
} satisfies CommandRecord<TraceParsed>;
