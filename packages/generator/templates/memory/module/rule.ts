import {
	hasRole,
	rule,
	// psytogen:rule-imports
} from "@psytogen/flow";
import {
	ADMIN,
	// psytogen:role-imports
} from "../../providers/procedures/roles.ts";

export const mayRebuild = rule(hasRole(ADMIN));

export const REBUILD_REFUSED = {
	reason: "rebuilding a read model is for an admin",
	next: "run it as an admin",
};
// psytogen:rules
