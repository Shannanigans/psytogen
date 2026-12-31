import type { Escalation } from "@psytogen/runtime";
import { navigate } from "../../../providers/pages/navigate.ts";
import { delegate } from "../../Agent/delegate.ts";
// psytogen:imports

export const TOOLS = [
	delegate,
	navigate,
	// psytogen:tools
];

// By tool name, the rule its service asks. A call of a tool not named here is answered by the
// person the agent acts for alone.
export const RULES = {
	// psytogen:rules
};

// By tool name, whom a request for a call of it notifies: `role:<name>` or `user:<id>`, the next
// only when the agent moves it.
export const ESCALATION: Escalation = {};
