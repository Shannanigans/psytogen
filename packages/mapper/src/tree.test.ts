import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import {
	readFileImports,
	readImports,
	readTree,
	type TreeFile,
} from "./tree.js";

function fixtureRoot(name: string): string {
	return fileURLToPath(
		new URL(`../fixtures/checker/${name}/`, import.meta.url),
	);
}

// Written by hand from the fixture files, not from readTree's output.
const expectedFiles: Record<string, TreeFile[]> = {
	clean: [
		{ path: "client/app.tsx", imports: ["../modules/orders/index.js"] },
		{
			path: "modules/orders/index.ts",
			imports: [
				"../../providers/db/index.js",
				"../pricing",
				"./order.js",
				"node:path",
			],
		},
		{ path: "modules/orders/order.ts", imports: [] },
		{ path: "modules/pricing/index.ts", imports: ["./price.js"] },
		{ path: "modules/pricing/price.ts", imports: [] },
		{ path: "providers/db/index.ts", imports: [] },
		{ path: "psytogen.ts", imports: [] },
	],
	"unmanaged-file": [
		{ path: "legacy/old.ts", imports: [] },
		{ path: "modules/order/index.ts", imports: [] },
		{ path: "modules/orders/stray.ts", imports: [] },
		{ path: "psytogen.ts", imports: [] },
		{ path: "scripts/seed.ts", imports: [] },
	],
	"forbidden-import": [
		{
			path: "modules/orders/index.ts",
			imports: ["../../providers/db/index.js", "../../routes/http/index.js"],
		},
		{ path: "providers/db/index.ts", imports: ["./missing.js"] },
		{ path: "psytogen.ts", imports: [] },
		{ path: "routes/http/index.ts", imports: ["../../providers/db/index.js"] },
	],
	"undeclared-surface": [
		{ path: "legacy/routes.ts", imports: [] },
		{ path: "modules/orders/router.ts", imports: [] },
		{ path: "psytogen.ts", imports: [] },
	],
};

