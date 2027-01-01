import { createHash } from "node:crypto";
import type { Policy } from "@psytogen/runtime";
import {
	LINK_LASTS_MS,
	LOOKS_EVERY_MS,
	MAILED_AGAIN_AFTER_MS,
	SILENT_AT_MOST_MS,
	UNCONFIRMED_AT_MOST_MS,
} from "../MailingList/periods.ts";

const DAY = 24 * 60 * 60 * 1000;
const COUNTS = [
	"no",
	"one",
	"two",
	"three",
	"four",
	"five",
	"six",
	"seven",
	"eight",
	"nine",
	"ten",
] as const;

export function inWords(ms: number): string {
	const days = ms / DAY;
	if (!Number.isInteger(days)) {
		throw new Error(`a policy states whole days, and ${ms} ms is not`);
	}
	if (days === 365) return "twelve months";
	return `${COUNTS[days] ?? days} day${days === 1 ? "" : "s"}`;
}

const SLOTS: ReadonlyMap<string, string> = new Map([
	["unconfirmed", inWords(LINK_LASTS_MS)],
	["unconfirmedAtMost", inWords(UNCONFIRMED_AT_MOST_MS)],
	["silent", inWords(SILENT_AT_MOST_MS)],
	["mailedAgain", inWords(MAILED_AGAIN_AFTER_MS)],
	["mark", inWords(MAILED_AGAIN_AFTER_MS + LOOKS_EVERY_MS)],
]);

/** The hash is of the words a visitor is shown, so a changed period changes it too. */
export function filled(policy: Policy): Policy {
	return {
		...policy,
		versions: policy.versions.map((version) => {
			const text = version.text.replace(/\{([^}]*)\}/g, (_slot, name) => {
				const value = SLOTS.get(name);
				if (value === undefined) {
					throw new Error(`the policy ${policy.name} has no slot {${name}}`);
				}
				return value;
			});
			const hash = createHash("sha256").update(text).digest("hex");
			return { ...version, text, hash };
		}),
	};
}
