import { fileURLToPath } from "node:url";
import type { FactVersionCount } from "@psytogen/flow";
import type { Manifest } from "@psytogen/mapper";
import { describe, expect, test, vi } from "vitest";
import { runPipeline } from "./pipeline.js";
import {
	flowsText,
	flowVersions,
	versionedByPackage,
	versionsOutput,
} from "./versions.js";

vi.setConfig({ testTimeout: 30_000 });

const FIXTURE = fileURLToPath(
	new URL("../../mapper/fixtures/fact-evolution/", import.meta.url),
);
const DATABASE = "postgres://someone:secret@127.0.0.1:1/x";
const FILE = "backend/src/modules/Order/facts.ts";

async function versionsOf(
	rows: ReadonlyArray<FactVersionCount>,
	format: "text" | "json" = "text",
) {
	const { manifest, output } = await runPipeline(FIXTURE);
	const asked: string[] = [];
	const result = await versionsOutput(
		manifest,
		output,
		DATABASE,
		format,
		{},
		async (url) => {
			asked.push(url);
			return { facts: rows, open: [], failed: new Map() };
		},
	);
	expect(asked).toEqual([DATABASE]);
	return result;
}

describe("psytogen versions's output", () => {
	test("the text: one line per kind, a kind with none no facts, then the counts; every version readable, unreadable false", async () => {
		const { text, unreadable } = await versionsOf([
			{ kind: "OrderCreated", version: 3, count: 1 },
		]);
		expect(text).toBe(
			[
				"Order.OrderCreated · current 3 · version 3: 1 fact",
				"Order.OrderShipped · current 2 · no facts",
				"kinds: 2 · facts: 1 · unreadable: 0",
				"",
			].join("\n"),
		);
		expect(unreadable).toBe(false);
	});

	test("a version the chain cannot read, one past the gap and one above the current, marked unreadable, the rows sorted by version; unreadable true (the runner's exit 1)", async () => {
		const { text, unreadable } = await versionsOf([
			{ kind: "OrderShipped", version: 3, count: 1 },
			{ kind: "OrderCreated", version: 3, count: 4 },
			{ kind: "OrderCreated", version: 1, count: 2 },
			{ kind: "OrderShipped", version: 1, count: 1 },
			{ kind: "OrderCreated", version: 2, count: 1 },
		]);
		expect(text).toBe(
			[
				"Order.OrderCreated · current 3 · version 1: 2 facts, unreadable · version 2: 1 fact, unreadable · version 3: 4 facts",
				"Order.OrderShipped · current 2 · version 1: 1 fact · version 3: 1 fact, unreadable",
				"kinds: 2 · facts: 9 · unreadable: 3",
				"",
			].join("\n"),
		);
		expect(unreadable).toBe(true);
	});

	test("the JSON canonical: keys sorted at every level, two-space indent and a newline; unreadable only where it is", async () => {
		const { text, unreadable } = await versionsOf(
			[
				{ kind: "OrderCreated", version: 2, count: 3 },
				{ kind: "OrderShipped", version: 2, count: 1 },
			],
			"json",
		);
		const expected = {
			flows: [],
			modules: [
				{
					file: FILE,
					kinds: [
						{
							current: 3,
							kind: "OrderCreated",
							versions: [{ count: 3, unreadable: true, version: 2 }],
						},
						{
							current: 2,
							kind: "OrderShipped",
							versions: [{ count: 1, version: 2 }],
						},
					],
					module: "Order",
				},
			],
		};
		expect(text).toBe(`${JSON.stringify(expected, null, 2)}\n`);
		expect(unreadable).toBe(true);
	});

	test("a kind no module's facts.ts names is not listed, the engine's and an unread module's among them, nor counted", async () => {
		const { text, unreadable } = await versionsOf([
			{ kind: "flow_started", version: 1, count: 5 },
			{ kind: "StockCounted", version: 9, count: 2 },
			{ kind: "OrderPlaced", version: 1, count: 1 },
			{ kind: "OrderShipped", version: 2, count: 2 },
		]);
		expect(text).toBe(
			[
				"Order.OrderCreated · current 3 · no facts",
				"Order.OrderShipped · current 2 · version 2: 2 facts",
				"kinds: 2 · facts: 2 · unreadable: 0",
				"",
			].join("\n"),
		);
		expect(unreadable).toBe(false);
	});
});