describe("readTree", () => {
	for (const [name, files] of Object.entries(expectedFiles)) {
		test(`${name}: the files and their imports, sorted`, () => {
			const root = fixtureRoot(name);
			expect(readTree(root)).toEqual({ root, files, external: [] });
		});
	}

	test("include narrows the files read", () => {
		const tree = readTree(fixtureRoot("clean"), { include: ["**/*.tsx"] });
		expect(tree.files.map((f) => f.path)).toEqual(["client/app.tsx"]);
	});

	test("an external directory's files are not read, even when include matches them", () => {
		const tree = readTree(fixtureRoot("clean"), {
			include: ["**/*.ts", "**/*.tsx"],
			external: ["providers/db", "client"],
		});
		expect(tree.files.map((f) => f.path)).toEqual([
			"modules/orders/index.ts",
			"modules/orders/order.ts",
			"modules/pricing/index.ts",
			"modules/pricing/price.ts",
			"psytogen.ts",
		]);
	});

	test("Tree.external is normalised and sorted, and matches on a segment boundary", () => {
		const tree = readTree(fixtureRoot("clean"), {
			external: ["./providers/db/", "client/", "modules/order"],
		});
		expect(tree.external).toEqual(["client", "modules/order", "providers/db"]);
		expect(tree.files.map((f) => f.path)).toContain("modules/orders/order.ts");
	});

	test("a dist or node_modules directory, at the root or nested, is not read", () => {
		const root = mkdtempSync(join(tmpdir(), "psytogen-tree-"));
		try {
			for (const dir of ["", "a/", "dist/", "node_modules/p/", "a/dist/"]) {
				mkdirSync(join(root, dir), { recursive: true });
				writeFileSync(join(root, `${dir}x.ts`), "export {};\n");
			}
			expect(readTree(root).files.map((f) => f.path)).toEqual([
				"a/x.ts",
				"x.ts",
			]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("readTree: workspace packages", () => {
	const packagesRoot = fileURLToPath(
		new URL("../fixtures/packages/", import.meta.url),
	);

	test("without the option, a tree records no packages", () => {
		expect(readTree(packagesRoot)).not.toHaveProperty("packages");
	});

	test("each named package's directory and its exports targets, relative to the root, sorted by name", () => {
		const tree = readTree(packagesRoot, {
			packages: {
				"@fixture/backend": "./backend/",
				"@fixture/client": "client",
			},
		});
		expect(tree.packages).toEqual([
			{
				name: "@fixture/backend",
				dir: "backend",
				exports: { "./router": "backend/src/orders/router.ts" },
				patterns: [],
			},
			{ name: "@fixture/client", dir: "client", exports: {}, patterns: [] },
		]);
	});

	test("exports: a string is the root entry; conditions types, import, default in that order; a pattern key kept in patterns; other conditions left out", () => {
		const root = mkdtempSync(join(tmpdir(), "psytogen-tree-"));
		try {
			const write = (dir: string, json: unknown) => {
				mkdirSync(join(root, dir), { recursive: true });
				writeFileSync(join(root, dir, "package.json"), JSON.stringify(json));
			};
			write("a", { name: "a", exports: "./index.ts" });
			write("b", { exports: { import: "./i.js", types: "./t.ts" } });
			write("c", {
				exports: {
					".": { default: "./d.js", import: "./i.js" },
					"./x": { require: "./r.cjs" },
					"./*": "./src/*.ts",
					"./y": "./src/y.ts",
				},
			});
			write("d", { name: "d" });
			const tree = readTree(root, {
				packages: { a: "a", b: "b", c: "c", d: "d", e: "missing" },
			});
			expect(tree.packages).toEqual([
				{ name: "a", dir: "a", exports: { ".": "a/index.ts" }, patterns: [] },
				{ name: "b", dir: "b", exports: { ".": "b/t.ts" }, patterns: [] },
				{
					name: "c",
					dir: "c",
					exports: { ".": "c/i.js", "./y": "c/src/y.ts" },
					patterns: [{ key: "./*", target: "c/src/*.ts" }],
				},
				{ name: "d", dir: "d", exports: {}, patterns: [] },
				{ name: "e", dir: "missing", exports: {}, patterns: [] },
			]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test("exports patterns and nested conditions: patterns sorted by key, one `*` in key and target or dropped; conditions entered in order to any depth; an array takes its first string", () => {
		const root = mkdtempSync(join(tmpdir(), "psytogen-tree-"));
		try {
			mkdirSync(join(root, "p"), { recursive: true });
			writeFileSync(
				join(root, "p", "package.json"),
				JSON.stringify({
					exports: {
						"./z/*": "./src/z/*.ts",
						"./a/*": { import: { types: "./src/a/*.ts" } },
						"./two/*/*": "./src/*/*.ts",
						"./flat/*": "./src/flat.ts",
						"./deep": { import: { types: "./src/deep.ts" } },
						"./deeper": { default: { import: { types: "./src/deeper.ts" } } },
						"./list": ["./src/list.ts", "./src/other.ts"],
						"./listed": [{ require: "./r.cjs" }, "./src/listed.ts"],
						"./order": { types: { default: "./t.ts" }, import: "./i.ts" },
						"./none": { import: { require: "./r.cjs" } },
						"./empty": [],
					},
				}),
			);
			const tree = readTree(root, { packages: { p: "p" } });
			expect(tree.packages).toEqual([
				{
					name: "p",
					dir: "p",
					exports: {
						"./deep": "p/src/deep.ts",
						"./deeper": "p/src/deeper.ts",
						"./list": "p/src/list.ts",
						"./listed": "p/src/listed.ts",
						"./order": "p/t.ts",
					},
					patterns: [
						{ key: "./a/*", target: "p/src/a/*.ts" },
						{ key: "./z/*", target: "p/src/z/*.ts" },
					],
				},
			]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("readImports", () => {
	test("static imports, import type, side effects and re-exports, each once", () => {
		const source = [
			'import a from "./a.js";',
			'import type { B } from "../b";',
			'import "./side.js";',
			'export * from "./c.js";',
			'export { d } from "./d.js";',
			"export { a };",
			"export const x = 1;",
			"export type { B };",
		].join("\n");
		expect(readImports("sample.ts", source)).toEqual([
			"../b",
			"./a.js",
			"./c.js",
			"./d.js",
			"./side.js",
		]);
	});

	test("reads TSX", () => {
		const source =
			'import { x } from "./x.js";\nexport const A = () => <div>{x}</div>;';
		expect(readImports("a.tsx", source)).toEqual(["./x.js"]);
	});

	test("a type-only import of a workspace package's subpath is read as written", () => {
		expect(
			readImports("app.ts", 'import type { R } from "@x/a/router";'),
		).toEqual(["@x/a/router"]);
	});

	test("a file that does not parse throws, naming it", () => {
		expect(() => readImports("broken.ts", "import {")).toThrow(/broken\.ts/);
	});

	test("a literal import(…) and a type's import(…) are imports; a computed import(…), a require, import d = require(…) and Node's module imported for createRequire are each one line at its source line, none an import; another member of Node's module, or a type of it, is no line", () => {
		const source = [
			'import { createRequire } from "node:module";',
			'import { Module } from "node:module";',
			'import { stripTypeScriptTypes } from "node:module";',
			'import type { SourceMap } from "node:module";',
			'export const later = () => import("./dynamic.js");',
			"export const tick = () => import(`./tick.js`);",
			'export type T = typeof import("./typed.js");',
			"export const no1 = (p: string) => import(p);",
			'export const no2 = require("./cjs.js");',
			'import d = require("./equals.js");',
			"export const no3 = [d].map(require);",
			"export const fine = { require: 1 }.require;",
		].join("\n");
		const line = (reason: string, text: string) =>
			`the layer rule cannot read ${reason}: ${text}`;
		expect(readFileImports("sample.ts", source)).toEqual({
			imports: ["./dynamic.js", "./tick.js", "./typed.js", "node:module"],
			unread: [
				line(
					"Node's module loader",
					'import { createRequire } from "node:module";',
				),
				line("Node's module loader", 'import { Module } from "node:module";'),
				line(
					"a computed specifier",
					"export const no1 = (p: string) => import(p);",
				),
				line("a require", 'export const no2 = require("./cjs.js");'),
				line("a require", 'import d = require("./equals.js");'),
				line("a require", "export const no3 = [d].map(require);"),
			],
		});
	});
});

describe("readTree: a file's unread lines", () => {
	test("a file with a load the layer rule cannot follow carries its lines; a file with none carries no unread key", () => {
		const root = mkdtempSync(join(tmpdir(), "psytogen-tree-"));
		try {
			writeFileSync(
				join(root, "a.ts"),
				"export const a = (p: string) => import(p);",
			);
			writeFileSync(join(root, "b.ts"), 'export const b = import("./a.ts");');
			expect(readTree(root).files).toStrictEqual([
				{
					path: "a.ts",
					imports: [],
					unread: [
						"the layer rule cannot read a computed specifier: export const a = (p: string) => import(p);",
					],
				},
				{ path: "b.ts", imports: ["./a.ts"] },
			]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("readTree: a directory under a glob, and a tsconfig stating paths", () => {
	function within(files: Record<string, string>, run: (root: string) => void) {
		const root = mkdtempSync(join(tmpdir(), "psytogen-tree-"));
		try {
			for (const [path, text] of Object.entries(files)) {
				mkdirSync(dirname(join(root, path)), { recursive: true });
				writeFileSync(join(root, path), text);
			}
			run(root);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	}

	test("a directory a glob matches (dir.ts) is no file of the tree, and no error is thrown", () => {
		within({ "src/a.ts": "export const a = 1;" }, (root) => {
			mkdirSync(join(root, "src/dir.ts/inner"), { recursive: true });
			writeFileSync(join(root, "src/dir.ts/inner/b.ts"), "export const b = 1;");
			expect(readTree(root).files.map((f) => f.path)).toEqual([
				"src/a.ts",
				"src/dir.ts/inner/b.ts",
			]);
		});
	});

	test("each tsconfig.json at or above a file stating paths, itself or through a relative extends, is aliased, sorted; none, no field", () => {
		within(
			{
				"tsconfig.base.json": JSON.stringify({
					compilerOptions: { paths: { "~/*": ["client/*"] } },
				}),
				"client/tsconfig.json":
					'{\n\t// the base\n\t"extends": "../tsconfig.base.json",\n}\n',
				"client/src/a.ts": "export const a = 1;",
				"lib/tsconfig.json": JSON.stringify({
					compilerOptions: { paths: { "#x": ["./x.ts"] } },
				}),
				"lib/b.ts": "export const b = 1;",
				"other/c.ts": "export const c = 1;",
			},
			(root) =>
				expect(readTree(root).aliased).toEqual([
					"client/tsconfig.json",
					"lib/tsconfig.json",
				]),
		);
		within(
			{
				"tsconfig.json": JSON.stringify({ compilerOptions: { strict: true } }),
				"src/a.ts": "export const a = 1;",
			},
			(root) => expect(readTree(root)).not.toHaveProperty("aliased"),
		);
	});
});
