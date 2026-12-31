import type { Flow, Manifest, Step } from "@psytogen/mapper";
import { expect, test } from "vitest";
import {
	diagramProblems,
	flowDiagram,
	flowRow,
	flowsOf,
} from "./flow-layout.js";
import { flowAnswers } from "./reads.js";
import { connectorPath } from "./route.js";

const FIXTURES = import.meta.glob<Manifest>(
	[
		"../../mapper/fixtures/**/manifest.json",
		"../../mapper/src/fixtures/manifests/*.json",
		"!../../mapper/src/fixtures/manifests/*.expected.json",
	],
	{ import: "default", eager: true },
);

const service = (name: string) => ({
	kind: "service" as const,
	text: `inStep(${name}, input, roleOf)`,
	name,
	module: "Order",
});

const MAY: Step = {
	kind: "step",
	name: "may",
	steps: [service("mayOrder")],
	options: "before each step",
};

const EVERY_FORM: Flow = {
	kind: "flow",
	name: "Order.every",
	module: "Order",
	version: "2",
	waits: {
		approve: { answer: "starter" },
		retry: { answer: "role:admin" },
	},
	asks: [{ name: "draft", turns: 3 }],
	starts: ["Order.every", "Order.child"],
	limits: { MOST_A_DAY: 50 },
	steps: [
		MAY,
		{
			kind: "step",
			name: "create",
			steps: [service("make")],
			options: "{ attempts: 1, final: true }",
		},
		{
			kind: "each",
			of: "const line of input.lines",
			steps: [
				{
					kind: "step",
					name: "price",
					steps: [{ kind: "inline", text: "staged(line)" }],
					options: "{ attempts: ATTEMPTS }",
				},
				{ kind: "timer", name: "settle", text: 'wait("settle", "1 minute")' },
			],
		},
		{
			kind: "ask",
			name: "draft",
			text: 'askUntil("draft", model, { turns: 3 })',
			model: "model",
			tools: "TOOLS",
		},
		{
			kind: "branch",
			when: "input.urgent",
			steps: [
				{ kind: "wait", name: "approve", text: 'waitFor("approve")' },
				{
					kind: "branch",
					when: "approved === false",
					steps: [{ kind: "refuse", reason: "declined", next: "ask again" }],
				},
			],
			else: [
				{ kind: "guard", name: "calm", text: 'guard("calm", check)' },
				{ kind: "inline", text: "Effect.log(input.id)" },
			],
		},
		{
			kind: "step",
			name: "<b>close</b>",
			steps: [
				{ kind: "continue", flow: "Order.every", text: "continueAs(input)" },
			],
		},
		{
			kind: "answer",
			text: "{ id: input.id, lines: [first, ...rest], 'note': `a, b`, recorded }",
		},
	],
};

const AN_AGENT_TYPE: Flow = {
	kind: "flow",
	name: "Order.triage",
	module: "Order",
	waits: { message: { answer: "starter" }, retry: { answer: "role:admin" } },
	asks: [{ name: "turn-*", turns: 4 }],
	starts: ["Order.triage"],
	steps: [
		{
			kind: "ask",
			name: "turn-*",
			text: "agentType(NAME, { tools: TOOLS, turns: 4 })",
			model: "models",
			tools: "TOOLS",
		},
	],
};

test("every flow of every fixture, a flow holding every form and an agent type: each step it draws one node or loop and no node two, every edge between two placed ends and routed, no node over another, the same twice", () => {
	const flows = [
		...Object.values(FIXTURES).flatMap(flowsOf),
		EVERY_FORM,
		AN_AGENT_TYPE,
	];
	expect(flows.length).toBeGreaterThan(10);
	for (const flow of flows) {
		const diagram = flowDiagram(flow);
		expect(JSON.stringify(flowDiagram(flow)), flow.name).toBe(
			JSON.stringify(diagram),
		);
		expect(diagramProblems(flow, diagram), flow.name).toEqual([]);
	}
});

