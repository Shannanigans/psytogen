import { defineModule } from "@psytogen/mapper/declare";

export const declaration = defineModule({
	name: "Agent",
	path: "backend/src/modules/Agent",
	layer: "modules",
	pages: [],
	tables: [
		"agents",
		"agent_tools",
		"agent_delegates",
		// psytogen:module-tables
	],
});
