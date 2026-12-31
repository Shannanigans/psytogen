import { defineSurface } from "../../../../primitives.js";

export const listOrders = defineSurface({
	name: "orders.list",
	module: "Orders",
});

export const placeOrder = defineSurface({
	name: "placeOrder",
	module: "Orders",
});
