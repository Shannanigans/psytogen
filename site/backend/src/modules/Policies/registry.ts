import { inForce, type Policy, type PolicyVersion } from "@psytogen/runtime";
import * as stated from "./policies.ts";
import { filled } from "./slots.ts";

function isPolicy(value: unknown): value is Policy {
	return (
		typeof value === "object" &&
		value !== null &&
		"name" in value &&
		"asks" in value &&
		"versions" in value &&
		Array.isArray(value.versions)
	);
}

export function policiesIn(exports: object): readonly Policy[] {
	return Object.values(exports).filter(isPolicy);
}

export const registry: readonly Policy[] = policiesIn(stated).map(filled);

export type Found = {
	readonly policy: Policy;
	readonly version: PolicyVersion;
	readonly held: readonly PolicyVersion[];
};

export function versionOf(
	policies: readonly Policy[],
	name: string,
	number: number | undefined,
	at: Date,
): Found | undefined {
	const policy = policies.find((each) => each.name === name);
	if (policy === undefined) return undefined;
	const current = inForce(policy, at);
	if (current === undefined) return undefined;
	const held = policy.versions
		.slice(0, policy.versions.indexOf(current) + 1)
		.reverse();
	const version =
		number === undefined
			? current
			: held.find((each) => each.version === number);
	return version === undefined ? undefined : { policy, version, held };
}
