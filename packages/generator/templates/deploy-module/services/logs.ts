import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { readLog } from "../gateways/deploy.ts";
import { isOperator } from "../operator.ts";
import { DEPLOY_REFUSED, mayDeploy } from "../rule.ts";

export const logs = service({
	name: "logs",
	description: "Prints the log of the latest deployment, one that failed too.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!isOperator(caller) && !mayDeploy(caller)) {
				return yield* refuse(DEPLOY_REFUSED.reason, DEPLOY_REFUSED.next);
			}
			yield* readLog();
		}),
});
