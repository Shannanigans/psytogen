// The module's read models, declared for the map, each naming the derived
// table it keeps: each one `psytogen add read-model` wrote under `readModels/`.
// A second way of keeping one is a hand edit of its `kept`.

import * as psytogen from "@psytogen/mapper/declare";

export const orderViewReadModel = psytogen.defineReadModel({
	name: "orderView",
	module: "Order",
	from: ["Order"],
	kept: ["inline"],
	tables: ["order_view", "order_view_line"],
	rebuild: "backend/src/modules/Order/registration.ts",
});
// psytogen:read-model-declarations
