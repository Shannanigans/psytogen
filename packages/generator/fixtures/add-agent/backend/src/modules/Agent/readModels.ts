import * as psytogen from "@psytogen/mapper/declare";

export const agentsReadModel = psytogen.defineReadModel({
	name: "agents",
	module: "Agent",
	from: ["Agent"],
	kept: ["inline"],
	tables: ["agents", "agent_tools", "agent_delegates"],
	rebuild: "backend/src/modules/Agent/registration.ts",
});
// psytogen:read-model-declarations