test("a flow holding every form: the gate before the frame, the branch's else on its row and its steps below, the loop, held once with who answers retry, and the continuing step's edge back to the start", () => {
	const d = flowDiagram(EVERY_FORM);
	const node = (label: string) => d.nodes.find((n) => n.label === label);
	const gate = node("may");
	const frame = d.frame;
	expect([gate?.kind, frame !== undefined]).toEqual(["gate", true]);
	if (gate === undefined || frame === undefined) return;
	expect(gate.box.x + gate.box.w).toBeLessThan(frame.x);
	expect(gate.lines).toEqual(["before each step", "calls Order.mayOrder"]);
	expect([
		node("create")?.lines,
		node("price")?.lines,
		node("completed")?.lines,
	]).toEqual([
		["calls Order.make"],
		["attempts: ATTEMPTS"],
		["answers id, lines, note, recorded"],
	]);
	const branch = d.nodes.find((n) => n.step === "4");
	const calm = node("guard calm");
	const approve = node("wait approve");
	expect(calm?.box.y).toBe(
		(branch?.box.y ?? 0) + (branch?.box.h ?? 0) / 2 - (calm?.box.h ?? 0) / 2,
	);
	expect(approve?.box.y).toBeGreaterThan(calm?.box.y ?? 0);
	expect(approve?.lines).toEqual(["answered by the starter"]);
	expect(d.nodes.filter((n) => n.kind === "held")).toHaveLength(1);
	expect(d.nodes.find((n) => n.kind === "held")?.lines).toEqual([
		"waits retry, answered by role:admin",
	]);
	expect(d.edges.filter((e) => e.kind === "back").map((e) => e.step)).toEqual([
		"2",
		undefined,
	]);
	expect(
		d.edges
			.filter((e) => e.kind === "segment")
			.map((e) => [d.nodes.find((n) => n.id === e.from)?.label, e.to]),
	).toEqual([["<b>close</b>", "start"]]);
	expect(d.labels.map((l) => l.text)).toEqual(
		expect.arrayContaining([
			"yes: input.urgent",
			"no",
			"for each",
			"the next, line of input.lines",
			"into its next segment",
		]),
	);
	const migrating = {
		...EVERY_FORM,
		input: { id: "Schema.String" },
		marks: { id: { mark: "person" } },
		waits: {
			retry: { answer: "role:admin" },
			approve: {
				answer: "starter",
				marks: { "*": { mark: "personal", whose: { of: "sender" } } },
			},
		},
		migrations: { "1": "transform" },
	} as const;
	expect(flowRow(migrating, () => undefined)).toEqual({
		name: "Order.every",
		module: "Order",
		version: "2",
		input: [
			{ field: "id", schema: "Schema.String", whose: "names the person" },
		],
		migrations: [{ from: "1", how: "by a transform" }],
		agentType: false,
		steps: 4,
		chain: [
			{ name: "create", ask: false },
			{ name: "price", ask: false },
			{ name: "settle", ask: false },
			{ name: "draft", ask: true },
			{ name: "<b>close</b>", ask: false },
		],
		waits: [
			{
				name: "approve",
				who: "the starter",
				timer: false,
				personal: "whole personal, of the sender",
			},
			{ name: "retry", who: "role:admin", timer: false },
			{ name: "settle", who: "a timer", timer: true },
		],
		starts: ["Order.child"],
		continues: true,
		limits: [{ name: "MOST_A_DAY", value: "50" }],
	});
});

