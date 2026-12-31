import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { type CheckReport, check, type Sighting } from "./checker.js";
import { sightEvals } from "./eval-sighting.js";
import { fixtureCases, fixtureResults } from "./eval-sighting.support.js";
import { extract } from "./extract.js";
import type { Manifest } from "./manifest.js";
import type { Marks, Painter } from "./paint.js";
import { readService } from "./readers/fastify-trpc.js";
import { readWith } from "./readers/index.js";
import { renderText } from "./render.js";
import { supply } from "./supply.js";
import { readTree } from "./tree.js";
import type { Access, Surface } from "./vocabulary.js";

const MANIFESTS = [
	"minimal",
	"partial",
	"hand-written",
	"hand-written-drifted",
] as const;

const CHECKER_FIXTURES = [
	"clean",
	"unmanaged-file",
	"forbidden-import",
	"undeclared-surface",
	"surface-ambiguous",
] as const;

const HAND_WRITTEN = fileURLToPath(
	new URL("./fixtures/hand-written/", import.meta.url),
);

function fixtureManifest(name: string): Manifest {
	const url = new URL(`./fixtures/manifests/${name}.json`, import.meta.url);
	return JSON.parse(readFileSync(url, "utf8")) as Manifest;
}

function checkerRoot(name: string): string {
	return fileURLToPath(
		new URL(`../fixtures/checker/${name}/`, import.meta.url),
	);
}

function checked(name: string): { manifest: Manifest; report: CheckReport } {
	const root = checkerRoot(name);
	const read = (file: string): unknown =>
		JSON.parse(readFileSync(`${root}${file}`, "utf8"));
	const manifest = read("manifest.json") as Manifest;
	const sightings = read("sightings.json") as Sighting[];
	return {
		manifest,
		report: check({ manifest, tree: readTree(root), sightings }),
	};
}

async function cleanReport(): Promise<CheckReport> {
	const { manifest } = await extract(HAND_WRITTEN);
	return check({ manifest, tree: readTree(HAND_WRITTEN), sightings: [] });
}

function tables(text: string): Map<string, string[][]> {
	const out = new Map<string, string[][]>();
	for (const block of text.trimEnd().split("\n\n")) {
		const [title = "", header, ...rows] = block.split("\n");
		if (header === undefined) continue;
		out.set(
			title,
			rows.map((r) => r.split(" | ").map((c) => c.trim())),
		);
	}
	return out;
}

function rowsOf(text: string, title: string): string[][] {
	return tables(text).get(title) ?? [];
}

/** Written out, not imported: an import would compare the table with itself. */
const FAILS = {
	"unmanaged-file": "files-covered",
	"forbidden-import": "imports-legal",
	"module-cycle": "imports-legal",
	"undeclared-surface": "surfaces-declared",
	"facts-mutated": "facts-not-mutated",
	"exception-unused": "facts-not-mutated",
	"surface-ambiguous": "surfaces-declared",
	"kept-differs": "read-models-kept",
	"rebuild-missing": "read-models-kept",
	"undeclared-flow": "flows-declared",
	"flow-unlisted": "flows-declared",
	"wait-unlisted": "flows-declared",
	"wait-reserved": "flows-declared",
	"wait-unanswerable": "flows-declared",
	"reaction-unowned": "flows-declared",
	"reaction-started": "flows-declared",
	"page-tool-unknown": "page-tools-resolved",
	"page-stream-undeclared": "page-streams-declared",
	"undeclared-eval": "evals-declared",
	"eval-file-missing": "evals-declared",
	"eval-flow-unknown": "evals-declared",
	"eval-cases-refused": "evals-declared",
	"surface-not-found": "surfaces-declared",
	"service-unoffered": "surfaces-declared",
	"delivery-misnamed": "declared",
	"send-undelivered": "declared",
	"webhook-misnamed": "declared",
	"receive-unproven": "surfaces-declared",
	"offer-unknown": "surfaces-declared",
	"rule-unmatched": "surfaces-declared",
	"rung-unreachable": "surfaces-declared",
	"write-by-get": "surfaces-declared",
	"flow-not-found": "flows-declared",
	"page-not-found": "surfaces-declared",
	"page-call-unknown": "surfaces-declared",
	"module-not-found": "declared",
	"purpose-missing": "declared",
	"table-not-found": "declared",
	"table-unowned": "declared",
	"table-owned-twice": "declared",
	"relation-noted": "declared",
	"template-hole-unslotted": "templates-declared",
	"adapter-uncontracted": "ports-contracted",
	"table-shape-missing": "declared",
	"table-unheld": "declared",
	"retention-refused": "declared",
	"upcaster-missing": "facts-not-mutated",
	"facts-unlisted": "declared",
	"undeclared-page": "surfaces-declared",
	"surface-outside-module": "surfaces-declared",
	"write-outside-owner": "declared",
	"write-misplaced": "declared",
	"write-at-once": "declared",
	"read-misplaced": "declared",
	"route-registered-twice": "declared",
	"page-outside-base": "declared",
	"outside-the-form": "declared",
	"out-of-place": "declared",
	"opt-out-unused": "declared",
} as const;

function count(text: string, needle: string): number {
	return text.split(needle).length - 1;
}

describe("snapshots: every fixture manifest, without a report", () => {
	for (const name of MANIFESTS) {
		test(name, () => {
			expect(renderText(fixtureManifest(name))).toMatchSnapshot();
		});
	}
});

describe("snapshots: with a report", () => {
	test("hand-written, with its clean report", async () => {
		expect(
			renderText(fixtureManifest("hand-written"), await cleanReport()),
		).toMatchSnapshot();
	});

	for (const name of CHECKER_FIXTURES) {
		test(`checker fixture ${name}`, () => {
			const { manifest, report } = checked(name);
			expect(renderText(manifest, report)).toMatchSnapshot();
		});
	}
});

