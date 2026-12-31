import { type Whose, whoseWords } from "./marks.js";
import { HOLE } from "./text.js";

export type ReadDependency = { name: string; file: string };

export type MapDependency = { name: string; module?: string };

export function dependencyName(d: {
	name: string;
	module?: string | undefined;
}): string {
	return d.module === undefined ? d.name : `${d.module}.${d.name}`;
}

export const DEPENDENCY_KINDS = [
	"read",
	"write",
	"gateway",
	"rule",
	"service",
] as const;

export type DependencyKind = (typeof DEPENDENCY_KINDS)[number];

export type Step<D = MapDependency> =
	| { kind: "caller" }
	| ({ kind: DependencyKind; text: string } & D)
	| { kind: "spend"; text: string }
	| { kind: "refuse"; reason: string; next: string; refusal?: string }
	| { kind: "branch"; when: string; steps: Step<D>[]; else?: Step<D>[] }
	| { kind: "each"; of: string; steps: Step<D>[] }
	| { kind: "call"; name: string; library?: string; steps: Step<D>[] }
	| { kind: "answer"; text: string }
	| { kind: "unread"; text: string }
	| {
			kind: "step";
			name: string;
			steps: Step<D>[];
			options?: string;
			whose?: Whose;
	  }
	| { kind: "inline"; text: string }
	| { kind: "timer"; name: string; text: string }
	| { kind: "wait"; name: string; text: string }
	| { kind: "guard"; name: string; text: string }
	| {
			kind: "ask";
			name: string;
			text: string;
			model: string;
			tools?: string;
			shape?: { name: string; text: string };
			whose?: Whose;
	  }
	| { kind: "value"; text: string }
	| { kind: "continue"; flow: string; text: string }
	| { kind: "deliver"; name: string; text: string }
	| { kind: "message"; text: string };

export const STEP_KINDS = [
	"caller",
	...DEPENDENCY_KINDS,
	"spend",
	"refuse",
	"branch",
	"each",
	"call",
	"answer",
	"unread",
	"step",
	"inline",
	"timer",
	"wait",
	"guard",
	"ask",
	"value",
	"continue",
	"deliver",
	"message",
] as const;

export type StepKind = (typeof STEP_KINDS)[number];

export const GATE = { name: "may", options: "before each step" } as const;

export const AGENT_TYPE_ASK = `turn-${HOLE}`;

export const isGate = <D>(step: Step<D>): boolean =>
	step.kind === "step" &&
	step.name === GATE.name &&
	step.options === GATE.options;

export const isAgentType = (flow: {
	readonly version?: string;
	readonly steps?: readonly Step[];
}): boolean =>
	flow.version === undefined &&
	flow.steps?.length === 1 &&
	flow.steps[0]?.kind === "ask" &&
	flow.steps[0].name === AGENT_TYPE_ASK;

export function isUnread<D>(
	steps: readonly Step<D>[],
): steps is readonly [Extract<Step<D>, { kind: "unread" }>] {
	return steps.length === 1 && steps[0]?.kind === "unread";
}

export function everyStep<D>(steps: readonly Step<D>[]): Step<D>[] {
	return steps.flatMap((s) => [s, ...everyStep(stepsUnder(s))]);
}

export function deliveriesOf(
	modules: readonly {
		name: string;
		gateways?: readonly { name: string; delivery?: { name: string } }[];
	}[],
): ReadonlyMap<string, string | null> {
	const through = new Map<string, string | null>();
	for (const m of modules) {
		for (const g of m.gateways ?? []) {
			if (g.delivery === undefined) continue;
			const name = g.delivery.name;
			through.set(name, through.has(name) ? null : `${m.name}.${g.name}`);
		}
	}
	return through;
}

export function stepsUnder<D>(step: Step<D>): Step<D>[] {
	if (step.kind === "branch") return [...step.steps, ...(step.else ?? [])];
	if (step.kind === "each" || step.kind === "call" || step.kind === "step")
		return step.steps;
	return [];
}

const ofWhom = (whose: Whose | undefined): string =>
	whose === undefined ? "" : ` · ${whoseWords(whose)}`;

export function describeStep<D extends { name: string }>(
	step: Step<D | MapDependency | ReadDependency>,
): string {
	switch (step.kind) {
		case "caller":
			return "caller";
		case "refuse":
			return `refuse ${step.reason} · next ${step.next}${step.refusal === undefined ? "" : ` · ${step.refusal}`}`;
		case "branch":
			return `if ${step.when}`;
		case "each":
			return `each ${step.of}`;
		case "call":
			return step.library === undefined
				? `call ${step.name}`
				: `call ${step.name} · ${step.library}`;
		case "unread":
			return `unread ${step.text}`;
		case "step":
			return `step ${step.name}${step.options === undefined ? "" : ` · ${step.options}`}${ofWhom(step.whose)}`;
		case "ask":
			return `ask ${step.name} · ${step.text}${step.shape === undefined ? "" : ` · shape ${step.shape.name} ${step.shape.text}`}${ofWhom(step.whose)}`;
		case "timer":
		case "wait":
		case "guard":
		case "deliver":
			return `${step.kind} ${step.name} · ${step.text}`;
		case "continue":
			return `continue ${step.flow} · ${step.text}`;
		default:
			return `${step.kind} ${step.text}`;
	}
}
