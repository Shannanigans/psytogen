import * as psytogen from "@psytogen/mapper/declare";

export const memoryReadModel = psytogen.defineReadModel({
	name: "memory",
	module: "Memory",
	from: ["Memory"],
	kept: ["inline"],
	tables: ["memory"],
	rebuild: "backend/src/modules/Memory/registration.ts",
});
// psytogen:read-model-declarations
