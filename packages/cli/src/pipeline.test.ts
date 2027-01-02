import {
	cpSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readEvalCases, readEvalResults } from "@psytogen/flow";
import {
	check,
	clientImportsAcross,
	describeDeviation,
	extract,
	fileImportsAcross,
	type Manifest,
	moduleImports,
	ownSightings,
	readFieldMessage,
	readScope,
	readService,
	readTree,
	serialiseCheckOutput,
	serialiseManifest,
	sightEvals,
	supply,
} from "@psytogen/mapper";
import { mapModel } from "@psytogen/observatory/model";
import { afterEach, describe, expect, test, vi } from "vitest";
import { mapperDirectory } from "./diff.js";
import {
	discoverPackages,
	findService,
	resolveRoot,
	runPipeline,
} from "./pipeline.js";

vi.setConfig({ testTimeout: 30_000 });

const REF_SHAPED = fileURLToPath(
	new URL("../../mapper/fixtures/reader/ref-shaped/", import.meta.url),
);
const WRITES = fileURLToPath(
	new URL("../../mapper/fixtures/writes/", import.meta.url),
);
const PACKAGES = fileURLToPath(
	new URL("../../mapper/fixtures/packages/", import.meta.url),
);
const FLOWS = fileURLToPath(
	new URL("../../mapper/fixtures/flows/", import.meta.url),
);
const MODULE_GONE = fileURLToPath(
	new URL("../../mapper/fixtures/module-gone/", import.meta.url),
);
const CLI_FIXTURES = fileURLToPath(new URL("../fixtures/", import.meta.url));
const SQL_WRITES = fileURLToPath(
	new URL("../../mapper/fixtures/sql-writes/", import.meta.url),
);

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const REF_SHAPED_DEVIATIONS = [
	{
		kind: "relation-noted",
		table: "Product",
		to: "Customer",
		file: "backend/prisma/schema.prisma",
	},
	...["home", "item"].map((page) => ({
		kind: "undeclared-page",
		page,
		file: "backend/src/providers/pages/pages.ts",
	})),
];

function temporary(files: Record<string, string> = {}): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-pipeline-"));
	made.push(dir);
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		writeFileSync(join(dir, path), text);
	}
	return dir;
}

const OPTIONS = {
	service: "backend",
	include: ["backend/src/**/*.ts"],
	reader: "fastify-trpc",
} as const;

async function witness() {
	const extracted = await extract(REF_SHAPED, { service: "backend" });
	const read = readService(REF_SHAPED, {
		clients: extracted.manifest.clients.map(({ name, path, form }) => ({
			name,
			path,
			form,
		})),
	});
	const tree = readTree(REF_SHAPED, { include: ["backend/src/**/*.ts"] });
	const manifest = supply(
		extracted.manifest,
		{
			sightings: read.sightings,
			pages: read.pages,
			flows: read.flows ?? [],
			handlers: read.handlers,
			services: read.services,
			stack: read.stack,
			tables: read.tables,
			models: read.schema?.models ?? [],
			exceptions: extracted.settings.exceptions ?? [],
			schemaFile: read.schema?.file,
		},
		{
			imports: moduleImports(extracted.manifest, tree),
			evals: sightEvals(
				REF_SHAPED,
				extracted.manifest,
				readEvalResults,
				readEvalCases,
			),
			files: fileImportsAcross(extracted.manifest, tree),
			clientFiles: clientImportsAcross(extracted.manifest, tree),
			paths: tree.files.map((f) => f.path),
		},
	);
	return {
		manifest,
		sightings: [
			...ownSightings(extracted.declared, manifest),
			...read.sightings,
		],
		report: check({
			manifest: { ...extracted.manifest, stores: manifest.stores },
			models: read.schema?.models ?? [],
			schemaFile: "backend/prisma/schema.prisma",
			exceptionTables: (extracted.settings.exceptions ?? []).map(
				(e) => e.table,
			),
			tree,
			sightings: read.sightings,
			services: read.services,
			handlers: read.handlers,
			sessions: read.sessions,
			lines: read.unresolved,
			pages: read.pages,
			scope: readScope(REF_SHAPED, {
				clients: [{ name: "client", path: "client", form: "spa" }],
			}),
		}),
	};
}

describe("the pipeline on the reader's fixture", () => {
	test("gives the same report, manifest and sightings as extract, the reader, supply and check called one by one", async () => {
		const expected = await witness();
		const { manifest, output } = await runPipeline(REF_SHAPED, OPTIONS);
		expect(output.report).toStrictEqual(expected.report);
		expect(output.report.deviations).toStrictEqual(REF_SHAPED_DEVIATIONS);
		expect(output.report.undeclaredInUnmanaged).toHaveLength(10);
		expect(manifest).toStrictEqual(expected.manifest);
		expect(output.sightings).toStrictEqual(expected.sightings);
	});

	test("the reader reads each access from its definition: every procedure and tool carries its access, the route hook its own, a page under none anyone", async () => {
		const { output } = await runPipeline(REF_SHAPED, OPTIONS);
		const read = output.sightings.filter(
			(s) => s.file !== "backend/src/modules/Orders/surfaces.ts",
		);
		expect(
			read
				.filter((s) => s.binding === "trpc" || s.binding === "mcp")
				.every((s) => s.access !== undefined && s.builder === undefined),
		).toBe(true);
		expect(
			output.sightings.find(
				(s) => s.name === "DELETE /api/session" && s.binding === "http",
			)?.access,
		).toBe("signed-in");
		expect(output.reading?.pages.map((p) => [p.name, p.access])).toEqual([
			["home", "anyone"],
			["item", undefined],
		]);
		expect(output.report.deviations).toEqual(REF_SHAPED_DEVIATIONS);
		expect(output.report.accessUnread).toEqual([
			{ file: "client/src", name: "item", binding: "page" },
		]);
	});

	test("records its options as given, the reading, and the coverage", async () => {
		const { output } = await runPipeline(REF_SHAPED, OPTIONS);
		expect(output.options).toEqual({
			service: "backend",
			include: ["backend/src/**/*.ts"],
			external: [],
			reader: "fastify-trpc",
		});
		expect(output.reading).not.toBeNull();
		expect(output.reading?.tables.map((t) => t.name)).toContain("Order");
		expect(output.coverage).toEqual({
			managed: 10,
			total: 29,
			optedOut: 0,
			modules: [{ name: "Orders", managed: 10, optedOut: 0 }],
			clients: [{ name: "web", managed: 0, optedOut: 0 }],
			unmanaged: [
				{
					module: "Auth",
					files: [
						"backend/src/modules/Auth/handler.ts",
						"backend/src/modules/Auth/hooks.ts",
						"backend/src/modules/Auth/routes.ts",
						"backend/src/modules/Auth/services/signOut.ts",
					],
				},
				{
					module: "Catalog",
					files: [
						"backend/src/modules/Catalog/router.ts",
						"backend/src/modules/Catalog/services/search.ts",
					],
				},
				{
					module: "Reviews",
					files: [
						"backend/src/modules/Reviews/router.ts",
						"backend/src/modules/Reviews/services/add.ts",
						"backend/src/modules/Reviews/services/watch.ts",
					],
				},
				{
					module: "System",
					files: [
						"backend/src/modules/System/router.ts",
						"backend/src/modules/System/services/health.ts",
					],
				},
				{
					module: "providers",
					files: [
						"backend/src/providers/offers/offers.ts",
						"backend/src/providers/procedures/trpc.ts",
					],
				},
				{
					module: "wiring",
					files: [
						"backend/src/wiring/mcp/mcp.ts",
						"backend/src/wiring/mcp/tools.ts",
						"backend/src/wiring/server/app.test.ts",
						"backend/src/wiring/server/app.ts",
						"backend/src/wiring/trpc/appRouter.ts",
					],
				},
			],
		});
	});

	test("with the reader none given, it overrides the settings' reader: no reading, and no sighting, a declared surface's binding unread", async () => {
		const { output } = await runPipeline(REF_SHAPED, {
			service: "backend",
			include: ["backend/src/**/*.ts"],
			reader: "none",
		});
		expect(output.options.reader).toBe("none");
		expect(output.reading).toBeNull();
		expect(output.sightings).toHaveLength(0);
	});
});

