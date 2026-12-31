import * as psytogen from "@psytogen/mapper/declare";

export const orderSummaryReadModel = psytogen.defineReadModel({
	name: "orderSummary",
	module: "Order",
	from: ["Order"],
	kept: ["inline"],
	tables: ["order_summary"],
	rebuild: "backend/src/modules/Order/registration.ts",
});
export const orderFeedReadModel = psytogen.defineReadModel({
	name: "orderFeed",
	module: "Order",
	from: ["Order"],
	kept: ["after"],
	tables: ["order_feed"],
	rebuild: "backend/src/modules/Order/registration.ts",
});
export const orderSnapshotReadModel = psytogen.defineReadModel({
	name: "orderSnapshot",
	module: "Order",
	from: ["Order"],
	kept: ["snapshot"],
	tables: ["order_snapshot"],
	rebuild: "backend/src/modules/Order/registration.ts",
});
export const orderTotalReadModel = psytogen.defineReadModel({
	name: "orderTotal",
	module: "Order",
	from: ["Order"],
	kept: ["on-read"],
	tables: [],
});
// psytogen:read-model-declarations
