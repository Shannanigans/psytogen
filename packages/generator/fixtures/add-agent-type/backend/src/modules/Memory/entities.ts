import { defineEntity } from "@psytogen/mapper/declare";

export const entity = defineEntity({
	name: "Memory",
	module: "Memory",
	history: true,
	tables: ["facts"],
});