describe("assertions that are not snapshots", () => {
	test("the Migrations table: a row a migration, to the version its flow states or the run time's; no heads where none is stated", () => {
		const bare = fixtureManifest("hand-written");
		expect(renderText(bare)).not.toContain("Migrations");
		const [first] = bare.modules;
		if (first === undefined) throw new Error("no module");
		const flow = { kind: "flow", module: first.name } as const;
		first.flows = [
			{
				...flow,
				name: "O.a",
				version: "3",
				migrations: { "1": "transform", "2": "no-transform" },
			},
			{ ...flow, name: "O.b", migrations: { "8": "unread" } },
		];
		const rows = renderText(bare)
			.split("\n")
			.filter((l) => /^O\.[ab] /.test(l));
		expect(rows.map((l) => l.split("|").map((c) => c.trim()))).toEqual([
			["O.a", "1", "3", "by a transform"],
			["O.a", "2", "3", "with no transform (a dry run checks its input)"],
			["O.b", "8", "the run time's", "in a form not read"],
		]);
	});

	test("the Inputs table: a row a field in the order written, one row for an input with no field; no heads where none was read", () => {
		const bare = fixtureManifest("hand-written");
		expect(renderText(bare)).not.toContain("Inputs");
		const [first] = bare.modules;
		if (first === undefined) throw new Error("no module");
		const flow = { kind: "flow", module: first.name } as const;
		first.flows = [
			{ ...flow, name: "O.b", input: "ReactionInput" },
			{ ...flow, name: "O.a", input: { id: "Schema.String", at: "At" } },
			{ ...flow, name: "O.c", input: {} },
			{ ...flow, name: "O.d" },
		];
		const rows = renderText(bare)
			.split("\n")
			.filter((l) => /^O\.[a-d] /.test(l));
		expect(rows.map((l) => l.split("|").map((c) => c.trim()))).toEqual([
			["O.a", "id", "Schema.String"],
			["O.a", "at", "At"],
			["O.b", "-", "ReactionInput"],
			["O.c", "-", "{}"],
		]);
	});

	test("the Personal data table: a row a marked field of a fact, an input, a payload and a table, and whose it is; no heads where none is marked", () => {
		const bare = fixtureManifest("hand-written");
		expect(renderText(bare)).not.toContain("Personal data");
		const module = bare.modules.find((m) => m.entities.length > 0);
		const [entity] = module?.entities ?? [];
		const table = bare.stores.flatMap((s) => s.tables)[0];
		if (module === undefined || entity === undefined || table === undefined)
			throw new Error("no entity or table");
		const text = { mark: "personal", whose: { of: "starter" } } as const;
		entity.facts = [
			{
				name: "Made",
				marks: {
					by: { mark: "person" },
					text: { mark: "personal", whose: { named: "by" } },
				},
			},
		];
		table.marks = { by: { mark: "person" } };
		module.flows = [
			{
				kind: "flow",
				name: "O.a",
				module: module.name,
				marks: { "queries[].text": text },
				waits: {
					told: {
						answer: "starter",
						marks: { "*": { mark: "personal", whose: { of: "sender" } } },
					},
				},
			},
		];
		const [, block = ""] = renderText(bare).split("Personal data\n");
		const rows = block.slice(0, block.indexOf("\n\n")).split("\n");
		expect(rows.map((l) => l.split("|").map((c) => c.trim()))).toEqual([
			["held by", "at", "field", "whose"],
			[`entity ${entity.name}`, "Made", "by", "names the person"],
			[
				`entity ${entity.name}`,
				"Made",
				"text",
				"personal, of the person in by",
			],
			["flow O.a", "input", "queries[].text", "personal, of the starter"],
			["flow O.a", "wait told", "*", "personal, of the sender"],
			[`table ${table.name}`, "-", "by", "names the person"],
		]);
	});

	test("each opted-out file is one line after the tables: its file, hash's first twelve characters and why", () => {
		const text = renderText({
			...fixtureManifest("hand-written"),
			optOuts: {
				"a/x.ts": { why: "loads a plugin", hash: "ab".repeat(32) },
			},
		});
		expect(text.split("\n").filter((l) => l.startsWith("opted out:"))).toEqual([
			"opted out: a/x.ts abababababab: loads a plugin",
		]);
	});

	test("under each opted-out line, each line the report says its opt-out excuses, and none of another file", () => {
		const text = renderText(
			{
				...fixtureManifest("hand-written"),
				optOuts: {
					"a/x.ts": { why: "loads a plugin", hash: "ab".repeat(32) },
					"a/y.ts": { why: "reads a plugin", hash: "cd".repeat(32) },
				},
			},
			{
				deviations: [],
				unresolved: [],
				undeclaredInUnmanaged: [],
				importsIntoUnmanaged: [],
				excused: [],
				unwritten: [],
				excusedLines: [
					{ file: "a/x.ts", form: "import", text: "import(plugin)" },
					{ file: "a/x.ts", form: "stack", text: "app.register(x)" },
					{ file: "a/y.ts", form: "import", text: "require(name)" },
				],
			},
		);
		const block = text
			.slice(text.indexOf("opted out:"))
			.trimEnd()
			.split("\n\n")[0];
		expect(block?.split("\n")).toEqual([
			"opted out: a/x.ts abababababab: loads a plugin",
			"  excuses import: import(plugin)",
			"  excuses stack: app.register(x)",
			"opted out: a/y.ts cdcdcdcdcdcd: reads a plugin",
			"  excuses import: require(name)",
		]);
	});

	test("each table under heads of its own, printed only when it has a row: no Unmanaged or Config table where nothing is unmanaged or read, a Stores table for each store's engine and tables, a Tables table after it for each table whose columns were read, in the schema's words, a Config table after Unmanaged", () => {
		const text = renderText(fixtureManifest("hand-written"));
		const titles = text
			.trimEnd()
			.split("\n\n")
			.map((block) => block.split("\n")[0]);
		expect(titles).not.toContain("Unmanaged");
		expect(text).toContain(
			"Stores\nstore | engine   | tables\nmain  | postgres | order_fact, order_view\n",
		);
		expect(titles.indexOf("Stores")).toBeGreaterThan(titles.indexOf("Modules"));
		expect(titles).not.toContain("Tables");
		const written = fixtureManifest("hand-written");
		const columned = renderText({
			...written,
			stores: written.stores.map((store) => ({
				...store,
				tables: store.tables.map((t) =>
					t.name === "order_view"
						? {
								...t,
								columns: [
									{ name: "id", type: "String" },
									{ name: "note", type: "String", optional: true },
									{ name: "tags", type: "String", list: true },
								],
							}
						: t,
				),
			})),
		});
		const columnHeads = [...tables(columned).keys()];
		expect(columnHeads.indexOf("Tables")).toBe(
			columnHeads.indexOf("Stores") + 1,
		);
		expect(rowsOf(columned, "Tables")).toEqual([
			["order_view", "main", "id String, note String?, tags String[]"],
		]);
		const partial = renderText(fixtureManifest("partial"));
		expect(partial).toContain("\nUnmanaged\nkind ");
		expect([...tables(partial).keys()]).not.toContain("Config");
		const configured = renderText({
			...fixtureManifest("partial"),
			config: [
				{ name: "DATABASE_URL", secret: true, readBy: ["Database", "Server"] },
				{ name: "PORT", secret: false, readBy: [] },
			],
		});
		const heads = [...tables(configured).keys()];
		expect(heads.indexOf("Config")).toBe(heads.indexOf("Unmanaged") + 1);
		expect(rowsOf(configured, "Config")).toEqual([
			["DATABASE_URL", "secret", "Database, Server"],
			["PORT", "plain", "-"],
		]);
	});

	test("an unmanaged module appears in the unmanaged table and in no other", () => {
		const text = renderText(fixtureManifest("partial"));
		expect(rowsOf(text, "Unmanaged")).toContainEqual([
			"module",
			"Legacy",
			"src/modules/legacy",
		]);
		for (const title of ["Entities", "Modules"]) {
			for (const row of rowsOf(text, title)) {
				expect(row.join(" ")).not.toContain("Legacy");
			}
		}
		expect(count(text, "Legacy")).toBe(1);
	});

	test("a module with one forbidden import shows exactly one ✗, naming imports-legal", () => {
		const { manifest, report } = checked("forbidden-import");
		const text = renderText(manifest, report);
		expect(count(text, "✗")).toBe(1);
		const orders = rowsOf(text, "Modules").find((r) => r[0] === "Orders");
		expect(orders?.at(-1)).toBe(
			"✓ declared, ✓ files-covered, ✗ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated",
		);
	});

	test("a loop between two modules fails imports-legal on the row of each, whichever holds its file, and is no unmanaged row", () => {
		const manifest = fixtureManifest("hand-written");
		const report: CheckReport = {
			deviations: [
				{
					kind: "module-cycle",
					modules: ["Orders", "Pricing"],
					imports: [
						{ from: "Orders", to: "Pricing", files: ["modules/orders/a.ts"] },
						{ from: "Pricing", to: "Orders", files: ["modules/pricing/b.ts"] },
					],
					file: "modules/orders/a.ts",
				},
			],
			unresolved: [],
			undeclaredInUnmanaged: [],
			importsIntoUnmanaged: [],
			excused: [],
			unwritten: [],
		};
		const text = renderText(manifest, report);
		expect(count(text, "✗")).toBe(2);
		for (const name of ["Orders", "Pricing"]) {
			const row = rowsOf(text, "Modules").find((r) => r[0] === name);
			expect(row?.at(-1), name).toContain("✗ imports-legal");
		}
		expect(rowsOf(text, "Unmanaged")).toEqual([]);
	});

	test("a module with one undeclared surface shows exactly one ✗, naming surfaces-declared", () => {
		const { manifest, report } = checked("undeclared-surface");
		const text = renderText(manifest, report);
		expect(count(text, "✗")).toBe(1);
		const orders = rowsOf(text, "Modules").find((r) => r[0] === "Orders");
		expect(orders?.at(-1)).toBe(
			"✓ declared, ✓ files-covered, ✓ imports-legal, ✗ surfaces-declared, ✓ facts-not-mutated",
		);
	});

	test("a surface-ambiguous deviation fails surfaces-declared on the module declaring the surface, even when the sighting's file lies outside it", () => {
		const { manifest, report } = checked("surface-ambiguous");
		const orders = rowsOf(renderText(manifest, report), "Modules").find(
			(r) => r[0] === "Orders",
		);
		expect(orders?.at(-1)).toBe(
			"✓ declared, ✓ files-covered, ✓ imports-legal, ✗ surfaces-declared, ✓ facts-not-mutated",
		);
		const moved: CheckReport = {
			...report,
			deviations: report.deviations.map((d) => ({
				...d,
				file: "providers/trpc/appRouter.ts",
			})),
		};
		const text = renderText(manifest, moved);
		expect(count(text, "✗ surfaces-declared")).toBe(1);
		expect(rowsOf(text, "Unmanaged")).toEqual([]);
	});

	test("a surface-not-found fails surfaces-declared on the module declaring the surface, whatever its file; under no module, an unmanaged row", () => {
		const { manifest, report } = checked("surface-ambiguous");
		const surface = manifest.modules.find((m) => m.name === "Orders")
			?.surfaces[0];
		if (surface === undefined) throw new Error("no surface");
		const text = renderText(manifest, {
			...report,
			deviations: [
				{
					kind: "surface-not-found",
					name: surface.name,
					file: "elsewhere/surfaces.ts",
				},
			],
		});
		expect(count(text, "✗ surfaces-declared")).toBe(1);
		expect(
			rowsOf(text, "Modules")
				.find((r) => r[0] === "Orders")
				?.at(-1),
		).toContain("✗ surfaces-declared");
		const stray = renderText(manifest, {
			...report,
			deviations: [
				{
					kind: "surface-not-found",
					name: "nobody.declares",
					file: "elsewhere/surfaces.ts",
				},
			],
		});
		expect(rowsOf(stray, "Unmanaged")).toContainEqual([
			"surface-not-found",
			"nobody.declares",
			"elsewhere/surfaces.ts",
		]);
	});

	test("a surface-ambiguous under no module is an unmanaged row by its sighted binding", () => {
		const { manifest, report } = checked("surface-ambiguous");
		const stray = renderText(manifest, {
			...report,
			deviations: [
				{
					kind: "surface-ambiguous",
					name: "nobody.declares",
					binding: "http",
					file: "elsewhere/routes.ts",
				},
			],
		});
		expect(rowsOf(stray, "Unmanaged")).toEqual([
			["surface-ambiguous", "nobody.declares (http)", "elsewhere/routes.ts"],
		]);
	});

	test("a module-not-found fails declared on the module declared at its path, the one check that otherwise always passes; with none there, an unmanaged row [kind, module, path]", () => {
		const { manifest, report } = checked("surface-ambiguous");
		const orders = manifest.modules.find((m) => m.name === "Orders");
		if (orders === undefined) throw new Error("no Orders");
		expect(count(renderText(manifest, report), "✗ declared")).toBe(0);
		const text = renderText(manifest, {
			...report,
			deviations: [
				{
					kind: "module-not-found",
					module: "Orders",
					path: `${orders.path}/`,
					file: "psytogen.ts",
				},
				{
					kind: "module-not-found",
					module: "Gone",
					path: "modules/Gone",
					file: "psytogen.ts",
				},
			],
		});
		expect(count(text, "✗ declared")).toBe(1);
		expect(
			rowsOf(text, "Modules")
				.find((r) => r[0] === "Orders")
				?.at(-1),
		).toContain("✗ declared");
		expect(rowsOf(text, "Unmanaged")).toEqual([
			["module-not-found", "Gone", "modules/Gone"],
		]);
	});

	test("the Modules table gains an access column after surfaces only when some surface declares one: each module's declared accesses counted, roles sorted, a zero left out, - for none", () => {
		const base = fixtureManifest("hand-written");
		const header = (text: string) =>
			text
				.split("\n\n")
				.find((b) => b.startsWith("Modules\n"))
				?.split("\n")[1];
		expect(header(renderText(base))).not.toContain("access");
		const surface = (name: string, access?: Access): Surface => ({
			kind: "surface",
			name,
			module: "Orders",
			writes: [],
			...(access === undefined ? {} : { access }),
		});
		const manifest: Manifest = {
			...base,
			modules: base.modules.map((m) =>
				m.name === "Orders"
					? {
							...m,
							surfaces: [
								surface("orders.list", "signed-in"),
								surface("placeOrder", "signed-in"),
								surface("z", "role:b"),
								surface("y", "role:a"),
								surface("w", "anyone"),
								surface("v"),
							],
						}
					: m,
			),
		};
		const text = renderText(manifest);
		expect(header(text)).toMatch(
			/^module +\| layer +\| entities +\| surfaces +\| access +\| pages/,
		);
		const rows = rowsOf(text, "Modules");
		expect(rows.find((r) => r[0] === "Orders")?.[4]).toBe(
			"anyone 1, signed-in 2, role:a 1, role:b 1",
		);
		expect(rows.find((r) => r[0] === "Pricing")?.[4]).toBe("-");
	});

	test("a surface whose service admits fewer than its access is counted apart in the access column, after its access's own count; one whose service admits as many is counted with its access", () => {
		const base = fixtureManifest("hand-written");
		const surface = (
			name: string,
			access: Access,
			offers: string,
		): Surface => ({
			kind: "surface",
			name,
			module: "Orders",
			writes: [],
			access,
			offers,
		});
		const service = (name: string, admits: string) => ({
			kind: "service" as const,
			name,
			module: "Orders",
			file: `src/modules/Orders/services/${name}.ts`,
			services: [],
			gateways: [],
			admits,
		});
		const manifest: Manifest = {
			...base,
			modules: base.modules.map((m) =>
				m.name === "Orders"
					? {
							...m,
							surfaces: [
								surface("orders.purge", "signed-in", "Orders.purge"),
								surface("orders.wipe", "signed-in", "Orders.purge"),
								surface("orders.list", "signed-in", "Orders.list"),
								surface("orders.open", "anyone", "Orders.list"),
							],
							services: [
								service("purge", "role:admin"),
								service("list", "signed-in"),
							],
						}
					: m,
			),
		};
		expect(
			rowsOf(renderText(manifest), "Modules").find(
				(r) => r[0] === "Orders",
			)?.[4],
		).toBe(
			"anyone admits signed-in 1, signed-in 1, signed-in admits role:admin 2",
		);
	});

	test("an unmanaged file under no module is an unmanaged row, not a ✗ on a module of a similar path", () => {
		const { manifest, report } = checked("unmanaged-file");
		const text = renderText(manifest, report);
		expect(count(text, "✗")).toBe(0);
		expect(rowsOf(text, "Unmanaged")).toContainEqual([
			"unmanaged-file",
			"-",
			"modules/orders/stray.ts",
		]);
	});

	test("the entities table has one row per entity across all modules", () => {
		const base = fixtureManifest("hand-written");
		const manifest: Manifest = {
			...base,
			modules: base.modules.map((m) =>
				m.name === "Pricing"
					? {
							...m,
							entities: [
								{
									kind: "entity",
									name: "Price",
									module: "Pricing",
									history: false,
									facts: [],
									tables: [],
								},
								{
									kind: "entity",
									name: "Discount",
									module: "Pricing",
									history: false,
									facts: [],
									tables: [],
								},
							],
						}
					: m,
			),
		};
		const rows = rowsOf(renderText(manifest), "Entities");
		const expected = manifest.modules.flatMap((m) =>
			m.entities.map((e) => [e.name, e.module]),
		);
		expect(expected).toHaveLength(3);
		expect(rows.map((r) => [r[0], r[1]])).toEqual(
			[...expected].sort((a, b) => ((a[0] ?? "") < (b[0] ?? "") ? -1 : 1)),
		);
	});

	test("an entity kept in one of its module's two tables lists only that one", () => {
		const base = fixtureManifest("hand-written");
		const manifest: Manifest = {
			...base,
			modules: base.modules.map((m) => ({
				...m,
				entities: m.entities.map((e) => ({ ...e, tables: ["order_fact"] })),
				surfaces: m.surfaces.map((s) =>
					s.name === "placeOrder" ? { ...s, writes: ["Order"] } : s,
				),
			})),
		};
		expect(manifest.modules[0]?.tables).toEqual(["order_fact", "order_view"]);
		const rows = rowsOf(renderText(manifest), "Entities");
		expect(rows).toEqual([
			["Order", "Orders", "yes", "placeOrder", "OrderList", "order_fact"],
		]);
	});

	test("hand-written with its clean report passes every check", async () => {
		const text = renderText(
			fixtureManifest("hand-written"),
			await cleanReport(),
		);
		expect(count(text, "✗")).toBe(0);
		expect(count(text, "·")).toBe(0);
		const modules = rowsOf(text, "Modules");
		expect(modules).toHaveLength(2);
		for (const row of modules) {
			expect(row.at(-1)).toBe(
				"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated, ✓ page-tools-resolved",
			);
		}
	});

	test("with no report, the four checks that need one print as ·", () => {
		for (const row of rowsOf(
			renderText(fixtureManifest("hand-written")),
			"Modules",
		)) {
			expect(row.at(-1)).toBe(
				"✓ declared, · files-covered, · imports-legal, · surfaces-declared, · facts-not-mutated, · page-tools-resolved",
			);
		}
	});

	test("every deviation in every checker fixture's report appears in a table", () => {
		for (const name of CHECKER_FIXTURES) {
			const { manifest, report } = checked(name);
			const text = renderText(manifest, report);
			const unmanaged = rowsOf(text, "Unmanaged");
			const modules = rowsOf(text, "Modules");
			for (const d of report.deviations) {
				const asRow = unmanaged.some((r) => r[0] === d.kind && r[2] === d.file);
				const asFail = modules.some((r) => {
					const path = manifest.modules.find((m) => m.name === r[0])?.path;
					return (
						path !== undefined &&
						d.file.startsWith(`${path}/`) &&
						(r.at(-1) ?? "").includes(`✗ ${FAILS[d.kind]}`)
					);
				});
				expect(asRow || asFail, `${name}: ${JSON.stringify(d)}`).toBe(true);
			}
		}
	});

	test("an undeclared surface in a file covered by nothing is an unmanaged row", () => {
		const manifest = fixtureManifest("hand-written");
		const report: CheckReport = {
			deviations: [
				{
					kind: "undeclared-surface",
					name: "GET /health",
					binding: "http",
					file: "backend/app.ts",
				},
			],
			unresolved: [],
			undeclaredInUnmanaged: [],
			importsIntoUnmanaged: [],
			excused: [],
			unwritten: [],
		};
		const text = renderText(manifest, report);
		expect(rowsOf(text, "Unmanaged")).toEqual([
			["undeclared-surface", "GET /health (http)", "backend/app.ts"],
		]);
		expect(count(text, "✗")).toBe(0);
	});

	test("a write outside its owner and a surface sighted outside its module fail the checks of the module their file lies under, declared and surfaces-declared; outside any module, each an Unmanaged row naming it", () => {
		const manifest = fixtureManifest("hand-written");
		const report = (file: string): CheckReport => ({
			deviations: [
				{
					kind: "write-outside-owner",
					table: "price",
					op: "update",
					module: "Orders",
					owner: "Pricing",
					file,
				},
				{
					kind: "surface-outside-module",
					name: "pricing.get",
					binding: "trpc",
					module: "Pricing",
					sightedIn: "Orders",
					file,
				},
			],
			unresolved: [],
			undeclaredInUnmanaged: [],
			importsIntoUnmanaged: [],
			excused: [],
			unwritten: [],
		});
		const inOrders = renderText(manifest, report("modules/orders/x.ts"));
		const orders = rowsOf(inOrders, "Modules").find((r) => r[0] === "Orders");
		expect(orders?.at(-1)).toContain("✗ declared");
		expect(orders?.at(-1)).toContain("✗ surfaces-declared");
		expect(count(inOrders, "✗")).toBe(2);
		expect(
			rowsOf(renderText(manifest, report("backend/app.ts")), "Unmanaged"),
		).toEqual([
			["surface-outside-module", "pricing.get (trpc)", "backend/app.ts"],
			["write-outside-owner", "update price (Pricing)", "backend/app.ts"],
		]);
	});

	test("a route registered twice fails declared on the row of the module whose file holds one, and is an Unmanaged row naming the route where no module covers the file", () => {
		const manifest = fixtureManifest("hand-written");
		const report: CheckReport = {
			deviations: [
				{
					kind: "route-registered-twice",
					name: "GET /ping",
					others: ["backend/app.ts"],
					file: "modules/orders/x.ts",
				},
				{
					kind: "route-registered-twice",
					name: "GET /ping",
					others: ["modules/orders/x.ts"],
					file: "backend/app.ts",
				},
			],
			unresolved: [],
			undeclaredInUnmanaged: [],
			importsIntoUnmanaged: [],
			excused: [],
			unwritten: [],
		};
		const text = renderText(manifest, report);
		const orders = rowsOf(text, "Modules").find((r) => r[0] === "Orders");
		expect(orders?.at(-1)).toContain("✗ declared");
		expect(count(text, "✗")).toBe(1);
		expect(rowsOf(text, "Unmanaged")).toEqual([
			["route-registered-twice", "GET /ping", "backend/app.ts"],
		]);
	});

	test("a table-owned-twice at the schema file, of no module, is an Unmanaged row naming the table and its modules, and fails no module's declared", () => {
		const manifest = fixtureManifest("hand-written");
		const report: CheckReport = {
			deviations: [
				{
					kind: "table-owned-twice",
					table: "order_view",
					modules: ["Orders", "Pricing"],
					file: "prisma/schema.prisma",
				},
			],
			unresolved: [],
			undeclaredInUnmanaged: [],
			importsIntoUnmanaged: [],
			excused: [],
			unwritten: [],
		};
		const text = renderText(manifest, report);
		expect(rowsOf(text, "Unmanaged")).toEqual([
			[
				"table-owned-twice",
				"order_view (Orders, Pricing)",
				"prisma/schema.prisma",
			],
		]);
		expect(count(text, "✗")).toBe(0);
	});

	test("a facts-mutated deviation fails facts-not-mutated on the module keeping its table, not the module its file lies under", () => {
		const manifest = fixtureManifest("hand-written");
		const report: CheckReport = {
			deviations: [
				{
					kind: "facts-mutated",
					table: "order_fact",
					op: "delete",
					file: "modules/pricing/erase.ts",
				},
			],
			unresolved: [],
			undeclaredInUnmanaged: [],
			importsIntoUnmanaged: [],
			excused: [],
			unwritten: [],
		};
		const text = renderText(manifest, report);
		expect(count(text, "✗")).toBe(1);
		const modules = rowsOf(text, "Modules");
		expect(modules.find((r) => r[0] === "Orders")?.at(-1)).toBe(
			"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✗ facts-not-mutated, ✓ page-tools-resolved",
		);
		expect(modules.find((r) => r[0] === "Pricing")?.at(-1)).toBe(
			"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated, ✓ page-tools-resolved",
		);
		expect(rowsOf(text, "Unmanaged")).toEqual([]);
	});

	test("a module keeps a table through an entity's tables too; a table no module keeps is an unmanaged row", () => {
		const base = fixtureManifest("hand-written");
		const manifest: Manifest = {
			...base,
			modules: base.modules.map((m) => ({ ...m, tables: [] })),
			stores: base.stores.map((st) => ({
				...st,
				tables: [
					...st.tables,
					{
						kind: "table",
						name: "kept_by_none",
						store: st.name,
						derived: false,
						relations: [],
					},
				],
			})),
		};
		const report: CheckReport = {
			deviations: [
				{
					kind: "facts-mutated",
					table: "kept_by_none",
					op: "cascade",
					file: "prisma/schema.prisma",
				},
				{
					kind: "facts-mutated",
					table: "order_fact",
					op: "update",
					file: "modules/pricing/x.ts",
				},
			],
			unresolved: [],
			undeclaredInUnmanaged: [],
			importsIntoUnmanaged: [],
			excused: [],
			unwritten: [],
		};
		const text = renderText(manifest, report);
		expect(
			rowsOf(text, "Modules")
				.find((r) => r[0] === "Orders")
				?.at(-1),
		).toContain("✗ facts-not-mutated");
		expect(rowsOf(text, "Unmanaged")).toEqual([
			["facts-mutated", "kept_by_none", "prisma/schema.prisma"],
		]);
	});

	test("an exception-unused deviation fails facts-not-mutated on the module keeping its table, else is an unmanaged row; each excused write is one line after the into-unmanaged block", () => {
		const manifest = fixtureManifest("hand-written");
		const report: CheckReport = {
			deviations: [
				{
					kind: "exception-unused",
					table: "order_fact",
					op: "delete",
					file: "modules/pricing/erase.ts",
				},
				{
					kind: "exception-unused",
					table: "kept_by_none",
					op: "cascade",
					file: "prisma/schema.prisma",
				},
			],
			unresolved: [],
			undeclaredInUnmanaged: [],
			importsIntoUnmanaged: [],
			excused: [
				{
					table: "order_fact",
					op: "delete",
					file: "modules/orders/erase.ts",
					why: "erasure of a person's facts on request",
				},
			],
			unwritten: [],
		};
		const text = renderText(manifest, report);
		expect(count(text, "✗")).toBe(1);
		expect(
			rowsOf(text, "Modules")
				.find((r) => r[0] === "Orders")
				?.at(-1),
		).toBe(
			"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✗ facts-not-mutated, ✓ page-tools-resolved",
		);
		expect(rowsOf(text, "Unmanaged")).toEqual([
			["exception-unused", "kept_by_none", "prisma/schema.prisma"],
		]);
		expect(
			text.endsWith(
				"\n\nexcused: order_fact delete modules/orders/erase.ts: erasure of a person's facts on request\n",
			),
		).toBe(true);
		expect(
			count(renderText(manifest, { ...report, excused: [] }), "excused:"),
		).toBe(0);
	});

	test("each read model unwritten is one line after the excused block, and no block without one", () => {
		const manifest = fixtureManifest("hand-written");
		const report: CheckReport = {
			deviations: [],
			unresolved: [],
			undeclaredInUnmanaged: [],
			importsIntoUnmanaged: [],
			excused: [
				{
					table: "order_fact",
					op: "delete",
					file: "modules/orders/erase.ts",
					why: "erasure of a person's facts on request",
				},
			],
			unwritten: [
				{ readModel: "orderSummary", module: "Orders", tables: ["summary"] },
			],
		};
		expect(
			renderText(manifest, report).endsWith(
				"\n\nexcused: order_fact delete modules/orders/erase.ts: erasure of a person's facts on request\n\nunwritten: orderSummary (Orders): no write read on summary\n",
			),
		).toBe(true);
		expect(
			count(renderText(manifest, { ...report, unwritten: [] }), "unwritten:"),
		).toBe(0);
	});

	test("a sighting in unmanaged code is an unmanaged row", () => {
		const { manifest, report } = checked("undeclared-surface");
		expect(rowsOf(renderText(manifest, report), "Unmanaged")).toContainEqual([
			"surface",
			"legacy.ping (http)",
			"legacy/routes.ts",
		]);
	});

	test("each unresolved import prints as one line after the tables", () => {
		const { manifest, report } = checked("forbidden-import");
		const text = renderText(manifest, report);
		expect(
			text.endsWith("\n\nunresolved: providers/db/index.ts -> ./missing.js\n"),
		).toBe(true);
		expect(count(text, "unresolved:")).toBe(1);
	});

	test("each import into unmanaged code prints as one line after the unresolved ones, a listed file's with no parenthesis", () => {
		const { manifest, report } = checked("forbidden-import");
		const text = renderText(manifest, {
			...report,
			importsIntoUnmanaged: [
				{
					file: "modules/orders/index.ts",
					specifier: "../../legacy/old.js",
					target: "legacy/old.ts",
					module: "Legacy",
				},
				{
					file: "modules/orders/index.ts",
					specifier: "../../scripts/seed.js",
					target: "scripts/seed.ts",
					module: null,
				},
			],
		});
		expect(
			text.endsWith(
				[
					"",
					"unresolved: providers/db/index.ts -> ./missing.js",
					"",
					"into unmanaged: modules/orders/index.ts -> ../../legacy/old.js (Legacy)",
					"into unmanaged: modules/orders/index.ts -> ../../scripts/seed.js",
					"",
				].join("\n"),
			),
		).toBe(true);
		expect(count(text, "into unmanaged:")).toBe(2);
		expect(count(renderText(manifest, report), "into unmanaged:")).toBe(0);
	});

	test("the only characters outside ASCII are ✓, ✗ and ·; no line ends in a space", async () => {
		const outputs = [
			...MANIFESTS.map((n) => renderText(fixtureManifest(n))),
			...CHECKER_FIXTURES.map((n) => {
				const { manifest, report } = checked(n);
				return renderText(manifest, report);
			}),
			renderText(fixtureManifest("hand-written"), await cleanReport()),
		];
		for (const text of outputs) {
			const foreign = [...text].filter(
				(ch) => ch > "\u007f" && !["✓", "✗", "·"].includes(ch),
			);
			expect(foreign).toEqual([]);
			expect(text).not.toMatch(/ \n/);
			expect(text.endsWith("\n")).toBe(true);
		}
	});
});

