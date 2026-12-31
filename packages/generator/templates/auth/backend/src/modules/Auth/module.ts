import { defineModule } from "@psytogen/mapper/declare";

export const declaration = defineModule({
	name: "Auth",
	path: "backend/src/modules/Auth",
	layer: "modules",
	pages: [],
	tables: ["user", "session", "account", "verification", "apiKey"],
});
