import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { prepareHost } from "../gateways/deploy.ts";
import { isOperator } from "../operator.ts";
import { DEPLOY_REFUSED, mayDeploy } from "../rule.ts";

export const prepare = service({
	name: "prepare",
	description:
		"Makes what the server runs on at the host, or brings it up to date with the provider's files: the server, its database, its address.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!isOperator(caller) && !mayDeploy(caller)) {
				return yield* refuse(DEPLOY_REFUSED.reason, DEPLOY_REFUSED.next);
			}
			yield* prepareHost();
		}),
});