describe("read models", () => {
	const ROOT = fileURLToPath(
		new URL("../fixtures/read-models/", import.meta.url),
	);

	async function rendered(withReport: boolean): Promise<string> {
		const { manifest, settings } = await extract(ROOT, {
			service: "backend",
		});
		if (!withReport) return renderText(manifest);
		const reading = readService(ROOT);
		const report = check({
			manifest,
			tree: readTree(ROOT, { include: settings.include ?? [] }),
			sightings: reading.sightings,
			writes: reading.writes,
		});
		return renderText(
			supply(manifest, { sightings: reading.sightings }),
			report,
		);
	}

	test("a manifest declaring a read model gains the read models column after tables, counted by way, and the read-models-kept check, failed on the declaring module", async () => {
		const text = await rendered(true);
		const header = text.split("\n").find((l) => l.startsWith("module "));
		expect(header?.split(" | ").map((c) => c.trim())).toEqual([
			"module",
			"layer",
			"entities",
			"surfaces",
			"access",
			"pages",
			"tables",
			"read models",
			"checks",
		]);
		expect(rowsOf(text, "Modules")).toEqual([
			[
				"Books",
				"modules",
				"Book",
				"books.list, books.stats, books.add",
				"anyone 1, signed-in 2",
				"-",
				"Shelf, Tally, Summary, Visit",
				"inline 2, after 1, on read 1",
				"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated, ✗ read-models-kept",
			],
		]);
	});

	test("without a report the check prints as unknown", async () => {
		const text = await rendered(false);
		expect(rowsOf(text, "Modules")[0]?.at(-1)).toBe(
			"✓ declared, · files-covered, · imports-legal, · surfaces-declared, · facts-not-mutated, · read-models-kept",
		);
	});

	test("a manifest with no read model prints neither the column nor the check", () => {
		const text = renderText(fixtureManifest("minimal"));
		expect(text.includes("read models")).toBe(false);
		expect(text.includes("read-models-kept")).toBe(false);
	});
});

