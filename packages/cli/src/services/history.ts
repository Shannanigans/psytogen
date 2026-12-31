import { refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { flowHistory } from "../gateways/flowHistory.js";
import { flowHistoryWhole } from "../gateways/flowHistoryWhole.js";
import { outFile } from "../gateways/outFile.js";
import { segmentAt } from "../gateways/segmentAt.js";
import { NO_FLOW } from "../journal-read.js";

export const history = service({
	name: "history",
	description:
		"A flow instance's recorded history read from its journal a page at a time, in the form an eval reads, written whole to a file when one is named, and which segment of its thread it is where that has more than one.",
	input: Schema.Struct({
		flowId: Schema.String,
		database: Schema.String,
		out: Schema.optional(Schema.String),
		from: Schema.optional(Schema.String),
		by: Schema.optional(Schema.String),
	}),
	run: ({ flowId, database, out, from, by }) =>
		Effect.gen(function* () {
			if (out !== undefined) {
				const whole = yield* flowHistoryWhole(flowId, database, by);
				const segment = yield* segmentAt(database, flowId);
				yield* outFile(out, whole);
				return { text: "", segment };
			}
			const page = yield* flowHistory(flowId, database, { from, by });
			if (page === undefined) {
				return yield* refuse(NO_FLOW.reason(flowId), NO_FLOW.next, "not found");
			}
			if (typeof page !== "string") {
				return yield* refuse(
					page.refused,
					"give the next a page printed",
					"not found",
				);
			}
			return { text: page, segment: yield* segmentAt(database, flowId) };
		}),
});