describe("the reading's writes reach the checker", () => {
	test("on the writes fixture: the reading's writes are recorded and give the one facts-mutated deviation and the two writes outside their place", async () => {
		const expected = JSON.parse(
			readFileSync(join(WRITES, "expected.json"), "utf8"),
		) as {
			reading: { writes: unknown };
			deviations: unknown;
		};
		const { output } = await runPipeline(WRITES);
		expect(output.reading?.writes).toEqual(expected.reading.writes);
		expect(output.report.deviations).toEqual(expected.deviations);
	});

	test("on the reader's fixture: the one cascade is recorded, on Profile, declared derived, so no deviation", async () => {
		const { output } = await runPipeline(REF_SHAPED, OPTIONS);
		expect(output.reading?.writes).toEqual([
			{
				table: "Profile",
				op: "cascade",
				file: "backend/prisma/schema.prisma",
			},
		]);
		expect(output.report.deviations).toEqual(REF_SHAPED_DEVIATIONS);
		expect(output.report.unmanagedWrites).toBeUndefined();
	});
});

describe("settings are the defaults, under the options", () => {
	test("no options on the reader's fixture: the service found, include and reader from its settings, the same output as the options gave", async () => {
		const given = await runPipeline(REF_SHAPED, OPTIONS);
		const defaults = await runPipeline(REF_SHAPED);
		expect(defaults).toStrictEqual(given);
		expect(defaults.output.options).toEqual({
			service: "backend",
			include: ["backend/src/**/*.ts"],
			external: [],
			reader: "fastify-trpc",
		});
	});

	test("a repeatable option replaces the whole list; the settings' other fields still apply", async () => {
		const include = [
			"backend/src/**/*.ts",
			"client/src/**/*.ts",
			"client/src/**/*.tsx",
		];
		const { output } = await runPipeline(REF_SHAPED, { include });
		expect(output.options.include).toEqual(include);
		expect(output.options.reader).toBe("fastify-trpc");
		expect(output.coverage).toEqual({
			managed: 16,
			total: 35,
			optedOut: 0,
			modules: [{ name: "Orders", managed: 10, optedOut: 0 }],
			clients: [{ name: "web", managed: 6, optedOut: 0 }],
			unmanaged: [
				{
					module: "Auth",
					files: [
						"backend/src/modules/Auth/handler.ts",
						"backend/src/modules/Auth/hooks.ts",
						"backend/src/modules/Auth/routes.ts",
						"backend/src/modules/Auth/services/signOut.ts",
					],
				},
				{
					module: "Catalog",
					files: [
						"backend/src/modules/Catalog/router.ts",
						"backend/src/modules/Catalog/services/search.ts",
					],
				},
				{
					module: "Reviews",
					files: [
						"backend/src/modules/Reviews/router.ts",
						"backend/src/modules/Reviews/services/add.ts",
						"backend/src/modules/Reviews/services/watch.ts",
					],
				},
				{
					module: "System",
					files: [
						"backend/src/modules/System/router.ts",
						"backend/src/modules/System/services/health.ts",
					],
				},
				{
					module: "providers",
					files: [
						"backend/src/providers/offers/offers.ts",
						"backend/src/providers/procedures/trpc.ts",
					],
				},
				{
					module: "wiring",
					files: [
						"backend/src/wiring/mcp/mcp.ts",
						"backend/src/wiring/mcp/tools.ts",
						"backend/src/wiring/server/app.test.ts",
						"backend/src/wiring/server/app.ts",
						"backend/src/wiring/trpc/appRouter.ts",
					],
				},
			],
		});
	});
});

describe("findService: the service directory, when none is named", () => {
	test("the root, when it holds psytogen.ts, even with another one directly under it", () => {
		const dir = temporary({ "psytogen.ts": "", "sub/psytogen.ts": "" });
		expect(findService(dir)).toBe("");
	});

	test("else the one immediate subdirectory holding one; node_modules and deeper ones are not looked in", () => {
		expect(findService(REF_SHAPED)).toBe("backend");
		const dir = temporary({
			"api/psytogen.ts": "",
			"node_modules/x/psytogen.ts": "",
			"node_modules/psytogen.ts": "",
			"deep/er/psytogen.ts": "",
		});
		expect(findService(dir)).toBe("api");
	});

	test("none: an error naming the search", () => {
		const dir = temporary();
		expect(() => findService(dir)).toThrow(
			`no psytogen.ts at ${dir} or in a directory under it`,
		);
	});

	test("none, but one level further some directories hold one: the search's error, then each of them sorted and what to do, none chosen; node_modules passed over at both levels, and nothing deeper looked in", () => {
		const dir = temporary({
			"shop/backend/psytogen.ts": "",
			"admin/backend/psytogen.ts": "",
			"admin/node_modules/psytogen.ts": "",
			"node_modules/x/psytogen.ts": "",
			"deep/er/still/psytogen.ts": "",
			"loose.ts": "",
		});
		const thrown = (() => {
			try {
				findService(dir);
			} catch (error) {
				return (error as Error).message;
			}
			return "";
		})();
		expect(thrown).toBe(
			`no psytogen.ts at ${dir} or in a directory under it; found admin/backend/psytogen.ts, shop/backend/psytogen.ts: run it from that project's root, or name the root`,
		);
		const one = temporary({ "app/backend/psytogen.ts": "" });
		expect(() => findService(one)).toThrow(
			`no psytogen.ts at ${one} or in a directory under it; found app/backend/psytogen.ts: run it from that project's root, or name the root`,
		);
	});

	test("several: an error naming each candidate", () => {
		expect(() => findService(CLI_FIXTURES)).toThrow(
			"clean/psytogen.ts, deviating/psytogen.ts",
		);
	});
});

