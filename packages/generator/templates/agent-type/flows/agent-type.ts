import {
	type AgentTypeLimits,
	agentType,
	approversFrom,
} from "@psytogen/runtime";
import { RATES } from "../../../providers/models/models.ts";
import { Destinations } from "../../../providers/pages/navigate.ts";
import { ROLES } from "../../../providers/procedures/roles.ts";
import { stateOf } from "../../Agent/configuration.ts";
import { entityId } from "../../Agent/facts.ts";
import { talk } from "../../Agent/services/talk.ts";
import { standingOf } from "../../Agent/state.ts";
import { holdersOf, roleOf } from "../../Auth/repository.ts";
import { FLOWS, MAX_ASK_FILE_BYTES } from "../../Journal/limits.ts";
import { dayOf, keep, note, search, summarise } from "../../Memory/memory.ts";
import type { Deps } from "../deps.ts";
import { ESCALATION, RULES, TOOLS } from "./{{flow}}.tools.ts";
// psytogen:imports

export const NAME = "{{Module}}.{{flow}}";

export const definition = (
	deps: Deps,
	limits: AgentTypeLimits = { ...FLOWS[NAME], MAX_ASK_FILE_BYTES },
) =>
	agentType(NAME, {
		tools: TOOLS,
		models: deps.models,
		rates: RATES,
		limits,
		turns: 4,
		actsFor: "sender",
		answers: {
			end: "starter",
			reply: "flow",
			retry: "{{retryAnswer}}",
		},
		migrations: {
			// psytogen:migrations
		},
		agent: { stateOf, standingOf, entityId, talk, roleOf, holdersOf },
		approvers: approversFrom(RULES, ROLES),
		escalation: ESCALATION,
		pages: deps.pages,
		destinations: Destinations,
		memory: {
			recall: 3,
			earlier: 12,
			trail: 20,
			notes: false,
			dayOf,
			keep,
			summarise,
			note,
			search,
			// psytogen:memory
		},
	});
