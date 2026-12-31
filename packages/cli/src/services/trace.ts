import { refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { flowTrace } from "../gateways/flowTrace.js";
import { outFile } from "../gateways/outFile.js";
import { segmentAt } from "../gateways/segmentAt.js";
import { NO_FLOW } from "../journal-read.js";
import { TRACE_FORMATS } from "../trace.js";

export const trace = service({
	name: "trace",
	description:
		"A flow instance's trace read from its journal, as OTLP/JSON or a span tree, written to a file when one is named, and which segment of its thread it is where that has more than one.",
	input: Schema.Struct({
		flowId: Schema.String,
		format: Schema.Literals(TRACE_FORMATS),
		database: Schema.String,
		out: Schema.optional(Schema.String),
	}),
	run: ({ flowId, format, database, out }) =>
		Effect.gen(function* () {
			const text = yield* flowTrace(flowId, format, database);
			if (text === undefined) {
				return yield* refuse(NO_FLOW.reason(flowId), NO_FLOW.next, "not found");
			}
			const segment = yield* segmentAt(database, flowId);
			if (out !== undefined) yield* outFile(out, text);
			return { text, segment };
		}),
});