describe("flows", () => {
	const ROOT = fileURLToPath(new URL("../fixtures/flows/", import.meta.url));

	async function rendered(withReport: boolean): Promise<string> {
		const { manifest, settings } = await extract(ROOT, {
			service: "backend",
		});
		if (!withReport) return renderText(manifest);
		const reading = readService(ROOT);
		const report = check({
			manifest,
			tree: readTree(ROOT, { include: settings.include ?? [] }),
			sightings: reading.sightings,
			writes: reading.writes,
			flows: reading.flows ?? [],
		});
		return renderText(manifest, report);
	}

	test("a manifest declaring a flow gains the flows-declared check, last, failed on the module each undeclared-flow's file lies under", async () => {
		const text = await rendered(true);
		expect(rowsOf(text, "Modules").map((r) => [r[0], r.at(-1)])).toEqual([
			[
				"Order",
				"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated, ✗ flows-declared",
			],
			[
				"Stock",
				"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated, ✗ flows-declared",
			],
		]);
	});

	test("without a report the check prints as unknown", async () => {
		const text = await rendered(false);
		expect(rowsOf(text, "Modules")[0]?.at(-1)).toBe(
			"✓ declared, · files-covered, · imports-legal, · surfaces-declared, · facts-not-mutated, · flows-declared",
		);
	});

	const undeclared = (file: string): CheckReport => ({
		deviations: [{ kind: "undeclared-flow", name: "Books.weed", file }],
		unresolved: [],
		undeclaredInUnmanaged: [],
		importsIntoUnmanaged: [],
		excused: [],
		unwritten: [],
	});

	test("a manifest declaring no flow draws the check when the report holds an undeclared-flow, failed on the module its file lies under", () => {
		const manifest = fixtureManifest("minimal");
		const text = renderText(
			manifest,
			undeclared("src/modules/books/flows/weed.ts"),
		);
		expect(rowsOf(text, "Modules")[0]?.at(-1)).toBe(
			"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated, ✗ flows-declared, ✓ page-tools-resolved",
		);
	});

	test("an undeclared-flow under no declared module is an unmanaged row: kind, name, file", () => {
		const text = renderText(
			fixtureManifest("minimal"),
			undeclared("elsewhere/flows/weed.ts"),
		);
		expect(rowsOf(text, "Unmanaged")).toContainEqual([
			"undeclared-flow",
			"Books.weed",
			"elsewhere/flows/weed.ts",
		]);
		expect(rowsOf(text, "Modules")[0]?.at(-1)).toContain("✓ flows-declared");
	});

	const differs = (file: string): CheckReport => ({
		deviations: [
			{ kind: "wait-unlisted", flow: "Books.weed", wait: "approval", file },
		],
		unresolved: [],
		undeclaredInUnmanaged: [],
		importsIntoUnmanaged: [],
		excused: [],
		unwritten: [],
	});

	test("a wait-unlisted, and a wait-reserved, fails flows-declared on the module its flow's file lies under, drawing the check with no flow declared; under no declared module it is an unmanaged row: kind, <wait> (<flow>), file", () => {
		for (const [kind, wait] of [
			["wait-unlisted", "approval"],
			["wait-reserved", "retry"],
		] as const) {
			const unlisted = (file: string): CheckReport => ({
				...differs(file),
				deviations: [{ kind, flow: "Books.weed", wait, file }],
			});
			const manifest = fixtureManifest("minimal");
			expect(
				rowsOf(
					renderText(manifest, unlisted("src/modules/books/flows/weed.ts")),
					"Modules",
				)[0]?.at(-1),
			).toBe(
				"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated, ✗ flows-declared, ✓ page-tools-resolved",
			);
			const text = renderText(manifest, unlisted("elsewhere/flows/weed.ts"));
			expect(rowsOf(text, "Unmanaged")).toContainEqual([
				kind,
				`${wait} (Books.weed)`,
				"elsewhere/flows/weed.ts",
			]);
			expect(rowsOf(text, "Modules")[0]?.at(-1)).toContain("✓ flows-declared");
		}
	});

	const unanswerable = (file: string): CheckReport => ({
		deviations: [
			{
				kind: "wait-unanswerable",
				flow: "Books.weed",
				wait: "approval",
				answer: "signed-in",
				file,
			},
		],
		unresolved: [],
		undeclaredInUnmanaged: [],
		importsIntoUnmanaged: [],
		excused: [],
		unwritten: [],
	});

	test("a wait-unanswerable is placed as a wait-unlisted: flows-declared failed on its module, drawing the check; under no declared module an unmanaged row: kind, <wait> (<flow>), file", () => {
		const manifest = fixtureManifest("minimal");
		expect(
			rowsOf(
				renderText(manifest, unanswerable("src/modules/books/flows.ts")),
				"Modules",
			)[0]?.at(-1),
		).toBe(
			"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated, ✗ flows-declared, ✓ page-tools-resolved",
		);
		const text = renderText(manifest, unanswerable("elsewhere/flows.ts"));
		expect(rowsOf(text, "Unmanaged")).toContainEqual([
			"wait-unanswerable",
			"approval (Books.weed)",
			"elsewhere/flows.ts",
		]);
		expect(rowsOf(text, "Modules")[0]?.at(-1)).toContain("✓ flows-declared");
	});

	test("a manifest with no flow and a report with no undeclared-flow print no flows-declared", async () => {
		expect(
			renderText(fixtureManifest("minimal")).includes("flows-declared"),
		).toBe(false);
		const { manifest, report } = checked("clean");
		expect(renderText(manifest, report).includes("flows-declared")).toBe(false);
	});
});

