import { refuse, service, stageMessage } from "@psytogen/flow";
import {
	AgentTypeMessage,
	filesProblem,
	weightProblem,
} from "@psytogen/runtime";
import { Effect, Schema } from "effect";
import { MAX_SIGNAL_BYTES } from "../../Journal/limits.ts";
import { agentRun } from "../../Journal/registry.ts";
import { AgentId } from "../decide.ts";
import { talk } from "./talk.ts";
// psytogen:imports

export const send = service({
	name: "send",
	description:
		"Sends agent `id` a message from its caller, to its party id agent:<id>, where an agent type started there takes it; refused to a caller the agent's callers do not hold as talk refuses, a message weighing more than MAX_SIGNAL_BYTES as a signal is, where no flow runs at its id, and a message naming a file that is not the caller's own, or any file where the project keeps none.",
	input: Schema.Struct({ id: AgentId, payload: AgentTypeMessage }),
	run: ({ id, payload }) =>
		Effect.gen(function* () {
			yield* talk.run({ id });
			const heavy = weightProblem(payload, MAX_SIGNAL_BYTES);
			if (heavy !== undefined) {
				return yield* refuse(heavy.reason, heavy.next, "invalid");
			}
			const run = yield* agentRun(id);
			if (run === "none") {
				return yield* refuse(
					`agent:${id} is not running`,
					"ask an admin to run it",
					"conflict",
				);
			}
			if (run === "ended") {
				return yield* refuse(
					`agent:${id} has ended, and an agent's id runs once`,
					"ask an admin to run an agent under another id",
					"conflict",
				);
			}
			const unsent = filesProblem(payload, {
				// psytogen:files
			});
			if (unsent !== undefined) {
				return yield* refuse(unsent.reason, unsent.next, "invalid");
			}
			yield* Effect.orDie(stageMessage(`agent:${id}`, "message", payload));
		}),
});
