import { type Stage, stageAfter } from "./decide.ts";
import type { Fact } from "./facts.ts";

export type Chunk = {
	readonly index: number;
	readonly start: number;
	readonly end: number;
	readonly hash: string;
	readonly text: string;
};

export type Vector = {
	readonly index: number;
	readonly hash: string;
	readonly vector: string;
};

export type State = {
	id: string | null;
	title: string;
	text: string;
	by: string | null;
	revision: number;
	stage: Stage;
	chunks: readonly Chunk[];
	model: string | null;
	dims: number | null;
};

export const initial: State = {
	id: null,
	title: "",
	text: "",
	by: null,
	revision: 0,
	stage: "receive",
	chunks: [],
	model: null,
	dims: null,
};

const UNSPLIT = { chunks: [], model: null, dims: null } as const;

export function apply(state: State, fact: Fact): State {
	const stage = stageAfter(state.stage, fact);
	switch (fact.type) {
		case "{{Module}}Received":
			return {
				...state,
				id: fact.id,
				title: fact.title,
				text: fact.text,
				by: fact.by ?? null,
				revision: 1,
				stage,
			};
		case "{{Module}}Split":
			return { ...state, chunks: fact.chunks, stage };
		case "{{Module}}Embedded":
			return { ...state, model: fact.model, dims: fact.dims, stage };
		case "{{Module}}Indexed":
			return { ...state, stage };
		case "{{Module}}Replaced":
			return {
				...state,
				...UNSPLIT,
				title: fact.title,
				text: fact.text,
				revision: state.revision + 1,
				stage,
			};
		case "{{Module}}Withdrawn":
			return { ...state, ...UNSPLIT, title: "", text: "", stage };
	}
}
