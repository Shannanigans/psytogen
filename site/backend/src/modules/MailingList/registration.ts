import type { Rebuild, Registration } from "@psytogen/runtime";
import { deps } from "./deps.ts";
import * as facts from "./facts.ts";
import { definition as mailingListIssue } from "./flows/issue.ts";
import { definition as mailingListJoin } from "./flows/join.ts";
import { definition as mailingListKeep } from "./flows/keep.ts";
import { verifyLinks } from "./gateways/links.ts";
import { verifyMail } from "./gateways/mail.ts";
// psytogen:registration-imports

export const rebuilds: Record<string, Rebuild> = {
	// psytogen:rebuilds
};

export const registration: Registration = {
	flows: [
		mailingListJoin(deps),
		mailingListKeep(deps),
		mailingListIssue(deps),
		// psytogen:flows
	],
	standing: ["MailingList.keep"],
	verify: () => {
		verifyLinks();
		verifyMail();
	},
	inline: [
		// psytogen:projections
	],
	followers: [
		// psytogen:followers
	],
	rebuilds,
	tables: [
		// psytogen:derived-tables
	],
	facts,
	// psytogen:facts
};
// psytogen:repositories
