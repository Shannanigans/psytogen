import { defineEntity } from "@psytogen/mapper/declare";

export const entity = defineEntity({
	name: "{{Name}}",
	module: "{{Name}}",
	history: true,
	tables: ["facts"],
});
