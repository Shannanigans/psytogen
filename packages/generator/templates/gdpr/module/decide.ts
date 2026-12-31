import type { Fact } from "./facts.ts";
import { answerTo, type State } from "./state.ts";

export type Accept = {
	type: "accept";
	policy: string;
	version: number;
	hash: string;
	at: string;
	person: string;
};

export type Withdraw = {
	type: "withdraw";
	policy: string;
	at: string;
	person: string;
};

export type Decline = Omit<Accept, "type"> & { type: "decline" };

export type Command = Accept | Withdraw | Decline;

export function decide(state: State, command: Command): Fact[] {
	const { policy, at, person } = command;
	const answer = answerTo(state, policy);
	switch (command.type) {
		case "accept": {
			const { version, hash } = command;
			if (
				answer?.standing === "accepted" &&
				answer.version === version &&
				answer.hash === hash
			) {
				return [];
			}
			return [{ type: "PolicyAccepted", policy, version, hash, at, person }];
		}
		case "decline": {
			const { version, hash } = command;
			if (answer?.standing !== "accepted" && answer?.version === version) {
				return [];
			}
			return [{ type: "ConsentDeclined", policy, version, hash, at, person }];
		}
		case "withdraw":
			if (answer === undefined) {
				throw new Error(`no consent to ${policy} was given`);
			}
			if (answer.standing !== "accepted") return [];
			return [{ type: "ConsentWithdrawn", policy, at, person }];
	}
}
