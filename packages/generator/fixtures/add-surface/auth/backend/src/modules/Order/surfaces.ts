import { defineSurface } from "@psytogen/mapper/declare";

export const getSurface = defineSurface({
	name: "order.get",
	module: "Order",
});
export const findSurface = defineSurface({
	name: "order.find",
	module: "Order",
});
export const removeSurface = defineSurface({
	name: "order.remove",
	module: "Order",
});
export const statusSurface = defineSurface({
	name: "GET /order/status",
	module: "Order",
});
export const purgeSurface = defineSurface({
	name: "POST /order/purge",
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
