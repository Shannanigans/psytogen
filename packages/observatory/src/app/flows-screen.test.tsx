import type { Flow } from "@psytogen/mapper";
import { renderToString } from "react-dom/server";
import { expect, test } from "vitest";
import { flowDiagram, flowRow } from "../flow-layout.js";
import { failedAs, READING, readAs } from "../reading.js";
import type { LifeRead } from "../reads.js";
import { FlowDrawing, FlowOne } from "./flows-screen.js";
import { FlowBody, placeWords } from "./instance-screen.js";
import { placeOn, reachedIn } from "./instances.js";

const MARKED: Flow = {
	kind: "flow",
	name: "Order.<i>marked</i>",
	module: "Order",
	version: "1",
	waits: { retry: { answer: "role:admin" } },
	steps: [
		{
			kind: "step",
			name: "<b>create</b>",
			steps: [{ kind: "inline", text: "Effect.succeed('<script>')" }],
		},
		{ kind: "wait", name: "approve", text: 'waitFor("approve")' },
		{ kind: "answer", text: "{ id: '<img>' }" },
	],
};

test("a flow's drawing renders on a server: each node's words once, as text, never markup", () => {
	const diagram = flowDiagram(MARKED);
	const html = renderToString(<FlowDrawing diagram={diagram} />);
	expect(html).not.toMatch(/<(?:b|i|script|img)>/);
	for (const node of diagram.nodes.filter((n) => n.label !== "")) {
		const shown = node.label
			.replace(/&/g, "&amp;")
			.replace(/</g, "&lt;")
			.replace(/>/g, "&gt;");
		expect(html.split(`>${shown}</text>`).length - 1, node.label).toBe(1);
	}
	expect(html).toContain('aria-label="Order.&lt;i&gt;marked&lt;/i&gt;, its');
});

const FULFIL: Flow = {
	kind: "flow",
	name: "Order.fulfil",
	module: "Order",
	version: "1",
	waits: { paid: { answer: "anyone" }, retry: { answer: "anyone" } },
	steps: [
		{
			kind: "step",
			name: "create",
			steps: [{ kind: "inline", text: "make(input)" }],
		},
		{ kind: "wait", name: "paid", text: 'waitFor("paid")' },
		{ kind: "answer", text: "{ id: input.id }" },
	],
};

const CHAT: Flow = {
	kind: "flow",
	name: "Support.chat",
	module: "Support",
	version: "1",
	waits: { message: { answer: "starter" }, retry: { answer: "anyone" } },
	steps: [
		{ kind: "wait", name: "message", text: 'waitFor("message")' },
		{
			kind: "step",
			name: "close",
			steps: [
				{ kind: "continue", flow: "Support.chat", text: "continueAs(input)" },
			],
		},
	],
};

const kept = (kind: string, payload: Record<string, unknown> = {}) => ({
	seq: 4,
	kind,
	payload,
	recordedAt: "2026-12-14T10:00:00.000Z",
});

const drawnFor = (
	flow: Flow,
	state: string,
	life: Omit<LifeRead, "state" | "failures">,
	stepAt?: string,
) => {
	const diagram = flowDiagram(flow);
	const row = {
		flow: flow.name,
		state,
		life: { state, failures: 0, ...life },
		...(stepAt === undefined ? {} : { stepAt }),
	};
	const place = placeOn(diagram, row);
	const html = renderToString(
		<FlowBody row={row} listed mapped diagram={diagram} place={place} />,
	);
	return {
		diagram,
		place: place.drawn,
		words: placeWords(place),
		marked: [
			...html.matchAll(
				/<g class="n fd k-(\w+) here st st-(\w+)"[^>]*>(?:(?!<\/g>).)*?<text class="fd-name"[^>]*>([^<]*)<\/text>/g,
			),
		].map((m) => `${m[3]} ${m[1]} ${m[2]}`),
		pointers: html.split('class="fd-here"').length - 1,
		legend: html.includes("this instance is here"),
	};
};

