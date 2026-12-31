import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export type PolicyAsks = "nothing" | "acceptance" | "consent";

export type PolicyVersion = {
	readonly version: number;
	readonly from: string;
	readonly text: string;
	readonly hash: string;
	readonly askAgain: boolean;
};

export type Policy = {
	readonly name: string;
	readonly asks: PolicyAsks;
	readonly versions: readonly PolicyVersion[];
};

export type StatedPolicyVersion = {
	readonly version: number;
	readonly from: string;
	readonly text: URL;
	readonly askAgain: boolean;
};

const startOf = (day: string) => Date.parse(`${day}T00:00:00.000Z`);

function isDay(day: string): boolean {
	const start = startOf(day);
	return (
		!Number.isNaN(start) && new Date(start).toISOString().slice(0, 10) === day
	);
}

export function policy(stated: {
	readonly name: string;
	readonly asks: PolicyAsks;
	readonly versions: readonly [StatedPolicyVersion, ...StatedPolicyVersion[]];
}): Policy {
	const { name, asks } = stated;
	const refused = (why: string) => new Error(`the policy ${name}: ${why}`);
	const versions = stated.versions.map((each, i): PolicyVersion => {
		const { version, from, askAgain } = each;
		if (!Number.isInteger(version) || version < 1) {
			throw refused(
				`version ${version} is no whole number from 1: number the versions 1, 2, 3`,
			);
		}
		if (!isDay(from)) {
			throw refused(
				`version ${version} holds from "${from}", which is no day: write it yyyy-mm-dd`,
			);
		}
		const earlier = stated.versions[i - 1];
		if (earlier !== undefined && earlier.version >= version) {
			throw refused(
				`version ${version} is stated after version ${earlier.version}: state them oldest first, each numbered above the one before`,
			);
		}
		if (earlier !== undefined && startOf(earlier.from) >= startOf(from)) {
			throw refused(
				`version ${version} holds from ${from}, no later than version ${earlier.version}, from ${earlier.from}: give it a later day`,
			);
		}
		let text: string;
		try {
			text = readFileSync(each.text, "utf8").replaceAll("\r\n", "\n");
		} catch (cause) {
			throw new Error(
				`the policy ${name}: the text of version ${version} is not read: write it at ${each.text.href}`,
				{ cause },
			);
		}
		if (text.trim() === "") {
			throw refused(
				`the text of version ${version} is empty: write it at ${each.text.href}`,
			);
		}
		const hash = createHash("sha256").update(text).digest("hex");
		return { version, from, text, hash, askAgain };
	});
	if (versions.length === 0) throw refused("it states no version");
	return { name, asks, versions };
}

export function inForce(policy: Policy, at: Date): PolicyVersion | undefined {
	return policy.versions.findLast(
		(version) => startOf(version.from) <= at.getTime(),
	);
}
