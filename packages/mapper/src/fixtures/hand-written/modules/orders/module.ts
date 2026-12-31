import { defineModule } from "../../../../primitives.js";

export const orders = defineModule({
	name: "Orders",
	path: "modules/orders",
	layer: "features",
	pages: ["OrderList"],
	tables: ["order_fact", "order_view"],
});
