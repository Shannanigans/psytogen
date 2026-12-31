import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { missingOnHost, putLive } from "../gateways/deploy.ts";
import { isOperator } from "../operator.ts";
import { DEPLOY_REFUSED, mayDeploy } from "../rule.ts";

export const live = service({
	name: "live",
	description:
		"Puts this directory live: built, its steps run, then served. Refused, nothing sent, while the host lacks a setting a start needs.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!isOperator(caller) && !mayDeploy(caller)) {
				return yield* refuse(DEPLOY_REFUSED.reason, DEPLOY_REFUSED.next);
			}
			const missing = yield* missingOnHost();
			if (missing.length > 0) {
				return yield* refuse(
					`the host does not hold ${missing.join(", ")}`,
					"set each there: deploy/README.md says what to give it, and what to do with one the project does not use",
					"unavailable",
				);
			}
			yield* putLive();
		}),
});
