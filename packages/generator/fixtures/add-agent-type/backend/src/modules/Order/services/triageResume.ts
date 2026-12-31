import { service } from "@psytogen/flow";
import { admitSignal } from "@psytogen/runtime";
import { Effect, Schema } from "effect";
import { AgentId } from "../../Agent/decide.ts";
import { MAX_SIGNAL_BYTES } from "../../Journal/limits.ts";
import { agentHolding, send } from "../../Journal/registry.ts";
import { mayRun } from "../rule.ts";

const FLOW = "Order.triage";

export const triageResume = service({
	name: "triageResume",
	description:
		"Resumes the agent type triage held at agent `agent`'s party id, over its budget, by its retry, admitted by mayRun, the rule of who runs it, in place of the retry's answer; its spend begins again. Refused to a caller mayRun does not admit, where no triage runs there, and where it is not held.",
	input: Schema.Struct({ agent: AgentId }),
	run: ({ agent }) =>
		Effect.gen(function* () {
			return yield* admitSignal(
				{ flow: FLOW, id: agent, name: "retry", payload: {} },
				{ maxBytes: MAX_SIGNAL_BYTES, holding: agentHolding, send },
				{ admits: mayRun },
			);
		}),
});