describe("workspace packages, discovered", () => {
	test("on the packages fixture: both packages found, the type-only import checked, one forbidden-import, recorded in the options", async () => {
		const expected = JSON.parse(
			readFileSync(join(PACKAGES, "expected.json"), "utf8"),
		);
		const { manifest, output } = await runPipeline(PACKAGES);
		const oracle = JSON.parse(
			readFileSync(join(PACKAGES, "manifest.json"), "utf8"),
		) as Manifest;
		expect(serialiseManifest(manifest)).toBe(serialiseManifest(oracle));
		const { notRun, ...held } = output.report;
		expect(held).toStrictEqual(expected);
		expect(notRun).toContain("ports-contracted");
		expect(output.options.packages).toEqual({
			"@fixture/client": "client",
			"@fixture/backend": "backend",
		});
	});

	test("the settings' packages override the discovered ones name by name: a directory with no such file leaves the import unresolved", async () => {
		const dir = temporary();
		cpSync(PACKAGES, dir, { recursive: true });
		writeFileSync(
			join(dir, "psytogen.ts"),
			`${readFileSync(join(PACKAGES, "psytogen.ts"), "utf8")}\nexport const settings = { packages: { "@fixture/backend": "nowhere" } };\n`,
		);
		const { output } = await runPipeline(dir);
		expect(output.options.packages).toEqual({
			"@fixture/client": "client",
			"@fixture/backend": "nowhere",
		});
		expect(output.report.deviations).toEqual([]);
		expect(output.report.unresolved).toEqual([
			{ file: "client/src/app.ts", specifier: "@fixture/backend/router" },
		]);
	});

	test("at the root and one and two levels below; never in node_modules, an external directory, or deeper; a nameless package.json is skipped", () => {
		const pkg = (name?: string) =>
			JSON.stringify(name === undefined ? {} : { name });
		const dir = temporary({
			"package.json": pkg("root"),
			"a/package.json": pkg("a"),
			"a/b/package.json": pkg("b"),
			"a/b/c/package.json": pkg("too-deep"),
			"node_modules/x/package.json": pkg("installed"),
			"gen/package.json": pkg("generated"),
			"plain/package.json": pkg(),
		});
		expect(discoverPackages(dir, ["gen"])).toEqual({
			root: "",
			a: "a",
			b: "a/b",
		});
	});

	test("with no package.json, nothing is discovered and the options carry no packages", async () => {
		const { output } = await runPipeline(REF_SHAPED, OPTIONS);
		expect(output.options).not.toHaveProperty("packages");
	});
});

describe("a root inside the service: the project root is found", () => {
	const clause = (path: string) =>
		`; run it from the project root, the directory holding ${path}`;

	function twoSegments(): string {
		const dir = temporary();
		cpSync(join(WRITES, "backend"), join(dir, "apps/backend"), {
			recursive: true,
		});
		for (const file of ["psytogen.ts", "src/modules/Books/module.ts"]) {
			const path = join(dir, "apps/backend", file);
			writeFileSync(
				path,
				readFileSync(path, "utf8").split('"backend').join('"apps/backend'),
			);
		}
		return dir;
	}

	test("one segment: from the writes fixture's backend/, the same output as from its root, every path relative to the root", async () => {
		const fromRoot = await runPipeline(WRITES);
		const fromServer = await runPipeline(join(WRITES, "backend"));
		expect(fromServer).toStrictEqual(fromRoot);
		expect(fromServer.output.options.service).toBe("backend");
		expect(fromServer.manifest.modules.map((m) => m.path)).toEqual([
			"backend/src/modules/Books",
		]);
		expect(serialiseCheckOutput(fromServer.output)).not.toContain(WRITES);
	});

	test("two segments: from <tmp>/apps/backend, the same output as from <tmp> with the service named, every path relative to <tmp>", async () => {
		const dir = twoSegments();
		const fromRoot = await runPipeline(dir, { service: "apps/backend" });
		const fromServer = await runPipeline(join(dir, "apps/backend"));
		expect(fromServer).toStrictEqual(fromRoot);
		expect(fromServer.output.options.service).toBe("apps/backend");
		expect(fromServer.manifest.modules.map((m) => m.path)).toEqual([
			"apps/backend/src/modules/Books",
		]);
		expect(serialiseManifest(fromServer.manifest)).not.toContain(dir);
		expect(serialiseCheckOutput(fromServer.output)).not.toContain(dir);
	});

	test("names that do not agree: <tmp>/other declaring backend still throws, the sentence ending with the clause", async () => {
		const dir = temporary({
			"other/psytogen.ts":
				'export const service = { name: "o", path: "backend" };\n',
		});
		await expect(runPipeline(join(dir, "other"))).rejects.toThrow(
			`psytogen.ts: the declared service.path "backend" is not the service option ""${clause("backend")}`,
		);
	});

	test("<tmp>/x/backend declaring apps/backend matches only in part, is not re-based, and throws with the clause", async () => {
		const dir = temporary({
			"x/backend/psytogen.ts":
				'export const service = { name: "x", path: "apps/backend" };\n',
		});
		const root = join(dir, "x/backend");
		expect(await resolveRoot(root)).toEqual({
			root,
			service: undefined,
			declared: "apps/backend",
		});
		await expect(runPipeline(root)).rejects.toThrow(
			`the declared service.path "apps/backend" is not the service option ""${clause("apps/backend")}`,
		);
	});

	test("resolveRoot: the segments are normalised; a project root or a root with no declaration is taken as given", async () => {
		const dotted = temporary({
			"backend/psytogen.ts":
				'export const service = { name: "d", path: "./backend/" };\n',
		});
		expect(await resolveRoot(join(dotted, "backend"))).toEqual({
			root: dotted,
			service: "backend",
		});
		expect(await resolveRoot(WRITES)).toEqual({
			root: WRITES.replace(/[\\/]$/, ""),
			service: undefined,
		});
		const atRoot = temporary({
			"psytogen.ts": 'export const service = { name: "r", path: "" };\n',
		});
		expect(await resolveRoot(atRoot)).toEqual({
			root: atRoot,
			service: undefined,
		});
	});

	test("resolveRoot names a declaration that will not load: <file>: <its first line>, the file relative to the working directory given, else to the root; a first line already naming the file kept as it is", async () => {
		const named = async (root: string, cwd?: string) => {
			const failure = await resolveRoot(
				root,
				...(cwd === undefined ? [] : [cwd]),
			).then(
				() => undefined,
				(error: unknown) => (error as Error).message,
			);
			return failure?.split("\n");
		};
		const broken = temporary({
			"backend/psytogen.ts": "export const service = {\n",
		});
		const server = join(broken, "backend");
		for (const [cwd, name] of [
			[undefined, "psytogen.ts"],
			[server, "psytogen.ts"],
			[broken, "backend/psytogen.ts"],
		] as const) {
			const lines = await named(server, cwd);
			expect(lines).toHaveLength(1);
			expect(lines?.[0]?.startsWith(`${name}: `)).toBe(true);
			expect(lines?.[0]?.length).toBeGreaterThan(`${name}: `.length);
		}
		const missing = temporary({
			"psytogen.ts":
				'import "./gone.ts";\nexport const service = { name: "m", path: "" };\n',
		});
		const [first = ""] = (await named(missing)) ?? [];
		expect(first).toContain(join(missing, "psytogen.ts"));
		expect(first.startsWith("psytogen.ts: ")).toBe(false);
	});

	test("a service given is relative to the root as given: nothing is re-based and the sentence has no clause", async () => {
		const failure = runPipeline(join(WRITES, "backend"), { service: "" });
		await expect(failure).rejects.toThrow(
			'psytogen.ts: the declared service.path "backend" is not the service option ""',
		);
		await expect(failure).rejects.not.toThrow("run it from the project root");
	});
});