test("an ask stating its shape draws the shape's name beside its tools, an empty list of tools not at all, and one turn as one", () => {
	const flow: Flow = {
		...AN_AGENT_TYPE,
		asks: [{ name: "triage", turns: 2 }],
		steps: [
			{
				kind: "ask",
				name: "triage",
				text: 'askUntil("triage", model, { turns: 2, shape: Triage })',
				model: "model",
				tools: "TOOLS",
				shape: {
					name: "Triage",
					text: "Schema.Struct({ priority: Schema.String })",
				},
			},
		],
	};
	const linesOf = (f: Flow) =>
		flowDiagram(f)
			.nodes.filter((n) => n.kind === "ask")
			.map((n) => n.lines);
	expect(linesOf(flow)).toEqual([
		["asks the model, up to 2 turns", "tools TOOLS · shape Triage"],
	]);
	const step = flow.steps?.[0];
	if (step?.kind !== "ask") throw new Error("no ask");
	const { tools: _tools, shape: _shape, ...bare } = step;
	expect(linesOf({ ...flow, steps: [bare] })).toEqual([
		["asks the model, up to 2 turns"],
	]);
	expect(
		linesOf({
			...flow,
			asks: [{ name: "triage", turns: 1 }],
			steps: [
				{ ...step, tools: "[]" },
				{ ...bare, tools: "[ ]" },
			],
		}),
	).toEqual([
		["asks the model, up to 1 turn", "shape Triage"],
		["asks the model, up to 1 turn"],
	]);
});

test("an agent type: its one ask, closing into its next segment, and no version; a flow no manifest holds is not drawn", () => {
	const d = flowDiagram(AN_AGENT_TYPE);
	expect(
		d.nodes
			.map((n) => [n.kind, n.label, n.lines])
			.filter(([k]) => k !== "start"),
	).toEqual([
		["ask", "turn-*", ["asks the model, up to 4 turns", "tools TOOLS"]],
		["held", "held", ["waits retry, answered by role:admin"]],
		["ended", "ended", ["ended for good, who and why recorded"]],
	]);
	expect(d.edges.filter((e) => e.kind === "segment")).toHaveLength(1);
	expect([
		flowRow(AN_AGENT_TYPE, () => undefined).agentType,
		flowRow(AN_AGENT_TYPE, () => undefined).version,
	]).toEqual([true, undefined]);
	const manifest = Object.values(FIXTURES).find((m) => flowsOf(m).length > 0);
	expect(manifest).toBeDefined();
	if (manifest === undefined) return;
	const answers = flowAnswers(manifest, 7);
	const first = flowsOf(manifest)[0];
	expect(answers.list().flows.map((f) => f.name)).toEqual(
		flowsOf(manifest).map((f) => f.name),
	);
	expect(answers.one(first?.name ?? "")?.row.name).toBe(first?.name);
	expect(answers.one("Order.none")).toBeUndefined();
});

const ONE_STEP: Flow = {
	kind: "flow",
	name: "Waitlist.join",
	module: "Waitlist",
	version: "1",
	waits: { retry: { answer: "role:admin" } },
	steps: [
		{ kind: "step", name: "join", steps: [service("add")] },
		{ kind: "answer", text: "{ id }" },
	],
};

const WAITS_ONLY: Flow = {
	kind: "flow",
	name: "Waitlist.wait",
	module: "Waitlist",
	version: "1",
	waits: { approve: { answer: "starter" }, retry: { answer: "role:admin" } },
	steps: [
		{ kind: "wait", name: "approve", text: 'waitFor("approve")' },
		{ kind: "answer", text: "{ id }" },
	],
};

