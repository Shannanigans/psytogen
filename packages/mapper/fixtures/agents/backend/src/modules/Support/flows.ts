import { defineFlow } from "@psytogen/mapper";

export const agentFlow = defineFlow({
	name: "Support.agent",
	module: "Support",
});
export const handoffFlow = defineFlow({
	name: "Support.handoff",
	module: "Support",
});
