import type { Fact } from "./facts.ts";

export type State = { id: string | null };

export const initial: State = { id: null };

export function apply(state: State, fact: Fact): State {
	switch (fact.type) {
		case "OrderCreated":
			return { ...state, id: fact.id };
		case "OrderNoted":
			return state;
	}
}
