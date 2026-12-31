import { type PostgresStore, repository } from "@psytogen/flow";
import type { Rebuild, Registration } from "@psytogen/runtime";
import { rebuildIn } from "../Journal/rebuild.ts";
import * as facts from "./facts.ts";
import { projectMemory, rebuildMemory } from "./readModels/memory.ts";
// psytogen:registration-imports

export const rebuilds: Record<string, Rebuild> = {
	memory: {
		...rebuildMemory,
		clear(sql: PostgresStore["sql"], ids) {
			return sql`DELETE FROM memory WHERE ${sql.in("id", ids)}`;
		},
	},
	// psytogen:rebuilds
};

export const registration: Registration = {
	flows: [
		// psytogen:flows
	],
	inline: [
		projectMemory,
		// psytogen:projections
	],
	followers: [
		// psytogen:followers
	],
	rebuilds,
	tables: [
		"memory",
		// psytogen:derived-tables
	],
	facts,
	// psytogen:facts
};

export const rebuildOf = repository((name: string) =>
	rebuildIn(rebuilds, name),
);
// psytogen:repositories
