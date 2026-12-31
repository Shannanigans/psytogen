import type { Fact } from "./facts.ts";

// docs:apply
export type State = { id: string | null };

export const initial: State = { id: null };

export function apply(state: State, fact: Fact): State {
	switch (fact.type) {
		case "WaitlistJoined":
			return { ...state, id: fact.id };
	}
}
// docs:end
