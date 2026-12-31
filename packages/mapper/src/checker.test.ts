import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, test } from "vitest";
import { describeDeviation } from "./check-output.js";
import {
	type CheckReport,
	check,
	type Deviation,
	moduleImports,
	moduleImportsByFile,
	type RequiredShape,
	resolveImport,
	type Sighting,
	unreadImports,
} from "./checker.js";
import { sightEvals } from "./eval-sighting.js";
import { fixtureCases, fixtureResults } from "./eval-sighting.support.js";
import { extract } from "./extract.js";
import type { FactEvolutionSighting } from "./fact-evolution.js";
import { FORMS, type FormName, placeState } from "./forms.js";
import type { Manifest } from "./manifest.js";
import { isPlatform } from "./platform.js";
import type { FactsRead } from "./readers/facts.js";
import { readService } from "./readers/fastify-trpc.js";
import { readPrismaSchema, TABLE_WRITE_OPS } from "./readers/prisma.js";
import { readTree, type Tree } from "./tree.js";
import { type Surface, TABLE_EXCEPTION_OPS } from "./vocabulary.js";

const FIXTURES = [
	"clean",
	"unmanaged-file",
	"forbidden-import",
	"undeclared-surface",
	"surface-ambiguous",
] as const;

function fixtureRoot(name: string): string {
	return fileURLToPath(
		new URL(`../fixtures/checker/${name}/`, import.meta.url),
	);
}

function readJson(name: string, file: string): unknown {
	return JSON.parse(readFileSync(`${fixtureRoot(name)}${file}`, "utf8"));
}

function manifestOf(name: string): Manifest {
	const result = readJson(name, "manifest.json") as Manifest;
	return result;
}

type Fixture = {
	manifest: Manifest;
	tree: Tree;
	sightings: Sighting[];
	expected: CheckReport;
};

function fixture(name: string): Fixture {
	return {
		manifest: manifestOf(name),
		tree: readTree(fixtureRoot(name)),
		sightings: readJson(name, "sightings.json") as Sighting[],
		expected: readJson(name, "expected.json") as CheckReport,
	};
}

const EMPTY: CheckReport = {
	deviations: [],
	unresolved: [],
	undeclaredInUnmanaged: [],
	importsIntoUnmanaged: [],
	excused: [],
	unwritten: [],
};

describe("each fixture yields exactly its hand-written expected.json", () => {
	for (const name of FIXTURES) {
		test(name, () => {
			const f = fixture(name);
			expect(
				check({ manifest: f.manifest, tree: f.tree, sightings: f.sightings }),
			).toStrictEqual(f.expected);
		});
	}

	test("the clean fixture reports nothing", () => {
		const f = fixture("clean");
		expect(
			check({ manifest: f.manifest, tree: f.tree, sightings: f.sightings }),
		).toStrictEqual(EMPTY);
	});

	test("each deviation fixture reports deviations of its own kind alone: one, or one per sighting for surface-ambiguous", () => {
		for (const name of FIXTURES.filter((n) => n !== "clean")) {
			const f = fixture(name);
			const kinds = check({
				manifest: f.manifest,
				tree: f.tree,
				sightings: f.sightings,
			}).deviations.map((d) => d.kind);
			expect(kinds).toEqual(
				name === "surface-ambiguous" ? [name, name] : [name],
			);
		}
	});
});

describe("all three deviations at once", () => {
	const base = fixture("forbidden-import");
	const stray = fixture("unmanaged-file").tree.files.find(
		(f) => f.path === "modules/orders/stray.ts",
	);
	const undeclared = fixture("undeclared-surface").sightings.find(
		(s) => s.name === "orders.cancel",
	);
	if (stray === undefined || undeclared === undefined) {
		throw new Error("fixture element missing");
	}
	const tree: Tree = {
		root: base.tree.root,
		files: [...base.tree.files, { ...stray, path: "stray.ts" }],
		external: [],
	};
	const sighting: Sighting = {
		...undeclared,
		file: "modules/orders/index.ts",
	};

	test("returns all three, sorted by file, and no duplicate", () => {
		const report = check({
			manifest: base.manifest,
			tree,
			sightings: [sighting, sighting],
		});
		const expected: Deviation[] = [
			{
				kind: "forbidden-import",
				file: "modules/orders/index.ts",
				specifier: "../../routes/http/index.js",
				fromLayer: "modules",
				toLayer: "routes",
			},
			{
				kind: "undeclared-surface",
				name: "orders.cancel",
				binding: "trpc",
				file: "modules/orders/index.ts",
			},
			{ kind: "unmanaged-file", file: "stray.ts" },
		];
		expect(report).toStrictEqual({
			deviations: expected,
			unresolved: [
				{ file: "providers/db/index.ts", specifier: "./missing.js" },
			],
			undeclaredInUnmanaged: [],
			importsIntoUnmanaged: [],
			excused: [],
			unwritten: [],
		});
	});
});

describe("unmanaged code", () => {
	test("a sighting under an unmanaged module's path is in undeclaredInUnmanaged, not deviations", () => {
		const f = fixture("undeclared-surface");
		const report = check({
			manifest: f.manifest,
			tree: f.tree,
			sightings: f.sightings,
		});
		expect(report.undeclaredInUnmanaged).toStrictEqual([
			{
				kind: "surface",
				name: "legacy.ping",
				binding: "http",
				file: "legacy/routes.ts",
			},
		]);
		expect(report.deviations.map((d) => d.file)).not.toContain(
			"legacy/routes.ts",
		);
	});

	test("a sighting in a file listed in unmanaged.files is not a deviation", () => {
		const f = fixture("unmanaged-file");
		const s: Sighting = {
			kind: "surface",
			name: "seed.run",
			binding: "http",
			file: "scripts/seed.ts",
		};
		const report = check({
			manifest: f.manifest,
			tree: f.tree,
			sightings: [s],
		});
		expect(report.undeclaredInUnmanaged).toStrictEqual([s]);
		expect(report.deviations.map((d) => d.kind)).toEqual(["unmanaged-file"]);
	});
});

function manifest(over: Partial<Manifest>): Manifest {
	return {
		version: 3,
		service: { name: "edge", path: "" },
		layers: [
			{ kind: "layer", name: "modules", mayImport: ["providers"] },
			{ kind: "layer", name: "providers", mayImport: [] },
		],
		clients: [],
		stores: [],
		modules: [
			mod("A", "modules/a", "modules"),
			mod("B", "modules/b", "modules"),
			mod("P", "providers/p", "providers"),
		],
		unmanaged: {
			modules: [{ name: "Old", path: "old" }],
			files: [],
		},
		...over,
	};
}

function mod(name: string, path: string, layer: string) {
	return {
		kind: "module" as const,
		name,
		path,
		layer,
		...(isPlatform({ layer }) ? { purpose: `${name}, for the test` } : {}),
		imports: [],
		pages: [],
		tables: [],
		entities: [],
		surfaces: [],
	};
}

function tree(files: Record<string, string[]>, external: string[] = []): Tree {
	return {
		root: "/edge",
		files: Object.entries(files).map(([path, imports]) => ({ path, imports })),
		external,
	};
}

function client(name: string, path: string, layer: string) {
	return {
		kind: "client" as const,
		name,
		path,
		layer,
		form: "spa" as const,
		pages: [],
	};
}

describe("a client's files are in its layer", () => {
	const layers = (clientMayImport: string[]): Manifest["layers"] => [
		{ kind: "layer", name: "modules", mayImport: ["providers"] },
		{ kind: "layer", name: "providers", mayImport: [] },
		{ kind: "layer", name: "client", mayImport: clientMayImport },
	];

	test("a client file importing a module file in a layer the client's layer may not import is one forbidden-import, with both layers", () => {
		const r = check({
			manifest: manifest({
				layers: layers(["modules"]),
				clients: [client("web", "web", "client")],
			}),
			tree: tree({
				"web/app.ts": ["../providers/p/db.js"],
				"providers/p/db.ts": [],
			}),
			sightings: [],
		});
		expect(r).toStrictEqual({
			...EMPTY,
			deviations: [
				{
					kind: "forbidden-import",
					file: "web/app.ts",
					specifier: "../providers/p/db.js",
					fromLayer: "client",
					toLayer: "providers",
				},
			],
		});
	});

	test("the same import is legal when the client's layer may import the module's", () => {
		const r = check({
			manifest: manifest({
				layers: layers(["modules", "providers"]),
				clients: [client("web", "web", "client")],
			}),
			tree: tree({
				"web/app.ts": ["../providers/p/db.js"],
				"providers/p/db.ts": [],
			}),
			sightings: [],
		});
		expect(r).toStrictEqual(EMPTY);
	});

	test("a client's import of a stylesheet, an image or a text, or of any file by ?raw, ?url or ?inline, is an asset: neither unresolved nor forbidden; a client's missing module and a module's stylesheet stay unresolved", () => {
		const r = check({
			manifest: manifest({
				layers: layers([]),
				clients: [client("web", "web", "client")],
			}),
			tree: tree({
				"web/app.ts": [
					"./site.css",
					"./note.txt?raw",
					"../providers/p/db.ts?raw",
					"./logo.svg?url",
					"./gone.js",
					"./gone.config",
				],
				"providers/p/db.ts": ["./x.css"],
			}),
			sightings: [],
		});
		expect(r.unresolved).toStrictEqual([
			{ file: "providers/p/db.ts", specifier: "./x.css" },
			{ file: "web/app.ts", specifier: "./gone.config" },
			{ file: "web/app.ts", specifier: "./gone.js" },
		]);
		expect(r.deviations).toStrictEqual([]);
	});

	test("a module file importing a client file across a forbidden layer is one forbidden-import", () => {
		const r = check({
			manifest: manifest({
				layers: layers([]),
				clients: [client("web", "web", "client")],
			}),
			tree: tree({
				"modules/a/x.ts": ["../../web/ui.js"],
				"web/ui.ts": ["./parts.js"],
				"web/parts.ts": [],
			}),
			sightings: [],
		});
		expect(r.deviations).toStrictEqual([
			{
				kind: "forbidden-import",
				file: "modules/a/x.ts",
				specifier: "../../web/ui.js",
				fromLayer: "modules",
				toLayer: "client",
			},
		]);
	});
});

describe("rules, on edge cases", () => {
	test("a module path covers only on a segment boundary", () => {
		const r = check({
			manifest: manifest({}),
			tree: tree({ "modules/a/x.ts": [], "modules/ab/x.ts": [] }),
			sightings: [],
		});
		expect(r.deviations).toStrictEqual([
			{ kind: "unmanaged-file", file: "modules/ab/x.ts" },
		]);
	});

	test("only the root's psytogen.ts is exempt", () => {
		const r = check({
			manifest: manifest({}),
			tree: tree({ "psytogen.ts": [], "nested/psytogen.ts": [] }),
			sightings: [],
		});
		expect(r.deviations).toStrictEqual([
			{ kind: "unmanaged-file", file: "nested/psytogen.ts" },
		]);
	});

	test("the exempt psytogen.ts is the one inside service.path", () => {
		const r = check({
			manifest: manifest({ service: { name: "edge", path: "backend" } }),
			tree: tree({ "psytogen.ts": [], "backend/psytogen.ts": [] }),
			sightings: [],
		});
		expect(r.deviations).toStrictEqual([
			{ kind: "unmanaged-file", file: "psytogen.ts" },
		]);
	});

	test("imports between modules in one layer are legal", () => {
		const r = check({
			manifest: manifest({}),
			tree: tree({ "modules/a/x.ts": ["../b/y.js"], "modules/b/y.ts": [] }),
			sightings: [],
		});
		expect(r).toStrictEqual(EMPTY);
	});

	test("a layer may import only what mayImport lists; the two imports are a loop too", () => {
		const r = check({
			manifest: manifest({}),
			tree: tree({
				"modules/a/x.ts": ["../../providers/p"],
				"providers/p/index.ts": ["../../modules/a/x.js"],
			}),
			sightings: [],
		});
		expect(r.deviations).toStrictEqual([
			{
				kind: "module-cycle",
				modules: ["A", "P"],
				imports: [
					{ from: "A", to: "P", files: ["modules/a/x.ts"] },
					{ from: "P", to: "A", files: ["providers/p/index.ts"] },
				],
				file: "modules/a/x.ts",
			},
			{
				kind: "forbidden-import",
				file: "providers/p/index.ts",
				specifier: "../../modules/a/x.js",
				fromLayer: "providers",
				toLayer: "modules",
			},
		]);
	});

	test("an import into unmanaged code with no layer is recorded and never a deviation; imports out of unmanaged code, within a module, and of packages are not reported", () => {
		const r = check({
			manifest: manifest({}),
			tree: tree({
				"providers/p/a.ts": ["../../old/x.js", "./b.js", "fastify"],
				"providers/p/b.ts": [],
				"old/x.ts": ["../modules/a/y.js"],
				"modules/a/y.ts": [],
			}),
			sightings: [],
		});
		expect(r).toStrictEqual({
			...EMPTY,
			importsIntoUnmanaged: [
				{
					file: "providers/p/a.ts",
					specifier: "../../old/x.js",
					target: "old/x.ts",
					module: "Old",
				},
			],
		});
	});

	test("a relative import resolving to no file, or out of the root, is unresolved", () => {
		const r = check({
			manifest: manifest({}),
			tree: tree({ "modules/a/x.ts": ["../../../outside.js", "./gone.js"] }),
			sightings: [],
		});
		expect(r).toStrictEqual({
			deviations: [],
			unresolved: [
				{ file: "modules/a/x.ts", specifier: "../../../outside.js" },
				{ file: "modules/a/x.ts", specifier: "./gone.js" },
			],
			undeclaredInUnmanaged: [],
			importsIntoUnmanaged: [],
			excused: [],
			unwritten: [],
		});
	});

	test("an import into an external directory is neither unresolved nor a deviation", () => {
		const r = check({
			manifest: manifest({}),
			tree: tree(
				{
					"modules/a/x.ts": [
						"../../generated/db/client.js",
						"../../generated/db",
					],
				},
				["generated/db"],
			),
			sightings: [],
		});
		expect(r).toStrictEqual(EMPTY);
	});

	test("the same imports with no external directory are unresolved", () => {
		const r = check({
			manifest: manifest({}),
			tree: tree({
				"modules/a/x.ts": [
					"../../generated/db/client.js",
					"../../generated/db",
				],
			}),
			sightings: [],
		});
		expect(r.unresolved).toStrictEqual([
			{ file: "modules/a/x.ts", specifier: "../../generated/db" },
			{ file: "modules/a/x.ts", specifier: "../../generated/db/client.js" },
		]);
	});

	test("an external directory matches on a segment boundary only", () => {
		const r = check({
			manifest: manifest({}),
			tree: tree({ "modules/a/x.ts": ["../../generated/dbx/client.js"] }, [
				"generated/db",
			]),
			sightings: [],
		});
		expect(r.unresolved).toStrictEqual([
			{ file: "modules/a/x.ts", specifier: "../../generated/dbx/client.js" },
		]);
	});

	test("a declared name sighted under two bindings is surface-ambiguous at each sighting, neither undeclared", () => {
		const a = mod("A", "modules/a", "modules");
		const declared = manifest({
			modules: [
				{
					...a,
					surfaces: [
						{
							kind: "surface",
							name: "a.get",
							module: "A",
							writes: [],
						},
					],
				},
			],
		});
		const r = check({
			manifest: declared,
			tree: tree({ "modules/a/x.ts": [] }),
			sightings: [
				{
					kind: "surface",
					name: "a.get",
					binding: "trpc",
					file: "modules/a/x.ts",
				},
				{
					kind: "surface",
					name: "a.get",
					binding: "http",
					file: "modules/a/x.ts",
				},
			],
		});
		expect(r.deviations).toStrictEqual([
			{
				kind: "surface-ambiguous",
				name: "a.get",
				binding: "http",
				file: "modules/a/x.ts",
			},
			{
				kind: "surface-ambiguous",
				name: "a.get",
				binding: "trpc",
				file: "modules/a/x.ts",
			},
		]);
	});
});

const PACKAGES_ROOT = fileURLToPath(
	new URL("../fixtures/packages/", import.meta.url),
);

const PACKAGE_MAP = {
	"@fixture/client": "client",
	"@fixture/backend": "backend",
};

const PATTERNS_ROOT = fileURLToPath(
	new URL("../fixtures/package-patterns/", import.meta.url),
);

describe("workspace package specifiers: the package-patterns fixture", () => {
	function patternsFixture() {
		const parsed = JSON.parse(
			readFileSync(`${PATTERNS_ROOT}manifest.json`, "utf8"),
		) as Manifest;
		return {
			manifest: parsed,
			tree: readTree(PATTERNS_ROOT, { packages: PACKAGE_MAP }),
			sightings: JSON.parse(
				readFileSync(`${PATTERNS_ROOT}sightings.json`, "utf8"),
			) as Sighting[],
			expected: JSON.parse(
				readFileSync(`${PATTERNS_ROOT}expected.json`, "utf8"),
			) as CheckReport,
		};
	}

	test("exactly the hand-written expected.json: three forbidden-imports, through the pattern, the nested condition and the exact key; the unmatched specifier unresolved", () => {
		const f = patternsFixture();
		expect(
			check({ manifest: f.manifest, tree: f.tree, sightings: f.sightings }),
		).toStrictEqual(f.expected);
	});

	test("the exact key wins over the pattern whose reading names a missing file", () => {
		const f = patternsFixture();
		const server = f.tree.packages?.find((p) => p.name === "@fixture/backend");
		expect(server?.exports["./api/exact"]).toBe("backend/src/orders/router.ts");
		expect(server?.patterns).toEqual([
			{ key: "./api/*", target: "backend/src/orders/*.ts" },
		]);
		const report = check({
			manifest: f.manifest,
			tree: f.tree,
			sightings: f.sightings,
		});
		expect(
			report.deviations.some(
				(d) =>
					d.kind === "forbidden-import" &&
					d.specifier === "@fixture/backend/api/exact",
			),
		).toBe(true);
		expect(report.unresolved).toEqual([
			{ file: "client/src/app.ts", specifier: "@fixture/backend/nope/x" },
		]);
	});
});

describe("workspace package specifiers: the packages fixture", () => {
	function packagesFixture(packages?: Record<string, string>) {
		const parsed = JSON.parse(
			readFileSync(`${PACKAGES_ROOT}manifest.json`, "utf8"),
		) as Manifest;
		return {
			manifest: parsed,
			tree: readTree(PACKAGES_ROOT, packages === undefined ? {} : { packages }),
			sightings: JSON.parse(
				readFileSync(`${PACKAGES_ROOT}sightings.json`, "utf8"),
			) as Sighting[],
			expected: JSON.parse(
				readFileSync(`${PACKAGES_ROOT}expected.json`, "utf8"),
			) as CheckReport,
		};
	}

	test("with the package map: exactly the hand-written expected.json, one forbidden-import from a type-only import through an exports subpath, nothing unresolved", () => {
		const f = packagesFixture(PACKAGE_MAP);
		const report = check({
			manifest: f.manifest,
			tree: f.tree,
			sightings: f.sightings,
		});
		expect(report).toStrictEqual(f.expected);
		expect(report.deviations.map((d) => d.kind)).toEqual(["forbidden-import"]);
		expect(report.unresolved).toEqual([]);
	});

	test("with the package map empty: no deviation and nothing unresolved, the package edge invisible as before; the relative edge into unmanaged code still counted", () => {
		const edge = {
			...EMPTY,
			importsIntoUnmanaged: [
				{
					file: "client/src/session.ts",
					specifier: "../../backend/src/providers/trpc/context.ts",
					target: "backend/src/providers/trpc/context.ts",
					module: "trpc",
				},
			],
		};
		const f = packagesFixture();
		expect(
			check({ manifest: f.manifest, tree: f.tree, sightings: f.sightings }),
		).toStrictEqual(edge);
		const g = packagesFixture({});
		expect(
			check({ manifest: g.manifest, tree: g.tree, sightings: g.sightings }),
		).toStrictEqual(edge);
	});

	describe("with a layer written on the provider entry", () => {
		function layered(layer: string) {
			const f = packagesFixture(PACKAGE_MAP);
			const [trpc] = f.manifest.unmanaged.modules;
			if (trpc === undefined) throw new Error("fixture element missing");
			const manifest: Manifest = {
				...f.manifest,
				unmanaged: {
					...f.manifest.unmanaged,
					modules: [{ ...trpc, layer }],
				},
			};
			return { ...f, manifest };
		}

		test("a layer the client may not import: two forbidden-imports, the edge still counted", () => {
			const f = layered("modules");
			const report = check({
				manifest: f.manifest,
				tree: f.tree,
				sightings: f.sightings,
			});
			expect(report).toStrictEqual({
				...f.expected,
				deviations: [
					{
						kind: "forbidden-import",
						file: "client/src/app.ts",
						specifier: "@fixture/backend/router",
						fromLayer: "client",
						toLayer: "modules",
					},
					{
						kind: "forbidden-import",
						file: "client/src/session.ts",
						specifier: "../../backend/src/providers/trpc/context.ts",
						fromLayer: "client",
						toLayer: "modules",
					},
				],
			});
		});

		test("the client's own layer: one forbidden-import again, the edge still counted", () => {
			const f = layered("client");
			expect(
				check({ manifest: f.manifest, tree: f.tree, sightings: f.sightings }),
			).toStrictEqual(f.expected);
		});
	});
});

