import {
	anyone,
	rule,
	// psytogen:rule-imports
} from "@psytogen/flow";
// psytogen:imports

export const mayCreate = rule(anyone);

export const CREATE_REFUSED = {
	reason: (id: string) => `Waitlist ${id}: you may not create it`,
	next: "ask whoever runs this project to let you",
};
// psytogen:rules

export const mayLeave = rule(anyone);

export const LEAVE_REFUSED = {
	reason: "you may not take an address off the waitlist",
	next: "ask whoever runs this project to let you",
};
