import {
	Caller,
	flowOn,
	partyOf,
	refuse,
	service,
	startIdProblem,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { begin, starterOf } from "../../Journal/registry.ts";
import { decide } from "../decide.ts";
import { append, load } from "../repository.ts";
import { CREATE_REFUSED, mayCreate } from "../rule.ts";
import { sampleCreate } from "../samples.ts";

const FLOW = "{{Module}}.{{flow}}";

export const TAKEN = {
	reason: (id: string) => `{{Module}} ${id} is taken`,
	next: "create it under another id",
};

export const {{flow}}Start = service({
	name: "{{flow}}Start",
	description:
		"Creates one {{Module}} under an id nothing holds, its caller its owner, and begins its {{flow}} in the same commit.",
	input: Schema.Struct({ id: Schema.String.check(Schema.isMinLength(1)) }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayCreate(caller)) {
				return yield* refuse(CREATE_REFUSED.reason(id), CREATE_REFUSED.next);
			}
			if ((yield* starterOf(FLOW, id)) !== undefined) {
				return yield* refuse(TAKEN.reason(id), TAKEN.next, "conflict");
			}
			const record = yield* load(id);
			if (record.state.id !== null) {
				return yield* refuse(TAKEN.reason(id), TAKEN.next, "conflict");
			}
			const problem = startIdProblem(flowOn(FLOW, id));
			if (problem !== undefined) {
				return yield* refuse(
					`the id "${id}" cannot be a flow's: ${problem}`,
					"create it under an id of another form",
					"invalid",
				);
			}
			const facts = yield* Effect.try({
				try: () => decide(record.state, sampleCreate(id, caller.user?.id)),
				catch: (error) => ({
					reason: error instanceof Error ? error.message : String(error),
					next: "send a command its decide takes",
					kind: "invalid" as const,
				}),
			});
			yield* append(id, facts, record.seq);
			yield* begin(FLOW, { id }, partyOf(caller));
			return facts.length;
		}),
});
