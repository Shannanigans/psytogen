import { defineModule } from "@psytogen/mapper/declare";

export const declaration = defineModule({
	name: "Memory",
	path: "backend/src/modules/Memory",
	layer: "modules",
	pages: [],
	tables: [
		"memory",
		// psytogen:module-tables
	],
});
