import type { Fact } from "./facts.ts";
import type { Chunk, State, Vector } from "./state.ts";

const MODULE = "{{Module}}";

export type Command =
	| { type: "receive"; id: string; title: string; text: string; by?: string }
	| { type: "split"; chunks: readonly Chunk[] }
	| {
			type: "embed";
			model: string;
			dims: number;
			vectors: readonly Vector[];
	  }
	| { type: "index" }
	| { type: "replace"; title: string; text: string }
	| { type: "withdraw" };

export const STAGES = [
	"receive",
	"split",
	"embed",
	"index",
	"indexed",
	"withdrawn",
] as const;

export type Stage = (typeof STAGES)[number];

export const LIFECYCLE = {
	receive: { reads: "none", moves: { receive: "split" } },
	split: {
		reads: "held",
		moves: { split: "embed", replace: "split", withdraw: "withdrawn" },
	},
	embed: {
		reads: "held",
		moves: { embed: "index", replace: "split", withdraw: "withdrawn" },
	},
	index: {
		reads: "held",
		moves: { index: "indexed", replace: "split", withdraw: "withdrawn" },
	},
	indexed: {
		reads: "found",
		moves: { replace: "split", withdraw: "withdrawn" },
	},
	withdrawn: { reads: "none", moves: {} },
} as const satisfies {
	readonly [S in Stage]: {
		readonly reads: "none" | "held" | "found";
		readonly moves: { readonly [C in Command["type"]]?: Stage };
	};
};

export const isHeld = (stage: Stage): boolean =>
	LIFECYCLE[stage].reads !== "none";

export const isFound = (stage: Stage): boolean =>
	LIFECYCLE[stage].reads === "found";

export const FOUND: readonly Stage[] = STAGES.filter(isFound);

const MOVES = {
	{{Module}}Received: "receive",
	{{Module}}Split: "split",
	{{Module}}Embedded: "embed",
	{{Module}}Indexed: "index",
	{{Module}}Replaced: "replace",
	{{Module}}Withdrawn: "withdraw",
} as const satisfies { readonly [F in Fact["type"]]: Command["type"] };

const moveTo = (stage: Stage, move: Command["type"]): Stage | undefined =>
	(LIFECYCLE[stage].moves as { readonly [C in Command["type"]]?: Stage })[move];

export const takes = (stage: Stage, command: Command["type"]): boolean =>
	moveTo(stage, command) !== undefined;

export const stageAfter = (stage: Stage, fact: Fact): Stage =>
	moveTo(stage, MOVES[fact.type]) ?? stage;

export const isPast = (at: Stage, stage: Stage): boolean =>
	STAGES.indexOf(at) > STAGES.indexOf(stage);

export function decide(state: State, command: Command): Fact[] {
	if (!takes(state.stage, command.type)) {
		throw new Error(
			`${MODULE} is at its ${state.stage} stage, not ${command.type}`,
		);
	}
	switch (command.type) {
		case "receive":
			return [
				{
					type: "{{Module}}Received",
					id: command.id,
					title: command.title,
					text: command.text,
					...(command.by === undefined ? {} : { by: command.by }),
				},
			];
		case "split":
			return [{ type: "{{Module}}Split", chunks: [...command.chunks] }];
		case "embed":
			return [
				{
					type: "{{Module}}Embedded",
					model: command.model,
					dims: command.dims,
					encoding: "f16",
					chunks: [...command.vectors],
				},
			];
		case "index":
			return [{ type: "{{Module}}Indexed", chunks: state.chunks.length }];
		case "replace":
			return [
				{
					type: "{{Module}}Replaced",
					title: command.title,
					text: command.text,
				},
			];
		case "withdraw":
			return [{ type: "{{Module}}Withdrawn" }];
	}
}
