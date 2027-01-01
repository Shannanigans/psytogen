import {
	anyone,
	rule,
	// psytogen:rule-imports
} from "@psytogen/flow";
// psytogen:imports

export const mayJoin = rule(anyone);

export const JOIN_REFUSED = {
	reason: "you may not join the mailing list",
	next: "ask whoever runs this project to let you",
};

/** One wording for a link altered, made to take an address off, used, past its days or taken off. */
export const LINK_SPENT = {
	reason: "this link no longer confirms an address",
	next: "ask for another",
	kind: "invalid",
} as const;
// psytogen:rules
