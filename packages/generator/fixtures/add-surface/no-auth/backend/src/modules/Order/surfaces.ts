import { defineSurface } from "@psytogen/mapper/declare";

export const findSurface = defineSurface({
	name: "order.find",
	module: "Order",
});
export const pingSurface = defineSurface({
	name: "GET /order/ping",
	module: "Order",
});
export const watchSurface = defineSurface({
	name: "order.watch",
	module: "Order",
});
// psytogen:surfaces
