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
import type { Input } from "../flows/answer.ts";
import { query } from "./query.ts";

const FLOW = "{{Module}}.answer";

export const answerStart = service({
	name: "answerStart",
	description:
		"Starts an answer to one question, asked of a model over the corpus's documents its caller may read.",
	input: Schema.Struct({
		id: Schema.String.check(Schema.isMinLength(1)),
		question: atMost(Schema.String, FLOWS[FLOW].QUESTION),
		from: startedFrom,
	}),
	run: ({ id, question, from }) =>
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
					`the answer ${id} is taken`,
					"start it under another id",
					"conflict",
				);
			}
			const started = yield* begin<Input>(
				FLOW,
				{ id, question, scope },
				partyOf(caller),
				{ from },
			);
			return { id: flowOn(FLOW, id), started };
		}),
});
