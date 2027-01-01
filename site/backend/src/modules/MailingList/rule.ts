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

export const mayIssue = rule(({ source }) => source === "command");

export const ISSUE_REFUSED = {
	reason: "an issue is sent from a terminal alone",
	next: "run pnpm command mailingList.issue there",
};

/** One wording for a link altered, made to take an address off, used, past its days or taken off. */
export const LINK_SPENT = {
	reason: "this link no longer confirms an address",
	next: "ask for another",
	kind: "invalid",
} as const;

export const mayCrawl = rule(anyone);

export const CRAWL_REFUSED = {
	reason: "you may not read this site's crawl files",
	next: "ask whoever runs this project to let you",
};
// psytogen:rules
