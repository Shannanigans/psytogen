import { defineEntity } from "../../../../primitives.js";

export const order = defineEntity({
	name: "Order",
	module: "Orders",
	history: true,
	tables: ["order_fact", "order_view"],
});
