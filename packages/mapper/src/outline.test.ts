import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "vitest";
import type { Manifest } from "./manifest.js";
import { OUTLINE_FORM, outlineOf } from "./outline.js";
import type { Step } from "./steps.js";

const root = mkdtempSync(join(tmpdir(), "outline-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const mapped = (flow: object, projection = "") => {
	writeFileSync(join(root, "totals.ts"), projection);
	return {
		modules: [
			{
				name: "Order",
				flows: [
					{ kind: "flow", name: "Order.fulfil", module: "Order", ...flow },
				],
				readModels: [
					{ name: "totals", file: "totals.ts", tables: ["totals"] },
					{ name: "asked", file: "asked.ts", tables: [] },
				],
			},
		],
	} as unknown as Manifest;
};

const STEPS: Step[] = [
	{
		kind: "step",
		name: "may",
		options: "before each step",
		steps: [{ kind: "inline", text: "may()" }],
	},
	{
		kind: "step",
		name: "make",
		options: "{ attempts: 1 }",
		steps: [{ kind: "inline", text: "made()" }],
	},
	{
		kind: "branch",
		when: "input.big",
		steps: [
			{ kind: "wait", name: "approval", text: 'waitFor("approval")' },
			{ kind: "ask", name: "draft", text: "askUntil(…)", model: "m" },
		],
		else: [{ kind: "guard", name: "stock", text: "guard(…)" }],
	},
	{
		kind: "each",
		of: "const line of input.lines",
		steps: [{ kind: "timer", name: "cool-*", text: 'wait("cool", "1 day")' }],
	},
	{ kind: "answer", text: "{ id: input.id }" },
];

test("a flow's outline is its input, its waits and its steps by name, in this form; a change to what a line says of the same code raises OUTLINE_FORM", () => {
	const manifest = mapped({
		version: "1",
		input: { id: "Schema.String", big: "Schema.Boolean" },
		waits: {
			retry: { answer: "role:admin" },
			approval: { answer: "starter", payload: "Schema.Boolean" },
		},
		steps: STEPS,
	});
	const { form, flows } = outlineOf(root, manifest);
	expect([form, OUTLINE_FORM]).toEqual([1, 1]);
	expect(flows["Order.fulfil"]).toEqual({
		version: "1",
		lines: [
			"input big: Schema.Boolean",
			"input id: Schema.String",
			"waits: approval answered by starter, Schema.Boolean",
			"waits: retry answered by role:admin",
			"step make",
			"if input.big",
			'  wait approval · waitFor("approval")',
			"  ask draft",
			"else",
			"  guard stock",
			"each const line of input.lines",
			'  timer cool-* · wait("cool", "1 day")',
			"answer",
		],
	});
});

test("a flow whose version its package states has no outline, nor has a read model that keeps no row; a comment and the layout change no projection's digest, its code does", () => {
	const digest = (projection: string) => {
		const { flows, projections } = outlineOf(root, mapped({}, projection));
		expect(flows).toEqual({});
		expect(Object.keys(projections)).toEqual(["Order.totals"]);
		return projections["Order.totals"];
	};
	const plain = digest(
		"export const row = (held) => ({ id: held.id, seq: held.seq });",
	);
	expect(
		digest(
			"// a row\nexport const row = (held) => ({\n\tid: held.id,\n\tseq: held.seq,\n});\n",
		),
	).toBe(plain);
	expect(digest("export const row = (held) => ({ id: held.id });")).not.toBe(
		plain,
	);
});
