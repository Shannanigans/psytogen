import {
	Caller,
	flowOn,
	partyOf,
	refuse,
	service,
	startIdProblem,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { startedFrom } from "../../Journal/from.ts";
import { atMost, FLOWS } from "../../Journal/limits.ts";
import { begin, starterOf } from "../../Journal/registry.ts";
import type { Input } from "../flows/bench.ts";
import { query } from "./query.ts";

const FLOW = "{{Module}}.bench";

export const benchStart = service({
	name: "benchStart",
	description:
		"Starts a benchmark of the corpus's retrieval: each query searched among the documents named, its hits scored.",
	input: Schema.Struct({
		id: Schema.String.check(Schema.isMinLength(1)),
		documents: atMost(Schema.Array(Schema.String), FLOWS[FLOW].DOCUMENTS),
		queries: atMost(
			Schema.Array(
				Schema.Struct({
					id: Schema.String,
					text: atMost(Schema.String, FLOWS[FLOW].QUERY),
				}),
			),
			FLOWS[FLOW].QUERIES,
		),
		from: startedFrom,
	}),
	run: ({ id, documents, queries, from }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			const scope = yield* query.run({});
			const problem = startIdProblem(flowOn(FLOW, id));
			if (problem !== undefined) {
				return yield* refuse(
					`the id "${id}" cannot be a flow's: ${problem}`,
					"start it under an id of another form",
					"invalid",
				);
			}
			if ((yield* starterOf(FLOW, id)) !== undefined) {
				return yield* refuse(
					`the benchmark ${id} is taken`,
					"start it under another id",
					"conflict",
				);
			}
			const started = yield* begin<Input>(
				FLOW,
				{ id, documents, queries, scope },
				partyOf(caller),
				{ from },
			);
			return { id: flowOn(FLOW, id), started };
		}),
});
