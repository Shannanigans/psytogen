import { anyOf, rule } from "@psytogen/flow";
// psytogen:imports

/** No caller: a copy holds everybody's data, so its services answer the operator's shell and the schedule, which `isOperator` tells, whatever surface they are offered on. */
export const mayBackUp = rule(anyOf());

export const BACKUP_REFUSED = {
	reason:
		"copies of the database are for whoever runs the project, from its shell",
	next: "run pnpm command backup.<name> there",
};
// psytogen:rules
