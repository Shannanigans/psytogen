import {
	rule,
	signedIn,
	// psytogen:rule-imports
} from "@psytogen/flow";
// psytogen:imports

export const mayKeep = rule(signedIn);

export const KEEP_REFUSED = {
	reason:
		"a file is kept for a person signed in, or by an agent for the person it acts for",
	next: "sign in",
};

/** Said alike to whoever asks for a file they do not keep, signed in or not. */
export const NOT_KEPT = {
	reason: "the caller keeps no such file",
	next: "sign in as the person who keeps it",
};

// psytogen:rules
