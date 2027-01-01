import { Schema } from "effect";

/** An address as the page's forms take one: the pattern Zod's `email()` checks by default. */
const ADDRESS =
	/^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;

export const Email = Schema.Trim.check(
	Schema.isMaxLength(254),
	Schema.isPattern(ADDRESS, { expected: "an e-mail address" }),
);

const DOTLESS = ["gmail.com", "googlemail.com"];

/** One mailbox, one text: a mailbox written with other tags or dots would be mailed once for each. */
export function mailboxOf(email: string): string {
	const typed = email.trim().toLowerCase();
	const at = typed.lastIndexOf("@");
	const domain = typed.slice(at + 1);
	const local = typed.slice(0, at);
	const untagged = local.replace(/(?<=.)\+.*$/, "");
	return DOTLESS.includes(domain)
		? `${untagged.replaceAll(".", "")}@gmail.com`
		: `${untagged}@${domain}`;
}
