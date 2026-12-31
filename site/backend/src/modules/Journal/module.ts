import { defineModule } from "@psytogen/mapper/declare";

export const declaration = defineModule({
	name: "Journal",
	path: "backend/src/modules/Journal",
	layer: "modules",
	pages: [],
	tables: [
		"facts",
		"instances",
		"open_requests",
		"person_streams",
		"person_marks",
	],
});
