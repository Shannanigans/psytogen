import {
	anyOf,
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

export const mayErasePerson = rule(hasRole(ADMIN));

export const ERASE_PERSON_REFUSED = {
	reason: "erasing a person is for an admin",
	next: "ask an admin",
};

export const mayExport = rule(signedIn);

export const EXPORT_REFUSED = {
	reason: "a person is handed their own data, signed in",
	next: "sign in",
};

export const mayExportPerson = rule(hasRole(ADMIN));

export const EXPORT_PERSON_REFUSED = {
	reason: "another person's data is for an admin, asking for it themself",
	next: "ask an admin",
};

export const mayAsk = rule(signedIn);

export const ASK_REFUSED = {
	reason: "a person asks to be erased, signed in, for themself",
	next: "sign in",
};

export const mayReadRequests = rule(hasRole(ADMIN));

export const REQUESTS_REFUSED = {
	reason: "the requests to be erased are for an admin",
	next: "ask an admin",
};

/** No caller: a service of the walk's is run by the walk's own steps, which `isWalk` tells, whatever surface it is offered on. */
export const mayRunWalk = rule(anyOf());

export const WALK_REFUSED = {
	reason: "this is a step of the walk that erases who asked to be",
	next: "ask to be erased, or have an admin erase the person",
};

export const UNKNOWN_YET = {
	reason: "some of what is kept does not say yet whose it is",
	next: "ask whoever runs this project to read why in the server's log, then try again",
};
// psytogen:rules
