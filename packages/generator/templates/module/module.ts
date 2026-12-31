import { defineModule } from "@psytogen/mapper/declare";

export const declaration = defineModule({
	name: "{{Name}}",
	path: "backend/src/modules/{{Name}}",
	layer: "modules",
	pages: [],
	tables: [
		// psytogen:module-tables
	],
});
