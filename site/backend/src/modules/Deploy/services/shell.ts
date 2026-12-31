import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { openShell } from "../gateways/deploy.ts";
import { isOperator } from "../operator.ts";
import { DEPLOY_REFUSED, mayDeploy } from "../rule.ts";

export const shell = service({
	name: "shell",
	description: "Opens the operator's shell in the running server.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!isOperator(caller) && !mayDeploy(caller)) {
				return yield* refuse(DEPLOY_REFUSED.reason, DEPLOY_REFUSED.next);
			}
			yield* openShell();
		}),
});
