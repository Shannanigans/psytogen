import type { Fact } from "./facts.ts";

export type State = {
	id: string | null;
	persona: string;
	model: string;
	tools: readonly string[];
	delegates: readonly string[];
	responsibilities: string | null;
	role: string | null;
	callers: readonly string[];
	retired: boolean;
	by: string | null;
};

export const initial: State = {
	id: null,
	persona: "",
	model: "",
	tools: [],
	delegates: [],
	responsibilities: null,
	role: null,
	callers: [],
	retired: false,
	by: null,
};

export type Standing = "unconfigured" | "usable" | "retired" | "unmodelled";

export const standingOf = (
	state: State,
	models?: readonly string[],
): Standing => {
	if (state.id === null) return "unconfigured";
	if (state.retired) return "retired";
	if (models !== undefined && !models.includes(state.model)) {
		return "unmodelled";
	}
	return "usable";
};

export const callersOf = (state: State): readonly string[] =>
	standingOf(state) === "usable" ? state.callers : [];

export function apply(state: State, fact: Fact): State {
	switch (fact.type) {
		case "AgentConfigured":
			return {
				...state,
				id: fact.id,
				persona: fact.persona,
				model: fact.model,
				tools: fact.tools,
				delegates: fact.delegates ?? [],
				responsibilities: fact.responsibilities ?? null,
				role: fact.role ?? null,
				callers: fact.callers ?? [],
				by: fact.by,
			};
		case "AgentRetired":
			return { ...state, retired: true, by: fact.by };
	}
}
