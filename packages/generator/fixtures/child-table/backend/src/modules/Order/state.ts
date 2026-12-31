// The entity's state: the facts folded in order, from `initial`. It can be
// thrown away and rebuilt from the facts.

import type { Fact } from "./facts.ts";

export type State = { id: string | null };

export const initial: State = { id: null };

export function apply(state: State, fact: Fact): State {
	switch (fact.type) {
		case "OrderCreated":
			return { ...state, id: fact.id };
		case "OrderLineAdded":
			return state;
	}
}