describe("the reading's flows reach the checker", () => {
	test("on the flows fixture: the five undeclared-flow deviations, the three outside modules/<Module>/flows/ outside the one form too, and the reading's flows recorded", async () => {
		const { output } = await runPipeline(FLOWS);
		expect(output.report.deviations).toEqual([
			{
				kind: "undeclared-flow",
				name: "Order.ship",
				file: "backend/src/modules/Order/flows/ship.ts",
			},
			{
				kind: "outside-the-form",
				file: "backend/src/modules/Order/flows/sub/deep.ts",
				form: "flow",
				text: 'Order.deep: flow("Order.deep", () => undefined)',
			},
			{
				kind: "undeclared-flow",
				name: "Order.deep",
				file: "backend/src/modules/Order/flows/sub/deep.ts",
			},
			{
				kind: "outside-the-form",
				file: "backend/src/modules/Order/steps.ts",
				form: "flow",
				text: 'Order.outside: flow("Order.outside", () => undefined)',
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
				kind: "outside-the-form",
				file: "backend/src/providers/flows/demo.ts",
				form: "flow",
				text: 'Provider.demo: flow("Provider.demo", () => undefined)',
			},
			{
				kind: "undeclared-flow",
				name: "Provider.demo",
				file: "backend/src/providers/flows/demo.ts",
			},
		]);
		expect(output.reading?.flows?.map((f) => `${f.file} ${f.name}`)).toEqual([
			"backend/src/modules/Order/flows/alias.ts Order.alias",
			"backend/src/modules/Order/flows/fulfil.ts Order.fulfil",
			"backend/src/modules/Order/flows/pack.ts Order.pack",
			"backend/src/modules/Order/flows/ship.ts Order.ship",
			"backend/src/modules/Order/flows/sub/deep.ts Order.deep",
			"backend/src/modules/Order/steps.ts Order.outside",
			"backend/src/modules/Stock/flows/recount.ts Order.fulfil",
			"backend/src/providers/flows/demo.ts Provider.demo",
		]);
	});

	test("a reading with no flow writes no flows key", async () => {
		const { output } = await runPipeline(REF_SHAPED, OPTIONS);
		expect(
			output.reading === null ? "no reading" : "flows" in output.reading,
		).toBe(false);
	});
});

