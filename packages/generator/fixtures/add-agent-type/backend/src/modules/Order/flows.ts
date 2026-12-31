import { defineFlow } from "@psytogen/mapper/declare";

export const fulfilFlow = defineFlow({
	name: "Order.fulfil",
	module: "Order",
});
export const triageFlow = defineFlow({
	name: "Order.triage",
	module: "Order",
});
// psytogen:flow-declarations
