import {
	hasRole,
	isListed,
	rule,
	// psytogen:rule-imports
} from "@psytogen/flow";
import {
	{{ROLE}},
	// psytogen:role-imports
} from "../../providers/procedures/roles.ts";

export const admits = rule(hasRole({{ROLE}}));

export const mayRead = admits;

/** The same words whether or not the agent exists. */
export const REFUSED = {
	reason: (_id?: string) =>
		`the agents are for a person holding the role {{held}}`,
	next: "ask an admin for the role",
};

export const mayTalk = rule(isListed);

/** The same words whether the agent is unknown, retired or not theirs. */
export const TALK_REFUSED = {
	reason: (id: string) => `the agent ${id} does not answer you`,
	next: "ask an admin to add you, or a role you hold, to the agent's callers",
};

export const mayRebuild = rule(hasRole(ADMIN));

export const REBUILD_REFUSED = {
	reason: "rebuilding a read model is for an admin",
	next: "run it as an admin",
};
// psytogen:rules
