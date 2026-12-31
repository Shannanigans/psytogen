import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { registry, versionOf } from "../../Policies/registry.ts";
import { type Command, decide } from "../decide.ts";
import type { Fact } from "../facts.ts";
import { append, load } from "../repository.ts";
import { ANSWER_REFUSED, mayAnswer } from "../rule.ts";
import { apply } from "../state.ts";

const Shown = Schema.Struct({ policy: Schema.String, version: Schema.Int });

export const accept = service({
	name: "accept",
	description:
		"Records that the caller accepts policies, each at the version they were shown, which must be the one in force, with the hash of its text, and declines the consents named in declined: all in one commit or none; answered so already, it records nothing more.",
	input: Schema.Struct({
		policies: Schema.Array(Shown),
		declined: Schema.optional(Schema.Array(Shown)),
	}),
	run: ({ policies, declined = [] }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			const user = caller.user;
			if (user === undefined || !mayAnswer(caller)) {
				return yield* refuse(ANSWER_REFUSED.reason, ANSWER_REFUSED.next);
			}
			const now = new Date();
			const commands: Command[] = [];
			for (const [type, shown] of [
				...policies.map((each) => ["accept", each] as const),
				...declined.map((each) => ["decline", each] as const),
			]) {
				const found = versionOf(registry, shown.policy, undefined, now);
				if (found === undefined || found.version.version !== shown.version) {
					return yield* refuse(
						"no such policy, or that version of it is not the one in force",
						"read the policy, and answer the version it answers",
						"not found",
					);
				}
				const { name, asks } = found.policy;
				if (asks === "nothing") {
					return yield* refuse(
						`the policy ${name} asks nothing of anyone`,
						"answer a policy that asks acceptance or consent",
						"invalid",
					);
				}
				if (type === "decline" && asks !== "consent") {
					return yield* refuse(
						`the policy ${name} is no consent, so it cannot be declined`,
						"accept it, or leave it unanswered",
						"invalid",
					);
				}
				if (commands.some((each) => each.policy === name)) {
					return yield* refuse(
						`the policy ${name} is answered twice in one call`,
						"answer each policy once",
						"invalid",
					);
				}
				commands.push({
					type,
					policy: name,
					version: shown.version,
					hash: found.version.hash,
					at: now.toISOString(),
					person: user.id,
				});
			}
			const held = yield* load(user.id);
			const facts: Fact[] = [];
			let state = held.state;
			for (const command of commands) {
				const decided = decide(state, command);
				facts.push(...decided);
				state = decided.reduce(apply, state);
			}
			if (facts.length > 0) yield* append(user.id, facts, held.seq);
			return { policies, declined };
		}),
});
