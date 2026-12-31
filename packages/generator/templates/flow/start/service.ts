import {
	Caller,
	flowOn,
	partyOf,
	refuse,
	service,
	startIdProblem,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { begin } from "../../Journal/registry.ts";
import type { Input } from "../flows/{{flow}}.ts";
import { load, ownerOf } from "../repository.ts";
import { mayStart, START_REFUSED } from "../rule.ts";

const FLOW = "{{Module}}.{{flow}}";

export const {{flow}}Start = service({
	name: "{{flow}}Start",
	description:
		"Begins the flow {{flow}} on one {{Module}} the module's rule lets its caller start, and refuses an id no {{Module}} is created under.",
	input: Schema.Struct({ id: Schema.String.check(Schema.isMinLength(1)) }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayStart(caller, { owner: yield* ownerOf(id) })) {
				return yield* refuse(START_REFUSED.reason(id), START_REFUSED.next);
			}
			if ((yield* load(id)).state.id === null) {
				return yield* refuse(
					`{{Module}} ${id} is not created`,
					"create it first",
					"not found",
				);
			}
			const problem = startIdProblem(flowOn(FLOW, id));
			if (problem !== undefined) {
				return yield* refuse(
					`the id "${id}" cannot be a flow's: ${problem}`,
					"start it under an id of another form",
					"invalid",
				);
			}
			const started = yield* begin<Input>(FLOW, { id }, partyOf(caller));
			return { id: flowOn(FLOW, id), started };
		}),
});
