import type { Fact } from "../../src/index.js";

export interface TicketState {
	readonly a: string | null;
	readonly b: string | null;
	readonly facts: number;
}

export const initial: TicketState = { a: null, b: null, facts: 0 };

export function apply(state: TicketState, fact: Fact): TicketState {
	switch (fact.kind) {
		case "answer_a_recorded":
			return {
				...state,
				a: String(fact.payload.answer),
				facts: state.facts + 1,
			};
		case "answer_b_recorded":
			return {
				...state,
				b: String(fact.payload.answer),
				facts: state.facts + 1,
			};
		default:
			return state;
	}
}
