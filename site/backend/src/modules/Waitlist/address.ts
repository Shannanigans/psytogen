import { Schema } from "effect";

export const normalise = (email: string): string => email.trim().toLowerCase();

/** An address as the page's forms take one: the pattern Zod's `email()` checks by default. */
const ADDRESS =
	/^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;

export const Email = Schema.Trim.check(
	Schema.isMaxLength(254),
	Schema.isPattern(ADDRESS, { expected: "an e-mail address" }),
);

/** Above the slower press's own time, or the time of an answer says whether an address is held. */
export const ANSWERED_AFTER_MS = 100;
