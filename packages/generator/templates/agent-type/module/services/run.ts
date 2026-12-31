import { agentParty, Caller, partyOf, refuse, service } from "@psytogen/flow";
import { agentTypeCut, type AgentTypeInput as Input } from "@psytogen/runtime";
import { Effect, Schema } from "effect";
import { MODEL_NAMES } from "../../../providers/models/names.ts";
import { AgentId } from "../../Agent/decide.ts";
import { load } from "../../Agent/repository.ts";
import { standingOf } from "../../Agent/state.ts";
import { agentRun, begin } from "../../Journal/registry.ts";
import { mayRun, RUN_REFUSED } from "../rule.ts";

const FLOW = "{{Module}}.{{flow}}";

export const {{flow}}Run = service({
	name: "{{flow}}Run",
	description:
		"Starts the agent type {{flow}} once at agent `agent`'s party id, agent:<agent>, where it takes every message the agent's callers send it and never ends idle; refused to a caller mayRun does not admit, for an agent that is not usable, and once a flow has been started there.",
	input: Schema.Struct({ agent: AgentId }),
	run: ({ agent }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayRun(caller)) {
				return yield* refuse(RUN_REFUSED.reason(agent), RUN_REFUSED.next);
			}
			const { state } = yield* load(agent);
			const standing = standingOf(state, MODEL_NAMES);
			if (standing !== "usable") {
				return yield* refuse(
					`agent ${agent} is ${standing}`,
					"configure it, then run it",
					"invalid",
				);
			}
			const at = agentParty(agent);
			const started = yield* begin<Input>(
				FLOW,
				{ id: agent, agent },
				partyOf(caller),
				{ at, cut: agentTypeCut(state.tools) },
			);
			if (!started) {
				if ((yield* agentRun(agent)) === "ended") {
					return yield* refuse(
						`${at} has ended, and a flow is started at an agent's id once`,
						"configure an agent under another id and run that",
						"conflict",
					);
				}
				return yield* refuse(
					`${at} has been started already, and a flow is started at an agent's id once`,
					`send it a message, or stop it with {{flow}}Stop`,
					"conflict",
				);
			}
			return { id: at };
		}),
});