describe("page tools reach the checker", () => {
	const PAGE_TOOLS = fileURLToPath(
		new URL("../../mapper/fixtures/page-tools/", import.meta.url),
	);

	test("on the page-tools fixture: the two page-tool-unknown deviations, and the reading's tools recorded", async () => {
		const { output } = await runPipeline(PAGE_TOOLS);
		expect(output.report.deviations).toEqual([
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
		expect(output.reading?.tools).toEqual([
			{ name: "lookup", file: "backend/src/modules/Order/tools.ts" },
			{ name: "refund", file: "backend/src/providers/agent/tools.ts" },
		]);
		expect(output.coverage).toEqual({
			managed: 8,
			total: 9,
			optedOut: 0,
			modules: [
				{ name: "Order", managed: 7, optedOut: 0 },
				{ name: "Stock", managed: 1, optedOut: 0 },
			],
			clients: [{ name: "web", managed: 0, optedOut: 0 }],
			unmanaged: [
				{
					module: "providers",
					files: ["backend/src/providers/agent/tools.ts"],
				},
			],
		});
	});

	test("with reader none nothing is compared: no deviation, no reading", async () => {
		const { output } = await runPipeline(PAGE_TOOLS, { reader: "none" });
		expect(output.report.deviations).toEqual([]);
		expect(output.reading).toBeNull();
	});
});

describe("page streams", () => {
	const PAGE_STREAMS = fileURLToPath(
		new URL("../../mapper/fixtures/page-streams/", import.meta.url),
	);
	const undeclared = [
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
	];

	test("on the page-streams fixture: the two page-stream-undeclared, beside the undeclared flow the reader sighted and the declared one it did not", async () => {
		const { output } = await runPipeline(PAGE_STREAMS);
		expect(output.report.deviations).toEqual([
			{
				kind: "flow-not-found",
				name: "Order.ship",
				file: "backend/src/modules/Order/flows.ts",
			},
			{
				kind: "undeclared-flow",
				name: "Order.draft",
				file: "backend/src/modules/Order/flows/draft.ts",
			},
			...undeclared,
		]);
		expect(output.coverage).toEqual({
			managed: 7,
			total: 7,
			optedOut: 0,
			modules: [
				{ name: "Order", managed: 4, optedOut: 0 },
				{ name: "Stock", managed: 3, optedOut: 0 },
			],
			clients: [{ name: "web", managed: 0, optedOut: 0 }],
		});
	});

	test("with reader none the streams are still compared, a declaration against a declaration: the two, and no reading", async () => {
		const { output } = await runPipeline(PAGE_STREAMS, { reader: "none" });
		expect(output.report.deviations).toEqual(undeclared);
		expect(output.reading).toBeNull();
	});
});

describe("the declared clients reach the reader", () => {
	const ROUTE = `import { Route } from "react-router";\nimport { urls } from "./urls.ts";\nexport const r = <Route path={urls.x()} element={<p />} />;\n`;
	const URLS = `export const urls = { x: () => "/x" };\n`;
	const declaring = (path: string, form: string) =>
		[
			`export const service = { name: "s" };`,
			`export const client = { kind: "layer", name: "client", mayImport: [] };`,
			`export const web = { kind: "client", name: "web", path: "${path}", layer: "client"${form} };`,
			`export const settings = { reader: "fastify-trpc" };`,
			"",
		].join("\n");
	const sighted = async (dir: string) =>
		(await runPipeline(dir)).output.reading?.pages.map((p) => [
			p.client,
			p.path,
		]);

	test("a client declared at web: its pages from web/src", async () => {
		const dir = temporary({
			"psytogen.ts": declaring("web", `, form: "spa"`),
			"src/app.ts": "",
			"web/src/routes.tsx": ROUTE,
			"web/src/urls.ts": URLS,
		});
		expect(await sighted(dir)).toEqual([["web/src", "/x"]]);
	});

	test("a client's base: its web provider's line on the map; written another way, no base and a base line outside the form; a page outside it, page-outside-base", async () => {
		const at = async (line: string) => {
			const { manifest, output } = await runPipeline(
				temporary({
					"psytogen.ts": declaring("web", `, form: "spa"`),
					"src/app.ts": "",
					"src/wiring/clients/web/web.ts": `${line}\n`,
					"web/src/routes.tsx": ROUTE,
					"web/src/urls.ts": URLS,
				}),
			);
			return {
				bases: manifest.clients.map((c) => c.base),
				unresolved: output.reading?.unresolved.filter(
					(l) => l.file === "src/wiring/clients/web/web.ts",
				),
				deviations: output.report.deviations.filter(
					(d) =>
						d.kind === "outside-the-form" || d.kind === "page-outside-base",
				),
			};
		};
		expect(await at('export const BASE: string = "/";')).toEqual({
			bases: ["/"],
			unresolved: [],
			deviations: [],
		});
		expect(await at('export const BASE: string = "/web";')).toEqual({
			bases: ["/web"],
			unresolved: [],
			deviations: [
				{
					kind: "page-outside-base",
					file: "web/src/urls.ts",
					client: "web",
					base: "/web",
					path: "/x",
				},
			],
		});
		expect(await at('export const BASE = "/web";')).toEqual({
			bases: [undefined],
			unresolved: [],
			deviations: [
				{
					kind: "outside-the-form",
					file: "src/wiring/clients/web/web.ts",
					form: "base",
					text: "the client web's base",
				},
			],
		});
	});

	test("a page's path routed twice, and two clients served at one base: route-registered-twice at each file", async () => {
		const { output } = await runPipeline(
			temporary({
				"psytogen.ts": [
					`export const service = { name: "s" };`,
					`export const client = { kind: "layer", name: "client", mayImport: [] };`,
					`export const web = { kind: "client", name: "web", path: "web", layer: "client", form: "spa" };`,
					`export const admin = { kind: "client", name: "admin", path: "admin", layer: "client", form: "spa" };`,
					`export const settings = { reader: "fastify-trpc" };`,
					"",
				].join("\n"),
				"src/app.ts": "",
				"src/wiring/clients/web/web.ts": 'export const BASE: string = "/";\n',
				"src/wiring/clients/admin/web.ts": 'export const BASE: string = "/";\n',
				"web/src/routes.tsx": `${ROUTE}export const s = <Route path={urls.x()} element={<p />} />;\n`,
				"web/src/urls.ts": URLS,
			}),
		);
		expect(
			output.report.deviations
				.filter((d) => d.kind === "route-registered-twice")
				.map(describeDeviation)
				.sort(),
		).toEqual([
			"route-registered-twice src/wiring/clients/admin/web.ts: /* is registered here and in src/wiring/clients/web/web.ts",
			"route-registered-twice src/wiring/clients/web/web.ts: /* is registered here and in src/wiring/clients/admin/web.ts",
			"route-registered-twice web/src/routes.tsx: /x is registered here twice",
		]);
	});

	test("an ssr page whose clientLoader sets hydrate: one render line outside the form, its render unread and its access read; opted out, no line", async () => {
		const at = async (optOuts: string) => {
			const { output } = await runPipeline(
				temporary({
					"psytogen.ts": declaring("web", `, form: "ssr"`).replace(
						'reader: "fastify-trpc"',
						`reader: "fastify-trpc"${optOuts}`,
					),
					"src/app.ts": "",
					"src/paths/web.ts": URLS,
					"web/src/routes.ts": `import { route } from "@react-router/dev/routes";\nimport { urls } from "../../src/paths/web.ts";\nexport default [route(urls.x(), "./pages/X.tsx")];\n`,
					"web/src/pages/X.tsx":
						"export async function clientLoader() {\n\treturn null;\n}\nclientLoader.hydrate = true;\nexport default function X() {\n\treturn null;\n}\n",
				}),
			);
			return {
				pages: output.reading?.pages.map((p) => [p.path, p.access, p.render]),
				deviations: output.report.deviations.filter(
					(d) => d.kind === "outside-the-form" || d.kind === "opt-out-unused",
				),
			};
		};
		expect(await at("")).toEqual({
			pages: [["/x", "anyone", undefined]],
			deviations: [
				{
					kind: "outside-the-form",
					file: "web/src/pages/X.tsx",
					form: "render",
					text: "the page /x's clientLoader sets hydrate",
				},
			],
		});
		expect(
			await at(`, optOuts: [{ file: "web/src/pages/X.tsx", why: "w" }]`),
		).toEqual({ pages: [["/x", "anyone", undefined]], deviations: [] });
	});

	test("an ssr client: no page sighted, its <Route> neither", async () => {
		const dir = temporary({
			"psytogen.ts": declaring("client", `, form: "ssr"`),
			"src/app.ts": "",
			"client/src/routes.tsx": ROUTE,
		});
		expect(await sighted(dir)).toEqual([]);
	});

	test("no client declared: no page sighted, client/src among the rest", async () => {
		const dir = temporary({
			"psytogen.ts": declaring("client", `, form: "spa"`).replace(
				/^export const web.*\n/m,
				"",
			),
			"src/app.ts": "",
			"client/src/routes.tsx": ROUTE,
		});
		expect(await sighted(dir)).toEqual([]);
	});
});

describe("two runs in one process", () => {
	test("runPipeline twice on one root, psytogen.ts edited between: the second reads the edit", async () => {
		const dir = temporary({
			"backend/psytogen.ts":
				'export const service = { name: "first", path: "backend" };\n',
		});
		const root = join(dir, "backend");
		const first = await runPipeline(root);
		expect([first.manifest.service, first.output.options.service]).toEqual([
			{ name: "first", path: "backend" },
			"backend",
		]);
		writeFileSync(
			join(root, "psytogen.ts"),
			'export const service = { name: "second", path: "" };\n',
		);
		const second = await runPipeline(root);
		expect([second.manifest.service, second.output.options.service]).toEqual([
			{ name: "second", path: "" },
			"",
		]);
	});
});

describe("the reader reads the service where it is", () => {
	const declaring = (path: string) =>
		[
			`export const service = { name: "s", path: "${path}" };`,
			`export const settings = { reader: "fastify-trpc" };`,
			"",
		].join("\n");

	test("a service at api: its routes read from api/src, its schema from api/prisma", async () => {
		const dir = temporary({
			"api/psytogen.ts": `${declaring("api")}export const db = { kind: "store", name: "db", engine: "postgres" };\n`,
			"api/src/app.ts":
				"app.route({ method: 'GET', url: '/x', handler: h });\n",
			"api/prisma/schema.prisma": "model Order {\n  id String @id\n}\n",
			"backend/src/app.ts":
				"app.route({ method: 'GET', url: '/never', handler: h });\n",
		});
		const { output } = await runPipeline(dir);
		expect(output.reading?.tables.map((t) => t.name)).toEqual(["Order"]);
		expect(output.sightings.map((s) => [s.name, s.file])).toEqual([
			["GET /x", "api/src/app.ts"],
		]);
	});

	test("no <service.path>/src with the reader on: an error naming both, never a clean pass; with reader none, no error", async () => {
		const dir = temporary({
			"api/psytogen.ts": declaring("api"),
			"api/lib/app.ts":
				"app.route({ method: 'GET', url: '/x', handler: h });\n",
		});
		await expect(runPipeline(dir)).rejects.toThrow(
			`the reader fastify-trpc found no server at api/src; the service's path is "api"`,
		);
		const { output } = await runPipeline(dir, { reader: "none" });
		expect(output.reading).toBeNull();
	});

	test("a service at the root: its source root is src", async () => {
		const dir = temporary({ "psytogen.ts": declaring("") });
		await expect(runPipeline(dir)).rejects.toThrow(
			`the reader fastify-trpc found no server at src; the service's path is ""`,
		);
	});

	test("Prisma's schema folder in place of the schema file: one line naming both, no deviation list; with reader none, no error", async () => {
		const dir = temporary({
			"api/psytogen.ts": declaring("api"),
			"api/src/app.ts":
				"app.route({ method: 'GET', url: '/x', handler: h });\n",
			"api/prisma/schema/main.prisma": "model Order {\n  id String @id\n}\n",
		});
		await expect(runPipeline(dir)).rejects.toThrow(
			"the reader fastify-trpc reads one schema file, api/prisma/schema.prisma; it found the folder api/prisma/schema",
		);
		const { output } = await runPipeline(dir, { reader: "none" });
		expect(output.reading).toBeNull();
	});

	test("one route registered in app.ts and in a module's routes.ts: route-registered-twice at each file", async () => {
		const dir = temporary({
			"api/psytogen.ts": [
				declaring("api"),
				'export const modulePaths = ["api/src/modules/Order"];',
				'export const core = { kind: "layer", name: "core", mayImport: [] };',
				'export const unmanaged = { modules: [], files: ["api/src/app.ts"] };',
				"",
			].join("\n"),
			"api/src/modules/Order/module.ts":
				'export const m = { kind: "module", name: "Order", path: "api/src/modules/Order", layer: "core", pages: [], tables: [] };\n',
			"api/src/modules/Order/routes.ts":
				'export function registerRoutes(app) { app.route({ method: "GET", url: "/ping", handler: async () => 1 }); }\n',
			"api/src/app.ts":
				'app.route({ method: "GET", url: "/ping", handler: async () => 1 });\n',
		});
		const { output } = await runPipeline(dir);
		expect(
			output.report.deviations.filter(
				(d) => d.kind === "route-registered-twice",
			),
		).toEqual([
			{
				kind: "route-registered-twice",
				name: "GET /ping",
				others: ["api/src/modules/Order/routes.ts"],
				file: "api/src/app.ts",
			},
			{
				kind: "route-registered-twice",
				name: "GET /ping",
				others: ["api/src/app.ts"],
				file: "api/src/modules/Order/routes.ts",
			},
		]);
	});

	test("on the module-gone fixture, no reader: each modulePaths entry that is no directory is module-not-found at backend/psytogen.ts, the declared one by its name, the other by its last segment", async () => {
		const { output } = await runPipeline(MODULE_GONE);
		expect(output.options.reader).toBe("none");
		expect(output.report.deviations).toEqual([
			{
				kind: "module-not-found",
				module: "Gone",
				path: "backend/src/modules/Gone",
				file: "backend/psytogen.ts",
			},
			{
				kind: "module-not-found",
				module: "Stock",
				path: "backend/src/modules/Stock",
				file: "backend/psytogen.ts",
			},
		]);
	});
});

describe("the reader supplies what the code states", () => {
	test("the manifest the pipeline returns carries each declared surface's binding, shape and access as read, at version 3; a declaration stating one is one error naming its file and the field", async () => {
		const { manifest } = await runPipeline(REF_SHAPED, OPTIONS);
		const surfaces = manifest.modules.flatMap((m) => m.surfaces);
		expect(surfaces.length).toBeGreaterThan(0);
		for (const s of surfaces) {
			expect(s.binding, s.name).toBeDefined();
			expect(s.access, s.name).toBeDefined();
		}
		expect(manifest.version).toBe(3);
		const dir = temporary();
		cpSync(REF_SHAPED, dir, { recursive: true });
		const file = join(dir, "backend/src/modules/Orders/surfaces.ts");
		writeFileSync(
			file,
			readFileSync(file, "utf8").replace(
				'module: "Orders",',
				'module: "Orders",\n\tbinding: "trpc",',
			),
		);
		await expect(runPipeline(dir, OPTIONS)).rejects.toThrow(
			/^backend\/src\/modules\/Orders\/surfaces\.ts: surface "[^"]+": binding is read from the code, never declared/,
		);
	});

	test("a surface's writes is read from its handler: on the read-models fixture books.add the append's entity, Book, its inline projections the append's own; each query []; with the reader none, absent everywhere; a declaration stating one is one error naming its file and the field", async () => {
		const readModels = fileURLToPath(
			new URL("../../mapper/fixtures/read-models/", import.meta.url),
		);
		const writesOf = (m: Manifest) =>
			m.modules.flatMap((x) => x.surfaces.map((s) => [s.name, s.writes]));
		const { manifest } = await runPipeline(readModels, OPTIONS);
		expect(writesOf(manifest)).toEqual([
			["books.list", []],
			["books.stats", []],
			["books.add", ["Book"]],
		]);
		const none = await runPipeline(readModels, { ...OPTIONS, reader: "none" });
		expect(writesOf(none.manifest).every(([, w]) => w === undefined)).toBe(
			true,
		);
		const dir = temporary();
		cpSync(readModels, dir, { recursive: true });
		const file = join(dir, "backend/src/modules/Books/surfaces.ts");
		writeFileSync(
			file,
			readFileSync(file, "utf8").replace(
				'name: "books.add",\n\tmodule: "Books",',
				'name: "books.add",\n\tmodule: "Books",\n\twrites: ["Book"],',
			),
		);
		await expect(runPipeline(dir, OPTIONS)).rejects.toThrow(
			'backend/src/modules/Books/surfaces.ts: surface "books.add": writes is read from the code, never declared; remove it',
		);
	});

	test("a surface's reads is read from its handler: on the read-models fixture books.list Shelves, books.stats Summaries, books.add []; with the reader none, absent everywhere; a declaration stating one, in a defineSurface call or a plain value, is one line naming its file, counting both, a page's reads beside them never counted", async () => {
		const readModels = fileURLToPath(
			new URL("../../mapper/fixtures/read-models/", import.meta.url),
		);
		const readsOf = (m: Manifest) =>
			m.modules.flatMap((x) => x.surfaces.map((s) => [s.name, s.reads]));
		const { manifest } = await runPipeline(readModels, OPTIONS);
		expect(readsOf(manifest)).toEqual([
			["books.list", ["Shelves"]],
			["books.stats", ["Summaries"]],
			["books.add", []],
		]);
		const none = await runPipeline(readModels, { ...OPTIONS, reader: "none" });
		expect(readsOf(none.manifest).every(([, r]) => r === undefined)).toBe(true);
		const dir = temporary();
		cpSync(readModels, dir, { recursive: true });
		mkdirSync(join(dir, "node_modules", "@psytogen"), { recursive: true });
		symlinkSync(
			mapperDirectory(),
			join(dir, "node_modules", "@psytogen", "mapper"),
			"dir",
		);
		const file = join(dir, "backend/src/modules/Books/surfaces.ts");
		writeFileSync(
			file,
			[
				'import { defineSurface } from "@psytogen/mapper";',
				readFileSync(file, "utf8")
					.replace(
						'name: "books.stats",\n\tmodule: "Books",',
						'name: "books.stats",\n\tmodule: "Books",\n\treads: ["Summaries"],',
					)
					.replace(
						/export const add = \{[^}]*\};/,
						'export const add = defineSurface({\n\tname: "books.add",\n\tmodule: "Books",\n\treads: [],\n});',
					),
			].join("\n"),
		);
		expect(
			readFileSync(join(dir, "backend/src/modules/Books/pages.ts"), "utf8"),
		).toContain('reads: ["Shelves"],');
		await expect(runPipeline(dir, OPTIONS)).rejects.toThrow(
			`backend/src/modules/Books/surfaces.ts: ${readFieldMessage("surface", "books.add", "reads")}`,
		);
	});
});

