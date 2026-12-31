import { defineModule } from "@psytogen/mapper/declare";

export const declaration = defineModule({
	name: "Order",
	path: "backend/src/modules/Order",
	layer: "modules",
	pages: [],
	tables: [
		"order_summary",
		"order_feed",
		"order_snapshot",
		// psytogen:module-tables
	],
});
