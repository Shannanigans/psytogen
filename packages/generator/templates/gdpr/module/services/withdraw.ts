import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { registry } from "../../Policies/registry.ts";
import { decide } from "../decide.ts";
import { append, load } from "../repository.ts";
import { ANSWER_REFUSED, mayAnswer } from "../rule.ts";

export const withdraw = service({
	name: "withdraw",
	description:
		"Records that the caller withdraws a consent they gave; withdrawn already, it records nothing more. A policy that asks acceptance, such as terms, is not withdrawn.",
	input: Schema.Struct({ policy: Schema.String }),
	run: ({ policy }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			const user = caller.user;
			if (user === undefined || !mayAnswer(caller)) {
				return yield* refuse(ANSWER_REFUSED.reason, ANSWER_REFUSED.next);
			}
			const stated = registry.find((each) => each.name === policy);
			if (stated === undefined) {
				return yield* refuse(
					"no such policy",
					"name a consent you gave",
					"not found",
				);
			}
			if (stated.asks !== "consent") {
				return yield* refuse(
					`the policy ${stated.name} is no consent, so it cannot be withdrawn`,
					"withdraw a policy that asks consent",
					"invalid",
				);
			}
			const held = yield* load(user.id);
			const facts = yield* Effect.try({
				try: () =>
					decide(held.state, {
						type: "withdraw",
						policy: stated.name,
						at: new Date().toISOString(),
						person: user.id,
					}),
				catch: (error) => ({
					reason: error instanceof Error ? error.message : String(error),
					next: "withdraw a consent you gave",
					kind: "invalid" as const,
				}),
			});
			if (facts.length > 0) yield* append(user.id, facts, held.seq);
			return { policy: stated.name };
		}),
});
