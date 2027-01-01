import { urls } from "@site/backend/paths/web";

export const SHOWN = {
	facts: {
		file: "backend/src/modules/MailingList/facts.ts",
		page: urls.docevents(),
	},
	state: {
		file: "backend/src/modules/MailingList/state.ts",
		page: urls.docevents(),
	},
	join: {
		file: "backend/src/modules/MailingList/services/ask.ts",
		page: urls.docflows(),
	},
} as const;
