import { defineModule } from "@psytogen/mapper/declare";

export const declaration = defineModule({
	name: "MailingList",
	path: "backend/src/modules/MailingList",
	layer: "modules",
	pages: [],
	tables: [
		"subscriber",
		"sending",
		"confirmation",
		// psytogen:module-tables
	],
});
