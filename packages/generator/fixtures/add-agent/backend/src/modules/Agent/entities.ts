import { defineEntity } from "@psytogen/mapper/declare";

export const entity = defineEntity({
	name: "Agent",
	module: "Agent",
	history: true,
	tables: ["facts"],
});
