import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { missingOnHost } from "../gateways/deploy.ts";
import { isOperator } from "../operator.ts";
import { DEPLOY_REFUSED, mayDeploy } from "../rule.ts";

export const missing = service({
	name: "missing",
	description:
		"Answers the settings a start needs and the host does not hold, by name.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!isOperator(caller) && !mayDeploy(caller)) {
				return yield* refuse(DEPLOY_REFUSED.reason, DEPLOY_REFUSED.next);
			}
			return { missing: yield* missingOnHost() };
		}),
});