describe("imports into unmanaged code, on edge cases", () => {
	const layered = (layer: string) =>
		manifest({
			unmanaged: {
				modules: [{ name: "Old", path: "old", layer }],
				files: ["scripts/seed.ts"],
			},
		});

	test("with a layer, the rule reaches the unmanaged module: same layer legal, mayImport consulted, else forbidden-import with its layer", () => {
		const files = tree({
			"modules/a/x.ts": ["../../old/x.js"],
			"providers/p/y.ts": ["../../old/x.js"],
			"old/x.ts": [],
		});
		const edges = [
			{
				file: "modules/a/x.ts",
				specifier: "../../old/x.js",
				target: "old/x.ts",
				module: "Old",
			},
			{
				file: "providers/p/y.ts",
				specifier: "../../old/x.js",
				target: "old/x.ts",
				module: "Old",
			},
		];
		expect(
			check({ manifest: layered("providers"), tree: files, sightings: [] }),
		).toStrictEqual({
			...EMPTY,
			importsIntoUnmanaged: edges,
		});
		expect(
			check({ manifest: layered("modules"), tree: files, sightings: [] }),
		).toStrictEqual({
			...EMPTY,
			deviations: [
				{
					kind: "forbidden-import",
					file: "providers/p/y.ts",
					specifier: "../../old/x.js",
					fromLayer: "providers",
					toLayer: "modules",
				},
			],
			importsIntoUnmanaged: edges,
		});
	});

	test("an import into a listed unmanaged file is recorded with module null and never checked", () => {
		const r = check({
			manifest: layered("modules"),
			tree: tree({
				"providers/p/y.ts": ["../../scripts/seed.js"],
				"scripts/seed.ts": [],
			}),
			sightings: [],
		});
		expect(r).toStrictEqual({
			...EMPTY,
			importsIntoUnmanaged: [
				{
					file: "providers/p/y.ts",
					specifier: "../../scripts/seed.js",
					target: "scripts/seed.ts",
					module: null,
				},
			],
		});
	});

	test("imports from unmanaged code, within or out of it, are neither recorded nor checked, whatever its layer", () => {
		const r = check({
			manifest: layered("providers"),
			tree: tree({
				"old/x.ts": ["./y.js", "../modules/a/z.js"],
				"old/y.ts": [],
				"modules/a/z.ts": [],
			}),
			sightings: [],
		});
		expect(r).toStrictEqual(EMPTY);
	});

	test("an import through a workspace package's exports into an unmanaged module is one edge", () => {
		const r = check({
			manifest: manifest({}),
			tree: {
				...tree({ "modules/a/x.ts": ["@x/old/thing"], "old/lib/thing.ts": [] }),
				packages: [
					{
						name: "@x/old",
						dir: "old",
						exports: { "./thing": "old/lib/thing.ts" },
						patterns: [],
					},
				],
			},
			sightings: [],
		});
		expect(r).toStrictEqual({
			...EMPTY,
			importsIntoUnmanaged: [
				{
					file: "modules/a/x.ts",
					specifier: "@x/old/thing",
					target: "old/lib/thing.ts",
					module: "Old",
				},
			],
		});
	});

	test("the list is sorted by file then specifier, and an edge seen twice is listed once", () => {
		const r = check({
			manifest: manifest({}),
			tree: tree({
				"modules/b/x.ts": ["../../old/z.js", "../../old/a.js"],
				"modules/a/x.ts": ["../../old/z.js", "../../old/z.js"],
				"old/a.ts": [],
				"old/z.ts": [],
			}),
			sightings: [],
		});
		expect(
			r.importsIntoUnmanaged.map((e) => `${e.file} ${e.specifier}`),
		).toEqual([
			"modules/a/x.ts ../../old/z.js",
			"modules/b/x.ts ../../old/a.js",
			"modules/b/x.ts ../../old/z.js",
		]);
	});
});

describe("moduleImports: a module's imports, read from the tree", () => {
	test("relative and workspace-package imports across modules, its declaration and test files among them; sorted, each once", () => {
		const t: Tree = {
			...tree({
				"modules/a/x.ts": ["../b/y.js", "@x/b"],
				"modules/a/module.ts": ["@x/b"],
				"modules/a/x.test.ts": ["../../providers/p/z.js"],
				"modules/b/y.ts": [],
				"modules/b/index.ts": [],
				"providers/p/z.ts": ["../../modules/a/x.js", "../../modules/a/x"],
			}),
			packages: [
				{
					name: "@x/b",
					dir: "modules/b",
					exports: { ".": "modules/b/index.ts" },
					patterns: [],
				},
			],
		};
		expect(moduleImports(manifest({}), t)).toEqual({
			A: ["B", "P"],
			B: [],
			P: ["A"],
		});
	});

	test("an import of the module's own files, of a client's, of unmanaged, external or unresolved code, and a bare specifier naming no workspace package are not counted; an import from a client or unmanaged code counts for no module; every declared module an entry", () => {
		const r = moduleImports(
			manifest({
				clients: [client("web", "web", "modules")],
			}),
			tree(
				{
					"modules/a/x.ts": [
						"./own.js",
						"../../web/page.js",
						"../../old/x.js",
						"../../gen/client.js",
						"./gone.js",
						"fastify",
						"@x/none",
					],
					"modules/a/own.ts": [],
					"web/page.ts": ["../modules/b/y.js"],
					"old/x.ts": ["../modules/b/y.js"],
					"modules/b/y.ts": [],
				},
				["gen"],
			),
		);
		expect(r).toEqual({ A: [], B: [], P: [] });
	});
});

describe("module-cycle: modules importing one another in a loop", () => {
	const five = manifest({
		modules: [
			mod("A", "modules/a", "modules"),
			mod("B", "modules/b", "modules"),
			mod("C", "modules/c", "modules"),
			mod("D", "modules/d", "modules"),
			mod("E", "modules/e", "modules"),
			mod("P", "providers/p", "providers"),
		],
	});
	const cycles = (t: Tree, m: Manifest = five) =>
		check({ manifest: m, tree: t, sightings: [] }).deviations.filter(
			(d) => d.kind === "module-cycle",
		);

	test("two modules of one layer importing each other: one module-cycle, at the first file of the first import, naming both and each import with its files, sorted; its line names them and what undoes it; nothing else is reported", () => {
		const r = check({
			manifest: manifest({}),
			tree: tree({
				"modules/a/z.ts": ["../b/y.js"],
				"modules/a/x.ts": ["../b/y.js", "./z.js"],
				"modules/b/y.ts": ["../a/x.js"],
			}),
			sightings: [],
		});
		const loop: Deviation = {
			kind: "module-cycle",
			modules: ["A", "B"],
			imports: [
				{ from: "A", to: "B", files: ["modules/a/x.ts", "modules/a/z.ts"] },
				{ from: "B", to: "A", files: ["modules/b/y.ts"] },
			],
			file: "modules/a/x.ts",
		};
		expect(r).toStrictEqual({ ...EMPTY, deviations: [loop] });
		expect(describeDeviation(loop)).toBe(
			'module-cycle modules/a/x.ts: modules "A" and "B" import each other (A imports B in modules/a/x.ts and modules/a/z.ts; B imports A in modules/b/y.ts); move what they share into a module they each import',
		);
	});

	test("three modules in a loop, A to B to C and back: one module-cycle naming the three and the three imports; its line says one another in a loop", () => {
		const found = cycles(
			tree({
				"modules/a/x.ts": ["../b/x.js"],
				"modules/b/x.ts": ["../c/x.js"],
				"modules/c/x.ts": ["../a/x.js"],
			}),
		);
		expect(found).toStrictEqual([
			{
				kind: "module-cycle",
				modules: ["A", "B", "C"],
				imports: [
					{ from: "A", to: "B", files: ["modules/a/x.ts"] },
					{ from: "B", to: "C", files: ["modules/b/x.ts"] },
					{ from: "C", to: "A", files: ["modules/c/x.ts"] },
				],
				file: "modules/a/x.ts",
			},
		]);
		expect(found.map(describeDeviation)).toEqual([
			'module-cycle modules/a/x.ts: modules "A", "B" and "C" import one another in a loop (A imports B in modules/a/x.ts; B imports C in modules/b/x.ts; C imports A in modules/c/x.ts); move what they share into a module they each import',
		]);
	});

	test("two loops sharing a module are one, holding every import between its modules; a loop apart from it is another, the two sorted by file; an import out of a loop is not in it", () => {
		const found = cycles(
			tree({
				"modules/a/x.ts": ["../b/x.js"],
				"modules/b/x.ts": ["../a/x.js", "../c/x.js", "../../providers/p/x.js"],
				"modules/c/x.ts": ["../b/x.js"],
				"modules/d/x.ts": ["../e/x.js", "../a/x.js"],
				"modules/e/x.ts": ["../d/x.js"],
				"providers/p/x.ts": [],
			}),
		);
		expect(found.map((d) => d.kind === "module-cycle" && d.modules)).toEqual([
			["A", "B", "C"],
			["D", "E"],
		]);
		expect(
			found.map(
				(d) =>
					d.kind === "module-cycle" &&
					d.imports.map((i) => `${i.from}>${i.to}`),
			),
		).toEqual([
			["A>B", "B>A", "B>C", "C>B"],
			["D>E", "E>D"],
		]);
	});

	test("no loop: a chain, a module importing its own files back and forth, and a way back only through unmanaged code, a client's file or a package", () => {
		const m = manifest({
			modules: five.modules,
			clients: [client("web", "web", "modules")],
		});
		const t = tree({
			"modules/a/x.ts": ["../b/x.js", "./y.js", "../../old/x.js"],
			"modules/a/y.ts": ["./x.js"],
			"modules/b/x.ts": ["../c/x.js", "../../web/page.js", "fastify"],
			"modules/c/x.ts": [],
			"old/x.ts": ["../modules/a/x.js"],
			"web/page.ts": ["../modules/a/x.js"],
			"modules/d/x.ts": ["../../old/x.js"],
		});
		expect(cycles(t, m)).toEqual([]);
	});

	test("read whatever reached the checker: a loop is found with no scope and no reading, from the tree alone", () => {
		const r = check({
			manifest: manifest({}),
			tree: tree({
				"modules/a/x.ts": ["../b/y.js"],
				"modules/b/y.ts": ["../a/x.js"],
			}),
			sightings: [],
			scope: undefined,
		});
		expect(r.deviations.map((d) => d.kind)).toEqual(["module-cycle"]);
	});

	test("a knot of sixteen modules each importing every other is one module-cycle holding its 240 imports, though the paths round it number in the billions", () => {
		const names = Array.from({ length: 16 }, (_, i) =>
			String.fromCharCode(65 + i),
		);
		const m = manifest({
			modules: names.map((n) => mod(n, `modules/${n}`, "modules")),
		});
		const files: Record<string, string[]> = {};
		for (const n of names) {
			files[`modules/${n}/x.ts`] = names
				.filter((o) => o !== n)
				.map((o) => `../${o}/x.js`);
		}
		const found = cycles(tree(files), m);
		expect(found).toHaveLength(1);
		const [knot] = found;
		expect(knot?.kind === "module-cycle" && knot.modules).toEqual(names);
		expect(knot?.kind === "module-cycle" && knot.imports.length).toBe(240);
	});

	test("the loop's edges are the map's module imports, a test file's among them: each importer's names in moduleImports are the modules its edges import; the edges sorted by importer then imported, each one's files sorted", () => {
		const t = tree({
			"modules/c/x.ts": ["../b/x.js", "../a/x.js"],
			"modules/b/x.ts": ["../a/x.js"],
			"modules/a/y.test.ts": ["../b/x.js"],
			"modules/a/x.ts": ["../b/x.js", "../../providers/p/x.js"],
			"providers/p/x.ts": [],
		});
		const edges = moduleImportsByFile(five, t);
		const drawn = moduleImports(five, t);
		for (const name of Object.keys(drawn)) {
			expect(drawn[name], name).toEqual(
				edges.filter((e) => e.from === name).map((e) => e.to),
			);
		}
		expect(edges).toEqual([
			{ from: "A", to: "B", files: ["modules/a/x.ts", "modules/a/y.test.ts"] },
			{ from: "A", to: "P", files: ["modules/a/x.ts"] },
			{ from: "B", to: "A", files: ["modules/b/x.ts"] },
			{ from: "C", to: "A", files: ["modules/c/x.ts"] },
			{ from: "C", to: "B", files: ["modules/c/x.ts"] },
		]);
	});
});

describe("places outside their form, and the opt-outs", () => {
	const HASH = "0".repeat(64);
	const outside = (file: string) => ({
		file,
		form: "import" as const,
		text: `the walk stops, a dynamic import: import(x)`,
	});

	test("a line naming a form is outside-the-form at its file, one per line, unless an opt-out marks its file; a line naming none stays unread; an opt-out marking no line is opt-out-unused", () => {
		const m = manifest({
			optOuts: {
				"modules/a/x.ts": { why: "w", hash: HASH },
				"modules/b/y.ts": { why: "w", hash: HASH },
			},
		});
		const report = check({
			manifest: m,
			tree: tree({}),
			sightings: [],
			lines: [
				outside("modules/a/x.ts"),
				outside("modules/a/z.ts"),
				{
					...outside("modules/a/z.ts"),
					text: "the walk stops, a dynamic import: import(y)",
				},
				{ file: "modules/b/y.ts", text: "a line its seam names no form for" },
			],
		});
		expect(report.deviations).toEqual([
			{ kind: "outside-the-form", ...outside("modules/a/z.ts") },
			{
				kind: "outside-the-form",
				...outside("modules/a/z.ts"),
				text: "the walk stops, a dynamic import: import(y)",
			},
			{ kind: "opt-out-unused", file: "modules/b/y.ts" },
		]);
		expect(report.deviations.map(describeDeviation)).toEqual([
			'outside-the-form modules/a/z.ts: the walk stops, a dynamic import: import(x); write a static import, import { … } from "…", or opt the file out: settings.optOuts { file, why }',
			'outside-the-form modules/a/z.ts: the walk stops, a dynamic import: import(y); write a static import, import { … } from "…", or opt the file out: settings.optOuts { file, why }',
			"opt-out-unused modules/b/y.ts: settings.optOuts opts it out, but nothing here leaves a form an opt-out marks; remove the opt-out",
		]);
	});

	test("each line an opt-out excuses is in the report's excusedLines, by file, form and text, its statement line no opt-out marks among the deviations; with none excused there is no key", () => {
		const m = manifest({
			optOuts: { "modules/a/x.ts": { why: "w", hash: HASH } },
		});
		const lines = [
			{ ...outside("modules/a/x.ts"), form: "table" as const, text: "t" },
			outside("modules/a/x.ts"),
			{ ...outside("modules/a/x.ts"), form: "statement" as const },
			outside("modules/a/z.ts"),
		];
		const report = check({ manifest: m, tree: tree({}), sightings: [], lines });
		expect(report.excusedLines).toEqual([
			outside("modules/a/x.ts"),
			{ ...outside("modules/a/x.ts"), form: "table", text: "t" },
		]);
		expect(report.deviations.map((d) => d.file)).toEqual([
			"modules/a/x.ts",
			"modules/a/z.ts",
		]);
		const none = check({
			manifest: manifest({}),
			tree: tree({}),
			sightings: [],
			lines,
		});
		expect("excusedLines" in none).toBe(false);
	});

	test("an opt-out silences its file's lines of every form an opt-out may mark, and no other file's; a form no opt-out marks stays outside-the-form", () => {
		const optOuts = [{ file: "modules/a/x.ts", why: "w" }];
		const line = (form: FormName) => ({ ...outside("modules/a/x.ts"), form });
		expect(placeState(line("import"), optOuts)).toBe("opted-out");
		expect(placeState(line("table"), optOuts)).toBe("opted-out");
		expect(placeState(line("statement"), optOuts)).toBe("outside-the-form");
		expect(placeState(outside("modules/a/z.ts"), optOuts)).toBe(
			"outside-the-form",
		);
	});

	test("a write the SQL rule cannot read names its form: the statement form's line offers no opt-out, the table form's does", () => {
		const text = (form: FormName) =>
			describeDeviation({
				kind: "outside-the-form",
				file: "modules/a/x.ts",
				form,
				text: "sql`MERGE INTO t`",
			});
		expect(text("statement")).toBe(
			`outside-the-form modules/a/x.ts: sql\`MERGE INTO t\`; write ${FORMS.statement}`,
		);
		expect(text("table")).toBe(
			`outside-the-form modules/a/x.ts: sql\`MERGE INTO t\`; write ${FORMS.table}, or opt the file out: settings.optOuts { file, why }`,
		);
	});
});

describe("unreadImports: the layer rule's lines, where it checks imports", () => {
	test("a declared module's and a declared client's lines, at each file, in the tree's order, then a tsconfig.json stating paths above such a file; none for a file of an unmanaged module, a listed unmanaged file, the declaration file or a file no declaration covers", () => {
		const at = (path: string, ...unread: string[]) => ({
			path,
			imports: [],
			...(unread.length === 0 ? {} : { unread }),
		});
		const t: Tree = {
			root: "/edge",
			files: [
				at(
					"modules/a/x.ts",
					"the layer rule cannot read a computed specifier: import(a)",
				),
				at("modules/a/y.ts"),
				at(
					"modules/b/z.ts",
					"the layer rule cannot read a computed specifier: import(b)",
					"the layer rule cannot read a require: f(require)",
				),
				at(
					"old/x.ts",
					"the layer rule cannot read a computed specifier: import(c)",
				),
				at(
					"psytogen.ts",
					"the layer rule cannot read a computed specifier: import(d)",
				),
				at(
					"scripts/seed.ts",
					"the layer rule cannot read a computed specifier: import(e)",
				),
				at(
					"stray.ts",
					"the layer rule cannot read a computed specifier: import(f)",
				),
				at(
					"web/page.ts",
					"the layer rule cannot read a computed specifier: import(g)",
				),
			],
			external: [],
			aliased: ["old/tsconfig.json", "web/tsconfig.json"],
		};
		const declared = manifest({
			clients: [client("web", "web", "modules")],
			unmanaged: {
				modules: [{ name: "Old", path: "old" }],
				files: ["stray.ts"],
			},
		});
		expect(unreadImports(declared, t)).toEqual([
			{
				file: "modules/a/x.ts",
				text: "the layer rule cannot read a computed specifier: import(a)",
				form: "import",
			},
			{
				file: "modules/b/z.ts",
				text: "the layer rule cannot read a computed specifier: import(b)",
				form: "import",
			},
			{
				file: "modules/b/z.ts",
				text: "the layer rule cannot read a require: f(require)",
				form: "import",
			},
			{
				file: "web/page.ts",
				text: "the layer rule cannot read a computed specifier: import(g)",
				form: "import",
			},
			{
				file: "web/tsconfig.json",
				text: "the layer rule cannot read a tsconfig paths alias",
				form: "import",
			},
		]);
	});

	test("none for a tree with no line, nor for lines only in a file of an unmanaged module, a listed unmanaged file, the declaration file or a file no declaration covers", () => {
		expect(
			unreadImports(manifest({}), tree({ "modules/a/x.ts": ["./y.js"] })),
		).toEqual([]);
		const files = ["old/x.ts", "psytogen.ts", "scripts/seed.ts", "stray.ts"];
		expect(
			unreadImports(
				manifest({
					unmanaged: {
						modules: [{ name: "Old", path: "old" }],
						files: ["stray.ts"],
					},
				}),
				{
					root: "/edge",
					files: files.map((path) => ({
						path,
						imports: [],
						unread: ["a line"],
					})),
					external: [],
				},
			),
		).toEqual([]);
	});
});

