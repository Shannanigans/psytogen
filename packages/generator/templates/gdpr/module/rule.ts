import {
	hasRole,
	rule,
	signedIn,
	// psytogen:rule-imports
} from "@psytogen/flow";
import {
	ADMIN,
	// psytogen:role-imports
} from "../../providers/procedures/roles.ts";
// psytogen:imports

export const mayAnswer = rule(signedIn);

export const ANSWER_REFUSED = {
	reason: "a policy is answered by a signed-in person, for themself",
	next: "sign in",
};

export const mayListAll = rule(hasRole(ADMIN));

export const LIST_ALL_REFUSED = {
	reason: "who accepted what is for an admin",
	next: "call it as an admin",
};

export const mayRebuild = rule(hasRole(ADMIN));

export const REBUILD_REFUSED = {
	reason: "rebuilding a read model is for an admin",
	next: "run it as an admin",
};
// psytogen:rules