test("the Diagram tab marks the node the engine says an instance is at in its state's tone, and names the mark in its legend only where it draws one; an ended instance and a place not on the map are said in its head, nothing marked", () => {
	const waiting = drawnFor(FULFIL, "waiting", {
		wait: kept("wait_started", { name: "paid" }),
	});
	expect(waiting).toMatchObject({
		place: "here",
		words: "this instance marked where it is",
		marked: ["wait paid wait waiting"],
		pointers: 2,
		legend: true,
	});
	expect(
		drawnFor(FULFIL, "running", { step: kept("step_started") }, "create"),
	).toMatchObject({
		place: "here",
		marked: ["create step running"],
		legend: true,
	});
	expect(
		drawnFor(
			FULFIL,
			"held",
			{ hold: kept("flow_held", { reason: "step", step: "create" }) },
			"create",
		),
	).toMatchObject({
		place: "here",
		marked: ["create step held"],
		legend: true,
	});
	for (const [state, life, stepAt] of [
		["completed", { end: kept("flow_completed") }, "create"],
		["failed", { end: kept("flow_failed") }, undefined],
	] as const) {
		expect(drawnFor(FULFIL, state, life, stepAt)).toMatchObject({
			place: "ended",
			words: "this instance is over",
			marked: [],
			pointers: 0,
			legend: false,
		});
	}
	for (const [state, life, stepAt] of [
		["held", { hold: kept("flow_held", { reason: "fence" }) }, undefined],
		["running", { step: kept("step_started") }, "pick"],
		["open", {}, undefined],
	] as const) {
		expect(drawnFor(FULFIL, state, life, stepAt)).toMatchObject({
			place: "off",
			words: "its place not on the map",
			marked: [],
			pointers: 0,
			legend: false,
		});
	}
	const segment = drawnFor(CHAT, "waiting", {
		wait: kept("wait_started", { name: "message" }),
	});
	expect(segment.diagram.edges.some((e) => e.kind === "segment")).toBe(true);
	expect(segment).toMatchObject({
		place: "here",
		marked: ["wait message wait waiting"],
		legend: true,
	});
});

const SHIP: Flow = {
	...FULFIL,
	steps: [
		{
			kind: "step",
			name: "create",
			steps: [{ kind: "inline", text: "make(input)" }],
		},
		{ kind: "wait", name: "paid", text: 'waitFor("paid")' },
		{
			kind: "step",
			name: "ship",
			steps: [{ kind: "inline", text: "send(input)" }],
		},
		{ kind: "answer", text: "{ id: input.id }" },
	],
};

const shaded = (
	flow: Flow,
	steps: string[],
	more: boolean,
	life: Omit<LifeRead, "state" | "failures">,
	stepAt?: string,
) => {
	const diagram = flowDiagram(flow);
	const row = {
		flow: flow.name,
		state: "waiting",
		life: { state: "waiting", failures: 0, ...life },
		...(stepAt === undefined ? {} : { stepAt }),
	};
	const place = placeOn(diagram, row);
	const reached = reachedIn(
		diagram,
		{ steps, more },
		place.drawn === "here" ? place.nodes : new Set(),
	);
	const html = renderToString(
		<FlowBody
			row={row}
			listed
			mapped
			diagram={diagram}
			place={place}
			reached={reached}
		/>,
	);
	const named = (kind: string) =>
		[
			...html.matchAll(
				new RegExp(
					`<g class="n fd k-\\w+ ${kind}"[^>]*>(?:(?!</g>).)*?<text class="fd-name"[^>]*>([^<]*)</text>`,
					"g",
				),
			),
		].map((m) => m[1]);
	return {
		done: named("done"),
		unreached: named("unreached"),
		legend: [
			...html.matchAll(
				/<span(?: class="lowv")?>(done in this \w+|not reached)<\/span>/g,
			),
		].map((m) => m[1]),
	};
};

test("the Diagram tab draws each step the instance completed done and every other step not reached, none not reached while the steps read were not all of them, the node it is at neither, its legend naming both, done in this run, or in this segment of a conversation", () => {
	const paid = { wait: kept("wait_started", { name: "paid" }) };
	expect(shaded(SHIP, ["create"], false, paid)).toEqual({
		done: ["create"],
		unreached: ["ship"],
		legend: ["done in this run", "not reached"],
	});
	expect(shaded(SHIP, ["create", "ship"], false, paid)).toEqual({
		done: ["create", "ship"],
		unreached: [],
		legend: ["done in this run", "not reached"],
	});
	expect(shaded(SHIP, ["create"], true, paid)).toEqual({
		done: ["create"],
		unreached: [],
		legend: ["done in this run", "not reached"],
	});
	expect(shaded(SHIP, ["create"], false, {}, "create")).toEqual({
		done: [],
		unreached: ["ship"],
		legend: ["done in this run", "not reached"],
	});
	expect(
		shaded(CHAT, ["close"], false, {
			wait: kept("wait_started", { name: "message" }),
		}),
	).toEqual({
		done: ["close"],
		unreached: [],
		legend: ["done in this segment", "not reached"],
	});
});

