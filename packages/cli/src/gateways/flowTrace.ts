import { gateway } from "@psytogen/flow";
import { journalRead } from "../journal-read.js";
import { type TraceFormat, traceText } from "../trace.js";

export const flowTrace = gateway(
	(flowId: string, format: TraceFormat, databaseUrl: string) =>
		journalRead(databaseUrl, () => traceText(flowId, format, databaseUrl)),
	{ sends: false, reaches: "Postgres" },
);
