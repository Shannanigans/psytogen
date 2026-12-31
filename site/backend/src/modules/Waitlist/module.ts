import { defineModule } from "@psytogen/mapper/declare";

export const declaration = defineModule({
	name: "Waitlist",
	path: "backend/src/modules/Waitlist",
	layer: "modules",
	pages: [],
	tables: [
		"address",
		// psytogen:module-tables
	],
});
