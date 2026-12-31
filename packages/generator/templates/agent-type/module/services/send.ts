import {
	Caller,
	flowOn,
	refuse,
	service,
	stageMessage,
	startIdProblem,
} from "@psytogen/flow";
import {
	AgentTypeMessage,
	ENDED_REFUSED,
	filesProblem,
	weightProblem,
} from "@psytogen/runtime";
import { Effect, Schema } from "effect";
import { MAX_SIGNAL_BYTES } from "../../Journal/limits.ts";
import { endOf, starterOf } from "../../Journal/registry.ts";
import { MESSAGE_REFUSED, mayMessage } from "../rule.ts";
// psytogen:imports

export const {{flow}}Send = service({
	name: "{{flow}}Send",
	description:
		"Sends the conversation of the agent type {{flow}} a message from its starter, to the conversation's party; another caller is refused in the same words whether or not the conversation is there, a message weighing more than MAX_SIGNAL_BYTES and one to a conversation that has ended as a signal is, and one naming a file that is not the caller's own, or any file where the project keeps none.",
	input: Schema.Struct({ id: Schema.String, payload: AgentTypeMessage }),
	run: ({ id, payload }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			const at = flowOn(FLOW, id);
			const problem = startIdProblem(at);
			if (problem !== undefined) {
				return yield* refuse(
					`the id "${id}" cannot be a conversation's: ${problem}`,
					"send it to the id its start took",
					"invalid",
				);
			}
			const heavy = weightProblem(payload, MAX_SIGNAL_BYTES);
			if (heavy !== undefined) {
				return yield* refuse(heavy.reason, heavy.next, "invalid");
			}
			const started = yield* starterOf(FLOW, id);
			if (!mayMessage(caller, { starter: started?.by })) {
				return yield* refuse(MESSAGE_REFUSED.reason(at), MESSAGE_REFUSED.next);
			}
			const ended = yield* endOf(FLOW, id);
			if (ended !== undefined) {
				return yield* refuse(
					ENDED_REFUSED.reason(ended.id, ended.end),
					ENDED_REFUSED.next,
					"conflict",
				);
			}
			const unsent = filesProblem(payload, {
				// psytogen:files
			});
			if (unsent !== undefined) {
				return yield* refuse(unsent.reason, unsent.next, "invalid");
			}
			yield* Effect.orDie(stageMessage(`flow:${at}`, "message", payload));
		}),
});

const FLOW = "{{Module}}.{{flow}}";