describe("psytogen versions's flows", () => {
	const flow = (name: string, more: object) => ({
		kind: "flow",
		name,
		module: "Order",
		...more,
	});
	const manifest = {
		modules: [
			{
				name: "Order",
				flows: [
					flow("Order.fulfil", {
						version: "2",
						waits: {},
						migrations: { "0": "transform", "1": "no-transform" },
					}),
					flow("Order.idle", { version: "1", waits: {} }),
					flow("Order.odd", {}),
					flow("Order.triage", {
						steps: [{ kind: "ask", name: "turn-*" }],
						migrations: { "8": "unread" },
					}),
				],
				gateways: [{ name: "mail", delivery: { name: "Order.mailed" } }],
			},
		],
	} as unknown as Manifest;
	const rows = flowVersions(
		manifest,
		{
			"Order.triage": { version: "9-memory", migrations: {} },
			"Order.mailed": { version: "2", migrations: { "1": "transform" } },
		},
		[
			{ flow: "Order.fulfil", version: "1", count: 12 },
			{ flow: "Order.fulfil", version: "2", count: 3 },
			{ flow: "Order.gone", version: "1", count: 1 },
			{ flow: "Order.mailed", version: "1", count: 4 },
			{ flow: "Order.odd", version: "1", count: 1 },
			{ flow: "Order.triage", version: "7", count: 2 },
		],
		new Map([
			[
				"Order.fulfil",
				[
					{
						version: "1",
						count: 3,
						newest: ["Order.fulfil:9", "Order.fulfil:8"],
					},
				],
			],
			[
				"Order.idle",
				[
					{ version: "0", count: 1, newest: ["Order.idle:1"] },
					{
						version: "0",
						count: 2,
						newest: ["Order.idle:3", "Order.idle:2"],
						erased: true,
					},
				],
			],
		]),
	);

	test("an agent type's and a delivery's version are asked of their packages, no other's", () => {
		expect(versionedByPackage(manifest)).toEqual([
			"Order.triage",
			"Order.mailed",
		]);
	});

	test("a line a flow: each version with an open or a failed instance or a migration stated from it, whether this code runs it and its migration, its failed named under it, those erased apart and no migration advised for them; a flow the code does not hold and one whose version was not read said so", () => {
		expect(flowsText(rows).split("\n")).toEqual([
			"Order.fulfil · current 2 · version 0: none open, not run by this code, a migration by a transform · version 1: 12 open, 3 failed, not run by this code, a migration with no transform (a dry run checks its input) · version 2: 3 open",
			"  failed at version 1: Order.fulfil:9, Order.fulfil:8 and 1 more, on the Instances screen of psytogen view; next: psytogen migrate <flow id>, one at a time",
			"Order.gone · not in the code: restore the flow, or end each (psytogen end <flow id> --reason <text>) · version 1: 1 open, not run by this code",
			"Order.idle · current 1 · version 0: none open, 1 failed, 2 failed and erased, not run by this code, no migration stated",
			"  failed at version 0: Order.idle:1; next: psytogen migrate <flow id>, one at a time",
			"  failed at version 0 and erased, which no migration takes: Order.idle:3, Order.idle:2",
			"Order.mailed · current 2 · version 1: 4 open, not run by this code, a migration by a transform",
			"Order.odd · current not read · version 1: 1 open",
			"Order.triage · current 9-memory · version 7: 2 open, not run by this code, no migration stated · version 8: none open, not run by this code, a migration in a form not read",
			"flows: 6 · open: 23 · not run by this code: 19 · failed at another version: 4 · and erased: 2",
			"",
		]);
		expect(flowsText([])).toBe("");
	});

	test("the rows the JSON writes: a flow's module and current version where known, each version's open, its failed and its migration", () => {
		expect(rows.slice(0, 2)).toEqual([
			{
				flow: "Order.fulfil",
				module: "Order",
				current: "2",
				versions: [
					{ version: "0", open: 0, migration: "transform" },
					{
						version: "1",
						open: 12,
						failed: {
							count: 3,
							newest: ["Order.fulfil:9", "Order.fulfil:8"],
						},
						migration: "no-transform",
					},
					{ version: "2", open: 3 },
				],
			},
			{ flow: "Order.gone", versions: [{ version: "1", open: 1 }] },
		]);
	});
});