describe("page tools", () => {
	const ROOT = fileURLToPath(
		new URL("../fixtures/page-tools/", import.meta.url),
	);

	async function rendered(withReport: boolean): Promise<string> {
		const { manifest, settings, pages } = await extract(ROOT, {
			service: "backend",
		});
		if (!withReport) return renderText(manifest);
		const reading = readService(ROOT);
		const report = check({
			manifest,
			tree: readTree(ROOT, { include: settings.include ?? [] }),
			sightings: reading.sightings,
			writes: reading.writes,
			flows: reading.flows ?? [],
			tools: reading.tools ?? [],
			pageFiles: pages,
		});
		return renderText(manifest, report);
	}

	test("the fixture: page-tools-resolved last, failed on the module listing the page and on the module beside which the page no module lists is declared; no Clients table", async () => {
		const text = await rendered(true);
		expect(rowsOf(text, "Modules").map((r) => [r[0], r.at(-1)])).toEqual([
			[
				"Order",
				"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated, ✗ page-tools-resolved",
			],
			[
				"Stock",
				"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated, ✓ page-tools-resolved",
			],
		]);
		expect(rowsOf(text, "Clients")).toEqual([]);
		expect(rowsOf(text, "Unmanaged")).toEqual([
			["module", "providers", "backend/src/providers"],
		]);
	});

	test("without a report the check prints as unknown", async () => {
		const text = await rendered(false);
		expect(rowsOf(text, "Modules")[0]?.at(-1)).toBe(
			"✓ declared, · files-covered, · imports-legal, · surfaces-declared, · facts-not-mutated, · page-tools-resolved",
		);
	});

	test("no page naming a tool and no page-tool-unknown: no page-tools-resolved", () => {
		const { manifest, report } = checked("clean");
		expect(renderText(manifest).includes("page-tools-resolved")).toBe(false);
		expect(renderText(manifest, report).includes("page-tools-resolved")).toBe(
			false,
		);
	});
});

