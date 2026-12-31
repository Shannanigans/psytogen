import { defineModule } from "@psytogen/mapper/declare";

export const declaration = defineModule({
	name: "Order",
	path: "backend/src/modules/Order",
	layer: "modules",
	pages: [],
	tables: [
		"note",
		"ledger_entry_archive",
		// psytogen:module-tables
	],
});
