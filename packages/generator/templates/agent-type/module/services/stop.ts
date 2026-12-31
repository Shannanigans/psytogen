import { service } from "@psytogen/flow";
import { admitSignal } from "@psytogen/runtime";
import { Effect, Schema } from "effect";
import { AgentId } from "../../Agent/decide.ts";
import { MAX_SIGNAL_BYTES } from "../../Journal/limits.ts";
import { agentHolding, send } from "../../Journal/registry.ts";
import { mayRun } from "../rule.ts";

const FLOW = "{{Module}}.{{flow}}";

export const {{flow}}Stop = service({
	name: "{{flow}}Stop",
	description:
		"Stops the agent type {{flow}} running at agent `agent`'s party id by its end, admitted by mayRun, the rule of who runs it, in place of the end's answer; refused to a caller mayRun does not admit, and where no {{flow}} runs there.",
	input: Schema.Struct({ agent: AgentId }),
	run: ({ agent }) =>
		Effect.gen(function* () {
			return yield* admitSignal(
				{ flow: FLOW, id: agent, name: "end", payload: {} },
				{ maxBytes: MAX_SIGNAL_BYTES, holding: agentHolding, send },
				{ admits: mayRun },
			);
		}),
});
