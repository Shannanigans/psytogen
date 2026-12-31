import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { Manifest } from "../manifest.js";
import { readTree } from "../tree.js";
import { TEMPLATE_FORM, templateCalls } from "./template-calls.js";

let roots: string[] = [];
afterEach(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
	roots = [];
});

const templateOf = (name: string, fields: string) =>
	[
		'import { template } from "@psytogen/flow";',
		'import { Schema } from "effect";',
		`export const ${name} = template({ name: "${name}", ${fields} });`,
	].join("\n");

const WELCOME =
	'slots: Schema.Struct({ name: Schema.String, "order": Schema.String }), text: `Hi {{name}}, {{order}} {{link}} {{name}}`';

function readOn(files: Record<string, string>) {
	const root = mkdtempSync(join(tmpdir(), "psytogen-template-calls-"));
	roots.push(root);
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), text);
	}
	const manifest = {
		version: 3,
		service: { name: "s", path: "" },
		layers: [{ kind: "layer", name: "modules", mayImport: [] }],
		clients: [],
		stores: [],
		unmanaged: { modules: [], files: [] },
		modules: [
			{
				kind: "module",
				name: "Shop",
				path: "shop",
				layer: "modules",
				pages: [],
				tables: [],
				entities: [],
				surfaces: [],
			},
		],
	} as unknown as Manifest;
	return templateCalls.read({
		root,
		service: "",
		tree: readTree(root),
		manifest,
		options: {},
	}).reading;
}

describe("the unit template-calls", () => {
	test("reads a template in its directory: its slots, its text's holes and the files but tests importing it, beside its directory's files and hash", () => {
		const user = 'import { welcome } from "../templates/welcome/welcome.ts";';
		const reading = readOn({
			"shop/templates/welcome/welcome.ts": templateOf("welcome", WELCOME),
			"shop/templates/welcome/welcome.test.ts": user,
			"shop/services/greet.ts": `${user}\nexport const greet = () => welcome.render;`,
			"shop/services/other.ts": "export const welcome = 1;",
		});
		expect(reading.unresolved).toEqual([]);
		expect(reading.templates).toEqual([
			expect.objectContaining({
				module: "Shop",
				name: "welcome",
				directory: "shop/templates/welcome",
				file: "shop/templates/welcome/welcome.ts",
				slots: ["name", "order"],
				holes: ["link", "name", "order"],
				importedBy: ["shop/services/greet.ts"],
			}),
		]);
		expect(Object.keys(reading.templates?.[0]?.files ?? {})).toEqual([
			"welcome.test.ts",
			"welcome.ts",
		]);
	});

	test("a directory that calls no template(…) is read in place, its slots its files' holes, and is one line at the directory naming the form", () => {
		const reading = readOn({ "shop/templates/plain/body.md": "Hi {{name}}" });
		expect(reading.unresolved).toEqual([
			{ file: "shop/templates/plain", text: `${TEMPLATE_FORM}: no call` },
		]);
		expect(reading.templates).toEqual([
			expect.objectContaining({ name: "plain", slots: ["name"] }),
		]);
		expect(reading.templates?.[0]?.file).toBeUndefined();
	});

	test("each other form is one line naming the form to use", () => {
		const reading = readOn({
			"shop/templates/a/a.ts": templateOf("b", WELCOME),
			"shop/templates/c/c.ts": templateOf(
				"c",
				"slots: { name: Schema.String }, text: `x`",
			),
			"shop/templates/d/d.ts": templateOf(
				"d",
				'slots: Schema.Struct({}), text: "a" + "b"',
			),
			"shop/templates/e/e.ts": templateOf("e", WELCOME).replace(
				"export const",
				"const",
			),
			"shop/services/f.ts": templateOf("f", WELCOME),
		});
		const forms = reading.unresolved.map((u) => [
			u.file,
			u.text.startsWith(`${TEMPLATE_FORM}: `),
		]);
		expect(forms).toEqual([
			["shop/services/f.ts", true],
			["shop/templates/a/a.ts", true],
			["shop/templates/c/c.ts", true],
			["shop/templates/d/d.ts", true],
			["shop/templates/e/e.ts", true],
		]);
		expect(reading.templates).toHaveLength(4);
		expect(
			reading.templates?.every(
				(t) => t.file === undefined && t.holes === undefined && t.slots,
			),
		).toBe(true);
	});
});
