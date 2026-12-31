import type { Fact } from "./kinds.js";
import type { Box, Point } from "./layout.js";
import type { Path } from "./route.js";

export const NODE_KINDS = {
	start: "where a run starts",
	gate: "the gate: asked before each step in the frame",
	step: "a step",
	ask: "a step that asks a model",
	wait: "a wait: a signal, a timer",
	guard: "a guard",
	branch: "a branch",
	code: "code it runs, as written",
	end: "it ends here",
	refused: "it ends refused",
	held: "held: waits for a retry or an end",
	ended: "ended for good from outside, its state ended",
} as const;

export type NodeKind = keyof typeof NODE_KINDS;

export const EDGE_KINDS = {
	next: "then",
	back: "back to an earlier step",
	segment: "the return edge: into the next segment",
	held: "a failed run holds it",
	ended: "held or not: psytogen end <flow id> --reason, or endFlow in code",
} as const;

export type EdgeKind = keyof typeof EDGE_KINDS;

export const HELD_BY = {
	step: "a step out of attempts",
	ask: "a step out of attempts",
} as const satisfies Partial<Record<NodeKind, string>>;

export const HELD_ANYWHERE = "a body's mistake, other code or five failed runs";

export const FRAME = "the steps a retry and the gate stand over";

export type DiagramNode = {
	readonly id: string;
	readonly kind: NodeKind;
	readonly step?: string;
	readonly label: string;
	readonly lines: readonly string[];
	readonly box: Box;
};

export type DiagramEdge = {
	readonly id: string;
	readonly kind: EdgeKind;
	readonly from: string;
	readonly to: string;
	readonly step?: string;
	readonly path: Path;
};

export type DiagramLabel = {
	readonly text: string;
	readonly at: Point;
	readonly anchor: "start" | "middle";
	readonly kind: "plain" | "branch" | "held" | "segment";
};

export type FlowDiagram = {
	readonly flow: string;
	readonly bounds: Box;
	readonly nodes: readonly DiagramNode[];
	readonly edges: readonly DiagramEdge[];
	readonly labels: readonly DiagramLabel[];
	readonly frame?: Box;
};

export type FlowWait = {
	readonly name: string;
	readonly who: string;
	readonly timer: boolean;
	readonly notifies?: number;
	readonly personal?: string;
};

export type FlowOffer = {
	readonly name: string;
	readonly tool: string;
	readonly approval: boolean;
	readonly always: boolean;
	readonly rule?: string;
	readonly answers?: string;
};

export type FlowRow = {
	readonly name: string;
	readonly module: string;
	readonly version?: string;
	readonly input?: readonly {
		readonly field?: string;
		readonly schema: string;
		readonly whose?: string;
	}[];
	readonly migrations: readonly {
		readonly from: string;
		readonly how: string;
	}[];
	readonly agentType: boolean;
	readonly actsFor?: "sender" | "itself";
	readonly offers?: readonly FlowOffer[];
	readonly steps: number;
	readonly chain: readonly { readonly name: string; readonly ask: boolean }[];
	readonly waits: readonly FlowWait[];
	readonly starts: readonly string[];
	readonly continues: boolean;
	readonly limits: readonly Fact[];
};
