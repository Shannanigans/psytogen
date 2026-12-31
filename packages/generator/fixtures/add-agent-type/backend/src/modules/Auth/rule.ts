import {
	anyOf,
	hasRole,
	isOwner,
	rule,
	signedIn,
	// psytogen:rule-imports
} from "@psytogen/flow";
import {
	ADMIN,
	// psytogen:role-imports
} from "../../providers/procedures/roles.ts";

export const mayAskMe = rule(signedIn);

export const ASK_ME_REFUSED = {
	reason: "reading one's own email is for a signed-in person",
	next: "sign in, then call it again",
};

export const mayMarkActive = rule(signedIn);

export const MARK_ACTIVE_REFUSED = {
	reason: "keeping one's own last active day is for a signed-in person",
	next: "sign in, then call it again",
};

export const mayIssueKey = rule(isOwner);

export const ISSUE_KEY_REFUSED = {
	reason: "issuing a key is for that user alone",
	next: "issue a key for yourself",
};

export const mayHoldKeys = rule(anyOf(isOwner, hasRole(ADMIN)));

export const HOLD_KEYS_REFUSED = {
	reason: "listing or revoking keys is for their holder, or an admin",
	next: "ask the holder or an admin",
};

export const mayReadInbox = rule(signedIn);

export const INBOX_REFUSED = {
	reason: "an inbox is a signed-in person's own",
	next: "sign in, then call it again",
};
// psytogen:rules
