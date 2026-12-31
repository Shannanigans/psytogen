import {
	anyOf,
	anyone,
	hasRole,
	isOwner,
	isStarter,
	rule,
	signedIn,
	// psytogen:rule-imports
} from "@psytogen/flow";
import {
	ADMIN,
	// psytogen:role-imports
} from "../../providers/procedures/roles.ts";
// psytogen:imports

export const mayCreate = rule(anyone);

export const CREATE_REFUSED = {
	reason: (id: string) => `Order ${id}: you may not create it`,
	next: "sign in as someone who may",
};

export const mayRead = rule(anyOf(hasRole(ADMIN), isOwner));

/** The same words whether or not the Order exists. */
export const REFUSED = {
	reason: (id: string) => `Order ${id}: you may not read it`,
	next: "read one you may read",
};

export const mayFollow = rule(anyOf(hasRole(ADMIN), isStarter));

export const FOLLOW_REFUSED = {
	reason: (flow: string) => `${flow}: you may not follow it`,
	next: "follow one you may follow",
};

export const mayList = rule(signedIn);

export const LIST_REFUSED = {
	reason: "listing the flows one started is for a signed-in person",
	next: "sign in, then call it again",
};

export const mayRebuild = rule(hasRole(ADMIN));

export const REBUILD_REFUSED = {
	reason: "rebuilding a read model is for an admin",
	next: "run it as an admin",
};

export const mayListAll = rule(hasRole(ADMIN));

export const LIST_ALL_REFUSED = {
	reason: "listing every row of a read model is for an admin",
	next: "call it as an admin",
};
// psytogen:rules
