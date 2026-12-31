import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { registry } from "../../Policies/registry.ts";
import { answersOf } from "../answers.ts";
import { inForceOf, isStopped, owedOf } from "../owed.ts";
import { ANSWER_REFUSED, mayAnswer } from "../rule.ts";

export const owed = service({
	name: "owed",
	description:
		"Lists the policies in force the caller is still to answer: each one's name, what it asks, its version, and whether they answered an earlier one; whether what needs a sign-in is refused them until they do; and every policy in force, with the version of it they accept now, null for none.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			const user = caller.user;
			if (user === undefined || !mayAnswer(caller)) {
				return yield* refuse(ANSWER_REFUSED.reason, ANSWER_REFUSED.next);
			}
			const answers = yield* answersOf(user.id);
			const now = new Date();
			const owed = owedOf(registry, answers, now);
			return {
				owed,
				stopped: isStopped(owed),
				policies: inForceOf(registry, answers, now),
			};
		}),
});
