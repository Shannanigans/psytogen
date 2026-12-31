import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { diffManifests } from "./diff.js";
import type { Manifest } from "./manifest.js";
import type { Step } from "./steps.js";
import type { Service } from "./vocabulary.js";

const hole = (name: string) => ["$", "{", name, "}"].join("");

const minimal = (): Manifest =>
	JSON.parse(
		readFileSync(
			new URL("./fixtures/manifests/minimal.json", import.meta.url),
			"utf8",
		),
	);

const STEPS: Step[] = [
	{ kind: "caller" },
	{ kind: "read", text: "load(id)", name: "load", module: "Order" },
	{
		kind: "branch",
		when: "order.seq === 0",
		steps: [
			{
				kind: "refuse",
				reason: `\`no entity ${hole("id")}\``,
				next: '"ask for its id"',
				refusal: "not found",
			},
		],
		else: [{ kind: "rule", text: "mayRead(caller)", name: "mayRead" }],
	},
	{
		kind: "each",
		of: "const x of xs",
		steps: [{ kind: "spend", text: "spend(c)" }],
	},
	{ kind: "call", name: "twice", steps: [{ kind: "answer", text: "1" }] },
	{
		kind: "call",
		name: "admitSignal",
		library: "@psytogen/runtime",
		steps: [
			{ kind: "read", text: "holding", name: "holding", module: "Journal" },
		],
	},
	{ kind: "answer", text: "{ id }" },
];

describe("psytogen diff across a service's steps", () => {
	const map = (steps: Step[] | undefined): Manifest => {
		const m = minimal();
		const service: Service = {
			kind: "service",
			name: "get",
			module: m.modules[0]?.name ?? "",
			file: "backend/src/get.ts",
			services: [],
			gateways: [],
			...(steps === undefined ? {} : { steps }),
		};
		return {
			...m,
			modules: m.modules.map((x, i) =>
				i === 0 ? { ...x, services: [service] } : x,
			),
		};
	};
	const at = (m: Manifest) => [
		"modules",
		m.modules[0]?.name ?? "",
		"services",
		"get",
		"steps",
	];

	test("a manifest from before the key against one holding it: one difference, the steps added whole", () => {
		const b = map(STEPS);
		expect(diffManifests(map(undefined), b)).toEqual([
			{ path: at(b), kind: "added", after: STEPS },
		]);
	});

	test("a step inserted is one added at its place; one taken out is one removed; a step under a branch changed is one removed and one added at its depth, never every step after it", () => {
		const b = map(STEPS);
		const inserted = map([
			STEPS[0] as Step,
			{ kind: "rule", text: "mayRead(caller)", name: "mayRead" },
			...STEPS.slice(1),
		]);
		expect(diffManifests(b, inserted)).toEqual([
			{
				path: [...at(b), "1"],
				kind: "added",
				after: { kind: "rule", text: "mayRead(caller)", name: "mayRead" },
			},
		]);
		expect(diffManifests(inserted, b)).toEqual([
			{
				path: [...at(b), "1"],
				kind: "removed",
				before: { kind: "rule", text: "mayRead(caller)", name: "mayRead" },
			},
		]);
		const branch = STEPS[2] as Extract<Step, { kind: "branch" }>;
		const changed = map([
			...STEPS.slice(0, 2),
			{
				...branch,
				steps: [
					{
						kind: "refuse",
						reason: "`gone`",
						next: '"ask"',
						refusal: "not found",
					},
				],
			},
			...STEPS.slice(3),
		]);
		expect(
			diffManifests(b, changed).map((d) => [d.kind, d.path.slice(5).join(".")]),
		).toEqual([
			["removed", "2.steps.0"],
			["added", "2.steps.0"],
		]);
	});
});

const FLOW_STEPS: Step[] = [
	{
		kind: "step",
		name: "create",
		options: "{ attempts: 1, final: true }",
		steps: [
			{
				kind: "service",
				text: "inStep(create, { id: input.id })",
				name: "create",
				module: "Refund",
			},
		],
	},
	{
		kind: "wait",
		name: "decision",
		text: 'waitFor("decision", { within: deps.pause })',
	},
	{
		kind: "branch",
		when: "approved",
		steps: [
			{
				kind: "step",
				name: "refund",
				steps: [
					{
						kind: "service",
						text: "inStep(refund, { id: input.id })",
						name: "refund",
						module: "Refund",
					},
				],
			},
		],
	},
	{ kind: "timer", name: "followUp", text: 'wait("followUp", deps.pause)' },
	{
		kind: "each",
		of: "const turn of turns",
		steps: [
			{
				kind: "ask",
				name: "turn-*",
				text: `askUntil("turn", model, { key: turn, tools: TOOLS })`,
				model: "model",
				tools: "TOOLS",
			},
			{ kind: "guard", name: "approve", text: 'guard("approve", check)' },
			{
				kind: "branch",
				when: "approve fails GuardRefused",
				steps: [{ kind: "value", text: "false" }],
			},
		],
	},
];

function withFlowSteps(steps: unknown): Manifest {
	const m = minimal();
	const flow = {
		kind: "flow",
		name: "Books.approval",
		module: m.modules[0]?.name ?? "",
		...(steps === undefined ? {} : { steps }),
	};
	return {
		...m,
		modules: m.modules.map((x, i) => (i === 0 ? { ...x, flows: [flow] } : x)),
	} as Manifest;
}

describe("a flow's steps, the manifest's key on a flow's row", () => {
	test("psytogen diff across a flow's steps: a step taken out of a branch is one removed a line, at its path on the flow's row", () => {
		const before = withFlowSteps(FLOW_STEPS);
		const after = withFlowSteps(FLOW_STEPS.filter((s) => s.kind !== "branch"));
		const at = [
			"modules",
			before.modules[0]?.name ?? "",
			"flows",
			"Books.approval",
			"steps",
		];
		expect(diffManifests(before, after)).toEqual([
			{
				path: [...at, "2"],
				kind: "removed",
				before: { kind: "branch", when: "approved" },
			},
			{
				path: [...at, "2", "steps", "0"],
				kind: "removed",
				before: { kind: "step", name: "refund" },
			},
			{
				path: [...at, "2", "steps", "0", "steps", "0"],
				kind: "removed",
				before: {
					kind: "service",
					text: "inStep(refund, { id: input.id })",
					name: "refund",
					module: "Refund",
				},
			},
		]);
		expect(diffManifests(withFlowSteps(undefined), before)).toEqual([
			{ path: at, kind: "added", after: FLOW_STEPS },
		]);
	});
});
