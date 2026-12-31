import type { MemoryDay } from "@psytogen/runtime";
import type { Fact } from "./facts.ts";

export type State = MemoryDay & {
	agent: string | null;
	party: string | null;
	day: string | null;
};

export const initial: State = {
	agent: null,
	party: null,
	day: null,
	said: [],
	calls: [],
	notes: [],
	summary: null,
};

export function apply(state: State, fact: Fact): State {
	switch (fact.type) {
		case "MemoryKept":
			return {
				...state,
				agent: fact.agent,
				party: fact.party,
				day: fact.day,
				said: [
					...state.said,
					...fact.said.map((said) => ({
						...said,
						at: fact.at,
						flow: fact.flow,
					})),
				],
				calls: [
					...state.calls,
					...fact.calls.map((call) => ({
						...call,
						at: fact.at,
						flow: fact.flow,
					})),
				],
			};
		case "DaySummarised":
			return { ...state, summary: fact.summary || null };
		case "MemoryIndexed":
			return state;
		case "NoteKept":
			return {
				...state,
				agent: fact.agent,
				party: fact.party,
				day: fact.day,
				notes:
					fact.text === ""
						? state.notes
						: [
								...state.notes,
								{ text: fact.text, at: fact.at, flow: fact.flow },
							],
			};
	}
}