describe("page streams", () => {
	const ROOT = fileURLToPath(
		new URL("../fixtures/page-streams/", import.meta.url),
	);

	test("the fixture: page-streams-declared last, failed on the module listing the page and on the module beside which the page no module lists is declared; no Clients table", async () => {
		const { manifest, settings, pages } = await extract(ROOT, {
			service: "backend",
		});
		const reading = readService(ROOT);
		const report = check({
			manifest,
			tree: readTree(ROOT, { include: settings.include ?? [] }),
			sightings: reading.sightings,
			writes: reading.writes,
			flows: reading.flows ?? [],
			tools: reading.tools ?? [],
			pageFiles: pages,
		});
		const text = renderText(manifest, report);
		expect(rowsOf(text, "Modules").map((r) => [r[0], r.at(-1)])).toEqual([
			[
				"Order",
				"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated, ✗ flows-declared, ✗ page-streams-declared",
			],
			[
				"Stock",
				"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated, ✓ flows-declared, ✓ page-streams-declared",
			],
		]);
		expect(rowsOf(text, "Clients")).toEqual([]);
		expect(rowsOf(text, "Unmanaged")).toEqual([]);
	});

	test("no page declaring streams and no page-stream-undeclared: no page-streams-declared", () => {
		for (const name of CHECKER_FIXTURES) {
			const { manifest, report } = checked(name);
			expect(renderText(manifest, report), name).not.toContain(
				"page-streams-declared",
			);
		}
	});
});

describe("page renders", () => {
	test("no check is named page-renders-declared: a page's render is read, never declared, and no kind fails such a check", () => {
		for (const name of CHECKER_FIXTURES) {
			const { manifest: m, report } = checked(name);
			expect(renderText(m, report), name).not.toContain(
				"page-renders-declared",
			);
		}
	});
});

describe("page access and the Clients table", () => {
	const ROOT = fileURLToPath(
		new URL("../fixtures/page-access/", import.meta.url),
	);

	async function pageAccess(): Promise<{
		manifest: Manifest;
		report: CheckReport;
	}> {
		const { manifest, settings } = await extract(ROOT, {
			service: "backend",
		});
		const reading = readService(ROOT, {
			clients: manifest.clients.map((c) => ({
				name: c.name,
				path: c.path,
				form: c.form,
			})),
		});
		const report = check({
			manifest,
			tree: readTree(ROOT, { include: settings.include ?? [] }),
			sightings: reading.sightings,
			writes: reading.writes,
			flows: reading.flows ?? [],
			tools: reading.tools ?? [],
			pages: reading.pages,
		});
		return { manifest, report };
	}

	test("the page-access fixture's pages are each read with their access: no deviation, every check passing, and no Clients table", async () => {
		const { manifest, report } = await pageAccess();
		expect(report.deviations).toEqual([]);
		const text = renderText(manifest, report);
		expect(rowsOf(text, "Modules").map((r) => [r[0], r.at(-1)])).toEqual([
			[
				"Order",
				"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated",
			],
			[
				"Paths",
				"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated",
			],
		]);
		expect(tables(text).has("Clients")).toBe(false);
	});

	test("a forbidden import from a client's file fails imports-legal on its Clients row, as the grid places it", async () => {
		const { manifest, report } = await pageAccess();
		const text = renderText(manifest, {
			...report,
			deviations: [
				{
					kind: "forbidden-import",
					file: "site/src/routes.ts",
					specifier: "../../backend/src/modules/Order/module.ts",
					fromLayer: "client",
					toLayer: "modules",
				},
			],
		});
		expect(rowsOf(text, "Clients")).toEqual([
			[
				"site",
				"site",
				"✓ declared, ✓ files-covered, ✗ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated",
			],
			[
				"web",
				"client",
				"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated",
			],
		]);
		expect(rowsOf(text, "Modules")[0]?.at(-1)).not.toContain("✗");
		expect(rowsOf(text, "Unmanaged")).toEqual([]);
	});
});

describe("evals", () => {
	const ROOT = fileURLToPath(new URL("../fixtures/evals/", import.meta.url));

	test("an evals column with each declared eval and its result, and evals-declared failed on the module; with no sightings, the names alone; a no accepted result: line for the eval with none", async () => {
		const { manifest, settings } = await extract(ROOT, {
			service: "backend",
		});
		const tree = readTree(ROOT, { include: settings.include ?? [] });
		const evals = sightEvals(ROOT, manifest, fixtureResults, fixtureCases);
		const report = check({
			manifest,
			tree,
			sightings: [],
			writes: [],
			flows: [],
			evals,
		});
		const text = renderText(manifest, report, evals);
		const header = text.split("\n").find((l) => l.startsWith("module "));
		expect(header?.split(" | ").map((c) => c.trim())).toEqual([
			"module",
			"layer",
			"entities",
			"surfaces",
			"pages",
			"tables",
			"evals",
			"checks",
		]);
		const [row] = rowsOf(text, "Modules");
		expect(row?.[6]).toBe(
			"fulfil (1 case · 4 results · 0 failing), ship (1 case · 2 results · 1 failing), pack (1 case · 1 result · 0 failing), never (no result), ghost (no file), lost (1 case · 1 result · 0 failing), opaque (1 case · 1 result · 0 failing), broken (result unreadable)",
		);
		expect(row?.at(-1)).toBe(
			"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated, ✓ flows-declared, ✗ evals-declared",
		);
		const [bare] = rowsOf(renderText(manifest, report), "Modules");
		expect(bare?.[6]).toBe(
			"fulfil, ship, pack, never, ghost, lost, opaque, broken",
		);
		expect(text.trimEnd().split("\n").at(-1)).toBe(
			"no accepted result: never (Order): no result at backend/src/modules/Order/evals/never/never.json; accept a run with psytogen eval Order.never --accept",
		);
	});

	test("a manifest declaring no eval renders no evals column and no evals-declared check", () => {
		const text = renderText(fixtureManifest("hand-written"));
		expect(text.includes("evals")).toBe(false);
	});
});

describe("entry points", () => {
	const headerOf = (text: string, title: string): string[] => {
		const block = text.split("\n\n").find((b) => b.startsWith(`${title}\n`));
		return (block?.split("\n")[1] ?? "").split(" | ").map((c) => c.trim());
	};
	const point = (name: string, file: string) => ({
		kind: "entrypoint" as const,
		name,
		file,
		values: ["a"],
		types: [],
	});

	test("an entry point under a declared module: the entry points column directly before checks, each module's specifiers joined, - for none", () => {
		const m = fixtureManifest("hand-written");
		const text = renderText({
			...m,
			entryPoints: [
				point("@shop/orders", "modules/orders/index.ts"),
				point("@shop/orders/api", "modules/orders/api.ts"),
			],
		});
		const header = headerOf(text, "Modules");
		expect(header.slice(-2)).toEqual(["entry points", "checks"]);
		const at = header.indexOf("entry points");
		const rows = rowsOf(text, "Modules");
		expect(rows.map((r) => [r[0], r[at]])).toEqual([
			["Orders", "@shop/orders, @shop/orders/api"],
			["Pricing", "-"],
		]);
		expect(rowsOf(text, "Unmanaged").some((r) => r[0] === "entrypoint")).toBe(
			false,
		);
	});

	test("an entry point under no declared module: a row of the Unmanaged table, kind entrypoint, its specifier and its file, and no column", () => {
		const m = fixtureManifest("hand-written");
		const text = renderText({
			...m,
			entryPoints: [
				point("@shop/client", "client/src/index.ts"),
				point("@shop/legacy", "legacy/index.ts"),
			],
		});
		expect(headerOf(text, "Modules")).not.toContain("entry points");
		expect(
			rowsOf(text, "Unmanaged").filter((r) => r[0] === "entrypoint"),
		).toEqual([
			["entrypoint", "@shop/client", "client/src/index.ts"],
			["entrypoint", "@shop/legacy", "legacy/index.ts"],
		]);
	});

	test("no entry point: no column and no row, nothing of the noun written; one under no module leaves every block but Unmanaged byte-equal to the render without it", async () => {
		const m = fixtureManifest("hand-written");
		const report = await cleanReport();
		expect("entryPoints" in m).toBe(false);
		expect(renderText(m)).not.toContain("entry");
		expect(renderText(m, report)).not.toContain("entry");
		const blocks = (text: string) =>
			text.split("\n\n").filter((b) => !b.startsWith("Unmanaged\n"));
		const outside = renderText(
			{ ...m, entryPoints: [point("@shop/legacy", "legacy/index.ts")] },
			report,
		);
		expect(blocks(outside)).toEqual(blocks(renderText(m, report)));
	});
});

