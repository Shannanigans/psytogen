import {
	encode,
	type MemoryKept,
	type MemoryKey,
	type MemoryNote,
	type MemoryVectors,
} from "@psytogen/runtime";
import type { Fact } from "./facts.ts";
import type { State } from "./state.ts";

export type Command =
	| {
			type: "keep";
			key: MemoryKey;
			kept: MemoryKept;
			vectors?: MemoryVectors | undefined;
	  }
	| { type: "summarise"; summary: string }
	| {
			type: "note";
			key: MemoryKey;
			note: MemoryNote;
			vectors?: MemoryVectors | undefined;
	  };

type Item = { by: "person" | "agent" | "note"; text: string };

function indexed(
	state: State,
	key: MemoryKey,
	items: ReadonlyArray<Item>,
	vectors: MemoryVectors,
): Fact {
	const first = state.said.length + state.notes.length + 1;
	const vector = (i: number) => vectors?.vectors[i];
	return {
		type: "MemoryIndexed",
		...key,
		model: vectors?.model ?? null,
		dims: vector(0)?.length ?? null,
		encoding: "f16",
		items: items.map((item, i) => {
			const each = vector(i);
			return {
				chunk: first + i,
				by: item.by,
				text: item.text,
				vector: each === undefined ? null : encode(each),
			};
		}),
	};
}

export function decide(state: State, command: Command): Fact[] {
	switch (command.type) {
		case "keep": {
			const kept: Fact = {
				type: "MemoryKept",
				...command.key,
				flow: command.kept.flow,
				at: command.kept.at,
				said: command.kept.said,
				calls: command.kept.calls,
			};
			return command.vectors === undefined || command.kept.said.length === 0
				? [kept]
				: [
						kept,
						indexed(state, command.key, command.kept.said, command.vectors),
					];
		}
		case "summarise":
			return state.summary === null
				? [{ type: "DaySummarised", summary: command.summary }]
				: [];
		case "note": {
			const noted: Fact = { type: "NoteKept", ...command.key, ...command.note };
			return command.vectors === undefined
				? [noted]
				: [
						noted,
						indexed(
							state,
							command.key,
							[{ by: "note", text: command.note.text }],
							command.vectors,
						),
					];
		}
	}
}