describe("the workspace packages and the explanation", () => {
	const A = "backend/src/modules/A";
	const files = {
		"shared/package.json": JSON.stringify({ name: "@acme/shared" }),
		"backend/psytogen.ts": [
			'export const service = { name: "s", path: "backend" };',
			'export const settings = { reader: "fastify-trpc" };',
			"",
		].join("\n"),
		[`${A}/flows/x.ts`]: [
			'import { flow } from "@psytogen/flow";',
			'import { help } from "../helper.ts";',
			'export const d = flow("A.x", () => help(), { waits: {} });',
			"",
		].join("\n"),
		[`${A}/helper.ts`]: [
			'import { shared } from "@acme/shared";',
			"export const help = () => shared();",
			"",
		].join("\n"),
	};

	test("the workspace packages discovered reach readService; a flow outside the one form is one line", async () => {
		const result = await runPipeline(temporary(files));
		expect(result.output.options.packages).toEqual({
			"@acme/shared": "shared",
		});
		expect(
			result.output.report.deviations.filter(
				(d) => d.kind === "outside-the-form",
			),
		).toEqual([
			{
				kind: "outside-the-form",
				file: `${A}/flows/x.ts`,
				form: "flow",
				text: 'A.x: flow("A.x", () => help(), { waits: {} })',
			},
		]);
	});
});

