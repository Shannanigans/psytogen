import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { MODEL_NAMES } from "../../../providers/models/names.ts";
import { ADMIN, ROLES } from "../../../providers/procedures/roles.ts";
import { AgentId, decide } from "../decide.ts";
import { append, load } from "../repository.ts";
import { admits, REFUSED } from "../rule.ts";
import type { State } from "../state.ts";
// psytogen:configure-imports

export const PROJECT: { readonly models?: readonly string[] } = {
	models: MODEL_NAMES,
	// psytogen:configure-models
};

const Names = Schema.Array(Schema.String.check(Schema.isMinLength(1))).check(
	Schema.isMaxLength(64),
);

export const configure = service({
	name: "configure",
	description:
		"Records one agent's configuration by its id: its persona, model, tools, delegates, responsibilities, callers, the addresses it answers, and role, the one its tools act under when its agent type acts for itself: any listed one granted by an admin, else one the caller holds.",
	input: Schema.Struct({
		id: AgentId,
		persona: Schema.String,
		model: Schema.String,
		tools: Names,
		delegates: Schema.optional(Names),
		responsibilities: Schema.optional(Schema.String),
		role: Schema.optional(Schema.String),
		callers: Names,
	}),
	run: (input) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			const user = caller.user;
			if (user === undefined || !admits(caller)) {
				return yield* refuse(REFUSED.reason(input.id), REFUSED.next);
			}
			if (input.role !== undefined && !ROLES.includes(input.role)) {
				return yield* refuse(
					`the role given is not one of this project's (${ROLES.join(", ")})`,
					"give one of them, or none",
					"invalid",
				);
			}
			if (
				input.role !== undefined &&
				user.role !== ADMIN &&
				input.role !== user.role
			) {
				return yield* refuse(
					`an agent is granted ${input.role} by an admin or by a person holding it`,
					"give a role you hold, or none, or ask an admin",
					"forbidden",
				);
			}
			const agent = yield* load(input.id);
			const delegates = new Map<string, State>();
			for (const name of input.delegates ?? []) {
				delegates.set(name, (yield* load(name)).state);
			}
			const facts = yield* Effect.try({
				try: () =>
					decide(
						agent.state,
						{ ...input, type: "configure", by: user.id },
						delegates,
						PROJECT.models,
					),
				catch: (error) => ({
					reason: error instanceof Error ? error.message : String(error),
					next: "send a configuration its decide takes",
					kind: "invalid" as const,
				}),
			});
			yield* append(input.id, facts, agent.seq);
			return { id: input.id, seq: agent.seq + facts.length };
		}),
});
