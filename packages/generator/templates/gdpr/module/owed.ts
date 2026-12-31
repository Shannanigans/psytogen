import { inForce, type Policy } from "@psytogen/runtime";
import { type Answer, answerTo, type State } from "./state.ts";

export type Owed = {
	readonly policy: string;
	readonly asks: Policy["asks"];
	readonly version: number;
	readonly again: boolean;
};

const answered = (policy: Policy, answer: Answer): number =>
	answer.standing !== "withdrawn"
		? answer.version
		: (inForce(policy, new Date(answer.withdrawnAt))?.version ??
			answer.version);

export function owedOf(
	policies: readonly Policy[],
	state: State,
	at: Date,
): readonly Owed[] {
	return policies.flatMap((policy) => {
		const current = inForce(policy, at);
		if (current === undefined || policy.asks === "nothing") return [];
		const answer = answerTo(state, policy.name);
		if (answer !== undefined) {
			const last = answered(policy, answer);
			const asked = policy.versions.some(
				(each) =>
					each.askAgain &&
					each.version > last &&
					each.version <= current.version,
			);
			if (!asked) return [];
		}
		return [
			{
				policy: policy.name,
				asks: policy.asks,
				version: current.version,
				again: answer !== undefined,
			},
		];
	});
}

export const isStopped = (owed: readonly Owed[]): boolean =>
	owed.some((each) => each.asks === "acceptance");

export type InForce = {
	readonly policy: string;
	readonly asks: Policy["asks"];
	readonly version: number;
	readonly accepted: number | null;
};

export const inForceOf = (
	policies: readonly Policy[],
	state: State,
	at: Date,
): readonly InForce[] =>
	policies.flatMap((policy) => {
		const current = inForce(policy, at);
		if (current === undefined) return [];
		const answer = answerTo(state, policy.name);
		return [
			{
				policy: policy.name,
				asks: policy.asks,
				version: current.version,
				accepted: answer?.standing === "accepted" ? answer.version : null,
			},
		];
	});