describe("workspace package specifiers, on edge cases", () => {
	function withPackages(
		files: Record<string, string[]>,
		packages: NonNullable<Tree["packages"]>,
		external: string[] = [],
	): Tree {
		return { ...tree(files, external), packages };
	}

	const from = (r: CheckReport) =>
		r.deviations.map((d) => (d.kind === "forbidden-import" ? d.specifier : ""));

	test("a name, or a name and a subpath, resolves through exports, then <dir>/<sub>, then <dir>/src/<sub>, each with the relative tries", () => {
		const r = check({
			manifest: manifest({}),
			tree: withPackages(
				{
					"providers/p/x.ts": [
						"@x/a",
						"@x/a/deep",
						"@x/a/plain.js",
						"@x/a/nested",
						"@x/a/in-src",
					],
					"modules/a/main.ts": [],
					"modules/a/lib/deep.tsx": [],
					"modules/a/plain.ts": [],
					"modules/a/nested/index.ts": [],
					"modules/a/src/in-src.ts": [],
				},
				[
					{
						name: "@x/a",
						dir: "modules/a",
						exports: {
							".": "modules/a/main.ts",
							"./deep": "modules/a/lib/deep",
						},
						patterns: [],
					},
				],
			),
			sightings: [],
		});
		expect(from(r)).toEqual([
			"@x/a",
			"@x/a/deep",
			"@x/a/in-src",
			"@x/a/nested",
			"@x/a/plain.js",
		]);
		expect(r.unresolved).toEqual([]);
	});

	test("an exports target is tried before <dir>/<sub>", () => {
		const r = check({
			manifest: manifest({}),
			tree: withPackages(
				{
					"providers/p/x.ts": ["old-pkg/both"],
					"old/both.ts": [],
					"modules/a/both.ts": [],
				},
				[
					{
						name: "old-pkg",
						dir: "old",
						exports: { "./both": "modules/a/both.ts" },
						patterns: [],
					},
				],
			),
			sightings: [],
		});
		expect(from(r)).toEqual(["old-pkg/both"]);
	});

	test("an exports pattern: the longest matching prefix wins, the suffix must match, the middle may span `/`, an exact key wins over a pattern", () => {
		const r = check({
			manifest: manifest({}),
			tree: withPackages(
				{
					"providers/p/x.ts": [
						"@x/a/api/admin/refund",
						"@x/a/api/v2/list",
						"@x/a/api/exact",
						"@x/a/styles/main.css",
						"@x/a/styles/main.ts",
					],
					"modules/a/lib/admin/refund.ts": [],
					"modules/a/lib2/list.ts": [],
					"modules/a/lib/v2/list.ts": [],
					"modules/a/exact.ts": [],
					"modules/a/css/main.ts": [],
				},
				[
					{
						name: "@x/a",
						dir: "modules/a",
						exports: { "./api/exact": "modules/a/exact.ts" },
						patterns: [
							{ key: "./api/*", target: "modules/a/lib/*.ts" },
							{ key: "./api/v2/*", target: "modules/a/lib2/*.ts" },
							{ key: "./styles/*.css", target: "modules/a/css/*.ts" },
						],
					},
				],
			),
			sightings: [],
		});
		expect(from(r)).toEqual([
			"@x/a/api/admin/refund",
			"@x/a/api/exact",
			"@x/a/api/v2/list",
			"@x/a/styles/main.css",
		]);
		expect(r.unresolved).toEqual([
			{ file: "providers/p/x.ts", specifier: "@x/a/styles/main.ts" },
		]);
		const r2 = check({
			manifest: manifest({}),
			tree: withPackages(
				{
					"providers/p/x.ts": ["@x/a/api/v2/list"],
					"modules/a/lib/v2/list.ts": [],
				},
				[
					{
						name: "@x/a",
						dir: "modules/a",
						exports: {},
						patterns: [
							{ key: "./api/*", target: "modules/a/lib/*.ts" },
							{ key: "./api/v2/*", target: "modules/a/lib2/*.ts" },
						],
					},
				],
			),
			sightings: [],
		});
		expect(r2.unresolved).toEqual([
			{ file: "providers/p/x.ts", specifier: "@x/a/api/v2/list" },
		]);
	});

	test("a workspace specifier that resolves to no file is unresolved; a name outside the map is skipped; a target in external code is neither", () => {
		const r = check({
			manifest: manifest({}),
			tree: withPackages(
				{
					"providers/p/x.ts": [
						"@x/a/gone",
						"@x/a/generated",
						"@x/other/thing",
						"fastify",
					],
				},
				[
					{
						name: "@x/a",
						dir: "modules/a",
						exports: { "./generated": "generated/db/index.js" },
						patterns: [],
					},
				],
				["generated/db"],
			),
			sightings: [],
		});
		expect(r).toStrictEqual({
			...EMPTY,
			unresolved: [{ file: "providers/p/x.ts", specifier: "@x/a/gone" }],
		});
	});

	test("an exports target under the package's tsconfig.json outDir resolves at the same place under its rootDir; with no tsconfig.json it is unresolved", () => {
		const root = mkdtempSync(join(tmpdir(), "psytogen-source-of-"));
		try {
			const write = (path: string, text: string) => {
				mkdirSync(dirname(join(root, path)), { recursive: true });
				writeFileSync(join(root, path), text);
			};
			write(
				"pkg/package.json",
				JSON.stringify({
					name: "@t/pkg",
					exports: { "./sub": "./dist/x/y.js" },
				}),
			);
			write(
				"pkg/tsconfig.json",
				JSON.stringify({ compilerOptions: { outDir: "dist", rootDir: "src" } }),
			);
			write("pkg/src/x/y.ts", "export const y = 1;\n");
			write("app/main.ts", 'import { y } from "@t/pkg/sub";\nexport { y };\n');
			const read = () =>
				resolveImport(
					readTree(root, { packages: { "@t/pkg": "pkg" } }),
					"app/main.ts",
					"@t/pkg/sub",
				);
			expect(read()).toBe("pkg/src/x/y.ts");
			rmSync(join(root, "pkg/tsconfig.json"));
			expect(read()).toBeUndefined();
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("facts-mutated", () => {
	const table = (name: string, derived: boolean) => ({
		kind: "table" as const,
		name,
		store: "db",
		derived,
		relations: [],
	});
	const withTables = () =>
		manifest({
			stores: [
				{
					kind: "store",
					name: "db",
					engine: "postgres",
					tables: [table("Ledger", false), table("Tally", true)],
				},
			],
			unmanaged: {
				modules: [{ name: "Old", path: "old" }],
				files: [],
			},
		});
	const files = tree({ "modules/a/x.ts": [] });

	test("a write other than a create against a table declared facts is one deviation per table, op and file", () => {
		const r = check({
			manifest: withTables(),
			tree: files,
			sightings: [],
			writes: [
				{ table: "Ledger", op: "create", file: "modules/a/x.ts" },
				{ table: "Ledger", op: "create", file: "modules/a/x.ts" },
				{ table: "Ledger", op: "delete", file: "modules/a/x.ts" },
				{ table: "Ledger", op: "delete", file: "modules/a/x.ts" },
				{ table: "Ledger", op: "update", file: "modules/a/x.ts" },
				{ table: "Ledger", op: "cascade", file: "prisma/schema.prisma" },
			],
		});
		expect(r.deviations).toStrictEqual([
			{
				kind: "facts-mutated",
				table: "Ledger",
				op: "delete",
				file: "modules/a/x.ts",
			},
			{
				kind: "facts-mutated",
				table: "Ledger",
				op: "update",
				file: "modules/a/x.ts",
			},
			{
				kind: "facts-mutated",
				table: "Ledger",
				op: "cascade",
				file: "prisma/schema.prisma",
			},
		]);
	});

	test("a table read derived and a write on tables the manifest does not hold are not checked", () => {
		const r = check({
			manifest: withTables(),
			tree: files,
			sightings: [],
			writes: [
				{ table: "Tally", op: "update", file: "modules/a/x.ts" },
				{ table: "Tally", op: "cascade", file: "prisma/schema.prisma" },
				{ table: "Audit", op: "delete", file: "modules/a/x.ts" },
				{ table: "Sighted", op: "upsert", file: "modules/a/x.ts" },
			],
		});
		expect(r).toStrictEqual(EMPTY);
	});

	test("with no writes given, nothing is reported", () => {
		expect(
			check({ manifest: withTables(), tree: files, sightings: [] }),
		).toStrictEqual(EMPTY);
	});
});

describe("declared exceptions", () => {
	const WHY = "erasure of a person's facts on request";
	const withExceptions = (
		exceptions: NonNullable<
			Manifest["stores"][number]["tables"][number]["exceptions"]
		>,
	) =>
		manifest({
			stores: [
				{
					kind: "store",
					name: "db",
					engine: "postgres",
					tables: [
						{
							kind: "table",
							name: "Ledger",
							store: "db",
							derived: false,
							relations: [],
							exceptions,
						},
						{
							kind: "table",
							name: "Other",
							store: "db",
							derived: false,
							relations: [],
						},
					],
				},
			],
		});
	const files = tree({ "modules/a/x.ts": [] });

	test("the exception ops are the schema reader's write ops, the two creates among them", () => {
		expect([...TABLE_EXCEPTION_OPS]).toEqual([...TABLE_WRITE_OPS]);
	});

	test("a write matched by op and file is excused with the reason, once however many times it is written, and not a deviation", () => {
		const r = check({
			manifest: withExceptions([
				{ op: "delete", file: "modules/a/x.ts", why: WHY },
			]),
			tree: files,
			sightings: [],
			writes: [
				{ table: "Ledger", op: "delete", file: "modules/a/x.ts" },
				{ table: "Ledger", op: "delete", file: "modules/a/x.ts" },
				{ table: "Ledger", op: "create", file: "modules/a/x.ts" },
			],
		});
		expect(r).toStrictEqual({
			...EMPTY,
			excused: [
				{ table: "Ledger", op: "delete", file: "modules/a/x.ts", why: WHY },
			],
		});
	});

	test("the match is exact: another op, another file, another table, or a ./ path is not excused, and the exception matching nothing is exception-unused", () => {
		const r = check({
			manifest: withExceptions([
				{ op: "upsert", file: "modules/a/x.ts", why: WHY },
				{ op: "update", file: "./modules/a/x.ts", why: WHY },
			]),
			tree: files,
			sightings: [],
			writes: [
				{ table: "Ledger", op: "delete", file: "modules/a/x.ts" },
				{ table: "Ledger", op: "upsert", file: "modules/a/y.ts" },
				{ table: "Other", op: "upsert", file: "modules/a/x.ts" },
				{ table: "Ledger", op: "update", file: "modules/a/x.ts" },
			],
		});
		expect(r.excused).toStrictEqual([]);
		expect(r.deviations).toStrictEqual([
			{
				kind: "exception-unused",
				table: "Ledger",
				op: "update",
				file: "./modules/a/x.ts",
			},
			{
				kind: "exception-unused",
				table: "Ledger",
				op: "upsert",
				file: "modules/a/x.ts",
			},
			{
				kind: "facts-mutated",
				table: "Ledger",
				op: "delete",
				file: "modules/a/x.ts",
			},
			{
				kind: "facts-mutated",
				table: "Ledger",
				op: "update",
				file: "modules/a/x.ts",
			},
			{
				kind: "facts-mutated",
				table: "Other",
				op: "upsert",
				file: "modules/a/x.ts",
			},
			{
				kind: "facts-mutated",
				table: "Ledger",
				op: "upsert",
				file: "modules/a/y.ts",
			},
		]);
	});

	test("with no writes given, every exception is exception-unused; excused is sorted by table, op, file", () => {
		expect(
			check({
				manifest: withExceptions([
					{ op: "cascade", file: "prisma/schema.prisma", why: WHY },
				]),
				tree: files,
				sightings: [],
			}).deviations,
		).toStrictEqual([
			{
				kind: "exception-unused",
				table: "Ledger",
				op: "cascade",
				file: "prisma/schema.prisma",
			},
		]);
		const r = check({
			manifest: withExceptions([
				{ op: "update", file: "modules/a/x.ts", why: WHY },
				{ op: "delete", file: "modules/a/y.ts", why: WHY },
				{ op: "delete", file: "modules/a/x.ts", why: WHY },
			]),
			tree: files,
			sightings: [],
			writes: [
				{ table: "Ledger", op: "update", file: "modules/a/x.ts" },
				{ table: "Ledger", op: "delete", file: "modules/a/y.ts" },
				{ table: "Ledger", op: "delete", file: "modules/a/x.ts" },
			],
		});
		expect(r.deviations).toStrictEqual([]);
		expect(r.excused.map((e) => `${e.op} ${e.file}`)).toEqual([
			"delete modules/a/x.ts",
			"delete modules/a/y.ts",
			"update modules/a/x.ts",
		]);
	});
});

describe("read models are kept as declared", () => {
	function manifestWith(
		kept: string[],
		rebuild?: string,
		table: { derived: boolean; stateful?: true } = { derived: true },
	): Manifest {
		const result = {
			version: 3,
			service: { name: "s", path: "" },
			layers: [{ kind: "layer", name: "core", mayImport: [] }],
			clients: [],
			stores: [
				{
					kind: "store",
					name: "db",
					engine: "postgres",
					tables: [
						{
							kind: "table",
							name: "Shelf",
							store: "db",
							relations: [],
							...table,
						},
					],
				},
			],
			modules: [
				{
					kind: "module",
					name: "Books",
					path: "books",
					layer: "core",
					imports: [],
					pages: [],
					tables: ["Shelf"],
					entities: [
						{
							kind: "entity",
							name: "Book",
							module: "Books",
							history: true,
							facts: [],
							tables: [],
						},
					],
					surfaces: [],
					...(table.derived
						? {
								readModels: [
									{
										kind: "readmodel",
										name: "Shelves",
										module: "Books",
										from: ["Book"],
										kept,
										tables: ["Shelf"],
										...(rebuild === undefined ? {} : { rebuild }),
									},
								],
							}
						: {}),
				},
			],
			unmanaged: { modules: [], files: [] },
		} as Manifest;
		return result;
	}
	const tree = (...paths: string[]): Tree => ({
		root: "/r",
		files: paths.map((path) => ({ path, imports: [] })),
		external: [],
	});
	const inline = {
		table: "Shelf",
		op: "upsert",
		file: "books/a.ts",
		inline: true,
	} as const;
	const after = { table: "Shelf", op: "update", file: "books/b.ts" } as const;
	const kinds = (m: Manifest, files: string[], writes: object[]) =>
		check({
			manifest: m,
			tree: tree(...files),
			sightings: [],
			writes: writes as never,
		}).deviations;

	test("inline is accepted by inline or snapshot; after by after or snapshot", () => {
		const files = ["books/a.ts", "books/b.ts"];
		expect(kinds(manifestWith(["inline"]), files, [inline, after])).toEqual([
			{
				kind: "kept-differs",
				readModel: "Shelves",
				table: "Shelf",
				op: "update",
				file: "books/b.ts",
				way: "after",
			},
		]);
		expect(kinds(manifestWith(["after"]), files, [inline, after])).toEqual([
			{
				kind: "kept-differs",
				readModel: "Shelves",
				table: "Shelf",
				op: "upsert",
				file: "books/a.ts",
				way: "inline",
			},
		]);
		expect(kinds(manifestWith(["snapshot"]), files, [inline, after])).toEqual(
			[],
		);
		expect(
			kinds(manifestWith(["inline", "after"]), files, [inline, after]),
		).toEqual([]);
	});

	test("a write in the model's own rebuild file is accepted; a cascade is never a kept-differs", () => {
		const m = manifestWith(["inline"], "books/b.ts");
		const cascade = { table: "Shelf", op: "cascade", file: "schema.prisma" };
		expect(kinds(m, ["books/a.ts", "books/b.ts"], [after, cascade])).toEqual(
			[],
		);
	});

	test("rebuild-missing: a rebuild that is no file of the tree", () => {
		const m = manifestWith(["inline"], "books/rebuild.ts");
		expect(kinds(m, ["books/a.ts"], [])).toEqual([
			{
				kind: "rebuild-missing",
				readModel: "Shelves",
				file: "books/rebuild.ts",
			},
		]);
		expect(kinds(m, ["books/a.ts", "books/rebuild.ts"], [])).toEqual([]);
	});

	test("a stateful table is never checked; a facts table still is", () => {
		const writes = [after, { ...after, op: "delete" }];
		expect(
			kinds(
				manifestWith([], undefined, { derived: false, stateful: true }),
				[],
				writes,
			),
		).toEqual([]);
		expect(
			kinds(manifestWith([], undefined, { derived: false }), [], writes).map(
				(d) => d.kind,
			),
		).toEqual(["facts-mutated", "facts-mutated"]);
	});
});

describe("stored read models with no write read", () => {
	type Model = {
		name: string;
		kept: string[];
		tables: string[];
		rebuild?: string;
	};
	function manifestOf(models: Model[]): Manifest {
		const tables = [...new Set(models.flatMap((r) => r.tables))];
		const result = {
			version: 3,
			service: { name: "s", path: "" },
			layers: [{ kind: "layer", name: "core", mayImport: [] }],
			clients: [],
			stores: [
				{
					kind: "store",
					name: "db",
					engine: "postgres",
					tables: tables.map((name) => ({
						kind: "table",
						name,
						store: "db",
						relations: [],
						derived: true,
					})),
				},
			],
			modules: [
				{
					kind: "module",
					name: "Books",
					path: "books",
					layer: "core",
					imports: [],
					pages: [],
					tables,
					entities: [
						{
							kind: "entity",
							name: "Book",
							module: "Books",
							history: true,
							facts: [],
							tables: [],
						},
					],
					surfaces: [],
					readModels: models.map((r) => ({
						kind: "readmodel",
						module: "Books",
						from: ["Book"],
						...r,
					})),
				},
			],
			unmanaged: { modules: [], files: [] },
		} as Manifest;
		return result;
	}
	const tree: Tree = {
		root: "/r",
		files: ["books/a.ts", "books/rebuild.ts"].map((path) => ({
			path,
			imports: [],
		})),
		external: [],
	};
	const unwritten = (models: Model[], writes: object[]) =>
		check({
			manifest: manifestOf(models),
			tree,
			sightings: [],
			writes: writes as never,
		}).unwritten;
	const write = (table: string, op = "upsert") => ({
		table,
		op,
		file: "books/a.ts",
		inline: true,
	});

	test("a stored model with a write is not listed; one with none is, with its module and tables", () => {
		expect(
			unwritten(
				[
					{ name: "Shelves", kept: ["inline"], tables: ["Shelf"] },
					{ name: "Tallies", kept: ["inline"], tables: ["Tally"] },
				],
				[write("Shelf")],
			),
		).toStrictEqual([
			{ readModel: "Tallies", module: "Books", tables: ["Tally"] },
		]);
	});

	test("each of inline, after and snapshot alone counts", () => {
		for (const way of ["inline", "after", "snapshot"]) {
			expect(
				unwritten([{ name: "Shelves", kept: [way], tables: ["Shelf"] }], []),
			).toStrictEqual([
				{ readModel: "Shelves", module: "Books", tables: ["Shelf"] },
			]);
		}
	});

	test("an on-read model is never listed", () => {
		expect(
			unwritten([{ name: "Search", kept: ["on-read"], tables: [] }], []),
		).toStrictEqual([]);
	});

	test("a model with a rebuild and no write read is listed", () => {
		expect(
			unwritten(
				[
					{
						name: "Shelves",
						kept: ["inline"],
						tables: ["Shelf"],
						rebuild: "books/rebuild.ts",
					},
				],
				[],
			),
		).toStrictEqual([
			{ readModel: "Shelves", module: "Books", tables: ["Shelf"] },
		]);
	});

	test("a write in the model's own rebuild file makes it written", () => {
		expect(
			unwritten(
				[
					{
						name: "Shelves",
						kept: ["inline"],
						tables: ["Shelf"],
						rebuild: "books/rebuild.ts",
					},
				],
				[{ ...write("Shelf"), file: "books/rebuild.ts" }],
			),
		).toStrictEqual([]);
	});

	test("a table written only by a cascade counts as unwritten", () => {
		expect(
			unwritten(
				[{ name: "Shelves", kept: ["inline"], tables: ["Shelf"] }],
				[{ table: "Shelf", op: "cascade", file: "schema.prisma" }],
			),
		).toStrictEqual([
			{ readModel: "Shelves", module: "Books", tables: ["Shelf"] },
		]);
	});

	test("a write on one of a model's two tables makes it written; with none, both tables in declared order", () => {
		const models = [
			{ name: "Shelves", kept: ["after"], tables: ["Shelf", "Rack"] },
		];
		expect(unwritten(models, [write("Rack")])).toStrictEqual([]);
		expect(unwritten(models, [])).toStrictEqual([
			{ readModel: "Shelves", module: "Books", tables: ["Shelf", "Rack"] },
		]);
	});

	test("a write that is a kept-differs deviation makes the model written", () => {
		const r = check({
			manifest: manifestOf([
				{ name: "Shelves", kept: ["after"], tables: ["Shelf"] },
			]),
			tree,
			sightings: [],
			writes: [write("Shelf")] as never,
		});
		expect(r.deviations.map((d) => d.kind)).toEqual(["kept-differs"]);
		expect(r.unwritten).toStrictEqual([]);
	});

	test("the list is sorted by read model", () => {
		expect(
			unwritten(
				[
					{ name: "Tallies", kept: ["inline"], tables: ["Tally"] },
					{ name: "Badges", kept: ["snapshot"], tables: ["Badge"] },
					{ name: "Shelves", kept: ["after"], tables: ["Shelf"] },
				],
				[],
			).map((u) => u.readModel),
		).toEqual(["Badges", "Shelves", "Tallies"]);
	});
});

describe("flows are declared", () => {
	const ROOT = fileURLToPath(new URL("../fixtures/flows/", import.meta.url));

	async function checked(): Promise<CheckReport> {
		const { manifest, settings } = await extract(ROOT, {
			service: "backend",
		});
		const tree = readTree(ROOT, { include: settings.include ?? [] });
		const reading = readService(ROOT);
		return check({
			manifest,
			tree,
			sightings: reading.sightings,
			writes: reading.writes,
			flows: reading.flows ?? [],
		});
	}

	test("a sighted flow its module does not declare is undeclared-flow at the sighting's file, outside flows/ too; one in unmanaged code is, since no module can declare it; a declared one is not", async () => {
		const report = await checked();
		expect(report.deviations).toEqual([
			{
				kind: "undeclared-flow",
				name: "Order.ship",
				file: "backend/src/modules/Order/flows/ship.ts",
			},
			{
				kind: "undeclared-flow",
				name: "Order.deep",
				file: "backend/src/modules/Order/flows/sub/deep.ts",
			},
			{
				kind: "undeclared-flow",
				name: "Order.outside",
				file: "backend/src/modules/Order/steps.ts",
			},
			{
				kind: "undeclared-flow",
				name: "Order.fulfil",
				file: "backend/src/modules/Stock/flows/recount.ts",
			},
			{
				kind: "undeclared-flow",
				name: "Provider.demo",
				file: "backend/src/providers/flows/demo.ts",
			},
		]);
		expect(report.undeclaredInUnmanaged).toEqual([]);
	});

	const manifest = (): Manifest => {
		const result = {
			version: 3,
			service: { name: "s", path: "" },
			layers: [{ kind: "layer", name: "core", mayImport: [] }],
			clients: [],
			stores: [],
			modules: [
				{
					kind: "module",
					name: "A",
					path: "a",
					layer: "core",
					imports: [],
					pages: [],
					tables: [],
					entities: [],
					surfaces: [],
					flows: [{ kind: "flow", name: "A.one", module: "A" }],
				},
			],
			unmanaged: { modules: [], files: ["x/flows/x.ts"] },
		} as Manifest;
		return result;
	};
	const tree: Tree = {
		root: "",
		files: [
			{ path: "a/flows/one.ts", imports: [] },
			{ path: "x/flows/x.ts", imports: [] },
		],
		external: [],
	};

	test("a flow no worker is given is flow-unlisted at its file, its line naming the file that lacks it and what to add there", () => {
		const file = "modules/a/flows/x.ts";
		const line = (by: string, list: "flows" | "registrations") =>
			check({
				manifest: manifest(),
				tree,
				sightings: [],
				writes: [],
				flows: [{ name: "A.x", file, unlisted: { by, list } }],
			})
				.deviations.filter((d) => d.kind === "flow-unlisted")
				.map(describeDeviation);
		expect([
			...line("modules/a/registration.ts", "flows"),
			...line("wiring/worker/registrations.ts", "registrations"),
		]).toEqual([
			`flow-unlisted ${file}: no worker runs A.x: modules/a/registration.ts does not list it; import its definition there and add <definition>(deps) to registration's flows`,
			`flow-unlisted ${file}: no worker runs A.x: wiring/worker/registrations.ts does not list its module's registration; import that there and add it to registrations`,
		]);
	});

	test("a module's facts nothing is given are facts-unlisted at their file, one line naming the file that lacks them and what to add there", () => {
		const file = "modules/a/facts.ts";
		const line = (by: string, list: "facts" | "registrations") =>
			check({
				manifest: manifest(),
				tree,
				sightings: [],
				writes: [],
				facts: [
					{ module: "A", entity: "A", file, facts: [], unlisted: { by, list } },
				],
			})
				.deviations.filter((d) => d.file === file)
				.map(describeDeviation);
		expect([
			...line("modules/a/registration.ts", "facts"),
			...line("wiring/worker/registrations.ts", "registrations"),
		]).toEqual([
			`facts-unlisted ${file}: the server and the worker are not given A's facts: modules/a/registration.ts does not give them; import * as facts from "./facts.ts" there and add facts to registration`,
			`facts-unlisted ${file}: the server and the worker are not given A's facts: wiring/worker/registrations.ts does not list its module's registration; import that there and add it to registrations`,
		]);
	});

	test("a declared flow sighted and a declared flow not sighted: no deviation; a sighting in a listed unmanaged file is undeclared-flow", () => {
		expect(
			check({
				manifest: manifest(),
				tree,
				sightings: [],
				writes: [],
				flows: [
					{ name: "A.one", file: "a/flows/one.ts" },
					{ name: "X.free", file: "x/flows/x.ts" },
				],
			}).deviations,
		).toEqual([
			{ kind: "undeclared-flow", name: "X.free", file: "x/flows/x.ts" },
		]);
		expect(
			check({ manifest: manifest(), tree, sightings: [], writes: [] })
				.deviations,
		).toEqual([]);
	});

	test("a name differing by case is not the declared one", () => {
		expect(
			check({
				manifest: manifest(),
				tree,
				sightings: [],
				writes: [],
				flows: [{ name: "A.One", file: "a/flows/one.ts" }],
			}).deviations,
		).toEqual([
			{ kind: "undeclared-flow", name: "A.One", file: "a/flows/one.ts" },
		]);
	});
});

describe("page tools are resolved", () => {
	const ROOT = fileURLToPath(
		new URL("../fixtures/page-tools/", import.meta.url),
	);

	test("the fixture: refund on /orders/:id and count on /stock are page-tool-unknown at the file declaring them, beside the module Order; lookup is not", async () => {
		const { manifest, settings, pages } = await extract(ROOT, {
			service: "backend",
		});
		const tree = readTree(ROOT, { include: settings.include ?? [] });
		const reading = readService(ROOT);
		const report = check({
			manifest,
			tree,
			sightings: reading.sightings,
			writes: reading.writes,
			flows: reading.flows ?? [],
			tools: reading.tools ?? [],
			pageFiles: pages,
		});
		expect(report.deviations).toEqual([
			{
				kind: "page-tool-unknown",
				page: "/orders/:id",
				tool: "refund",
				file: "backend/src/modules/Order/pages.ts",
			},
			{
				kind: "page-tool-unknown",
				page: "/stock",
				tool: "count",
				file: "backend/src/modules/Order/pages.ts",
			},
		]);
	});

	const page = (name: string, tools: string[]) => ({
		kind: "page" as const,
		name,
		client: "web",
		path: name,
		reads: [],
		tools,
	});
	const withPage = (path: string): Manifest =>
		manifest({
			clients: [
				{ ...client("web", path, "modules"), pages: [page("/p", ["a"])] },
			],
		});

	test("tools not given: nothing is compared; given empty: every declared name is unknown", () => {
		const m = withPage("web");
		expect(
			check({
				manifest: m,
				tree: tree({}),
				sightings: [],
				writes: [],
				flows: [],
			}).deviations,
		).toEqual([]);
		expect(
			check({
				manifest: m,
				tree: tree({}),
				sightings: [],
				writes: [],
				flows: [],
			}).deviations,
		).toEqual([]);
		expect(
			check({
				manifest: m,
				tree: tree({}),
				sightings: [],
				writes: [],
				flows: [],
				tools: [],
			}).deviations,
		).toEqual([
			{
				kind: "page-tool-unknown",
				page: "/p",
				tool: "a",
				file: "src/providers/pages/pages.ts",
			},
		]);
		expect(
			check({
				manifest: withPage(""),
				tree: tree({}),
				sightings: [],
				writes: [],
				flows: [],
				tools: [],
			}).deviations,
		).toEqual([
			{
				kind: "page-tool-unknown",
				page: "/p",
				tool: "a",
				file: "src/providers/pages/pages.ts",
			},
		]);
	});

	test("a tool sighted in unmanaged code or under no module resolves nothing; a name differing by case is not it", () => {
		const m = withPage("web");
		const unknown = [
			{
				kind: "page-tool-unknown",
				page: "/p",
				tool: "a",
				file: "src/providers/pages/pages.ts",
			},
		];
		expect(
			check({
				manifest: m,
				tree: tree({}),
				sightings: [],
				writes: [],
				flows: [],
				tools: [
					{ name: "a", file: "old/t.ts" },
					{ name: "a", file: "elsewhere/t.ts" },
					{ name: "A", file: "modules/a/t.ts" },
				],
			}).deviations,
		).toEqual(unknown);
		expect(
			check({
				manifest: m,
				tree: tree({}),
				sightings: [],
				writes: [],
				flows: [],
				tools: [{ name: "a", file: "modules/a/t.ts" }],
			}).deviations,
		).toEqual([]);
	});
});

describe("page streams are declared", () => {
	const ROOT = fileURLToPath(
		new URL("../fixtures/page-streams/", import.meta.url),
	);

	test("the fixture: Order.draft on /drafts and Order.nothere on /stock are page-stream-undeclared at the file declaring them, beside the module Order; Order.ship and Stock.recount are not", async () => {
		const { manifest, settings, pages } = await extract(ROOT, {
			service: "backend",
		});
		const tree = readTree(ROOT, { include: settings.include ?? [] });
		const reading = readService(ROOT);
		const report = check({
			manifest,
			tree,
			sightings: reading.sightings,
			writes: reading.writes,
			flows: reading.flows ?? [],
			tools: reading.tools ?? [],
			pageFiles: pages,
		});
		expect(report.deviations).toEqual([
			{
				kind: "undeclared-flow",
				name: "Order.draft",
				file: "backend/src/modules/Order/flows/draft.ts",
			},
			{
				kind: "page-stream-undeclared",
				page: "/drafts",
				flow: "Order.draft",
				file: "backend/src/modules/Order/pages.ts",
			},
			{
				kind: "page-stream-undeclared",
				page: "/stock",
				flow: "Order.nothere",
				file: "backend/src/modules/Order/pages.ts",
			},
		]);
	});

	test("compared against the declared flows with no reader: a declared flow nobody sights resolves, a sighted flow no module declares does not, a name differing by case is not it", () => {
		const page = {
			kind: "page" as const,
			name: "/p",
			client: "web",
			path: "/p",
			reads: [],
			tools: [],
			streams: ["A.go", "A.seen", "a.go"],
		};
		const m = manifest({
			clients: [{ ...client("web", "web", "modules"), pages: [page] }],
			modules: [
				{
					...mod("A", "modules/a", "modules"),
					flows: [{ kind: "flow", name: "A.go", module: "A" }],
				},
			],
		});
		const undeclared = (flow: string) => ({
			kind: "page-stream-undeclared",
			page: "/p",
			flow,
			file: "src/providers/pages/pages.ts",
		});
		expect(
			check({ manifest: m, tree: tree({}), sightings: [] }).deviations,
		).toEqual([undeclared("A.seen"), undeclared("a.go")]);
		expect(
			check({
				manifest: m,
				tree: tree({}),
				sightings: [],
				writes: [],
				flows: [{ name: "A.seen", file: "modules/a/f.ts" }],
			}).deviations,
		).toEqual([
			{ kind: "undeclared-flow", name: "A.seen", file: "modules/a/f.ts" },
			undeclared("A.seen"),
			undeclared("a.go"),
		]);
	});
});

test("a call a page read makes of a surface no module declares is page-call-unknown at the call's file, a call of a declared surface none; with no pages given nothing is compared", () => {
	const m = manifest({
		modules: [
			{
				...mod("A", "modules/a", "modules"),
				surfaces: [{ kind: "surface", name: "a.get", module: "A" }],
			},
		],
	});
	const page = {
		kind: "page" as const,
		name: "order",
		client: "web/src",
		reads: [],
		tools: [],
		calls: [
			{ surface: "a.get", file: "web/src/pages/OrderPage.tsx" },
			{ surface: "a.gone", file: "web/src/pages/Order.server.ts" },
		],
	};
	const found = check({
		manifest: m,
		tree: tree({}),
		sightings: [],
		pages: [page],
	}).deviations;
	expect(found).toEqual([
		{
			kind: "page-call-unknown",
			page: "order",
			surface: "a.gone",
			file: "web/src/pages/Order.server.ts",
		},
	]);
	expect(found.map(describeDeviation)).toEqual([
		'page-call-unknown web/src/pages/Order.server.ts: page order calls the surface "a.gone", which no module declares',
	]);
	expect(
		check({ manifest: m, tree: tree({}), sightings: [] }).deviations,
	).toEqual([]);
});

describe("a flow's waits are compared", () => {
	const ROOT = fileURLToPath(
		new URL("../fixtures/flow-waits/", import.meta.url),
	);

	async function flowWaits() {
		const { manifest, settings } = await extract(ROOT, {
			service: "backend",
		});
		const tree = readTree(ROOT, { include: settings.include ?? [] });
		const reading = readService(ROOT);
		return { manifest, tree, reading, settings };
	}

	test("the flow-waits fixture: no wait is declared, so none is compared; one wait-reserved and one wait-unlisted at the flow's file; the flow outside the one form is one line", async () => {
		const { manifest, tree, reading } = await flowWaits();
		const report = check({
			manifest,
			tree,
			sightings: reading.sightings,
			writes: reading.writes,
			flows: reading.flows ?? [],
		});
		expect(report.deviations).toEqual([
			{
				kind: "wait-reserved",
				flow: "Order.pack",
				wait: "retry",
				file: "backend/src/modules/Order/flows/pack.ts",
			},
			{
				kind: "wait-unlisted",
				flow: "Order.pack",
				wait: "review",
				file: "backend/src/modules/Order/flows/pack.ts",
			},
		]);
		expect(reading.unresolved).toEqual([
			{
				file: "backend/src/modules/Order/flows/fulfil.ts",
				text: 'Order.fulfil: flow("Order.fulfil", () => undefined, { waits })',
				form: "flow",
			},
		]);
	});

	test("wait-unlisted: an opened name its own waits lack, by own key (a constructor too), declared or not, at its file; none for a sighting in no module or one whose waits or opens were unread", async () => {
		const { manifest, tree } = await flowWaits();
		const file = "backend/src/modules/Order/flows/ghost.ts";
		const sighted = [
			{
				name: "Order.ghost",
				file,
				waits: { approval: { answer: "anyone" as const } },
				opens: ["approval", "constructor", "review"],
			},
			{
				name: "Order.ghost",
				file: "backend/src/providers/flows/ghost.ts",
				waits: {},
				opens: ["review"],
			},
			{ name: "Order.unread", file, opens: ["review"] },
			{ name: "Order.closed", file, waits: {} },
		];
		expect(
			check({
				manifest,
				tree,
				sightings: [],
				writes: [],
				flows: sighted,
			}).deviations.filter((d) => d.kind === "wait-unlisted"),
		).toEqual([
			{ kind: "wait-unlisted", flow: "Order.ghost", wait: "constructor", file },
			{ kind: "wait-unlisted", flow: "Order.ghost", wait: "review", file },
		]);
	});

	test("wait-reserved: a body opening the reserved retry, listed in its waits or not, at its file, never also wait-unlisted; none for a sighting in no module or one whose openings were unread", async () => {
		const { manifest, tree } = await flowWaits();
		const file = "backend/src/modules/Order/flows/ghost.ts";
		const sighted = [
			{
				name: "Order.ghost",
				file,
				waits: { retry: { answer: "anyone" as const } },
				opens: ["retry"],
			},
			{ name: "Order.spook", file, waits: {}, opens: ["retry", "review"] },
			{
				name: "Order.ghost",
				file: "backend/src/providers/flows/ghost.ts",
				waits: {},
				opens: ["retry"],
			},
			{ name: "Order.unread", file, opens: ["retry"] },
			{
				name: "Order.closed",
				file,
				waits: { retry: { answer: "anyone" as const } },
			},
		];
		expect(
			check({
				manifest,
				tree,
				sightings: [],
				writes: [],
				flows: sighted,
			}).deviations.filter(
				(d) => d.kind === "wait-reserved" || d.kind === "wait-unlisted",
			),
		).toEqual([
			{ kind: "wait-reserved", flow: "Order.ghost", wait: "retry", file },
			{ kind: "wait-reserved", flow: "Order.spook", wait: "retry", file },
			{ kind: "wait-unlisted", flow: "Order.spook", wait: "review", file },
		]);
	});

	test("reaction-unowned: each kind a flow's on lists that no module's facts hold, at its file, message_received aside; none for a sighting in no module, nor with no facts given or a declared entity's facts unread", async () => {
		const { manifest: given, tree } = await flowWaits();
		const manifest = {
			...given,
			modules: given.modules.map((m) =>
				m.name === "Order"
					? {
							...m,
							entities: [
								{
									kind: "entity" as const,
									name: "Order",
									module: "Order",
									history: true,
									tables: [],
								},
							],
						}
					: m,
			),
		};
		const file = "backend/src/modules/Order/flows/ghost.ts";
		const sighted = [
			{
				name: "Order.ghost",
				file,
				on: ["Paid", "message_received", "flow_started", "Payed"],
			},
			{
				name: "Order.ghost",
				file: "backend/src/providers/flows/ghost.ts",
				on: ["flow_started"],
			},
		];
		const unowned = (facts?: FactsRead[]) =>
			check({
				manifest,
				tree,
				sightings: [],
				writes: [],
				flows: sighted,
				facts,
			}).deviations.filter((d) => d.kind === "reaction-unowned");
		expect(
			unowned([
				{
					module: "Order",
					entity: "Order",
					file: "f",
					facts: [{ name: "Placed" }],
				},
				{
					module: "Pay",
					entity: "Payment",
					file: "g",
					facts: [{ name: "Paid" }],
				},
			]),
		).toEqual([
			{ kind: "reaction-unowned", flow: "Order.ghost", fact: "Payed", file },
			{
				kind: "reaction-unowned",
				flow: "Order.ghost",
				fact: "flow_started",
				file,
			},
		]);
		expect(unowned()).toEqual([]);
		expect(
			unowned([
				{
					module: "Pay",
					entity: "Payment",
					file: "g",
					facts: [{ name: "Paid" }],
				},
			]),
		).toEqual([]);
		expect(
			describeDeviation({
				kind: "reaction-unowned",
				flow: "Order.ghost",
				fact: "Payed",
				file,
			}),
		).toBe(
			`reaction-unowned ${file}: flow Order.ghost starts on the fact "Payed", which no module's facts hold; a reaction takes a module's facts or a party's messages`,
		);
	});

	test("reaction-started: each flow listing on that another flow's step starts, at the starting flow's file; none for its own continuation nor a flow listing no on", async () => {
		const { manifest, tree } = await flowWaits();
		const file = "backend/src/modules/Order/flows/ghost.ts";
		const started = check({
			manifest,
			tree,
			sightings: [],
			writes: [],
			flows: [
				{ name: "Order.react", file, on: ["Placed"], starts: ["Order.react"] },
				{ name: "Order.ghost", file, starts: ["Order.plain", "Order.react"] },
				{ name: "Order.plain", file },
			],
		}).deviations.filter((d) => d.kind === "reaction-started");
		expect(started).toEqual([
			{
				kind: "reaction-started",
				flow: "Order.ghost",
				started: "Order.react",
				file,
			},
		]);
		expect(describeDeviation(started[0] as Deviation)).toBe(
			`reaction-started ${file}: flow Order.ghost starts flow Order.react, which lists on: the facts of its kinds start it and nothing else does`,
		);
	});

	test("a project with sessions, read from its trpc.ts's protectedProcedure: the deviations as without them, so no wait-unanswerable", async () => {
		const { manifest, tree, reading } = await flowWaits();
		expect(reading.sessions).toBe(true);
		const report = (sessions?: boolean) =>
			check({
				manifest,
				tree,
				sightings: reading.sightings,
				writes: reading.writes,
				flows: reading.flows ?? [],
				sessions,
			}).deviations;
		expect(report(reading.sessions)).toEqual(report());
	});

	test("a sighting of the flow's name in no module compares no wait: it is undeclared-flow alone", async () => {
		const { manifest, tree } = await flowWaits();
		const elsewhere = [
			{
				name: "Order.plain",
				file: "backend/src/providers/flows/plain.ts",
				waits: { approval: { answer: "anyone" as const } },
			},
		];
		expect(
			check({ manifest, tree, sightings: [], writes: [], flows: elsewhere })
				.deviations,
		).toEqual([
			{
				kind: "undeclared-flow",
				name: "Order.plain",
				file: "backend/src/providers/flows/plain.ts",
			},
		]);
	});
});

describe("a wait no one can answer", () => {
	const ROOT = fileURLToPath(
		new URL("../fixtures/flow-waits-no-auth/", import.meta.url),
	);
	const FILE = "backend/src/modules/Order/flows.ts";
	const TWO = [
		{
			kind: "wait-unanswerable",
			flow: "Order.pack",
			wait: "review",
			answer: "signed-in",
			file: FILE,
		},
		{
			kind: "wait-unanswerable",
			flow: "Order.ship",
			wait: "approval",
			answer: "starter",
			file: FILE,
		},
	];

	test("flow-waits-no-auth, no session read: two wait-unanswerable at the module's flows.ts, in order, from the waits read, none for anyone; with sessions, or none given, none; with no waits read (no reader), nothing compared", async () => {
		const { manifest, settings } = await extract(ROOT, {
			service: "backend",
		});
		expect("access" in settings).toBe(false);
		const tree = readTree(ROOT, { include: settings.include ?? [] });
		const reading = readService(ROOT);
		expect(reading.sessions).toBe(false);
		const read = (sessions?: boolean) =>
			check({
				manifest,
				tree,
				sightings: reading.sightings,
				writes: reading.writes,
				flows: reading.flows ?? [],
				sessions,
			}).deviations;
		expect(read(reading.sessions)).toEqual(TWO);
		expect(read(true)).toEqual([]);
		expect(read()).toEqual([]);
		const unread = check({
			manifest,
			tree,
			sightings: [],
			writes: [],
			flows: [],
			sessions: false,
		});
		expect(unread.deviations).toEqual([]);
	});
});

describe("evals are compared", () => {
	const ROOT = fileURLToPath(new URL("../fixtures/evals/", import.meta.url));
	const DIR = "backend/src/modules/Order";

	async function evals() {
		const { manifest, settings } = await extract(ROOT, {
			service: "backend",
		});
		const tree = readTree(ROOT, { include: settings.include ?? [] });
		const sightings: Sighting[] = [];
		return {
			manifest,
			sightings,
			tree,
			sighted: sightEvals(ROOT, manifest, fixtureResults, fixtureCases),
		};
	}

	test("the evals fixture, no reader: one of each eval deviation, in order; a failing result and an unreadable one are not deviations; the file's points, changes and pass compare with nothing; an eval with no accepted result is a warning, not a deviation", async () => {
		const { manifest, sightings, tree, sighted } = await evals();
		const report = check({
			manifest,
			tree,
			sightings,
			writes: [],
			flows: [],
			evals: sighted,
		});
		expect(report.deviations).toEqual([
			{
				kind: "eval-flow-unknown",
				eval: "lost",
				flow: "Order.lost",
				file: `${DIR}/evals.ts`,
			},
			{
				kind: "eval-file-missing",
				eval: "ghost",
				file: `${DIR}/evals/ghost/ghost.eval.ts`,
			},
			{
				kind: "undeclared-eval",
				name: "stray",
				file: `${DIR}/evals/stray/stray.eval.ts`,
			},
		]);
		expect(report.unaccepted).toEqual([
			{
				eval: "never",
				module: "Order",
				file: `${DIR}/evals/never/never.json`,
			},
		]);
	});

	test("a declared eval whose cases' listing is refused is one eval-cases-refused at its cases/, the line naming the eval's directory from the root", async () => {
		const { manifest, sightings, tree } = await evals();
		const refusing = (dir: string, shown: string) => ({
			cases: ["recorded"],
			...(dir === join(ROOT, shown) && shown.endsWith("/never")
				? {
						refused: `eval: ${shown}/cases/Odd.history.json is no case; next: rename it`,
					}
				: {}),
		});
		const report = check({
			manifest,
			tree,
			sightings,
			writes: [],
			flows: [],
			evals: sightEvals(ROOT, manifest, fixtureResults, refusing),
		});
		expect(
			report.deviations.filter((d) => d.kind === "eval-cases-refused"),
		).toEqual([
			{
				kind: "eval-cases-refused",
				eval: "never",
				file: `${DIR}/evals/never/cases`,
				refused: `eval: ${DIR}/evals/never/cases/Odd.history.json is no case; next: rename it`,
			},
		]);
	});

	test("with no sightings given, only eval-flow-unknown, a declaration against a declaration, and no unaccepted", async () => {
		const { manifest, sightings, tree } = await evals();
		const report = check({ manifest, tree, sightings });
		expect(report.deviations.map((d) => d.kind)).toEqual(["eval-flow-unknown"]);
		expect("unaccepted" in report).toBe(false);
	});

	test("a manifest declaring no eval has no unaccepted, sightings given or not", async () => {
		const { manifest, sightings, tree, sighted } = await evals();
		const bare = {
			...manifest,
			modules: manifest.modules.map(({ evals: _, ...m }) => m),
		};
		const report = check({
			manifest: bare,
			tree,
			sightings,
			writes: [],
			flows: [],
			evals: sighted,
		});
		expect("unaccepted" in report).toBe(false);
		expect(report.deviations.map((d) => d.kind)).toContain("undeclared-eval");
	});
});

describe("a declaration whose code is gone", () => {
	const surface = (name: string) => ({
		kind: "surface" as const,
		name,
		module: "A",
		writes: [],
	});
	const declared = (): Manifest => {
		const a = {
			...mod("A", "modules/a", "modules"),
			surfaces: [
				surface("a.list"),
				surface("a.get"),
				surface("GET /a"),
				surface("a_tool"),
			],
			flows: [{ kind: "flow" as const, name: "A.ship", module: "A" }],
		};
		const page = (name: string) => ({
			kind: "page" as const,
			name,
			client: "web",
			path: name,
			reads: [],
			tools: [],
		});
		return manifest({
			modules: [a, mod("B", "modules/b", "modules")],
			clients: [
				{
					...client("web", "web", "modules"),
					pages: [page("/"), page("/chat/:id")],
				},
				{ ...client("admin", "admin", "modules"), pages: [page("/users")] },
			],
		});
	};
	const sighted = (name: string, binding: "trpc" | "http" | "mcp") => ({
		kind: "surface" as const,
		name,
		binding,
		file: "modules/a/router.ts",
	});
	const read = (name: string, client: string) => ({
		kind: "page" as const,
		name,
		client,
		path: name,
		reads: [],
		tools: [],
	});
	const ALL = { clients: ["web", "admin"] };

	test("no reader (no scope): nothing is looked for, whatever is declared", () => {
		expect(
			check({ manifest: declared(), tree: tree({}), sightings: [] }).deviations,
		).toEqual([]);
	});

	test("no reader: the report lists the checks that compare what a reader reads as not run, and with a reader it lists none", () => {
		const inputs = { manifest: declared(), tree: tree({}), sightings: [] };
		const none = check({ ...inputs, noReader: true }).notRun ?? [];
		expect(none).toEqual(
			expect.arrayContaining(["ports-contracted", "surfaces-declared"]),
		);
		expect(none).not.toContain("imports-legal");
		expect(check(inputs).notRun).toBeUndefined();
	});

	test("with a scope: each declared surface, flow and page the reader did not find, at its declaration file", () => {
		const r = check({
			manifest: declared(),
			tree: tree({}),
			sightings: [sighted("a.get", "trpc"), sighted("a.list", "http")],
			flows: [],
			pages: [read("/chat/:id", "web/src")],
			scope: ALL,
		});
		expect(r.deviations).toEqual([
			{ kind: "flow-not-found", name: "A.ship", file: "modules/a/flows.ts" },
			{
				kind: "surface-not-found",
				name: "GET /a",
				file: "modules/a/surfaces.ts",
			},
			{
				kind: "surface-not-found",
				name: "a_tool",
				file: "modules/a/surfaces.ts",
			},
			{
				kind: "page-not-found",
				page: "/",
				file: "src/providers/pages/pages.ts",
			},
			{
				kind: "page-not-found",
				page: "/users",
				file: "src/providers/pages/pages.ts",
			},
		]);
	});

	test("a page only where the reader looked, a client whose src it read; a surface wherever it read, whatever binding it read", () => {
		const r = check({
			manifest: declared(),
			tree: tree({}),
			sightings: [sighted("GET /a", "http")],
			flows: [{ name: "A.ship", file: "modules/a/flows/ship.ts" }],
			pages: [read("/", "web/src"), read("/chat/:id", "web/src")],
			scope: { clients: ["web"] },
		});
		expect(r.deviations).toEqual(
			["a.get", "a.list", "a_tool"].map((name) => ({
				kind: "surface-not-found",
				name,
				file: "modules/a/surfaces.ts",
			})),
		);
	});

	test("a flow sighted only in another module's file is not found in its own, and undeclared in the other", () => {
		const r = check({
			manifest: declared(),
			tree: tree({}),
			sightings: [],
			flows: [{ name: "A.ship", file: "modules/b/flows/ship.ts" }],
			scope: { clients: [] },
		});
		expect(r.deviations.filter((d) => d.kind !== "surface-not-found")).toEqual([
			{ kind: "flow-not-found", name: "A.ship", file: "modules/a/flows.ts" },
			{
				kind: "undeclared-flow",
				name: "A.ship",
				file: "modules/b/flows/ship.ts",
			},
		]);
	});

	test("a page read under another client is not found under its own", () => {
		const r = check({
			manifest: declared(),
			tree: tree({}),
			sightings: [],
			flows: [{ name: "A.ship", file: "modules/a/flows/ship.ts" }],
			pages: [read("/users", "web/src")],
			scope: { clients: ["admin"] },
		});
		expect(r.deviations.filter((d) => d.kind !== "surface-not-found")).toEqual([
			{
				kind: "page-not-found",
				page: "/users",
				file: "src/providers/pages/pages.ts",
			},
		]);
	});
});

describe("a module whose directory is gone", () => {
	test("module-not-found: each modulePaths entry that is no directory, at the service's psytogen.ts, named by the module declared at its path, else its last segment; whatever the reader; none when the entries are not given", () => {
		const declared = manifest({
			service: { name: "s", path: "backend/" },
			modules: [mod("A", "backend/src/modules/A", "modules")],
		});
		const r = check({
			manifest: declared,
			tree: tree({}),
			sightings: [],
			modulePaths: [
				{ path: "backend/src/modules/A/", directory: false },
				{ path: "backend/src/modules/Gone", directory: false },
				{ path: "backend/src/modules/Here", directory: true },
			],
		});
		expect(r.deviations).toEqual([
			{
				kind: "module-not-found",
				module: "A",
				path: "backend/src/modules/A/",
				file: "backend/psytogen.ts",
			},
			{
				kind: "module-not-found",
				module: "Gone",
				path: "backend/src/modules/Gone",
				file: "backend/psytogen.ts",
			},
		]);
		expect(
			check({ manifest: declared, tree: tree({}), sightings: [] }).deviations,
		).toEqual([]);
	});
});

describe("one way: the reader supplies what the code states, and nothing declared is compared with it", () => {
	const decl = (over: Partial<Surface> & { name: string }): Surface => ({
		kind: "surface",
		module: "A",
		writes: [],
		...over,
	});
	const at = (surfaces: Surface[]): Manifest =>
		manifest({
			modules: [{ ...mod("A", "modules/a", "modules"), surfaces }],
		});
	const read = (over: Partial<Sighting> & { name: string }): Sighting => ({
		kind: "surface",
		binding: "trpc",
		file: "modules/a/router.ts",
		...over,
	});
	const run = (m: Manifest, sightings: Sighting[], scope = true) =>
		check({
			manifest: m,
			tree: tree({}),
			sightings,
			...(scope ? { scope: { clients: [] } } : {}),
		}).deviations;

	test("a declaration sighted under one binding, whatever its shape and access read: no deviation", () => {
		expect(
			run(at([decl({ name: "a.get" }), decl({ name: "GET /a" })]), [
				read({ name: "a.get", shape: "query", access: "signed-in" }),
				read({ name: "GET /a", binding: "http", builder: "rateLimit" }),
			]),
		).toEqual([]);
	});

	test("a declared name sighted under two bindings: surface-ambiguous at each sighting, no undeclared-surface and no surface-not-found", () => {
		expect(
			run(at([decl({ name: "x" })]), [
				read({ name: "x" }),
				read({ name: "x", binding: "mcp", file: "modules/a/tools.ts" }),
			]),
		).toEqual([
			{
				kind: "surface-ambiguous",
				name: "x",
				binding: "trpc",
				file: "modules/a/router.ts",
			},
			{
				kind: "surface-ambiguous",
				name: "x",
				binding: "mcp",
				file: "modules/a/tools.ts",
			},
		]);
	});

	test("surface-not-found: sighted nowhere, wherever the reader read, no binding named; with no scope, nothing", () => {
		const m = at([decl({ name: "a.gone" })]);
		expect(run(m, [])).toEqual([
			{
				kind: "surface-not-found",
				name: "a.gone",
				file: "modules/a/surfaces.ts",
			},
		]);
		expect(run(m, [], false)).toEqual([]);
	});

	test("wait-unanswerable reads the waits the flow's own module's sightings list, in a project the reader read no sessions in; with sessions, or none given, nothing", () => {
		const m = manifest({
			modules: [
				{
					...mod("A", "modules/a", "modules"),
					flows: [{ kind: "flow", name: "A.go", module: "A" }],
				},
			],
		});
		const flows = [
			{
				name: "A.go",
				file: "modules/a/flows/go.ts",
				waits: {
					ok: { answer: "starter" as const },
					open: { answer: "anyone" as const },
				},
				opens: [],
			},
		];
		const deviations = (sessions: boolean | undefined) =>
			check({
				manifest: m,
				tree: tree({}),
				sightings: [],
				flows,
				sessions,
			}).deviations;
		expect(deviations(false)).toEqual([
			{
				kind: "wait-unanswerable",
				flow: "A.go",
				wait: "ok",
				answer: "starter",
				file: "modules/a/flows.ts",
			},
		]);
		expect(deviations(true)).toEqual([]);
		expect(deviations(undefined)).toEqual([]);
	});

	test("wait-unanswerable passes a wait answered flow, which a step's record answers with no session: waits done flow, ok starter, open anyone, no sessions read, one deviation, ok's; with sessions, none", () => {
		const m = manifest({
			modules: [
				{
					...mod("A", "modules/a", "modules"),
					flows: [{ kind: "flow", name: "A.go", module: "A" }],
				},
			],
		});
		const flows = [
			{
				name: "A.go",
				file: "modules/a/flows/go.ts",
				waits: {
					done: { answer: "flow" as const },
					ok: { answer: "starter" as const },
					open: { answer: "anyone" as const },
				},
				opens: [],
			},
		];
		const deviations = (sessions: boolean) =>
			check({
				manifest: m,
				tree: tree({}),
				sightings: [],
				flows,
				sessions,
			}).deviations;
		expect(deviations(false)).toEqual([
			{
				kind: "wait-unanswerable",
				flow: "A.go",
				wait: "ok",
				answer: "starter",
				file: "modules/a/flows.ts",
			},
		]);
		expect(deviations(true)).toEqual([]);
	});

	test("a page of an ssr client whose render could not be read, and one of an spa client: no deviation (the render is read and shown, never declared)", () => {
		const m = manifest({
			clients: [
				{
					...client("site", "site", "modules"),
					form: "ssr",
					pages: [
						{
							kind: "page",
							name: "/",
							client: "site",
							path: "/",
							reads: [],
							tools: [],
						},
					],
				},
			],
		});
		const r = check({
			manifest: m,
			tree: tree({}),
			sightings: [],
			pages: [
				{
					kind: "page",
					name: "/",
					client: "site/src",
					path: "/",
					reads: [],
					tools: [],
				},
			],
			scope: { clients: ["site"] },
		});
		expect(r.deviations).toEqual([]);
	});
});

describe("templates are read in place", () => {
	const HASH =
		"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
	const bare = () => mod("Mail", "backend/src/modules/Mail", "modules");
	const mail = () => ({
		...bare(),
		templates: [
			{ kind: "template" as const, name: "receipt", module: "Mail" },
			{ kind: "template" as const, name: "welcome", module: "Mail" },
		],
	});
	const read = (name: string, root = "backend/src/modules/Mail/templates") => ({
		module: "Mail",
		name,
		directory: `${root}/${name}`,
		files: {},
		hash: HASH,
	});

	test("a directory read under any module's templates root is a template with no declaration: no deviation, whatever its module", () => {
		const r = check({
			manifest: manifest({
				modules: [bare(), mod("B", "modules/b", "modules")],
			}),
			tree: tree({}),
			sightings: [],
			templates: [
				{ ...read("invoice"), slots: ["name"] },
				{ ...read("x", "modules/b/templates"), module: "B" },
			],
		});
		expect(r.deviations).toEqual([]);
	});

	test("a template read in place: each hole of its text no slot names is template-hole-unslotted at its file", () => {
		const file = "backend/src/modules/Mail/templates/invoice/invoice.ts";
		const r = check({
			manifest: manifest({ modules: [bare()] }),
			tree: tree({}),
			sightings: [],
			templates: [
				{
					...read("invoice"),
					file,
					slots: ["total"],
					holes: ["name", "total"],
				},
				{ ...read("receipt"), file: file.replaceAll("invoice", "receipt") },
			],
		});
		expect(r.deviations).toEqual([
			{
				kind: "template-hole-unslotted",
				name: "invoice",
				module: "Mail",
				hole: "name",
				file,
			},
		]);
	});

	test("none when the manifest's templates and the directories read agree", () => {
		const r = check({
			manifest: manifest({ modules: [mail()] }),
			tree: tree({}),
			sightings: [],
			templates: [read("receipt"), read("welcome")],
		});
		expect(r.deviations).toEqual([]);
	});

	test("none compared when no templates are given (no unit read them: the reader none)", () => {
		const r = check({
			manifest: manifest({ modules: [mail()] }),
			tree: tree({}),
			sightings: [],
		});
		expect(r.deviations).toEqual([]);
	});
});

describe("out-of-place: a sighted thing outside the place the table gives its kind", () => {
	const service = (name: string, file: string) => ({
		name,
		file,
		services: [],
		gateways: [],
		runs: ["inStep"],
		writes: [],
		reads: [],
	});

	test("under its module's declared path, one line a thing out of its row, naming the file the row gives it; in its row, in unmanaged code or under no module, none", () => {
		const r = check({
			manifest: manifest({
				unmanaged: { modules: [], files: ["modules/a/lib/kept.ts"] },
			}),
			tree: tree({}),
			sightings: [],
			services: [
				service("make", "modules/a/services/make.ts"),
				service("move", "modules/a/lib/move.ts"),
				service("kept", "modules/a/lib/kept.ts"),
				service("loose", "elsewhere/loose.ts"),
			],
			gateways: [
				{ name: "sms", file: "modules/a/gateways/sms.ts" },
				{ name: "mail", file: "modules/a/mail.ts" },
			],
			ports: [
				{
					name: "mailer",
					module: "P",
					file: "providers/p/mailer.ts",
					contract: "mailerPort.contract",
					members: [],
					adapters: [
						{
							name: "smtp",
							module: "P",
							file: "providers/p/adapters/mailer/smtp/index.ts",
							runs: ["providers/p/adapters/mailer/smtp/index.test.ts"],
						},
						{
							name: "file",
							module: "P",
							file: "providers/p/adapters/file.ts",
							runs: ["providers/p/adapters/file.test.ts"],
						},
					],
				},
			],
		});
		expect(r.deviations.map(describeDeviation)).toEqual([
			"out-of-place modules/a/lib/move.ts: the service move sits outside its place; move it to modules/a/services/move.ts",
			"out-of-place modules/a/mail.ts: the gateway mail sits outside its place; move it to modules/a/gateways/mail.ts",
			"out-of-place providers/p/adapters/file.ts: the adapter file sits outside its place; move it to providers/p/adapters/mailer/file/index.ts",
			"out-of-place providers/p/mailer.ts: the port mailer sits outside its place; move it to providers/p/ports/mailer.ts",
		]);
	});
});

describe("ports are contracted", () => {
	const shop = (...names: string[]) => ({
		...mod("Shop", "shop", "modules"),
		ports: names.map((name) => ({
			kind: "port" as const,
			name,
			module: "Shop",
			contract: `${name}Contract`,
			file: "shop/payments.ts",
			members: [],
			adapters: [],
		})),
	});
	const adapter = (
		name: string,
		runs: string[],
		module = "Shop",
		file = `shop/adapters/payments/${name}/index.ts`,
	) => ({ name, module, file, runs });

	test("adapter-uncontracted: an adapter of a port read in place with no run, at the adapter's own file and module, the adapter in another module's file too, named by the port's contract; one with a run none", () => {
		const r = check({
			manifest: manifest({
				modules: [shop(), mod("B", "modules/b", "modules")],
			}),
			tree: tree({}),
			sightings: [],
			ports: [
				{
					name: "payments",
					module: "Shop",
					file: "shop/ports/payments.ts",
					contract: "paymentsPort.contract",
					members: ["send"],
					adapters: [
						adapter(
							"card",
							[],
							"B",
							"modules/b/adapters/payments/card/index.ts",
						),
						adapter("development", [
							"shop/adapters/payments/development/index.test.ts",
						]),
						adapter("lost", []),
					],
				},
			],
		});
		expect(r.deviations).toEqual([
			{
				kind: "adapter-uncontracted",
				port: "payments",
				contract: "paymentsPort.contract",
				adapter: "card",
				module: "B",
				file: "modules/b/adapters/payments/card/index.ts",
			},
			{
				kind: "adapter-uncontracted",
				port: "payments",
				contract: "paymentsPort.contract",
				adapter: "lost",
				module: "Shop",
				file: "shop/adapters/payments/lost/index.ts",
			},
		]);
	});

	test("nothing compared when no ports are given (no reader ran), the report as with no port declared", () => {
		const r = check({
			manifest: manifest({ modules: [shop("Payments")] }),
			tree: tree({}),
			sightings: [],
		});
		expect(r).toEqual(
			check({ manifest: manifest({}), tree: tree({}), sightings: [] }),
		);
		expect(r.deviations).toEqual([]);
	});
});

describe("table-shape-missing", () => {
	const FACTS_MODEL = [
		"model Fact {",
		"  id         BigInt   @id @default(autoincrement())",
		'  entityId   String   @map("entity_id")',
		"  seq        Int",
		"  kind       String",
		"  payload    Json",
		'  recordedAt DateTime @default(now()) @map("recorded_at") @db.Timestamptz',
		"",
		'  @@unique([entityId, seq], map: "facts_entity_id_seq_key")',
		'  @@index([kind, entityId], map: "facts_kind_entity")',
		'  @@map("facts")',
		"}",
	];
	const FACTS: RequiredShape = {
		name: "facts",
		columns: [
			{ name: "id", type: "bigint", nullable: false },
			{ name: "entity_id", type: "text", nullable: false },
			{ name: "seq", type: "integer", nullable: false },
			{ name: "kind", type: "text", nullable: false },
			{ name: "payload", type: "jsonb", nullable: false },
			{ name: "recorded_at", type: "timestamptz", nullable: false },
		],
		primaryKey: ["id"],
		unique: [
			{ name: "facts_entity_id_seq_key", columns: ["entity_id", "seq"] },
		],
		indexes: [{ name: "facts_kind_entity", columns: ["kind", "entity_id"] }],
	};
	const FILE = "backend/prisma/schema.prisma";
	const files = tree({ "modules/a/x.ts": [] });
	const against = (lines: readonly string[] | undefined): Deviation[] =>
		check({
			manifest: manifest({}),
			tree: files,
			sightings: [],
			shape: {
				file: FILE,
				required: [FACTS],
				...(lines === undefined
					? {}
					: { models: readPrismaSchema(lines.join("\n"), FILE).models }),
			},
		}).deviations;
	const edited = (from: string, to: string): string[] => {
		expect(
			FACTS_MODEL.some((l) => l.includes(from)),
			from,
		).toBe(true);
		return FACTS_MODEL.map((l) => l.replace(from, to));
	};
	const without = (part: string): string[] => {
		const kept = FACTS_MODEL.filter((l) => !l.includes(part));
		expect(kept).toHaveLength(FACTS_MODEL.length - 1);
		return kept;
	};
	const piece = (rest: Record<string, unknown>) => ({
		kind: "table-shape-missing",
		table: "facts",
		...rest,
		file: FILE,
	});

	test("the facts model as psytogen new writes it lacks nothing", () => {
		expect(against(FACTS_MODEL)).toEqual([]);
	});

	test("seq, the unique, the index and the primary key each absent is one deviation at the schema file", () => {
		expect(against(without("  seq  "))).toStrictEqual([
			piece({ column: "seq", expected: "integer" }),
		]);
		expect(against(without("@@unique"))).toStrictEqual([
			piece({
				unique: "facts_entity_id_seq_key",
				expected: "(entity_id, seq) unique",
			}),
		]);
		expect(against(without("@@index"))).toStrictEqual([
			piece({ index: "facts_kind_entity", expected: "(kind, entity_id)" }),
		]);
		expect(against(edited(" @id @default", " @default"))).toStrictEqual([
			piece({ primaryKey: true, expected: "(id)" }),
		]);
	});

	test("a column of another type, the other nullability, or a DateTime without @db.Timestamptz names what was found", () => {
		expect(against(edited("seq        Int", "seq        String"))).toEqual([
			piece({ column: "seq", expected: "integer", found: "text" }),
		]);
		expect(against(edited("seq        Int", "seq        Int?"))).toEqual([
			piece({ column: "seq", expected: "NOT NULL", found: "nullable" }),
		]);
		expect(against(edited(" @db.Timestamptz", ""))).toEqual([
			piece({
				column: "recorded_at",
				expected: "timestamp with time zone",
				found: "timestamp without time zone",
			}),
		]);
	});

	test("an index under Prisma's default name names the one found; a unique's default name is the engine's", () => {
		expect(against(edited(', map: "facts_kind_entity"', ""))).toEqual([
			piece({
				index: "facts_kind_entity",
				expected: "(kind, entity_id)",
				found: "facts_kind_entity_id_idx (kind, entity_id)",
			}),
		]);
		expect(against(edited(', map: "facts_entity_id_seq_key"', ""))).toEqual([]);
	});

	test("a schema file absent lacks the table; no shape given compares nothing", () => {
		expect(against(undefined)).toStrictEqual([
			piece({ expected: "the table" }),
		]);
		expect(against(without('@@map("facts")'))).toStrictEqual([
			piece({ expected: "the table" }),
		]);
		expect(
			check({
				manifest: manifest({}),
				tree: files,
				sightings: [],
				models: readPrismaSchema(without("  seq  ").join("\n"), FILE).models,
			}).deviations,
		).toEqual([]);
	});

	test("a table declared by its model's name resolves: facts-mutated through the schema", () => {
		const declaring = (name: string): Manifest =>
			manifest({
				stores: [
					{
						kind: "store",
						name: "db",
						engine: "postgres",
						tables: [
							{
								kind: "table",
								name,
								store: "db",
								derived: false,
								relations: [],
							},
						],
					},
				],
			});
		const writes = [
			{ table: "facts", op: "update" as const, file: "modules/a/x.ts" },
			{ table: "facts", op: "create" as const, file: "modules/a/x.ts" },
		];
		const models = readPrismaSchema(FACTS_MODEL.join("\n"), FILE).models;
		const mutated = [
			{
				kind: "facts-mutated",
				table: "facts",
				op: "update",
				file: "modules/a/x.ts",
			},
		];
		for (const name of ["facts", "Fact"]) {
			expect(
				check({
					manifest: declaring(name),
					tree: files,
					sightings: [],
					writes,
					models,
				}).deviations,
				name,
			).toEqual(mutated);
		}
		expect(
			check({
				manifest: declaring("Fact"),
				tree: files,
				sightings: [],
				writes,
			}).deviations,
		).toEqual([]);
	});
});

describe("a fact's evolution", () => {
	const ROOT = fileURLToPath(
		new URL("../fixtures/fact-evolution/", import.meta.url),
	);
	const FILE = "backend/src/modules/Order/facts.ts";

	async function inputs() {
		const { manifest, settings } = await extract(ROOT, { service: "backend" });
		const tree = readTree(ROOT, { include: settings.include ?? [] });
		return { manifest, tree, sightings: [] as Sighting[] };
	}

	function evolution(
		versions: Record<string, number>,
		upcast: string[],
		recorded: [string, number][] = [],
	): FactEvolutionSighting {
		return {
			modules: [{ module: "Order", file: FILE, versions, upcast }],
			recorded: recorded.map(([kind, version]) => ({ kind, version })),
			unread: [],
		};
	}

	test("upcaster-missing names from: 2 for versions 3 over upcast @1 alone; none with both", async () => {
		const given = await inputs();
		const gap = check({
			...given,
			evolution: evolution(
				{ OrderCreated: 3 },
				["OrderCreated@1"],
				[
					["OrderCreated", 1],
					["OrderCreated", 2],
				],
			),
		});
		expect(gap.deviations).toEqual([
			{
				kind: "upcaster-missing",
				module: "Order",
				fact: "OrderCreated",
				from: 2,
				version: 3,
				file: FILE,
			},
		]);
		const whole = check({
			...given,
			evolution: evolution(
				{ OrderCreated: 3 },
				["OrderCreated@1", "OrderCreated@2"],
				[
					["OrderCreated", 1],
					["OrderCreated", 2],
				],
			),
		});
		expect(whole.deviations).toEqual([]);
		const dead = check({
			...given,
			evolution: evolution({ OrderCreated: 1 }, [
				"OrderCreated@1",
				"OrderShipped@4",
			]),
		});
		expect(dead.deviations).toEqual([]);
		expect(dead.unrecorded).toEqual([]);
	});

	test("unrecorded: 0 with @1 and @2 recorded; 1 naming @2 without it; a step both missing and unrecorded is both; sorted by module, fact, then version as a number", async () => {
		const given = await inputs();
		const both = check({
			...given,
			evolution: evolution(
				{ OrderCreated: 3 },
				["OrderCreated@1", "OrderCreated@2"],
				[
					["OrderCreated", 1],
					["OrderCreated", 2],
				],
			),
		});
		expect(both.unrecorded).toEqual([]);
		const one = check({
			...given,
			evolution: evolution(
				{ OrderCreated: 3 },
				["OrderCreated@1", "OrderCreated@2"],
				[["OrderCreated", 1]],
			),
		});
		expect(one.unrecorded).toEqual([
			{ module: "Order", fact: "OrderCreated", version: 2 },
		]);
		expect(one.deviations).toEqual([]);
		const gap = check({
			...given,
			evolution: evolution({ OrderShipped: 12, OrderCreated: 3 }, [
				"OrderCreated@1",
				...[1, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((v) => `OrderShipped@${v}`),
			]),
		});
		expect(
			gap.deviations.map(
				(d) => d.kind === "upcaster-missing" && [d.fact, d.from],
			),
		).toEqual([
			["OrderCreated", 2],
			["OrderShipped", 2],
		]);
		expect(gap.unrecorded?.map((u) => `${u.fact}@${u.version}`)).toEqual([
			"OrderCreated@1",
			"OrderCreated@2",
			...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((v) => `OrderShipped@${v}`),
		]);
	});

	test("no evolution given, or none read: no unrecorded key and no upcaster-missing", async () => {
		const given = await inputs();
		const none = check(given);
		expect("unrecorded" in none).toBe(false);
		const unread = check({
			...given,
			evolution: {
				modules: [],
				recorded: [{ kind: "OrderCreated", version: 1 }],
				unread: [{ file: FILE, text: "facts.ts does not parse" }],
			},
		});
		expect("unrecorded" in unread).toBe(false);
		expect(unread.deviations).toEqual([]);
	});
});

describe("table-not-found", () => {
	const naming = (): Manifest => {
		const m = manifest({});
		const a = m.modules[0];
		if (a === undefined) throw new Error("no module A");
		a.tables = ["totals", "ghost", "ghost"];
		a.entities = [
			{
				kind: "entity",
				name: "Order",
				module: "A",
				history: true,
				tables: ["Fact", "kept"],
			},
		];
		a.readModels = [
			{
				kind: "readmodel",
				name: "totals",
				module: "A",
				from: ["Order"],
				kept: ["inline"],
				tables: ["Totals", "lines"],
			},
		];
		return m;
	};
	const schemaModel = (model: string, table: string) => ({
		model,
		table,
		columns: [],
		unique: [],
		indexes: [],
	});
	const files = tree({ "modules/a/x.ts": [] });

	test("a name no model of the schema is, by its table or its model, once per name and file: a module's, an entity's, a read model's, and settings.exceptions' at psytogen.ts, sorted", () => {
		const r = check({
			manifest: naming(),
			tree: files,
			sightings: [],
			models: [schemaModel("Fact", "facts"), schemaModel("Totals", "totals")],
			exceptionTables: ["facts", "nowhere", "Fact"],
		});
		expect(r.deviations).toEqual([
			{ kind: "table-not-found", name: "kept", file: "modules/a/entities.ts" },
			{ kind: "table-not-found", name: "ghost", file: "modules/a/module.ts" },
			{
				kind: "table-not-found",
				name: "lines",
				file: "modules/a/readModels.ts",
			},
			{ kind: "table-not-found", name: "nowhere", file: "psytogen.ts" },
		]);
	});

	test("no models given (the server unit did not look for the schema, as under --reader none): every name unchecked", () => {
		expect(
			check({
				manifest: naming(),
				tree: files,
				sightings: [],
				exceptionTables: ["nowhere"],
			}).deviations,
		).toEqual([]);
	});
});

describe("table-unowned", () => {
	const owning = (): Manifest => {
		const m = manifest({});
		const a = m.modules[0];
		if (a === undefined) throw new Error("no module A");
		a.tables = ["totals", "Ledger"];
		a.entities = [
			{
				kind: "entity",
				name: "Order",
				module: "A",
				history: true,
				tables: ["facts"],
			},
		];
		return m;
	};
	const schemaModel = (model: string, table: string) => ({
		model,
		table,
		columns: [],
		unique: [],
		indexes: [],
	});
	const models = [
		schemaModel("Note", "note"),
		schemaModel("Fact", "facts"),
		schemaModel("Totals", "totals"),
		schemaModel("Ledger", "ledger"),
		schemaModel("Notes", "note"),
	];
	const files = tree({ "modules/a/x.ts": [] });
	const SCHEMA = "prisma/schema.prisma";

	test("each model no declared module's tables name, by its table or its model's name, once, at the schema file, sorted by table; an entity's tables own nothing; its line", () => {
		const r = check({
			manifest: owning(),
			tree: files,
			sightings: [],
			models,
			schemaFile: SCHEMA,
		});
		expect(r.deviations).toEqual([
			{ kind: "table-unowned", table: "facts", file: SCHEMA },
			{ kind: "table-unowned", table: "note", file: SCHEMA },
		]);
		expect(r.deviations.map(describeDeviation)).toEqual(
			["facts", "note"].map(
				(t) =>
					`table-unowned ${SCHEMA}: table "${t}" belongs to no module; list it in the tables of the module that owns it`,
			),
		);
	});

	test("every model listed, by its table or its model's name and in either module: none, and one left out is one; the models with no schema file, or no models at all (the server unit did not look, as under --reader none): none", () => {
		const all = owning();
		const a = all.modules[0];
		if (a === undefined) throw new Error("no module A");
		a.tables.push("Fact");
		const b = all.modules[1];
		if (b === undefined) throw new Error("no module B");
		b.tables = ["note"];
		const listed = () =>
			check({
				manifest: all,
				tree: files,
				sightings: [],
				models,
				schemaFile: SCHEMA,
			}).deviations;
		expect(listed()).toEqual([]);
		b.tables = [];
		expect(listed()).toEqual([
			{ kind: "table-unowned", table: "note", file: SCHEMA },
		]);
		expect(
			check({ manifest: owning(), tree: files, sightings: [], models })
				.deviations,
		).toEqual([]);
		expect(
			check({ manifest: owning(), tree: files, sightings: [] }).deviations,
		).toEqual([]);
	});
});

describe("table-owned-twice", () => {
	const schemaModel = (model: string, table: string) => ({
		model,
		table,
		columns: [],
		unique: [],
		indexes: [],
	});
	const models = [
		schemaModel("Shelf", "shelf"),
		schemaModel("Shelves", "Shelf"),
		schemaModel("ShelfCopy", "shelf"),
		schemaModel("Fact", "facts"),
	];
	const files = tree({ "modules/a/x.ts": [] });
	const SCHEMA = "prisma/schema.prisma";
	const listing = (
		tables: { A?: string[]; B?: string[]; P?: string[] },
		read: readonly (typeof models)[number][] = models,
		reversed = false,
	): Deviation[] => {
		const m = manifest({});
		for (const mod of m.modules) {
			mod.tables = tables[mod.name as "A" | "B" | "P"] ?? [];
		}
		if (reversed) m.modules.reverse();
		return check({
			manifest: m,
			tree: files,
			sightings: [],
			models: read,
			schemaFile: SCHEMA,
		}).deviations;
	};
	const twice = (table: string, modules: string[]) => ({
		kind: "table-owned-twice",
		table,
		modules,
		file: SCHEMA,
	});

	test("two modules reaching one table, one by its table's name and one by its model's, are table-owned-twice at the schema file, once; three modules reaching one table, declared out of order, name all three, sorted; each its line", () => {
		const two = listing({ A: ["facts", "shelf", "Shelf"], B: ["Fact"] });
		expect(two).toEqual([twice("facts", ["A", "B"])]);
		expect(two.map(describeDeviation)).toEqual([
			`table-owned-twice ${SCHEMA}: table "facts" is owned by modules "A" and "B"; a table belongs to one module`,
		]);
		expect(
			listing({ A: ["Fact", "Shelf", "shelf"], B: ["ShelfCopy"] }),
		).toEqual([twice("shelf", ["A", "B"])]);
		const three = listing(
			{ P: ["facts", "Shelves", "shelf"], B: ["Fact"], A: ["Fact"] },
			models,
			true,
		);
		expect(three).toEqual([twice("facts", ["A", "B", "P"])]);
		expect(three.map(describeDeviation)).toEqual([
			`table-owned-twice ${SCHEMA}: table "facts" is owned by modules "A", "B" and "P"; a table belongs to one module`,
		]);
	});

	test("the name \"Shelf\", one table's and another model's, resolves to the table Shelf alone: the model Shelf's table \"shelf\" is table-unowned until a module lists it by its own name or by another of its models' names", () => {
		const two = models.filter((m) => m.model !== "ShelfCopy");
		expect(listing({ A: ["Shelf", "facts"] }, two)).toEqual([
			{ kind: "table-unowned", table: "shelf", file: SCHEMA },
		]);
		expect(listing({ A: ["Shelf", "facts"], B: ["shelf"] }, two)).toEqual([]);
		expect(listing({ A: ["Shelf", "facts"], B: ["ShelfCopy"] })).toEqual([]);
		expect(listing({ A: ["shelf", "facts"], B: ["Shelf"] }, two)).toEqual([]);
	});

	test("a module listing one table by both its names, its table's and its model's, is its one owner: no deviation", () => {
		expect(
			listing({
				A: ["facts", "Fact", "shelf", "ShelfCopy", "Shelf", "Shelves"],
			}),
		).toEqual([]);
	});

	test("the models with no schema file, or no models (the server unit did not look, as under --reader none): nothing compared; no models with a schema file: each name table-not-found, owning nothing", () => {
		const m = manifest({});
		const [a, b] = m.modules;
		if (a === undefined || b === undefined) throw new Error("no modules");
		a.tables = ["facts"];
		b.tables = ["Fact"];
		expect(
			check({ manifest: m, tree: files, sightings: [], models }).deviations,
		).toEqual([]);
		expect(
			check({ manifest: m, tree: files, sightings: [], schemaFile: SCHEMA })
				.deviations,
		).toEqual([]);
		expect(
			check({ manifest: m, tree: files, sightings: [] }).deviations,
		).toEqual([]);
		expect(
			check({
				manifest: m,
				tree: files,
				sightings: [],
				models: [],
				schemaFile: SCHEMA,
			}).deviations,
		).toEqual([
			{ kind: "table-not-found", name: "facts", file: "modules/a/module.ts" },
			{ kind: "table-not-found", name: "Fact", file: "modules/b/module.ts" },
		]);
	});
});

describe("one resolver for a table's name", () => {
	const schemaModel = (model: string, table: string) => ({
		model,
		table,
		columns: [],
		unique: [],
		indexes: [],
	});
	const models = [
		schemaModel("Shelf", "shelf"),
		schemaModel("Shelves", "Shelf"),
	];
	const files = tree({ "modules/a/x.ts": [] });
	const FILE = "modules/a/x.ts";

	test("a name that is one model's name and another model's table (\"Shelf\") reaches the table of that name in facts-mutated, exception-unused, kept-differs and the unwritten warning", () => {
		const facts = manifest({
			stores: [
				{
					kind: "store",
					name: "db",
					engine: "postgres",
					tables: [
						{
							kind: "table",
							name: "Shelf",
							store: "db",
							derived: false,
							relations: [],
							exceptions: [{ op: "delete", file: FILE, why: "a probe" }],
						},
					],
				},
			],
		});
		const update = (table: string) => ({
			table,
			op: "update" as const,
			file: FILE,
		});
		expect(
			check({
				manifest: facts,
				tree: files,
				sightings: [],
				writes: [update("shelf"), update("Shelf")],
				models,
			}).deviations,
		).toEqual([
			{ kind: "exception-unused", table: "Shelf", op: "delete", file: FILE },
			{ kind: "facts-mutated", table: "Shelf", op: "update", file: FILE },
		]);
		const keeping = manifest({});
		const a = keeping.modules[0];
		if (a === undefined) throw new Error("no module A");
		a.readModels = [
			{
				kind: "readmodel",
				name: "shelves",
				module: "A",
				from: ["Book"],
				kept: ["after"],
				tables: ["Shelf"],
			},
		];
		const kept = (table: string) => {
			const r = check({
				manifest: keeping,
				tree: files,
				sightings: [],
				writes: [{ table, op: "upsert", file: FILE, inline: true }],
				models,
			});
			return { deviations: r.deviations, unwritten: r.unwritten };
		};
		expect(kept("shelf")).toEqual({
			deviations: [],
			unwritten: [{ readModel: "shelves", module: "A", tables: ["Shelf"] }],
		});
		expect(kept("Shelf")).toEqual({
			deviations: [
				{
					kind: "kept-differs",
					readModel: "shelves",
					table: "Shelf",
					op: "upsert",
					file: FILE,
					way: "inline",
				},
			],
			unwritten: [],
		});
	});
});

describe("what the checker compares that it already reads", () => {
	const SCHEMA = "prisma/schema.prisma";
	const WHY = "the owner's reason";
	const schemaModel = (model: string, table: string) => ({
		model,
		table,
		columns: [],
		unique: [],
		indexes: [],
	});
	const models = [
		schemaModel("User", "user"),
		schemaModel("Ledger", "ledger"),
		schemaModel("Totals", "totals"),
	];
	type Exceptions = NonNullable<
		Manifest["stores"][number]["tables"][number]["exceptions"]
	>;
	const owning = (exceptions: Record<string, Exceptions> = {}): Manifest => {
		const table = (name: string, kind: "facts" | "stateful" | "derived") => ({
			kind: "table" as const,
			name,
			store: "db",
			derived: kind === "derived",
			...(kind === "stateful" ? { stateful: true as const } : {}),
			relations: [],
			...(exceptions[name] === undefined
				? {}
				: { exceptions: exceptions[name] }),
		});
		const m = manifest({
			stores: [
				{
					kind: "store",
					name: "db",
					engine: "postgres",
					tables: [
						table("user", "stateful"),
						table("ledger", "facts"),
						table("totals", "derived"),
					],
				},
			],
		});
		const [a, b] = m.modules;
		if (a === undefined || b === undefined) throw new Error("no modules");
		a.tables = ["totals"];
		a.readModels = [
			{
				kind: "readmodel",
				name: "totals",
				module: "A",
				from: ["Ledger"],
				kept: ["after"],
				tables: ["totals"],
				rebuild: "modules/b/rebuild.ts",
			},
		];
		b.tables = ["user", "ledger"];
		b.entities = [
			{
				kind: "entity",
				name: "Ledger",
				module: "B",
				history: true,
				tables: ["ledger"],
			},
		];
		return m;
	};
	const files = tree({
		"modules/a/x.ts": [],
		"modules/b/y.ts": [],
		"modules/b/rebuild.ts": [],
		"modules/a/readModels/totals.ts": [],
		"old/x.ts": [],
	});
	type Write = NonNullable<Parameters<typeof check>[0]["writes"]>[number];
	const run = (
		writes: Write[],
		m: Manifest = owning(),
		schema: string | null = SCHEMA,
	) =>
		check({
			manifest: m,
			tree: files,
			sightings: [],
			writes,
			repositories: writes
				.filter((w) => w.staged === true)
				.map((w) => ({
					name: "staging",
					file: w.file,
					writes: [{ ...w, staged: true as const }],
					reads: [],
				})),
			models,
			...(schema === null ? {} : { schemaFile: schema }),
		});

	test("write-outside-owner: a write in module A's file on module B's table, at the write's file, its line; the owner's own write none", () => {
		const r = run([
			{ table: "user", op: "update", file: "modules/a/x.ts" },
			{ table: "User", op: "create", file: "modules/a/x.ts" },
			{ table: "user", op: "update", file: "modules/b/y.ts", staged: true },
		]);
		expect(r.deviations).toEqual([
			{
				kind: "write-outside-owner",
				table: "User",
				op: "create",
				module: "A",
				owner: "B",
				file: "modules/a/x.ts",
			},
			{
				kind: "write-outside-owner",
				table: "user",
				op: "update",
				module: "A",
				owner: "B",
				file: "modules/a/x.ts",
			},
		]);
		expect(describeDeviation(r.deviations[1] as Deviation)).toBe(
			'write-outside-owner modules/a/x.ts: module "A" calls update on user, which module "B" owns',
		);
	});

	test("an exception naming the table, op and file excuses it, on a stateful table and for a create, and is counted excused with its why; one that excused nothing is exception-unused, the owner's own write among them", () => {
		const r = run(
			[
				{ table: "user", op: "update", file: "modules/a/x.ts" },
				{ table: "user", op: "create", file: "modules/a/x.ts" },
				{ table: "user", op: "update", file: "modules/b/y.ts", staged: true },
			],
			owning({
				user: [
					{ op: "update", file: "modules/a/x.ts", why: WHY },
					{ op: "create", file: "modules/a/x.ts", why: WHY },
					{ op: "update", file: "modules/b/y.ts", why: WHY },
				],
			}),
		);
		expect(r.deviations).toEqual([
			{
				kind: "exception-unused",
				table: "user",
				op: "update",
				file: "modules/b/y.ts",
			},
		]);
		expect(r.excused).toEqual([
			{ table: "user", op: "create", file: "modules/a/x.ts", why: WHY },
			{ table: "user", op: "update", file: "modules/a/x.ts", why: WHY },
		]);
	});

	test("on a facts table another module owns, an update is facts-mutated and write-outside-owner, and one exception excuses both, once; a create is write-outside-owner alone", () => {
		const writes: Write[] = [
			{ table: "ledger", op: "update", file: "modules/a/x.ts" },
			{ table: "ledger", op: "create", file: "modules/a/x.ts" },
		];
		expect(
			run(writes).deviations.map((d) => [d.kind, "op" in d && d.op]),
		).toEqual([
			["facts-mutated", "update"],
			["write-outside-owner", "create"],
			["write-outside-owner", "update"],
		]);
		const excused = run(
			writes,
			owning({ ledger: [{ op: "update", file: "modules/a/x.ts", why: WHY }] }),
		);
		expect(excused.deviations.map((d) => [d.kind, "op" in d && d.op])).toEqual([
			["write-outside-owner", "create"],
		]);
		expect(excused.excused).toEqual([
			{ table: "ledger", op: "update", file: "modules/a/x.ts", why: WHY },
		]);
	});

	test("a write in the file its table's read model declares as its rebuild needs no exception", () => {
		const r = run([
			{ table: "totals", op: "delete", file: "modules/b/rebuild.ts" },
			{ table: "totals", op: "delete", file: "modules/b/y.ts" },
		]);
		expect(r.deviations).toEqual([
			{
				kind: "write-outside-owner",
				table: "totals",
				op: "delete",
				module: "B",
				owner: "A",
				file: "modules/b/y.ts",
			},
		]);
	});

	test("write-misplaced: a write outside its one place names it: a read model's projection or its rebuild's delete, facts' stage, else a repository function's staged statement; an exception excuses it", () => {
		const writes: Write[] = [
			{ table: "totals", op: "upsert", file: "modules/a/readModels/totals.ts" },
			{ table: "totals", op: "update", file: "modules/a/x.ts" },
			{ table: "ledger", op: "create", file: "modules/b/y.ts" },
			{ table: "user", op: "update", file: "modules/b/y.ts" },
			{ table: "user", op: "create", file: "modules/b/y.ts", staged: true },
		];
		expect(
			run(writes)
				.deviations.map((d) => describeDeviation(d))
				.sort(),
		).toEqual([
			"write-misplaced modules/a/x.ts: update on totals is made outside its read model's projection; write it in modules/a/readModels/totals.ts",
			"write-misplaced modules/b/y.ts: create on ledger is made outside the engine; append it in a repository function with stage(…)",
			"write-misplaced modules/b/y.ts: update on user is made outside a repository function; stage it in one: stageStatement((sql) => sql`…`)",
		]);
		const excused = run(
			writes,
			owning({ user: [{ op: "update", file: "modules/b/y.ts", why: WHY }] }),
		);
		expect(excused.deviations).toHaveLength(2);
		expect(excused.excused).toEqual([
			{ table: "user", op: "update", file: "modules/b/y.ts", why: WHY },
		]);
	});

	test("write-at-once: a write a repository function's walk makes unstaged names the function; staged, it is in place", () => {
		const at = (staged: boolean) => {
			const write = {
				table: "user",
				op: "update" as const,
				file: "modules/b/y.ts",
				...(staged ? { staged: true as const } : {}),
			};
			return check({
				manifest: owning(),
				tree: files,
				sightings: [],
				writes: [write],
				repositories: [
					{
						name: "setRole",
						file: "modules/b/y.ts",
						writes: [write],
						reads: [],
					},
				],
				models,
				schemaFile: SCHEMA,
			}).deviations;
		};
		expect(at(false).map((d) => describeDeviation(d))).toEqual([
			"write-at-once modules/b/y.ts: the repository function setRole makes update on user at once; stage it: stageStatement((sql) => sql`…`), its parameter unannotated",
		]);
		expect(at(true)).toEqual([]);
	});

	test("read-misplaced: a read in a projection is in place, facts there included; handed and held by another module's function is in place; handed and held by none, unhanded, and facts are deviations; unmanaged code is not compared", () => {
		const projection = "modules/a/readModels/totals.ts";
		const held = {
			name: "readUser",
			file: "modules/a/x.ts",
			writes: [],
			reads: [
				{ table: "user", file: "modules/a/x.ts" },
				{ table: "ledger", file: "modules/b/y.ts" },
			],
		};
		const read = (table: string, file: string, handed?: true) => ({
			table,
			file,
			...(handed === undefined ? {} : { handed }),
		});
		expect(
			check({
				manifest: owning(),
				tree: files,
				sightings: [],
				tableReads: [
					read("totals", projection),
					read("ledger", projection),
					read("user", "modules/a/x.ts", true),
					read("user", "modules/b/y.ts", true),
					read("user", "modules/a/x.ts"),
					read("ledger", "modules/b/y.ts", true),
					read("user", "old/x.ts"),
				],
				repositories: [held],
				models,
				schemaFile: SCHEMA,
			})
				.deviations.map((d) => describeDeviation(d))
				.sort(),
		).toEqual(
			[
				"read-misplaced modules/a/x.ts: a read of user is made outside a repository function's query; read it in one: query((sql) => sql`SELECT …`)",
				"read-misplaced modules/b/y.ts: a read of ledger is made outside the engine; read it in a repository function with load(…) or in a read model's projection",
				"read-misplaced modules/b/y.ts: a read of user is made outside a repository function's query; read it in one: query((sql) => sql`SELECT …`)",
			].sort(),
		);
	});

	test("a write from unmanaged code, or a file nothing covers, is no deviation but counted, by file, table and op; a cascade is the schema's, neither", () => {
		const r = run([
			{ table: "user", op: "update", file: "old/x.ts" },
			{ table: "user", op: "update", file: "old/x.ts", inline: true },
			{ table: "totals", op: "create", file: "server.ts" },
			{ table: "user", op: "cascade", file: SCHEMA },
		]);
		expect(r.deviations).toEqual([]);
		expect(r.unmanagedWrites).toEqual([
			{ file: "old/x.ts", table: "user", op: "update" },
			{ file: "server.ts", table: "totals", op: "create" },
		]);
		expect(run([]).unmanagedWrites).toBeUndefined();
	});

	test("a table no module owns, or two own, is not compared here; without the schema file nothing is", () => {
		const twice = owning();
		const a = twice.modules[0];
		if (a === undefined) throw new Error("no module A");
		a.tables = ["totals", "user"];
		const unowned = owning();
		const b = unowned.modules[1];
		if (b === undefined) throw new Error("no module B");
		b.tables = ["ledger"];
		const write: Write[] = [
			{ table: "user", op: "update", file: "modules/a/x.ts", staged: true },
		];
		const kinds = (m: Manifest, schema: string | null = SCHEMA) =>
			run(write, m, schema).deviations.map((d) => d.kind);
		expect(kinds(twice)).toEqual(["table-owned-twice"]);
		expect(kinds(unowned)).toEqual(["table-unowned"]);
		expect(kinds(owning(), null)).toEqual([]);
	});

	const declaring = (): Manifest => {
		const m = manifest({ clients: [client("web", "web", "modules")] });
		const a = m.modules[0];
		if (a === undefined) throw new Error("no module A");
		a.surfaces = [
			{
				kind: "surface",
				name: "GET /ping",
				module: "A",
				writes: [],
			},
		];
		return m;
	};
	const ping = (file: string) => ({
		kind: "surface" as const,
		name: "GET /ping",
		binding: "http" as const,
		file,
	});

	test("surface-outside-module: a declared surface sighted in another module's file, at that file, its line; in its own module's file, in unmanaged code and in a client's file, none; sighted in its own and another's, one", () => {
		const outside = (...at: string[]) =>
			check({
				manifest: declaring(),
				tree: files,
				sightings: at.map(ping),
			}).deviations;
		const moved = {
			kind: "surface-outside-module",
			name: "GET /ping",
			binding: "http",
			module: "A",
			sightedIn: "B",
			file: "modules/b/y.ts",
		};
		expect(outside("modules/b/y.ts")).toEqual([moved]);
		expect(describeDeviation(moved as Deviation)).toBe(
			'surface-outside-module modules/b/y.ts: GET /ping (http) is declared by module "A" and sighted in module "B"',
		);
		expect(outside("modules/a/x.ts")).toEqual([]);
		expect(outside("old/x.ts")).toEqual([]);
		expect(outside("web/routes.ts")).toEqual([]);
		expect(outside("modules/a/x.ts", "modules/b/y.ts")).toEqual([
			{
				kind: "route-registered-twice",
				name: "GET /ping",
				others: ["modules/b/y.ts"],
				file: "modules/a/x.ts",
			},
			{
				kind: "route-registered-twice",
				name: "GET /ping",
				others: ["modules/a/x.ts"],
				file: "modules/b/y.ts",
			},
			moved,
		]);
	});

	const page = (name: string, at: string, access?: "anyone") => ({
		kind: "page" as const,
		name,
		client: at,
		path: name,
		reads: [],
		tools: [],
		...(access === undefined ? {} : { access }),
	});

	test("undeclared-page: a page read under a client whose src was read that it does not declare, by its name, once, at the file declaring the client's first page, its line; a page under no declared client, or under a client not read, none; no reader, none", () => {
		const m = manifest({
			clients: [
				{ ...client("web", "web", "modules"), pages: [page("/", "web")] },
				client("admin", "admin", "modules"),
			],
		});
		const pages = [
			page("/", "web/src"),
			page("/secret", "web/src"),
			page("/users", "admin/src"),
			page("/stray", "stray/src"),
		];
		const compared = (scope?: { clients: string[] }) =>
			check({
				manifest: m,
				tree: files,
				sightings: [],
				pages,
				...(scope === undefined ? {} : { scope }),
			}).deviations;
		expect(compared({ clients: ["web"] })).toEqual([
			{
				kind: "undeclared-page",
				page: "/secret",
				file: "src/providers/pages/pages.ts",
			},
		]);
		expect(
			describeDeviation(compared({ clients: ["web"] })[0] as Deviation),
		).toBe(
			"undeclared-page src/providers/pages/pages.ts: /secret is sighted as a page but not declared",
		);
		expect(compared({ clients: ["web", "admin"] })).toEqual([
			{
				kind: "undeclared-page",
				page: "/secret",
				file: "src/providers/pages/pages.ts",
			},
			{
				kind: "undeclared-page",
				page: "/users",
				file: "src/providers/pages/pages.ts",
			},
		]);
		expect(compared()).toEqual([]);
	});

	test("a declared page and a read page match by name, whatever path each carries", () => {
		const m = manifest({
			clients: [
				{
					...client("web", "web", "modules"),
					pages: [page("talk", "web")],
				},
			],
		});
		const compared = (read: ReturnType<typeof page>) =>
			check({
				manifest: m,
				tree: files,
				sightings: [],
				pages: [read],
				scope: { clients: ["web"] },
			}).deviations;
		expect(
			compared({ ...page("talk", "web/src"), path: "/talks/:id" }),
		).toEqual([]);
		expect(
			compared({ ...page("talks", "web/src"), path: "/talk/:id" }),
		).toEqual([
			{
				kind: "page-not-found",
				page: "talk",
				file: "src/providers/pages/pages.ts",
			},
			{
				kind: "undeclared-page",
				page: "talks",
				file: "src/providers/pages/pages.ts",
			},
		]);
	});

	test("a page declared beside a module: its page-tool-unknown, page-stream-undeclared and page-not-found at the file declaring it, an undeclared-page of its client at the file declaring the client's first page; with no file given, each at the generated project's pages file under the service's source root", () => {
		const declared = {
			...page("/chat/:id", "web"),
			tools: ["refund"],
			streams: ["Order.nothere"],
		};
		const m = manifest({
			clients: [{ ...client("web", "web", "modules"), pages: [declared] }],
		});
		const at = "backend/src/providers/pages/pages.ts";
		const found = (
			pageFiles?: readonly { client: string; name: string; file: string }[],
		) =>
			check({
				manifest: m,
				tree: files,
				sightings: [],
				tools: [],
				pages: [page("/secret", "web/src")],
				scope: { clients: ["web"] },
				...(pageFiles === undefined ? {} : { pageFiles }),
			}).deviations;
		const each = (file: string) => [
			{ kind: "page-tool-unknown", page: "/chat/:id", tool: "refund", file },
			{
				kind: "page-stream-undeclared",
				page: "/chat/:id",
				flow: "Order.nothere",
				file,
			},
			{ kind: "page-not-found", page: "/chat/:id", file },
			{ kind: "undeclared-page", page: "/secret", file },
		];
		const sorted = (list: readonly Deviation[]) =>
			[...list].sort((a, b) => a.kind.localeCompare(b.kind));
		expect(
			sorted(found([{ client: "web", name: "/chat/:id", file: at }])),
		).toEqual(sorted(each(at) as Deviation[]));
		expect(sorted(found())).toEqual(
			sorted(each("src/providers/pages/pages.ts") as Deviation[]),
		);
		expect(
			sorted(found([{ client: "admin", name: "/chat/:id", file: at }])),
		).toEqual(sorted(each("src/providers/pages/pages.ts") as Deviation[]));
	});

	test("access unread: each sighting and page read with no access, by file, name and binding, a builder kept beside; listed only when a reader ran, absent when none", () => {
		const read = (scope?: { clients: string[] }) =>
			check({
				manifest: declaring(),
				tree: files,
				sightings: [
					{ ...ping("modules/a/x.ts"), access: "signed-in" },
					{ ...ping("old/x.ts"), builder: "requireOwner" },
					{ kind: "surface", name: "me", binding: "trpc", file: "old/x.ts" },
				],
				pages: [page("/", "web/src", "anyone"), page("/x", "web/src")],
				...(scope === undefined ? {} : { scope }),
			}).accessUnread;
		expect(read({ clients: [] })).toEqual([
			{
				file: "old/x.ts",
				name: "GET /ping",
				binding: "http",
				builder: "requireOwner",
			},
			{ file: "old/x.ts", name: "me", binding: "trpc" },
			{ file: "web/src", name: "/x", binding: "page" },
		]);
		expect(read()).toBeUndefined();
	});
});

describe("imports however written, and a route registered twice", () => {
	const roots: string[] = [];
	afterAll(() => {
		for (const root of roots) rmSync(root, { recursive: true, force: true });
	});

	function treeOf(files: Record<string, string>, include?: string[]): Tree {
		const root = mkdtempSync(join(tmpdir(), "psytogen-gaps-"));
		roots.push(root);
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(dirname(join(root, path)), { recursive: true });
			writeFileSync(join(root, path), text);
		}
		return readTree(root, include === undefined ? {} : { include });
	}

	const layered = manifest({
		layers: [
			{ kind: "layer", name: "modules", mayImport: ["providers"] },
			{ kind: "layer", name: "providers", mayImport: [] },
			{ kind: "layer", name: "client", mayImport: [] },
		],
		clients: [client("web", "web", "client")],
	});

	const forbidden = (file: string, specifier: string) => ({
		kind: "forbidden-import",
		file,
		specifier,
		fromLayer: "client",
		toLayer: "modules",
	});

	test("a client file reaching a module's file by import(…) or a type's import(…) is forbidden-import, as a static import is", () => {
		const target = "../modules/a/decide.ts";
		const r = check({
			manifest: layered,
			tree: treeOf({
				"modules/a/decide.ts": "export const decide = 1;",
				"web/static.ts": `import { decide } from "${target}";\nexport const s = decide;`,
				"web/dynamic.ts": `export const load = () => import("${target}");`,
				"web/typeof.ts": `export type D = typeof import("${target}");`,
			}),
			sightings: [],
		});
		expect(r.deviations).toEqual(
			["dynamic", "static", "typeof"].map((name) =>
				forbidden(`web/${name}.ts`, target),
			),
		);
		expect(r.unresolved).toEqual([]);
	});

	test("an import written for a file of another script form resolves to its TypeScript form, as TypeScript reads it: .mjs to .mts, .cjs to .cts, .jsx to .tsx and then .ts", () => {
		const r = check({
			manifest: layered,
			tree: treeOf(
				{
					"modules/a/m.mts": "export const m = 1;",
					"modules/a/c.cts": "export const c = 1;",
					"modules/a/x.tsx": "export const x = 1;",
					"modules/a/t.ts": "export const t = 1;",
					"web/m.ts":
						'import { m } from "../modules/a/m.mjs";\nexport const s = m;',
					"web/c.ts":
						'import { c } from "../modules/a/c.cjs";\nexport const s = c;',
					"web/x.ts":
						'import { x } from "../modules/a/x.jsx";\nexport const s = x;',
					"web/t.ts":
						'import { t } from "../modules/a/t.jsx";\nexport const s = t;',
				},
				["**/*.{ts,tsx,mts,cts}"],
			),
			sightings: [],
		});
		expect(r.deviations).toEqual([
			forbidden("web/c.ts", "../modules/a/c.cjs"),
			forbidden("web/m.ts", "../modules/a/m.mjs"),
			forbidden("web/t.ts", "../modules/a/t.jsx"),
			forbidden("web/x.ts", "../modules/a/x.jsx"),
		]);
		expect(r.unresolved).toEqual([]);
	});

	const route = (name: string, file: string): Sighting => ({
		kind: "surface",
		name,
		binding: "http",
		file,
	});

	test("the routes read beside the HTTP sightings, a page's path or a base's <base>/*, are one route when their paths are, a parameter's name aside: at each file, naming the others; an HTTP route at a page's path, none", () => {
		expect(
			check({
				manifest: manifest({}),
				tree: tree({}),
				sightings: [route("GET /about", "old/a.ts")],
				routes: [
					{ file: "web/src/routes.ts", name: "/about" },
					{ file: "web/src/routes.ts", name: "/about" },
					{ file: "web/src/routes.ts", name: "/admin/p/:id" },
					{ file: "admin/src/app.tsx", name: "/admin/p/:x" },
					{ file: "admin/src/app.tsx", name: "/admin" },
					{ file: "clients/admin/web.ts", name: "/admin/*" },
					{ file: "clients/ops/web.ts", name: "/admin/*" },
				],
			})
				.deviations.filter((d) => d.kind === "route-registered-twice")
				.map(describeDeviation),
		).toEqual([
			"route-registered-twice admin/src/app.tsx: /admin/p/:x is registered here and in web/src/routes.ts",
			"route-registered-twice clients/admin/web.ts: /admin/* is registered here and in clients/ops/web.ts",
			"route-registered-twice clients/ops/web.ts: /admin/* is registered here and in clients/admin/web.ts",
			"route-registered-twice web/src/routes.ts: /about is registered here twice",
			"route-registered-twice web/src/routes.ts: /admin/p/:id is registered here and in admin/src/app.tsx",
		]);
	});

	test("one route in app.ts and in a module's routes.ts is route-registered-twice at each file, naming the other; declared or not, wherever it is; a route registered once, or a name under another binding, none", () => {
		const r = check({
			manifest: manifest({}),
			tree: tree({ "modules/a/routes.ts": [], "old/app.ts": [] }),
			sightings: [
				route("GET /ping", "old/app.ts"),
				route("GET /ping", "modules/a/routes.ts"),
				route("GET /once", "old/app.ts"),
				{
					kind: "surface",
					name: "GET /once",
					binding: "trpc",
					file: "modules/a/routes.ts",
				},
			],
		});
		const twice = r.deviations.filter(
			(d) => d.kind === "route-registered-twice",
		);
		expect(twice).toEqual([
			{
				kind: "route-registered-twice",
				name: "GET /ping",
				others: ["old/app.ts"],
				file: "modules/a/routes.ts",
			},
			{
				kind: "route-registered-twice",
				name: "GET /ping",
				others: ["modules/a/routes.ts"],
				file: "old/app.ts",
			},
		]);
		expect(twice.map(describeDeviation)).toEqual([
			"route-registered-twice modules/a/routes.ts: GET /ping is registered here and in old/app.ts",
			"route-registered-twice old/app.ts: GET /ping is registered here and in modules/a/routes.ts",
		]);
	});

	test("two routes that differ by a parameter's name alone are one, as Fastify refuses the second: each file's deviation names the route as it writes it; a parameter's pattern, a literal colon or another method keeps two routes apart", () => {
		const twice = check({
			manifest: manifest({}),
			tree: tree({ "old/app.ts": [], "old/v2.ts": [] }),
			sightings: [
				route("GET /p/:id", "old/app.ts"),
				route("GET /p/:x", "old/v2.ts"),
				route("GET /f/:a-:b.json", "old/app.ts"),
				route("GET /f/:c-:d.json", "old/app.ts"),
				route("GET /q/:id", "old/app.ts"),
				route("GET /q/:id(^\\d+)", "old/v2.ts"),
				route("GET /a::b", "old/app.ts"),
				route("GET /a::c", "old/v2.ts"),
				route("POST /p/:y", "old/v2.ts"),
			],
		}).deviations;
		expect(twice.map(describeDeviation)).toEqual([
			"route-registered-twice old/app.ts: GET /f/:a-:b.json is registered here twice",
			"route-registered-twice old/app.ts: GET /p/:id is registered here and in old/v2.ts",
			"route-registered-twice old/v2.ts: GET /p/:x is registered here and in old/app.ts",
		]);
	});

	test("the same route twice in one file is one deviation there, registered here twice; three call sites in two files, one a file, the others named once", () => {
		const one = check({
			manifest: manifest({}),
			tree: tree({ "old/app.ts": [] }),
			sightings: [
				route("GET /twice", "old/app.ts"),
				route("GET /twice", "old/app.ts"),
			],
		}).deviations;
		expect(one).toEqual([
			{
				kind: "route-registered-twice",
				name: "GET /twice",
				others: [],
				file: "old/app.ts",
			},
		]);
		expect(one.map(describeDeviation)).toEqual([
			"route-registered-twice old/app.ts: GET /twice is registered here twice",
		]);
		const three = check({
			manifest: manifest({}),
			tree: tree({ "old/app.ts": [], "old/v2.ts": [] }),
			sightings: [
				route("POST /x", "old/v2.ts"),
				route("POST /x", "old/app.ts"),
				route("POST /x", "old/app.ts"),
			],
		}).deviations;
		expect(three.map(describeDeviation)).toEqual([
			"route-registered-twice old/app.ts: POST /x is registered here and in old/v2.ts",
			"route-registered-twice old/v2.ts: POST /x is registered here and in old/app.ts",
		]);
	});
});

describe("rung-unreachable: a path of an agent type's ESCALATION it throws at start on, and a rung of one that a request for its tool cannot notify", () => {
	const service = (name: string, admits: string) => ({
		name,
		file: `modules/a/services/${name}.ts`,
		services: [],
		gateways: [],
		writes: [],
		reads: [],
		admits,
	});
	const TOOLS = ["inspect", "audit", "get", "custom"];
	const agentType = (
		name: string,
		actsFor: "sender" | "itself",
		escalation: Record<string, string[]>,
		rules = TOOLS,
	) => ({
		name,
		file: `modules/a/flows/${name}.ts`,
		actsFor,
		offers: [
			"delegate",
			"navigate",
			...TOOLS.map((tool) => ({
				name: tool,
				file: `modules/a/services/${tool}.ts`,
				approval: true,
			})),
			{ name: "access", approval: true },
		],
		rules,
		escalation,
	});
	const SERVICES = [
		service("inspect", "signed-in"),
		service("audit", "role:reviewer"),
		service("get", "owner or role:admin"),
		service("custom", "custom rule"),
	];
	const at = (flow: string) =>
		`rung-unreachable modules/a/flows/${flow}.ts: the escalation path of `;

	test("by who may answer as the map draws it: a role it does not name, and a person where it names no role, under a signed-in rule, another role's, an owner's or admin's, an offer RULES does not name and for an agent acting for itself; a rung outside the form under any rule, a custom rule's among them; none for a rung it may notify", () => {
		const r = check({
			manifest: manifest({}),
			tree: tree({}),
			sightings: [],
			services: SERVICES,
			flows: [
				agentType("triage", "sender", {
					inspect: ["role:reviewer", "user:bob"],
					audit: ["role:reviewer", "user:bob", "role:admin"],
					get: ["user:bob", "role:admin", "role:reviewer"],
					custom: ["role:x", "user:y", "all", "role:", "user:"],
					delegate: ["role:admin"],
				}),
				agentType("self", "itself", {
					inspect: ["user:bob"],
					audit: ["role:reviewer", "user:bob"],
				}),
			],
		});
		expect(
			r.deviations
				.filter((d) => d.kind === "rung-unreachable")
				.map(describeDeviation),
		).toEqual([
			`${at("self")}A.inspect names user:bob, and a request for it is answered by no one, so the rung notifies no one: state the rule its service asks, named in RULES, as one admitting a role user:bob holds, or remove the rung`,
			`${at("triage")}A.audit names role:admin, and a request for it is answered by role:reviewer, so every access for it is refused: state the rule its service asks, named in RULES, as one admitting role:admin, or remove the rung`,
			`${at("triage")}A.custom names "all", neither user:<id> nor role:<name>, so every access for it is refused: write the rung as user:<id> or role:<name>`,
			`${at("triage")}A.custom names "role:", neither user:<id> nor role:<name>, so every access for it is refused: write the rung as user:<id> or role:<name>`,
			`${at("triage")}A.custom names "user:", neither user:<id> nor role:<name>, so every access for it is refused: write the rung as user:<id> or role:<name>`,
			`${at("triage")}A.get names role:reviewer, and a request for it is answered by the person it acts for or role:admin, so every access for it is refused: state the rule its service asks, named in RULES, as one admitting role:reviewer, or remove the rung`,
			`${at("triage")}A.inspect names role:reviewer, and a request for it is answered by the person it acts for, so every access for it is refused: state the rule its service asks, named in RULES, as one admitting role:reviewer, or remove the rung`,
			`${at("triage")}A.inspect names user:bob, and a request for it is answered by the person it acts for, so the rung notifies user:bob only when the agent acts for them: state the rule its service asks, named in RULES, as one admitting a role user:bob holds, or remove the rung`,
			`${at("triage")}delegate names role:admin, and a request for it is answered by the person it acts for, so every access for it is refused: name it in RULES by a rule admitting role:admin, or remove the rung`,
		]);
	});

	test("a path of a tool it does not offer, access among them, and a path of no rung are one line each; a service RULES does not name, its rule admitting a role, is one rule-unmatched, a rung naming RULES would reach none and one it would not still its own", () => {
		const r = check({
			manifest: manifest({}),
			tree: tree({}),
			sightings: [],
			services: SERVICES,
			flows: [
				agentType(
					"partial",
					"sender",
					{
						access: ["role:admin"],
						audit: ["role:reviewer", "user:bob", "role:admin"],
						gone: ["user:bob"],
						navigate: [],
					},
					["inspect", "get", "custom"],
				),
			],
		});
		const file = "modules/a/flows/partial.ts";
		expect(
			r.deviations
				.filter(
					(d) => d.kind === "rule-unmatched" || d.kind === "rung-unreachable",
				)
				.map(describeDeviation),
		).toEqual([
			`rule-unmatched ${file}: partial offers A.audit, whose rule admits role:reviewer, and its RULES names no rule for it, so a request for it is put to no role its rule admits: name it in RULES by the rule its service asks`,
			`rung-unreachable ${file}: the escalation path of A.audit names role:admin, and a request for it is answered by the person it acts for, so every access for it is refused: state the rule its service asks, named in RULES, as one admitting role:admin, or remove the rung`,
			`rung-unreachable ${file}: the ESCALATION of partial names access, none of its tools, so the agent type throws at start: state the path by one of its tools' names, or remove it`,
			`rung-unreachable ${file}: the ESCALATION of partial names gone, none of its tools, so the agent type throws at start: state the path by one of its tools' names, or remove it`,
			`rung-unreachable ${file}: the escalation path of navigate has no rung, so the agent type throws at start: name its rungs in order, or remove the path`,
		]);
	});
});
