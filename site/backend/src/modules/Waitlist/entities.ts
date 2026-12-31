import { defineEntity } from "@psytogen/mapper/declare";

export const entity = defineEntity({
	name: "Waitlist",
	module: "Waitlist",
	history: true,
	tables: ["facts"],
});
