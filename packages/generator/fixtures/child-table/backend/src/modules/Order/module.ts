// The module's declaration, read by `psytogen check` and `psytogen map`: its
// directory, its layer, and what it shows and keeps; the modules it imports
// are read from its files.

import { defineModule } from "@psytogen/mapper/declare";

export const declaration = defineModule({
	name: "Order",
	path: "backend/src/modules/Order",
	layer: "modules",
	pages: [],
	tables: [
		"order_view",
		"order_view_line",
		// psytogen:module-tables
	],
});