describe("every table name as its table's database name", () => {
	function edit(file: string, from: string, to: string): void {
		const text = readFileSync(file, "utf8");
		if (!text.includes(from)) throw new Error(`${file} holds no ${from}`);
		writeFileSync(file, text.replace(from, to));
	}

	function sqlWrites(tables: string[], extra?: string): string {
		const dir = temporary();
		cpSync(SQL_WRITES, dir, { recursive: true });
		const books = join(dir, "backend/src/modules/Books");
		const listed = tables.map((t) => `"${t}"`).join(", ");
		edit(join(books, "module.ts"), 'tables: ["shelf",', `tables: [${listed},`);
		edit(
			join(books, "readModels.ts"),
			'kept: ["inline"],\n\ttables: ["shelf"],',
			`kept: ["inline"],\n\ttables: [${listed}],`,
		);
		if (extra !== undefined) {
			const file = join(dir, "backend/src/modules/Extra/module.ts");
			mkdirSync(dirname(file), { recursive: true });
			writeFileSync(
				file,
				`export const extra = {\n\tkind: "module",\n\tname: "Extra",\n\tpath: "backend/src/modules/Extra",\n\tlayer: "modules",\n\tpages: [],\n\ttables: ["${extra}"],\n};\n`,
			);
			edit(
				join(dir, "backend/psytogen.ts"),
				'["backend/src/modules/Books"]',
				'["backend/src/modules/Books", "backend/src/modules/Extra"]',
			);
		}
		return dir;
	}

	test("Books and its read model shelf listing the table shelf by its model's name, Shelf: no deviation; the manifest lists shelf in Books' tables and the read model's; the map draws shelf as Books' table, kept by its read model, and no table no module keeps", async () => {
		const { manifest, output } = await runPipeline(sqlWrites(["Shelf"]), {
			service: "backend",
		});
		expect(output.report.deviations).toEqual([]);
		const books = manifest.modules.find((m) => m.name === "Books");
		expect(books?.tables).toEqual([
			"shelf",
			"tally",
			"badge",
			"feed",
			"summary",
		]);
		expect(books?.readModels?.find((r) => r.name === "shelf")?.tables).toEqual([
			"shelf",
		]);
		const model = mapModel(manifest, output);
		const tables = model.cards.filter((c) => c.kind === "table");
		expect(
			model.connectors
				.filter(
					(c) => c.to === "table:Books.shelf" || c.from === "table:Books.shelf",
				)
				.map((c) => `${c.kind} ${c.from} ${c.to}`),
		).toEqual(["stored read-model:Books.shelf table:Books.shelf"]);
		expect(
			tables.find((c) => c.id === "table:Books.shelf")?.facts.slice(0, 1),
		).toEqual([{ name: "owned by", value: "Books" }]);
		expect(tables.filter((c) => c.module === undefined)).toEqual([]);
	});

	test("a service on the engine whose read model shelf keeps a child table: its root and child listed by their models' names (Shelf, ShelfLine) give the deviations listed by their tables' names give, the child not held to the engine's derived shape", async () => {
		const deviations = async (root: string, child: string) => {
			const dir = sqlWrites([root, child]);
			const server = join(dir, "backend");
			writeFileSync(
				join(server, "package.json"),
				'{ "name": "probe", "dependencies": { "@psytogen/flow": "0.0.0" } }\n',
			);
			const schema = join(server, "prisma/schema.prisma");
			edit(
				schema,
				"model Shelf {\n  id  String @id\n  seq Int\n",
				"model Shelf {\n  id    String      @id\n  seq   Int\n  lines ShelfLine[]\n",
			);
			writeFileSync(
				schema,
				`${readFileSync(schema, "utf8")}\nmodel ShelfLine {\n  shelfId String @map("shelf_id")\n  n       Int\n  shelf   Shelf  @relation(fields: [shelfId], references: [id], onDelete: Cascade)\n\n  @@id([shelfId, n])\n  @@map("shelf_line")\n}\n`,
			);
			const { output } = await runPipeline(dir, { service: "backend" });
			return output.report.deviations;
		};
		const byTables = await deviations("shelf", "shelf_line");
		expect(
			byTables.map((d) => [d.kind, "table" in d ? d.table : undefined]),
		).toEqual([
			["table-shape-missing", "facts"],
			["table-shape-missing", "instances"],
			["table-shape-missing", "model_costs"],
			["table-shape-missing", "open_requests"],
			["table-shape-missing", "person_marks"],
			["table-shape-missing", "person_streams"],
		]);
		expect(await deviations("Shelf", "ShelfLine")).toEqual(byTables);
	});

	test("a second module, Extra, listing shelf beside Books' Shelf: table-owned-twice; the manifest lists shelf in both modules' tables; the map draws it once, under Books, the deviation naming both owners", async () => {
		const { manifest, output } = await runPipeline(
			sqlWrites(["Shelf"], "shelf"),
			{ service: "backend" },
		);
		expect(output.report.deviations.map((d) => d.kind)).toEqual([
			"table-owned-twice",
		]);
		expect(manifest.modules.map((m) => [m.name, m.tables[0]])).toEqual([
			["Books", "shelf"],
			["Extra", "shelf"],
		]);
		const model = mapModel(manifest, output);
		expect(model.deviations.map((d) => d.line)).toEqual([
			'table-owned-twice backend/prisma/schema.prisma: table "shelf" is owned by modules "Books" and "Extra"; a table belongs to one module',
		]);
		expect(
			model.cards
				.filter((c) => c.kind === "table" && c.name === "shelf")
				.map((c) => c.id),
		).toEqual(["table:Books.shelf"]);
	});
});