test("held: with one step that can hold, the gate none, the held edge leaves it and the retry's arrowhead lands on it; with several or none, both meet the frame under no step; each says what holds that flow and what a retry runs; ended for good, held or not, by psytogen end or endFlow; a retry onto the frame under its last node is found", () => {
	const ends = (d: ReturnType<typeof flowDiagram>) => {
		const retry = d.edges.find((e) => e.kind === "back" && e.from === "held");
		return [
			retry?.to,
			d.edges.find((e) => e.kind === "held")?.from,
			retry?.path.segments.at(-1)?.to[1],
		];
	};
	const one = flowDiagram(ONE_STEP);
	const join = one.nodes.find((n) => n.label === "join");
	const gated = flowDiagram({
		...ONE_STEP,
		steps: [MAY, ...(ONE_STEP.steps ?? [])],
	});
	const joinGated = gated.nodes.find((n) => n.label === "join");
	expect([ends(one), ends(gated)]).toEqual([
		[join?.id, join?.id, (join?.box.y ?? 0) + (join?.box.h ?? 0)],
		[
			joinGated?.id,
			joinGated?.id,
			(joinGated?.box.y ?? 0) + (joinGated?.box.h ?? 0),
		],
	]);
	expect(
		one.nodes.filter((n) => n.kind === "ended").map((n) => [n.label, n.lines]),
	).toEqual([["ended", ["ended for good, who and why recorded"]]]);
	expect(
		one.edges
			.filter((e) => e.kind === "ended" || e.to === "ended")
			.map((e) => [e.kind, e.from, e.to]),
	).toEqual([["ended", "held", "ended"]]);
	const said = (flow: Flow) =>
		flowDiagram(flow)
			.labels.filter((l) => l.kind === "held" || l.text.startsWith("retry:"))
			.map((l) => l.text);
	const anywhere = "a body's mistake, other code or five failed runs";
	const ended =
		"held or not: psytogen end <flow id> --reason, or endFlow in code";
	expect([ONE_STEP, EVERY_FORM, WAITS_ONLY].map(said)).toEqual([
		[
			`a step out of attempts, ${anywhere}`,
			"retry: replayed, it runs again, its attempts afresh",
			ended,
		],
		[
			`a step out of attempts, ${anywhere}`,
			"retry: replayed, the step that held runs again",
			ended,
		],
		[anywhere, "retry: replayed, it goes on where it stopped", ended],
	]);
	const many = flowDiagram(EVERY_FORM);
	const frame = many.frame;
	if (frame === undefined) throw new Error("no frame");
	const foot = frame.y + frame.h;
	expect([ends(many), ends(flowDiagram(WAITS_ONLY))[0]]).toEqual([
		["steps", "steps", foot],
		"steps",
	]);
	const last = many.nodes.find(
		(n) => n.label === "completed" && n.step === "6",
	);
	if (last === undefined) throw new Error("no completed");
	const x = last.box.x + last.box.w / 2;
	const under = {
		...many,
		edges: many.edges.map((e) =>
			e.kind === "back" && e.from === "held"
				? {
						...e,
						path: connectorPath(
							{
								id: e.id,
								from: e.from,
								to: e.to,
								points: [
									[x, foot + 40],
									[x, foot],
								],
								rooms: [],
							},
							"square",
						),
					}
				: e,
		),
	};
	expect([
		diagramProblems(EVERY_FORM, many),
		diagramProblems(EVERY_FORM, under),
	]).toEqual([[], ["the retry ends under a step it may not run"]]);
});

test("whose a step's result and an ask's answer are is a line of their own, the last, in a box holding every line", () => {
	const whose = { of: "starter" } as const;
	const d = flowDiagram({
		...EVERY_FORM,
		steps: [
			{ kind: "step", name: "a", steps: [service("get")], whose },
			{
				kind: "ask",
				name: "draft",
				text: "askUntil",
				model: "m",
				tools: "TOOLS",
				whose,
			},
		],
	});
	const [a, draft] = ["a", "draft"].map((l) =>
		d.nodes.find((n) => n.label === l),
	);
	expect(a?.lines).toEqual(["calls Order.get", "personal, of the starter"]);
	expect(draft?.lines).toEqual([
		"asks the model, up to 3 turns",
		"tools TOOLS",
		"personal, of the starter",
	]);
	expect(draft?.box.h).toBeGreaterThan(a?.box.h ?? 0);
	expect(draft?.box.y).toBeGreaterThanOrEqual(0);
});
