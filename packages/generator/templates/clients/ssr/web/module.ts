import { defineModule } from "@psytogen/mapper/declare";

export const declaration = defineModule({
	name: "{{Client}}Client",
	path: "backend/src/wiring/clients/{{client}}",
	layer: "wiring",
	pages: [],
	tables: [],
});