test("a flow's side counts its open instances by state from the first page of flowCounts, + past the limit, failing and held red where either is, with the button to its instances, and no count for a flow past a full page; with no database answering it says no count, and a failed read its line", () => {
	const read = {
		mapped: 1,
		row: flowRow(FULFIL, () => undefined),
		diagram: flowDiagram(FULFIL),
	};
	const side = (counts: Parameters<typeof FlowOne>[0]["counts"]) =>
		renderToString(
			<FlowOne read={read} counts={counts} toInstances={() => undefined} />,
		)
			.split('<aside class="fone-side">')[1]
			?.split("Waits")[0]
			?.replace(/<!-- -->/g, "");
	const migrating = (migrations: typeof read.row.migrations) =>
		renderToString(
			<FlowOne
				read={{ ...read, row: { ...read.row, migrations } }}
				counts={undefined}
				toInstances={() => undefined}
			/>,
		).replace(/<!-- -->/g, "");
	expect(migrating([])).not.toContain("Migrates from");
	expect(
		migrating([{ from: "1", how: "by a transform" }]).split("Migrates from")[1],
	).toContain(
		'<span class="label">version 1</span><span>by a transform</span>',
	);
	const { input: _, ...bare } = read.row;
	const taking = (input: typeof read.row.input) =>
		renderToString(
			<FlowOne
				read={{
					...read,
					row: input === undefined ? bare : { ...bare, input },
				}}
				counts={undefined}
				toInstances={() => undefined}
			/>,
		).replace(/<!-- -->/g, "");
	const heading = '<div class="label">Input';
	expect(taking(undefined)).not.toContain(heading);
	expect(taking([{ schema: "ReactionInput" }])).toContain(
		`${heading}</div><div class="kv-grid"><span>ReactionInput</span>`,
	);
	expect(taking([{ field: "id", schema: "Schema.String" }])).toContain(
		`${heading}<span class="cnt">1</span></div><div class="kv-grid"><span class="label">id</span><span class="cut" title="Schema.String">Schema.String</span>`,
	);
	const c = (count: number, more = false) => ({ count, more });
	const opens = {
		open: c(0),
		running: c(0),
		retrying: c(0),
		waiting: c(0),
		failing: c(0),
		held: c(0),
	};
	const page = {
		every: { open: opens },
		flows: [
			{
				flow: "Order.fulfil",
				open: { ...opens, running: c(2), waiting: c(1000, true), held: c(3) },
				ended: c(4),
			},
			{ flow: "Order.ship", open: { ...opens, running: c(9) }, ended: c(0) },
		],
		next: null,
	};
	expect(side(readAs(page))).toMatch(
		/Instances<span class="cnt">1,005\+ open<\/span>.*<span class="label">running<\/span><span>2<\/span><span class="label">waiting<\/span><span>1,000\+<\/span><span class="label">failing · held<\/span><span class="st-held">0 · 3<\/span><\/div><div class="fone-go"><button type="button" class="press primary"><kbd>⏎<\/kbd>its instances<\/button>/,
	);
	expect(
		side(readAs({ ...page, flows: page.flows.slice(1), next: "Order.ship" })),
	).toMatch(/Instances<span class="cnt">–<\/span><\/div><div class="fone-go">/);
	expect(side(undefined)).toMatch(
		/Instances<span class="cnt">–<\/span><\/div><div class="fone-go">/,
	);
	expect(side(READING)).toMatch(
		/<span class="cnt">–<\/span><\/div><div class="fone-go">/,
	);
	expect(side(failedAs("the database refused"))).toContain(
		'<div class="note-line">the database refused</div>',
	);
});
