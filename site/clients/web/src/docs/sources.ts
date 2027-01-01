import facts from "../../../../backend/src/modules/MailingList/facts.ts?raw";
import join from "../../../../backend/src/modules/MailingList/services/ask.ts?raw";
import state from "../../../../backend/src/modules/MailingList/state.ts?raw";
import { SHOWN } from "./shown.ts";

export const sources: Readonly<Record<string, string>> = {
	[SHOWN.facts.file]: facts,
	[SHOWN.state.file]: state,
	[SHOWN.join.file]: join,
};