describe("templates", () => {
	const HASH = "a".repeat(64);
	const headerOf = (text: string): string[] =>
		(text.split("\n").find((l) => l.startsWith("module ")) ?? "")
			.split(" | ")
			.map((c) => c.trim());

	test("a templates column directly before checks, after entry points: each module's templates by name, <name> (<n> files) when read, else the name, - for none; templates-declared after the others, failed on the module its deviation names", () => {
		const m = fixtureManifest("hand-written");
		const [orders, pricing] = m.modules;
		if (orders === undefined || pricing === undefined)
			throw new Error("fixture");
		const manifest: Manifest = {
			...m,
			modules: [
				{
					...orders,
					templates: [
						{
							kind: "template",
							name: "receipt",
							module: "Orders",
							files: { "a.md": HASH, "b.md": HASH, "c/d.md": HASH },
							hash: HASH,
						},
						{
							kind: "template",
							name: "note",
							module: "Orders",
							files: { "a.md": HASH },
							hash: HASH,
						},
						{
							kind: "template",
							name: "welcome",
							module: "Orders",
						},
					],
				},
				pricing,
			],
			entryPoints: [
				{
					kind: "entrypoint",
					name: "@shop/orders",
					file: "modules/orders/index.ts",
					values: [],
					types: [],
				},
			],
		};
		const report: CheckReport = {
			deviations: [
				{
					kind: "template-hole-unslotted",
					name: "welcome",
					module: "Orders",
					hole: "name",
					file: "modules/orders/templates/welcome/welcome.ts",
				},
			],
			unresolved: [],
			undeclaredInUnmanaged: [],
			importsIntoUnmanaged: [],
			excused: [],
			unwritten: [],
		};
		const text = renderText(manifest, report);
		const header = headerOf(text);
		expect(header.slice(-3)).toEqual(["entry points", "templates", "checks"]);
		const at = header.indexOf("templates");
		const rows = rowsOf(text, "Modules");
		expect(rows.map((r) => [r[0], r[at]])).toEqual([
			["Orders", "receipt (3 files), note (1 file), welcome"],
			["Pricing", "-"],
		]);
		expect(rows.map((r) => r.at(-1))).toEqual([
			"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated, ✓ page-tools-resolved, ✗ templates-declared",
			"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated, ✓ page-tools-resolved, ✓ templates-declared",
		]);
	});

	test("no template declared and none found: no templates column and no templates-declared check, the render byte-equal; a template deviation alone shows the check and no column", async () => {
		const m = fixtureManifest("hand-written");
		const report = await cleanReport();
		expect(renderText(m)).not.toContain("template");
		expect(renderText(m, report)).not.toContain("template");
		const found = renderText(m, {
			...report,
			deviations: [
				{
					kind: "template-hole-unslotted",
					name: "stray",
					module: "Pricing",
					hole: "name",
					file: "modules/pricing/templates/stray/stray.ts",
				},
			],
		});
		expect(headerOf(found)).not.toContain("templates");
		expect(rowsOf(found, "Modules").map((r) => [r[0], r.at(-1)])).toEqual([
			[
				"Orders",
				"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated, ✓ page-tools-resolved, ✓ templates-declared",
			],
			[
				"Pricing",
				"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated, ✓ page-tools-resolved, ✗ templates-declared",
			],
		]);
	});
});

describe("commands", () => {
	const headerOf = (text: string): string[] =>
		(text.split("\n").find((l) => l.startsWith("module ")) ?? "")
			.split(" | ")
			.map((c) => c.trim());
	const empty: Omit<CheckReport, "deviations"> = {
		unresolved: [],
		undeclaredInUnmanaged: [],
		importsIntoUnmanaged: [],
		excused: [],
		unwritten: [],
	};
	function withCommands(): Manifest {
		const m = fixtureManifest("hand-written");
		const [orders, pricing] = m.modules;
		if (orders === undefined || pricing === undefined)
			throw new Error("fixture");
		return {
			...m,
			modules: [
				{
					...orders,
					commands: [
						{ kind: "command", name: "trace", module: "Orders" },
						{ kind: "command", name: "map", module: "Orders", needs: [] },
					],
				},
				pricing,
			],
		};
	}

	test("a commands column directly before checks: each module's commands by name, - for none, and no check of its own; a manifest with none renders no column", () => {
		const text = renderText(withCommands(), { ...empty, deviations: [] });
		const header = headerOf(text);
		expect(header.slice(-2)).toEqual(["commands", "checks"]);
		const at = header.indexOf("commands");
		const rows = rowsOf(text, "Modules");
		expect(rows.map((r) => [r[0], r[at]])).toEqual([
			["Orders", "trace, map"],
			["Pricing", "-"],
		]);
		const plain = fixtureManifest("hand-written");
		const none = renderText(plain, { ...empty, deviations: [] });
		expect(none).not.toContain("commands");
	});

	test("a libraries column directly before checks, after commands: the packages a module's services use, sorted, each once, - for none; a manifest whose services use none renders no column", () => {
		const m = withCommands();
		const [orders, pricing] = m.modules;
		if (orders === undefined || pricing === undefined)
			throw new Error("fixture");
		const svc = (name: string, libraries?: string[]) => ({
			kind: "service" as const,
			name,
			module: "Orders",
			file: `modules/orders/services/${name}.ts`,
			services: [],
			gateways: [],
			...(libraries === undefined ? {} : { libraries }),
		});
		const using = (services: ReturnType<typeof svc>[]): Manifest => ({
			...m,
			modules: [{ ...orders, services }, pricing],
		});
		const text = renderText(
			using([svc("a", ["zod", "date-fns"]), svc("b", ["date-fns"])]),
			{ ...empty, deviations: [] },
		);
		const header = headerOf(text);
		expect(header.slice(-3)).toEqual(["commands", "libraries", "checks"]);
		const at = header.indexOf("libraries");
		expect(rowsOf(text, "Modules").map((r) => [r[0], r[at]])).toEqual([
			["Orders", "date-fns, zod"],
			["Pricing", "-"],
		]);
		expect(renderText(using([svc("a")]), { ...empty, deviations: [] })).toBe(
			renderText(m, { ...empty, deviations: [] }),
		);
	});
});

describe("ports", () => {
	const headerOf = (text: string): string[] =>
		(text.split("\n").find((l) => l.startsWith("module ")) ?? "")
			.split(" | ")
			.map((c) => c.trim());
	const PORTS = fileURLToPath(new URL("../fixtures/ports/", import.meta.url));

	async function portsFixture(): Promise<{
		manifest: Manifest;
		report: CheckReport;
	}> {
		const extracted = await extract(PORTS, { service: "backend" });
		const { include } = extracted.settings;
		const tree = readTree(PORTS, include === undefined ? {} : { include });
		const { reading } = readWith("fastify-trpc", {
			root: PORTS,
			service: "backend",
			tree,
			manifest: extracted.manifest,
			options: {
				server: "backend/src",
				schema: "backend/prisma/schema.prisma",
				packages: [],
			},
		});
		return {
			manifest: supply(extracted.manifest, {
				sightings: reading.sightings,
				pages: reading.pages,
				flows: reading.flows ?? [],
				ports: reading.ports,
			}),
			report: check({
				manifest: extracted.manifest,
				tree,
				sightings: reading.sightings,
				ports: reading.ports,
			}),
		};
	}

	test("the ports column, directly before the evals', entry points', templates' and commands' columns, and the ports-contracted check, last, only when a module holds a port: each module's ports in the order read, - for none; with none the render as before", async () => {
		const m = fixtureManifest("hand-written");
		const report = await cleanReport();
		const plain = renderText(m, report);
		expect(plain).not.toContain("ports-contracted");
		expect(headerOf(plain)).not.toContain("ports");
		const [orders, pricing] = m.modules;
		if (orders === undefined || pricing === undefined)
			throw new Error("fixture");
		const declared: Manifest = {
			...m,
			modules: [
				{
					...orders,
					ports: [
						{
							kind: "port",
							name: "Payments",
							module: "Orders",
							contract: "paymentsContract",
							file: "modules/orders/payments.ts",
							members: [],
							adapters: [],
						},
					],
					commands: [{ kind: "command", name: "trace", module: "Orders" }],
				},
				pricing,
			],
		};
		const text = renderText(declared, report);
		const header = headerOf(text);
		expect(header.slice(-3)).toEqual(["ports", "commands", "checks"]);
		const at = header.indexOf("ports");
		const rows = rowsOf(text, "Modules");
		expect(rows.map((r) => [r[0], r[at]])).toEqual([
			["Orders", "Payments (0 adapters)"],
			["Pricing", "-"],
		]);
		expect(rows.map((r) => r.at(-1)?.split(", ").slice(-2))).toEqual([
			["✓ page-tools-resolved", "✓ ports-contracted"],
			["✓ page-tools-resolved", "✓ ports-contracted"],
		]);
		expect(
			rowsOf(renderText(declared), "Modules").map((r) =>
				r.at(-1)?.split(", ").at(-1),
			),
		).toEqual(["· ports-contracted", "· ports-contracted"]);
	});

	test("a report listing ports-contracted as not run draws it not run in the module's checks and the Ports table, never passed, and a failure it also holds is still drawn failing", async () => {
		const read = await portsFixture();
		const { manifest } = read;
		const report = { ...read.report, deviations: [] };
		const text = renderText(manifest, {
			...report,
			notRun: ["ports-contracted"],
		});
		expect(rowsOf(text, "Ports").map((row) => row[5])).toEqual([
			"· ports-contracted",
			"· ports-contracted",
		]);
		expect(text).not.toContain("✓ ports-contracted");
		const failing = renderText(manifest, {
			...report,
			notRun: ["ports-contracted"],
			deviations: [
				{
					kind: "adapter-uncontracted",
					port: "Mailer",
					contract: "mailerPort.contract",
					adapter: "quiet",
					module: "Shop",
					file: "backend/src/modules/Shop/adapters/mailer/quiet/index.ts",
				},
			],
		});
		expect(rowsOf(failing, "Ports").map((row) => row[5])).toEqual([
			"✗ ports-contracted",
			"· ports-contracted",
		]);
	});

	test("the fixture's text map: Shop's ports, Mailer (2 adapters) and Payments (2 adapters · 1 uncontracted), and ✗ ports-contracted, the uncontracted adapter placed on its own module", async () => {
		const { manifest, report } = await portsFixture();
		const text = renderText(manifest, report);
		expect(headerOf(text)).toEqual([
			"module",
			"layer",
			"entities",
			"surfaces",
			"pages",
			"tables",
			"ports",
			"checks",
		]);
		expect(rowsOf(text, "Modules")).toEqual([
			[
				"Shop",
				"modules",
				"-",
				"-",
				"-",
				"-",
				"Mailer (2 adapters), Payments (2 adapters · 1 uncontracted)",
				"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated, ✗ ports-contracted",
			],
		]);
	});

	test("the Ports table, after Modules, only when a module holds a port: one row per port by name, its interface and members, contract and adapters as read, each adapter ✓ or ✗, and its check", async () => {
		const { manifest, report } = await portsFixture();
		const text = renderText(manifest, report);
		const titles = text
			.trimEnd()
			.split("\n\n")
			.map((block) => block.split("\n")[0]);
		expect(titles.slice(0, 2)).toEqual(["Modules", "Ports"]);
		expect(
			text
				.split("\n\n")
				.find((b) => b.startsWith("Ports"))
				?.split("\n")[1],
		).toMatch(
			/^port +\| module \| interface +\| contract +\| adapters +\| checks$/,
		);
		expect(rowsOf(text, "Ports")).toEqual([
			[
				"Mailer",
				"Shop",
				"backend/src/modules/Shop/ports/mailer.ts · send",
				"mailerPort.contract",
				"console (Shop) ✓, quiet (Shop) ✓",
				"✓ ports-contracted",
			],
			[
				"Payments",
				"Shop",
				"backend/src/modules/Shop/ports/payments.ts · charge",
				"paymentsPort.contract",
				"card (Shop) ✗, fake (Shop) ✓",
				"✗ ports-contracted",
			],
		]);
		const plain = renderText(
			fixtureManifest("hand-written"),
			await cleanReport(),
		);
		expect(
			plain
				.trimEnd()
				.split("\n\n")
				.map((block) => block.split("\n")[0]),
		).not.toContain("Ports");
	});
});

