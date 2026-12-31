import { anyOf, rule } from "@psytogen/flow";
// psytogen:imports

/** No caller: a deploy is the operator's, told by `isOperator`, whatever surface a service here is offered on. */
export const mayDeploy = rule(anyOf());

export const DEPLOY_REFUSED = {
	reason: "a deploy is for whoever runs the project, from a shell",
	next: "run pnpm command deploy.<name> there",
};
// psytogen:rules
