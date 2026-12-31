import { agentType } from "@psytogen/runtime";
import { FLOWS, MAX_ASK_FILE_BYTES } from "../../Journal/limits.ts";
import { roleOf, STAFF_TOOLS, talk } from "../staff-tools.ts";

export const NAME = "Agents.staff";

export const definition = (
	deps: Deps,
	limits = { ...FLOWS[NAME], MAX_ASK_FILE_BYTES },
) =>
	agentType(NAME, {
		tools: STAFF_TOOLS,
		models: deps.models,
		limits,
		turns: 4,
		actsFor: "itself",
		answers: { reply: "flow", retry: "anyone" },
		agent: { talk, roleOf },
		pages: deps.pages,
	});
