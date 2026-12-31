import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import type { Manifest } from "../manifest.js";
import { readTree } from "../tree.js";
import { entryFiles, entryPoints, readEntryPoints } from "./entry-points.js";
import type { UnitInput } from "./unit.js";

const FIXTURE = fileURLToPath(
	new URL("../../fixtures/entry-points", import.meta.url),
);

const PACKAGES = {
	"@fx/app": "app",
	"@fx/bare": "bare",
	"@fx/broken": "broken",
	"@fx/lib": "lib",
	"@fx/noroot": "noroot",
};

const NOTHING: Manifest = {
	version: 3,
	service: { name: "fx", path: "" },
	layers: [],
	clients: [],
	stores: [],
	modules: [],
	unmanaged: { modules: [], files: [] },
};

function input(root: string): UnitInput {
	return {
		root,
		service: "",
		tree: readTree(root, { packages: PACKAGES }),
		manifest: NOTHING,
		options: {},
	};
}

const APP = {
	kind: "entrypoint",
	name: "@fx/app",
	file: "app/src/main.ts",
	values: ["app"],
	types: [],
	exports: ["app/src/main.ts"],
} as const;
const EXTRA = {
	kind: "entrypoint",
	name: "@fx/lib/extra",
	file: "lib/src/extra.ts",
	values: ["y"],
	types: [],
	exports: ["lib/src/extra.ts"],
	packed: true,
} as const;
const STYLES = {
	kind: "entrypoint",
	name: "@fx/lib/styles.css",
	file: "lib/styles.css",
	values: [],
	types: [],
	exports: ["lib/styles.css"],
	packed: true,
} as const;

const AFTER_DOT = [
	{
		file: "lib/package.json",
		text: 'exports "./cjs" gives no target the tree reads (types, import, default)',
	},
	{
		file: "lib/src/extra.ts",
		text: "an export the reader cannot name: export const { x } = obj;",
	},
	{
		file: "lib/package.json",
		text: 'exports "./gone.css": ./gone.css is no file',
	},
	{
		file: "lib/package.json",
		text: 'exports "./internal/*" is a subpath pattern, not read',
	},
	{
		file: "lib/package.json",
		text: 'exports "./mod": ./src/mod.mjs is a module form the reader does not read',
	},
	{
		file: "noroot/package.json",
		text: 'exports ".": ./dist/index.js lies under outDir dist, but tsconfig.json states no rootDir',
	},
];
const BROKEN = {
	file: "broken/package.json",
	text: 'exports ".": ./dist/index.js names no file the tree reads',
};

describe("the unit entry-points", () => {
	test("exactly four entry points, by specifier, each its file, its names, values and types apart and sorted, and the files they come from, packed where its package lists files; a package with main alone has none", () => {
		const { reading, scope } = entryPoints.read(input(FIXTURE));
		expect(entryPoints.name).toBe("entry-points");
		expect(reading.entryPoints).toEqual([
			APP,
			{
				kind: "entrypoint",
				name: "@fx/lib",
				file: "lib/src/index.ts",
				values: [
					"C",
					"E",
					"Fact",
					"a",
					"all",
					"b",
					"default",
					"f",
					"g",
					"h",
					"local",
					"ns",
					"s1",
					"string name",
					"w",
					"z",
				],
				types: ["Fact", "I", "K", "L", "Renamed", "S2", "T", "U", "V"],
				exports: [
					"lib/src/index.ts",
					"lib/src/more.ts",
					"lib/src/star.ts",
					"lib/src/typestar.ts",
				],
				packed: true,
			},
			EXTRA,
			STYLES,
		]);
		expect(
			reading.entryPoints?.some((e) => e.name.startsWith("@fx/bare")),
		).toBe(false);
		expect([
			reading.sightings,
			reading.sessions,
			reading.tables,
			reading.pages,
			reading.writes,
			scope.clients,
		]).toEqual([[], false, [], [], [], []]);
	});

	test("exactly twelve unread texts, in read order: packages by name, keys by compareText, a file's in source order; what another package's names, a namespace and an imported name, renamed or whole, export among them", () => {
		const { reading } = readEntryPoints(input(FIXTURE));
		expect(reading.unresolved).toEqual([
			BROKEN,
			{
				file: "lib/src/index.ts",
				text: 'the names of export * from "pkg" are not read: export * from "pkg";',
			},
			{
				file: "lib/src/index.ts",
				text: `what export { z } from "pkg" exports is not read: another package's names; export this package's own, declared here or with export { … } from "./<file>.js"`,
			},
			{
				file: "lib/src/index.ts",
				text: 'what export * as ns from "./more.js" exports is not read: write export { … } from "./more.js"',
			},
			{
				file: "lib/src/index.ts",
				text: 'what export { all, h, type LocalType as Renamed, local, local as "string name" } exports is not read: all is imported here; write export { … } from "./star.js"',
			},
			{
				file: "lib/src/index.ts",
				text: 'what export { all, h, type LocalType as Renamed, local, local as "string name" } exports is not read: h is imported here; write export { g as h } from "./more.js"',
			},
			...AFTER_DOT,
		]);
	});

	test("two readings of one tree are equal", () => {
		const once = readEntryPoints(input(FIXTURE));
		const twice = readEntryPoints(input(FIXTURE));
		expect(twice).toEqual(once);
		expect(JSON.stringify(twice)).toBe(JSON.stringify(once));
	});

	test("the fixture without lib/tsconfig.json: @fx/lib is no entry point and its key unread text, naming the dist target; the other three unchanged; that file's outDir is what maps dist to a source", () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-entry-points-"));
		try {
			cpSync(FIXTURE, dir, {
				recursive: true,
				filter: (from) => !from.endsWith(join("lib", "tsconfig.json")),
			});
			const { reading } = readEntryPoints(input(dir));
			expect(reading.entryPoints).toEqual([APP, EXTRA, STYLES]);
			expect(reading.unresolved).toEqual([
				BROKEN,
				{
					file: "lib/package.json",
					text: 'exports ".": ./dist/index.d.ts names no file the tree reads',
				},
				...AFTER_DOT,
			]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("entryFiles maps each entry point whose file is a script, by specifier, to that file, by the unit's own rule: the stylesheet left out, and @fx/lib only through its tsconfig", () => {
		const tree = readTree(FIXTURE, { packages: PACKAGES });
		expect([...entryFiles(FIXTURE, tree)]).toEqual([
			["@fx/app", "app/src/main.ts"],
			["@fx/lib", "lib/src/index.ts"],
			["@fx/lib/extra", "lib/src/extra.ts"],
		]);
		const dir = mkdtempSync(join(tmpdir(), "psytogen-entry-points-"));
		try {
			cpSync(FIXTURE, dir, {
				recursive: true,
				filter: (from) => !from.endsWith(join("lib", "tsconfig.json")),
			});
			const without = readTree(dir, { packages: PACKAGES });
			expect([...entryFiles(dir, without)]).toEqual([
				["@fx/app", "app/src/main.ts"],
				["@fx/lib/extra", "lib/src/extra.ts"],
			]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
