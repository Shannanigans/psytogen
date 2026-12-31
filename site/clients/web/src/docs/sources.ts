import facts from "../../../../backend/src/modules/Waitlist/facts.ts?raw";
import join from "../../../../backend/src/modules/Waitlist/services/join.ts?raw";
import state from "../../../../backend/src/modules/Waitlist/state.ts?raw";
import { SHOWN } from "./shown.ts";

export const sources: Readonly<Record<string, string>> = {
	[SHOWN.facts.file]: facts,
	[SHOWN.state.file]: state,
	[SHOWN.join.file]: join,
};
