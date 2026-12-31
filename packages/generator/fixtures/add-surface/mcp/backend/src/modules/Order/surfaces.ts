import { defineSurface } from "@psytogen/mapper/declare";

export const getSurface = defineSurface({
	name: "order.get",
	module: "Order",
});
export const findSurface = defineSurface({
	name: "order.find",
	module: "Order",
});
export const statusSurface = defineSurface({
	name: "GET /order/status",
	module: "Order",
});
// psytogen:surfaces
