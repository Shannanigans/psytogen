import { definePage } from "../../../../primitives.js";

export const orderList = definePage({
	name: "OrderList",
	client: "web",
	reads: ["Order"],
	tools: ["placeOrder"],
});

export const home = definePage({
	name: "Home",
	client: "web",
	reads: [],
	tools: [],
});