describe("no reader stated on a service that serves or runs flows is refused", () => {
	const service = (dependencies: Record<string, string>, settings = "{}") =>
		temporary({
			"backend/psytogen.ts": [
				'export const service = { name: "s", path: "backend" };',
				`export const settings = ${settings};`,
				"",
			].join("\n"),
			"backend/package.json": `${JSON.stringify({ name: "@s/backend", dependencies })}\n`,
			"backend/src/app.ts":
				"app.route({ method: 'GET', url: '/x', handler: h });\n",
		});
	const refusal = (name: string) =>
		`backend/psytogen.ts: its settings state no reader, and backend/package.json lists ${name} among its dependencies; state reader: "fastify-trpc" or "none" there, or give --reader`;

	test("a service listing fastify, or @psytogen/flow, among its dependencies, its settings stating no reader and none given: one line naming its psytogen.ts, the dependency and the two readers", async () => {
		await expect(runPipeline(service({ fastify: "5.0.0" }))).rejects.toThrow(
			refusal("fastify"),
		);
		await expect(
			runPipeline(service({ "@psytogen/flow": "link:x" })),
		).rejects.toThrow(refusal("@psytogen/flow"));
		await expect(
			runPipeline(service({ fastify: "5.0.0" }), { reader: undefined }),
		).rejects.toThrow(refusal("fastify"));
	});

	test("a reader given or stated, none among them, runs; a service depending on neither, or listing fastify only as a dev dependency, reads none as before", async () => {
		const served = service({ fastify: "5.0.0" });
		expect(
			(await runPipeline(served, { reader: "none" })).output.options.reader,
		).toBe("none");
		expect(
			(await runPipeline(served, { reader: "fastify-trpc" })).output.options
				.reader,
		).toBe("fastify-trpc");
		const stated = service({ fastify: "5.0.0" }, '{ reader: "none" }');
		expect((await runPipeline(stated)).output.options.reader).toBe("none");
		expect(
			(await runPipeline(service({ zod: "4.0.0" }))).output.options.reader,
		).toBe("none");
		const dev = temporary({
			"backend/psytogen.ts":
				'export const service = { name: "s", path: "backend" };\n',
			"backend/package.json": `${JSON.stringify({ devDependencies: { fastify: "5.0.0" } })}\n`,
		});
		expect((await runPipeline(dev)).output.options.reader).toBe("none");
	});
});

describe("the layer rule's unread text reaches the reading", () => {
	const A = "backend/src/modules/A";
	const files = {
		"backend/psytogen.ts": [
			'export const service = { name: "s", path: "backend" };',
			'export const modulePaths = ["backend/src/modules/A"];',
			'export const settings = { include: ["backend/src/**/*.ts"], reader: "fastify-trpc" };',
			'export const modules = { kind: "layer", name: "modules", mayImport: [] };',
			"",
		].join("\n"),
		[`${A}/module.ts`]: [
			"export const a = {",
			'\tkind: "module",',
			'\tname: "A",',
			`\tpath: "${A}",`,
			'\tlayer: "modules",',
			"\tpages: [],",
			"\ttables: [],",
			"};",
			"",
		].join("\n"),
		[`${A}/tool.ts`]: [
			'import { tool } from "@psytogen/flow";',
			"declare const flag: boolean;",
			'export const t = tool({ name: "t", approval: flag });',
			"",
		].join("\n"),
		[`${A}/load.ts`]: "export const load = (name: string) => import(name);\n",
	};

	const outside = {
		kind: "outside-the-form",
		file: `${A}/load.ts`,
		form: "import",
		text: "the layer rule cannot read a computed specifier: export const load = (name: string) => import(name);",
	};

	test("a declared module's file holding import(name): under the stated reader its line is an outside-the-form deviation, and the units' lines stay in the reading's unresolved", async () => {
		const { output } = await runPipeline(temporary(files));
		expect(output.options.reader).toBe("fastify-trpc");
		expect(output.reading?.unresolved).toEqual([
			{
				file: `${A}/tool.ts`,
				text: 'an approval is written in place, approval: true or approval: false: tool({ name: "t", approval: flag })',
			},
		]);
		expect(
			output.report.deviations.filter((d) => d.kind === "outside-the-form"),
		).toEqual([outside]);
	});

	test("with the reader none, the reading is null and the layer rule's line is still its deviation", async () => {
		const { output } = await runPipeline(temporary(files), { reader: "none" });
		expect(output.reading).toBeNull();
		expect(output.report.deviations).toEqual([outside]);
	});
});
