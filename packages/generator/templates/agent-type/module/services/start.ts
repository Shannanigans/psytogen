import { randomUUID } from "node:crypto";
import { Caller, partyOf, refuse, service } from "@psytogen/flow";
import { agentTypeCut, type AgentTypeInput as Input } from "@psytogen/runtime";
import { Effect, Schema } from "effect";
import { talk } from "../../Agent/services/talk.ts";
import { startedFrom } from "../../Journal/from.ts";
import { begin } from "../../Journal/registry.ts";

const FLOW = "{{Module}}.{{flow}}";

export const {{flow}}Start = service({
	name: "{{flow}}Start",
	description:
		"Starts a conversation of the agent type {{flow}} with an agent that answers its caller, its tools the ones that agent is configured with, under an id it makes; its caller is its starter, whose alone its messages and its end are.",
	input: Schema.Struct({ agent: Schema.String, from: startedFrom }),
	run: ({ agent, from }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			const cut = agentTypeCut(yield* talk.run({ id: agent }));
			const id = randomUUID();
			const started = yield* begin<Input>(
				FLOW,
				{ id, agent },
				partyOf(caller),
				{ from, cut },
			);
			if (!started) {
				return yield* refuse(
					`a conversation ${id} is already started`,
					"start it again",
				);
			}
			return { id };
		}),
});
