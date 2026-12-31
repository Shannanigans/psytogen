import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { AgentId, decide } from "../decide.ts";
import { append, load } from "../repository.ts";
import { admits, REFUSED } from "../rule.ts";
import { standingOf } from "../state.ts";

export const retire = service({
	name: "retire",
	description:
		"Retires one agent by its id: its row is kept, marked retired, and it offers no tool.",
	input: Schema.Struct({ id: AgentId }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			const user = caller.user;
			if (user === undefined || !admits(caller)) {
				return yield* refuse(REFUSED.reason(id), REFUSED.next);
			}
			const agent = yield* load(id);
			if (standingOf(agent.state) === "unconfigured") {
				return yield* refuse(
					`agent ${id} is unconfigured`,
					"retire an agent that is configured",
					"not found",
				);
			}
			const facts = yield* Effect.try({
				try: () => decide(agent.state, { type: "retire", id, by: user.id }),
				catch: (error) => ({
					reason: error instanceof Error ? error.message : String(error),
					next: "retire an agent that is not retired",
					kind: "invalid" as const,
				}),
			});
			yield* append(id, facts, agent.seq);
			return { id, seq: agent.seq + facts.length };
		}),
});
