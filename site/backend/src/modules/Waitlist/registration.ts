import type { Rebuild, Registration } from "@psytogen/runtime";
import { deps } from "./deps.ts";
import * as facts from "./facts.ts";
import { definition as waitlistJoin } from "./flows/join.ts";
// psytogen:registration-imports

export const rebuilds: Record<string, Rebuild> = {
	// psytogen:rebuilds
};

export const registration: Registration = {
	flows: [
		waitlistJoin(deps),
		// psytogen:flows
	],
	inline: [
		// psytogen:projections
	],
	followers: [
		// psytogen:followers
	],
	rebuilds,
	tables: [
		// psytogen:derived-tables
	],
	facts,
	// psytogen:facts
};
// psytogen:repositories
