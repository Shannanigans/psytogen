import { urls } from "@site/backend/paths/web";

export const SHOWN = {
	facts: {
		file: "backend/src/modules/Waitlist/facts.ts",
		page: urls.docevents(),
	},
	state: {
		file: "backend/src/modules/Waitlist/state.ts",
		page: urls.docevents(),
	},
	join: {
		file: "backend/src/modules/Waitlist/services/join.ts",
		page: urls.docflows(),
	},
} as const;
