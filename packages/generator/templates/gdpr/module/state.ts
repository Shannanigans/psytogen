import type { Fact } from "./facts.ts";

type Given = {
	readonly policy: string;
	readonly version: number;
	readonly hash: string;
	readonly at: string;
};

export type Answer =
	| (Given & { readonly standing: "accepted" })
	| (Given & { readonly standing: "withdrawn"; readonly withdrawnAt: string })
	| (Given & { readonly standing: "declined" });

export type State = {
	readonly person: string | null;
	readonly answers: readonly Answer[];
};

export const initial: State = { person: null, answers: [] };

export const answerTo = (state: State, policy: string): Answer | undefined =>
	state.answers.findLast((each) => each.policy === policy);

const ended = (
	answers: readonly Answer[],
	{ policy, at }: { readonly policy: string; readonly at: string },
): readonly Answer[] =>
	answers.map((each) =>
		each.policy === policy && each.standing === "accepted"
			? { ...each, standing: "withdrawn", withdrawnAt: at }
			: each,
	);

export function apply(state: State, fact: Fact): State {
	switch (fact.type) {
		case "PolicyAccepted": {
			const { policy, version, hash, at, person } = fact;
			return {
				person,
				answers: [
					...state.answers.filter(
						(each) => each.policy !== policy || each.version !== version,
					),
					{ policy, standing: "accepted", version, hash, at },
				],
			};
		}
		case "ConsentWithdrawn":
			return { person: fact.person, answers: ended(state.answers, fact) };
		case "ConsentDeclined": {
			const { policy, version, hash, at, person } = fact;
			return {
				person,
				answers: [
					...ended(state.answers, fact),
					{ policy, standing: "declined", version, hash, at },
				],
			};
		}
	}
}