describe("painted on a TTY", () => {
	const BRACKETS: Painter = (text, tone) => `⟦${tone}⟧${text}⟦/⟧`;
	const RECORD: Marks = { holds: "●", fails: "▲", notRun: "○" };
	const painted = (manifest: Manifest, report?: CheckReport): string =>
		renderText(manifest, report, undefined, { paint: BRACKETS, marks: RECORD });
	const visible = (text: string): string =>
		text
			.replace(/⟦[^⟧]*⟧/g, "")
			.replaceAll("●", "✓")
			.replaceAll("▲", "✗")
			.replaceAll("○", "·");
	const withPort = (): Manifest => {
		const m = fixtureManifest("hand-written");
		return {
			...m,
			modules: m.modules.map((mod) =>
				mod.name !== "Orders"
					? mod
					: {
							...mod,
							ports: [
								{
									kind: "port",
									name: "Payments",
									module: "Orders",
									contract: "paymentsContract",
									file: "modules/orders/payments.ts",
									members: [],
									adapters: [
										{
											name: "card",
											module: "Orders",
											file: "modules/orders/card.ts",
											runs: [],
										},
										{
											name: "fake",
											module: "Orders",
											file: "modules/orders/fake.ts",
											runs: ["modules/orders/fake.test.ts"],
										},
									],
								},
							],
						},
			),
		};
	};

	test("the Prices table: a row for each model an adapter prices, one for an adapter priced in code, none for one that prices nothing; no table where none does", async () => {
		const port = withPort();
		const priced: Manifest = {
			...port,
			modules: port.modules.map((mod) => ({
				...mod,
				...(mod.ports === undefined
					? {}
					: {
							ports: mod.ports.map((each) => ({
								...each,
								adapters: [
									{
										...(each.adapters[0] as (typeof each.adapters)[number]),
										rates: [
											{ model: "m-1", price: "1 in · 2 out" },
											{ model: "m-2", price: "priced in code" },
										],
									},
									{
										...(each.adapters[1] as (typeof each.adapters)[number]),
										rates: "in code" as const,
									},
								],
							})),
						}),
			})),
		};
		expect(rowsOf(renderText(priced, await cleanReport()), "Prices")).toEqual([
			["Payments.card", "m-1", "1 in · 2 out"],
			["Payments.card", "m-2", "priced in code"],
			["Payments.fake", "-", "priced in code"],
		]);
		expect(renderText(port, await cleanReport())).not.toContain("Prices");
	});

	test("the painted tables keep the plain widths: every line, its runs' brackets taken out and the marks put back, is the plain line, for each checker fixture, the hand-written fixture with a port, and with no report", async () => {
		const cases: [string, Manifest, CheckReport | undefined][] = [
			...CHECKER_FIXTURES.map((name): [string, Manifest, CheckReport] => {
				const { manifest, report } = checked(name);
				return [name, manifest, report];
			}),
			["hand-written with a port", withPort(), await cleanReport()],
			["hand-written with a port, no report", withPort(), undefined],
		];
		for (const [name, manifest, report] of cases) {
			const plain = renderText(manifest, report);
			const text = painted(manifest, report);
			expect(text, name).not.toBe(plain);
			expect(visible(text).split("\n"), name).toEqual(plain.split("\n"));
		}
	});

	test("each run in its tone: a title bright, a header label; a passing check's mark holds and its name label, a failing check's both fails, an unchecked one's both notRun; an adapter's mark holds or fails; an unmanaged module's or file's kind unmanaged, a deviation's row's fails, a sighting's ink", async () => {
		const clean = painted(withPort(), await cleanReport());
		expect(clean).toContain("⟦bright⟧Modules⟦/⟧\n⟦label⟧module⟦/⟧  | ");
		expect(clean).toContain("⟦holds⟧●⟦/⟧ ⟦label⟧declared⟦/⟧, ");
		expect(clean).toContain("⟦holds⟧●⟦/⟧ ⟦label⟧ports-contracted⟦/⟧");
		expect(clean).toContain(
			"card (Orders) ⟦fails⟧▲⟦/⟧, fake (Orders) ⟦holds⟧●⟦/⟧",
		);
		const unchecked = painted(withPort());
		expect(unchecked).toContain("⟦holds⟧●⟦/⟧ ⟦label⟧declared⟦/⟧, ");
		expect(unchecked).toContain("⟦notRun⟧○ files-covered⟦/⟧");
		expect(unchecked).toContain("⟦notRun⟧○ ports-contracted⟦/⟧");
		const surface = checked("undeclared-surface");
		const failing = painted(surface.manifest, surface.report);
		expect(failing).toContain("⟦fails⟧▲ surfaces-declared⟦/⟧");
		expect(failing).toContain("\n⟦unmanaged⟧module⟦/⟧  | Legacy ");
		expect(failing).toContain("\nsurface | legacy.ping (http) | ");
		const file = checked("unmanaged-file");
		const unmanaged = painted(file.manifest, file.report)
			.trimEnd()
			.split("\n\n")
			.find((block) => block.startsWith("⟦bright⟧Unmanaged⟦/⟧"));
		expect(
			unmanaged
				?.split("\n")
				.slice(2)
				.map((row) => row.split(" | ")[0]?.trimEnd()),
		).toEqual([
			"⟦unmanaged⟧file⟦/⟧",
			"⟦fails⟧unmanaged-file⟦/⟧",
			"⟦unmanaged⟧module⟦/⟧",
		]);
	});
});

describe("the gate and the flows the worker begins", () => {
	test("each module's gate, its gated services and its open ones, and each flow the worker begins; neither table where no gate and no such flow is read", () => {
		const m = fixtureManifest("services");
		const plain = renderText(m);
		expect(rowsOf(plain, "Gate")).toEqual([]);
		expect(rowsOf(plain, "Flows the worker begins")).toEqual([]);
		const text = renderText({
			...m,
			modules: m.modules.map((x) =>
				x.name === "Agent"
					? {
							...x,
							gate: `${x.path}/gate.ts`,
							services: (x.services ?? []).map((v) => ({
								...v,
								gate: v.name === "get" ? "open" : "gated",
							})),
						}
					: x.name === "Document"
						? {
								...x,
								services: (x.services ?? []).map((v) => ({
									...v,
									gate: "gated",
								})),
								flows: (x.flows ?? []).map((f) =>
									f.name === "Document.ingest" ? { ...f, standing: true } : f,
								),
							}
						: x,
			),
		});
		expect(rowsOf(text, "Gate")).toEqual([
			["Agent", "backend/src/modules/Agent/gate.ts", "follow", "get"],
			["Document", "-", "follow, get", "-"],
		]);
		expect(rowsOf(text, "Flows the worker begins")).toEqual([
			["Document.ingest", "Document"],
		]);
	});
});
