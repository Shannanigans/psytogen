import {
	anyone,
	rule,
	// psytogen:rule-imports
} from "@psytogen/flow";
// psytogen:imports

export const mayRead = rule(anyone);

export const READ_REFUSED = {
	reason: "you may not read this project's policies",
	next: "ask whoever runs this project to let you",
};

// psytogen:rules
