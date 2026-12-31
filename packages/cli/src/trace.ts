import type { Trace } from "@psytogen/flow";
import { readTrace, toOtlp } from "@psytogen/flow";

export const TRACE_FORMATS = ["otlp", "json"] as const;

export type TraceFormat = (typeof TRACE_FORMATS)[number];

export type ReadTrace = (
	databaseUrl: string,
	flowId: string,
) => Promise<Trace | undefined>;

export async function traceText(
	flowId: string,
	format: TraceFormat,
	databaseUrl: string,
	read: ReadTrace = readTrace,
): Promise<string | undefined> {
	const trace = await read(databaseUrl, flowId);
	if (trace === undefined) return undefined;
	const value = format === "otlp" ? toOtlp(trace) : trace;
	return `${JSON.stringify(value, null, 2)}\n`;
}
