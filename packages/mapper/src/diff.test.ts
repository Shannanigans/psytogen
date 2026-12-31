import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import type { CheckOutput } from "./check-output.js";
import {
	type Difference,
	describePortDifference,
	diffManifests,
	diffPorts,
	diffReadings,
	formatPath,
	SIGHTING_WHATS,
	type SightingDifference,
} from "./diff.js";
import { extract } from "./extract.js";
import { canonical, type Manifest } from "./manifest.js";
import type { Step } from "./steps.js";
import type { Flow, WebhookScheme } from "./vocabulary.js";

function read(name: string): unknown {
	return JSON.parse(
		readFileSync(
			new URL(`./fixtures/manifests/${name}`, import.meta.url),
			"utf8",
		),
	);
}

function oracle(name: string): Manifest {
	const parsed = read(name) as Manifest;
	return parsed;
}

const FIXTURE = fileURLToPath(
	new URL("./fixtures/hand-written/", import.meta.url),
);

function supplied(m: Manifest): Manifest {
	const stores = oracle("hand-written.json").stores;
	return {
		...m,
		stores: m.stores.map((s, i) => ({ ...s, tables: stores[i]?.tables ?? [] })),
	};
}

describe("diffManifests", () => {
	test("the extracted manifest against the drifted oracle gives exactly the expected list", async () => {
		const { manifest } = await extract(FIXTURE);
		const expected = read("hand-written-drifted.expected.json") as Difference[];
		expect(
			diffManifests(supplied(manifest), oracle("hand-written-drifted.json")),
		).toEqual(expected);
	});

	test("equal manifests give an empty list", async () => {
		const { manifest } = await extract(FIXTURE);
		expect(
			diffManifests(supplied(manifest), oracle("hand-written.json")),
		).toEqual([]);
		expect(
			diffManifests(oracle("hand-written.json"), oracle("hand-written.json")),
		).toEqual([]);
	});

	test("the reverse direction reports an addition, with before and after swapped", () => {
		const diff = diffManifests(
			oracle("hand-written-drifted.json"),
			oracle("hand-written.json"),
		);
		expect(diff.map((d) => [d.path, d.kind])).toEqual([
			[["modules", "Orders", "surfaces", "placeOrder"], "added"],
			[
				[
					"stores",
					"main",
					"tables",
					"order_fact",
					"relations",
					"0",
					"cardinality",
				],
				"changed",
			],
		]);
		expect(diff[0]).not.toHaveProperty("before");
		expect(diff[1]).toMatchObject({ before: "n-n", after: "1-n" });
	});

	test("named arrays compare by name and distinct strings by value, so reordering is no difference and an insertion is one added", () => {
		const a = oracle("hand-written.json");
		const b = oracle("hand-written.json");
		b.layers.reverse();
		const first = a.modules[0];
		const orders = b.modules[0];
		if (first === undefined || orders === undefined) {
			throw new Error("no module");
		}
		first.imports = ["Pricing"];
		orders.imports = ["Pricing", "Extra"];
		orders.tables.reverse();
		expect(diffManifests(a, b)).toEqual([
			{
				path: ["modules", "Orders", "imports", "Extra"],
				kind: "added",
				after: "Extra",
			},
		]);
	});

	test("a step's fields in another order are the same step: a side with every key sorted, as diff --format json writes it, gives no difference", () => {
		const a = oracle("hand-written.json");
		const orders = a.modules[0];
		if (orders === undefined) throw new Error("no module");
		orders.services = [
			{
				kind: "service",
				name: "place",
				module: orders.name,
				file: "orders/place.ts",
				services: [],
				gateways: [],
				steps: [
					{ kind: "read", text: "ownerOf(id)", line: 3 },
					{
						kind: "if",
						text: "found",
						line: 4,
						steps: [{ kind: "write", text: "orders", line: 5 }],
					},
				] as unknown as Step[],
			},
		];
		expect(diffManifests(a, canonical(a) as Manifest)).toEqual([]);
	});

	test("an ask's shape is a field of its step: the shape changed is that step changed, and nothing else", () => {
		const a = oracle("hand-written.json");
		const b = oracle("hand-written.json");
		const ask = (shape: { name: string; text: string }): Step => ({
			kind: "ask",
			name: "triage",
			text: 'askUntil("triage", model, { turns: 2, shape: Triage })',
			model: "model",
			shape,
		});
		const before = {
			name: "Triage",
			text: "Schema.Struct({ priority: Schema.String })",
		};
		const after = {
			name: "Triage",
			text: 'Schema.Struct({ priority: Schema.Literals(["low", "high"]) })',
		};
		for (const [manifest, shape] of [
			[a, before],
			[b, after],
		] as const) {
			const orders = manifest.modules[0];
			if (orders === undefined) throw new Error("no module");
			orders.flows = [
				{
					kind: "flow",
					name: "Orders.triage",
					module: orders.name,
					steps: [ask(shape)],
				} as Flow,
			];
		}
		const changes = diffManifests(a, b);
		expect(changes.map((c) => [c.kind, c.path.join("/")])).toEqual([
			["removed", "modules/Orders/flows/Orders.triage/steps/0"],
			["added", "modules/Orders/flows/Orders.triage/steps/0"],
		]);
		expect(JSON.stringify(changes)).toContain(JSON.stringify(before));
		expect(JSON.stringify(changes)).toContain(JSON.stringify(after));
	});

	test.each(["fallback", "escalation"] as const)(
		"a model's fallback, and a tool's escalation path, compare by place: its order changed is each place changed, one added one added (%s)",
		(field) => {
			const sides = (
				...chains: ReadonlyArray<Record<string, string[]>>
			): Manifest[] =>
				chains.map((chain) => {
					const manifest = oracle("hand-written.json");
					const orders = manifest.modules[0];
					if (orders === undefined) throw new Error("no module");
					orders.flows = [
						{
							kind: "flow",
							name: "Orders.helper",
							module: orders.name,
							[field]: chain,
						} as Flow,
					];
					return manifest;
				});
			const [a, b, c] = sides(
				{ fast: ["spare", "deep"] },
				{ fast: ["deep", "spare"] },
				{ fast: ["spare", "deep", "last"] },
			) as [Manifest, Manifest, Manifest];
			const at = `modules/Orders/flows/Orders.helper/${field}/fast`;
			expect(
				diffManifests(a, b).map((d) => [d.kind, d.path.join("/"), d.after]),
			).toEqual([
				["changed", `${at}/0`, "deep"],
				["changed", `${at}/1`, "spare"],
			]);
			expect(
				diffManifests(a, c).map((d) => [d.kind, d.path.join("/"), d.after]),
			).toEqual([["added", `${at}/2`, "last"]]);
		},
	);

	test("an agent type's memory: a switch turned is one change at its place, notes and meaning among them", () => {
		const [a, b, c, d] = (
			[
				[20, false, false],
				[false, false, false],
				[false, 10, false],
				[false, 10, true],
			] as const
		).map(([trail, notes, meaning]) => {
			const manifest = oracle("hand-written.json");
			const orders = manifest.modules[0];
			if (orders === undefined) throw new Error("no module");
			orders.flows = [
				{
					kind: "flow",
					name: "Orders.helper",
					module: orders.name,
					memory: {
						recall: 3,
						earlier: 12,
						trail,
						notes,
						...(meaning ? { meaning } : {}),
					},
				} as Flow,
			];
			return manifest;
		}) as [Manifest, Manifest, Manifest, Manifest];
		const moved = (x: Manifest, y: Manifest) =>
			diffManifests(x, y).map((d) => [
				d.kind,
				d.path.join("/"),
				d.before,
				d.after,
			]);
		expect(moved(a, b)).toEqual([
			["changed", "modules/Orders/flows/Orders.helper/memory/trail", 20, false],
		]);
		expect(moved(b, c)).toEqual([
			["changed", "modules/Orders/flows/Orders.helper/memory/notes", false, 10],
		]);
		expect(moved(c, d).map(([kind, path]) => [kind, path])).toEqual([
			["added", "modules/Orders/flows/Orders.helper/memory/meaning"],
		]);
	});

	test("unmanaged files by value: one entry inserted at the front is one added, one taken out one removed (no table is unmanaged)", () => {
		const a = oracle("hand-written.json");
		a.unmanaged.files = ["scripts/seed.ts", "legacy/old.ts", "tools/gone.ts"];
		const b = oracle("hand-written.json");
		b.unmanaged.files = ["tools/new.ts", "scripts/seed.ts", "legacy/old.ts"];
		expect(diffManifests(a, b)).toEqual([
			{
				path: ["unmanaged", "files", "tools/gone.ts"],
				kind: "removed",
				before: "tools/gone.ts",
			},
			{
				path: ["unmanaged", "files", "tools/new.ts"],
				kind: "added",
				after: "tools/new.ts",
			},
		]);
	});

	test("strings with a repeat, and objects without names (relations), stay by index", () => {
		const a = oracle("hand-written.json");
		const b = oracle("hand-written.json");
		const first = a.modules[0];
		const orders = b.modules[0];
		if (first === undefined || orders === undefined) {
			throw new Error("no module");
		}
		first.imports = ["Pricing"];
		orders.imports = ["Pricing", "Pricing"];
		expect(diffManifests(a, b)).toEqual([
			{
				path: ["modules", "Orders", "imports", "1"],
				kind: "added",
				after: "Pricing",
			},
		]);
		const c = structuredClone(a);
		const cFact = c.stores[0]?.tables.find((t) => t.name === "order_fact");
		cFact?.relations.unshift({ to: "order_view", cardinality: "1-1" });
		expect(diffManifests(a, c).map((d) => [d.path, d.kind])).toEqual([
			[
				[
					"stores",
					"main",
					"tables",
					"order_fact",
					"relations",
					"0",
					"cardinality",
				],
				"changed",
			],
			[["stores", "main", "tables", "order_fact", "relations", "1"], "added"],
		]);
	});

	test("a relation's held is a difference at its own path by the same walk: added when a key's relation turns column-held, removed when it turns back", () => {
		const a = oracle("hand-written.json");
		const b = structuredClone(a);
		const relation = b.stores[0]?.tables.find((t) => t.name === "order_fact")
			?.relations[0];
		if (relation === undefined) throw new Error("no relation");
		relation.held = "column";
		const path = [
			"stores",
			"main",
			"tables",
			"order_fact",
			"relations",
			"0",
			"held",
		];
		expect(diffManifests(a, b)).toEqual([
			{ path, kind: "added", after: "column" },
		]);
		expect(diffManifests(b, a)).toEqual([
			{ path, kind: "removed", before: "column" },
		]);
		expect(diffManifests(b, structuredClone(b))).toEqual([]);
	});
});

describe("a name with a dot", () => {
	function withDottedSurface(binding: "trpc" | "mcp"): Manifest {
		const m = oracle("hand-written.json");
		const orders = m.modules.find((x) => x.name === "Orders");
		const surface = orders?.surfaces[0];
		if (surface === undefined) throw new Error("no surface");
		surface.name = "orders.list";
		surface.binding = binding;
		return m;
	}

	test("two manifests differing only in the binding of `orders.list` give one difference, its name one segment", () => {
		expect(
			diffManifests(withDottedSurface("trpc"), withDottedSurface("mcp")),
		).toEqual([
			{
				path: ["modules", "Orders", "surfaces", "orders.list", "binding"],
				kind: "changed",
				before: "trpc",
				after: "mcp",
			},
		]);
	});

	test("formatPath writes a segment holding a dot as a JSON string in brackets", () => {
		expect(
			formatPath(["modules", "Orders", "surfaces", "orders.list", "binding"]),
		).toBe('modules.Orders.surfaces["orders.list"].binding');
	});

	test("formatPath: plain segments joined by dots; brackets, quotes and a first segment", () => {
		expect(formatPath(["modules", "Orders", "layer"])).toBe(
			"modules.Orders.layer",
		);
		expect(formatPath(["a[0]", "b]", 'say "x"', "c"])).toBe(
			'["a[0]"]["b]"]["say \\"x\\""].c',
		);
		expect(
			formatPath(["stores", "main", "tables", "t", "relations", "0"]),
		).toBe("stores.main.tables.t.relations.0");
	});

	test("paths sort segment by segment, a shorter prefix first", () => {
		const a = oracle("hand-written.json");
		const b = oracle("hand-written.json");
		const orders = b.modules.find((x) => x.name === "Orders");
		if (orders === undefined) throw new Error("no module");
		// Chosen so dotted strings would sort differently: `modules.Orders-` before `modules.Orders.layer`.
		b.modules.push({ ...orders, name: "Orders.x", path: "modules/orders-x" });
		b.modules.push({ ...orders, name: "Orders-", path: "modules/orders-" });
		orders.layer = orders.layer === "features" ? "services" : "features";
		expect(diffManifests(a, b).map((d) => d.path)).toEqual([
			["modules", "Orders", "layer"],
			["modules", "Orders-"],
			["modules", "Orders.x"],
		]);
	});
});

function checked(
	parts: {
		sightings?: CheckOutput["sightings"];
		deviations?: CheckOutput["report"]["deviations"];
		unresolved?: CheckOutput["report"]["unresolved"];
		imports?: CheckOutput["report"]["importsIntoUnmanaged"];
		excused?: CheckOutput["report"]["excused"];
		reading?: Partial<NonNullable<CheckOutput["reading"]>> | null;
	} = {},
): CheckOutput {
	return {
		version: 1,
		options: { service: "", include: [], external: [], reader: "fastify-trpc" },
		report: {
			deviations: parts.deviations ?? [],
			unresolved: parts.unresolved ?? [],
			undeclaredInUnmanaged: [],
			importsIntoUnmanaged: parts.imports ?? [],
			excused: parts.excused ?? [],
			unwritten: [],
		},
		sightings: parts.sightings ?? [],
		reading:
			parts.reading === null
				? null
				: {
						pages: [],
						tables: [],
						unresolved: [],
						writes: [],
						...(parts.reading ?? {}),
					},
		coverage: { managed: 0, total: 0, optedOut: 0, modules: [], clients: [] },
	};
}

const READ_A = checked({
	sightings: [
		{
			kind: "surface",
			name: "orders.list",
			binding: "trpc",
			file: "backend/src/router.ts",
		},
		{
			kind: "surface",
			name: "GET /health",
			binding: "http",
			file: "backend/src/app.ts",
		},
	],
	deviations: [{ kind: "unmanaged-file", file: "backend/src/router.ts" }],
	unresolved: [{ file: "backend/src/a.ts", specifier: "./gone" }],
	reading: {
		pages: [
			{
				kind: "page",
				name: "/orders",
				client: "web",
				path: "/orders",
				reads: [],
				tools: [],
				resolved: { expression: "urls.x()", helper: "client/src/urls.ts" },
			},
			{
				kind: "page",
				name: "/",
				client: "admin",
				path: "/",
				reads: [],
				tools: [],
				resolved: { expression: "urls.x()", helper: "client/src/urls.ts" },
			},
		],
		tables: [
			{
				kind: "table",
				name: "Invoice",
				store: "main",
				relations: [],
			},
			{
				kind: "table",
				name: "Order",
				store: "main",
				relations: [],
			},
		],
		writes: [{ table: "Order", op: "create", file: "backend/src/a.ts" }],
	},
});

const READ_B = checked({
	sightings: [
		{
			kind: "surface",
			name: "orders.list",
			binding: "trpc",
			file: "backend/src/orders/router.ts",
		},
		{
			kind: "surface",
			name: "GET /health",
			binding: "http",
			file: "backend/src/app.ts",
		},
		{
			kind: "surface",
			name: "tools.search",
			binding: "mcp",
			file: "backend/src/providers/mcp/tools.ts",
		},
	],
	deviations: [
		{
			kind: "facts-mutated",
			table: "Order",
			op: "delete",
			file: "backend/src/a.ts",
		},
	],
	imports: [
		{
			file: "client/src/x.ts",
			specifier: "../../backend/src/providers/y",
			target: "backend/src/providers/y.ts",
			module: "Providers",
		},
	],
	reading: {
		pages: [
			{
				kind: "page",
				name: "/orders",
				client: "web",
				path: "/orders",
				reads: [],
				tools: [],
				resolved: {
					expression: "paths.orders()",
					helper: "client/src/paths.ts",
				},
			},
			{
				kind: "page",
				name: "/",
				client: "web",
				path: "/",
				reads: [],
				tools: [],
				resolved: { expression: "urls.x()", helper: "client/src/urls.ts" },
			},
		],
		tables: [
			{
				kind: "table",
				name: "Invoice",
				store: "main",
				relations: [{ to: "Order", cardinality: "1-n" }],
			},
			{
				kind: "table",
				name: "Order",
				store: "main",
				relations: [],
			},
			{
				kind: "table",
				name: "Refund",
				store: "main",
				relations: [],
			},
		],
		unresolved: [{ file: "backend/src/db.ts", text: "db.$executeRaw`DELETE`" }],
		writes: [
			{ table: "Order", op: "create", file: "backend/src/a.ts" },
			{ table: "Order", op: "delete", file: "backend/src/a.ts" },
		],
	},
});

const READ_EXPECTED: SightingDifference[] = [
	{
		kind: "removed",
		what: "surface",
		key: "orders.list\u0000trpc",
		file: "backend/src/router.ts",
	},
	{
		kind: "added",
		what: "surface",
		key: "orders.list\u0000trpc",
		file: "backend/src/orders/router.ts",
	},
	{
		kind: "added",
		what: "surface",
		key: "tools.search\u0000mcp",
		file: "backend/src/providers/mcp/tools.ts",
	},
	{ kind: "removed", what: "page", key: "admin\u0000/" },
	{ kind: "added", what: "page", key: "web\u0000/" },
	{ kind: "removed", what: "page", key: "web\u0000/orders" },
	{ kind: "added", what: "page", key: "web\u0000/orders" },
	{ kind: "removed", what: "table", key: "Invoice" },
	{ kind: "added", what: "table", key: "Invoice" },
	{ kind: "added", what: "table", key: "Refund" },
	{
		kind: "added",
		what: "write",
		key: "Order\u0000delete\u0000backend/src/a.ts",
		file: "backend/src/a.ts",
	},
	{
		kind: "added",
		what: "deviation",
		key: "facts-mutated backend/src/a.ts: Order is declared facts but the code calls delete on it",
		file: "backend/src/a.ts",
	},
	{
		kind: "removed",
		what: "deviation",
		key: "unmanaged-file backend/src/router.ts: no declaration covers it",
		file: "backend/src/router.ts",
	},
	{
		kind: "removed",
		what: "unresolved",
		key: "backend/src/a.ts\u0000./gone",
		file: "backend/src/a.ts",
	},
	{
		kind: "added",
		what: "unresolved",
		key: "backend/src/db.ts\u0000db.$executeRaw`DELETE`",
		file: "backend/src/db.ts",
	},
	{
		kind: "added",
		what: "import",
		key: "client/src/x.ts\u0000../../backend/src/providers/y",
		file: "client/src/x.ts",
	},
];

describe("diffReadings", () => {
	test("the hand-written pair gives exactly the hand-written list: every what, a moved file and changed content as one removed and one added", () => {
		expect(diffReadings(READ_A, READ_B)).toEqual(READ_EXPECTED);
	});

	test("two equal check outputs, and two with no reading, give an empty list", () => {
		expect(diffReadings(READ_A, READ_A)).toEqual([]);
		expect(
			diffReadings(checked({ reading: null }), checked({ reading: null })),
		).toEqual([]);
	});

	test("the reverse direction swaps added and removed and keeps the order rule", () => {
		const back = diffReadings(READ_B, READ_A);
		const swapped = READ_EXPECTED.map((d) => ({
			...d,
			kind: d.kind === "added" ? "removed" : "added",
		}));
		expect(new Set(back.map((d) => JSON.stringify(d)))).toEqual(
			new Set(swapped.map((d) => JSON.stringify(d))),
		);
		expect(back.map((d) => [d.what, d.key, d.kind]).slice(0, 2)).toEqual([
			["surface", "orders.list\u0000trpc", "removed"],
			["surface", "orders.list\u0000trpc", "added"],
		]);
		expect(
			back.find(
				(d) => d.key === "orders.list\u0000trpc" && d.kind === "removed",
			)?.file,
		).toBe("backend/src/orders/router.ts");
	});

	test("a reading that is null is the empty lists: against one, all its pages and tables are added", () => {
		const out = diffReadings(
			checked({ reading: null }),
			checked({ reading: READ_B.reading }),
		);
		expect(out.map((d) => [d.kind, d.what, d.key])).toEqual([
			["added", "page", "web\u0000/"],
			["added", "page", "web\u0000/orders"],
			["added", "table", "Invoice"],
			["added", "table", "Order"],
			["added", "table", "Refund"],
			["added", "write", "Order\u0000create\u0000backend/src/a.ts"],
			["added", "write", "Order\u0000delete\u0000backend/src/a.ts"],
			["added", "unresolved", "backend/src/db.ts\u0000db.$executeRaw`DELETE`"],
		]);
	});

	test("items repeated under one key are compared as sets", () => {
		const twice = checked({
			sightings: [READ_A.sightings[0], READ_A.sightings[0]].filter(
				(x) => x !== undefined,
			),
		});
		const once = checked({ sightings: READ_A.sightings.slice(0, 1) });
		expect(diffReadings(twice, once)).toEqual([]);
		expect(diffReadings(once, twice)).toEqual([]);
	});

	test("the checker's unresolved import and the reader's unread text under one key stay two differences", () => {
		const a = checked();
		const b = checked({
			unresolved: [{ file: "backend/src/a.ts", specifier: "x" }],
			reading: { unresolved: [{ file: "backend/src/a.ts", text: "x" }] },
		});
		expect(diffReadings(a, b)).toEqual([
			{
				kind: "added",
				what: "unresolved",
				key: "backend/src/a.ts\u0000x",
				file: "backend/src/a.ts",
			},
			{
				kind: "added",
				what: "unresolved",
				key: "backend/src/a.ts\u0000x",
				file: "backend/src/a.ts",
			},
		]);
	});

	test("an excused write is keyed table, op and file, listed after the writes and before the deviations; a changed why is a removed and an added item under one key", () => {
		const entry = {
			table: "Ledger",
			op: "delete" as const,
			file: "backend/src/erase.ts",
			why: "erasure on request",
		};
		const a = checked({
			deviations: [
				{
					kind: "facts-mutated",
					table: "Ledger",
					op: "delete",
					file: "backend/src/erase.ts",
				},
			],
			reading: { writes: [] },
		});
		const b = checked({
			excused: [entry],
			reading: {
				writes: [
					{ table: "Ledger", op: "delete", file: "backend/src/erase.ts" },
				],
			},
		});
		const key = "Ledger\u0000delete\u0000backend/src/erase.ts";
		expect(diffReadings(a, b)).toEqual([
			{ kind: "added", what: "write", key, file: "backend/src/erase.ts" },
			{ kind: "added", what: "excused", key, file: "backend/src/erase.ts" },
			{
				kind: "removed",
				what: "deviation",
				key: "facts-mutated backend/src/erase.ts: Ledger is declared facts but the code calls delete on it",
				file: "backend/src/erase.ts",
			},
		]);
		const c = checked({ excused: [{ ...entry, why: "another reason" }] });
		expect(diffReadings(checked({ excused: [entry] }), c)).toEqual([
			{ kind: "removed", what: "excused", key, file: "backend/src/erase.ts" },
			{ kind: "added", what: "excused", key, file: "backend/src/erase.ts" },
		]);
		expect(SIGHTING_WHATS.indexOf("excused")).toBe(
			SIGHTING_WHATS.indexOf("write") + 1,
		);
	});
});

describe("access in the diff", () => {
	const sighting = {
		kind: "surface" as const,
		name: "orders.list",
		binding: "trpc" as const,
		file: "backend/src/router.ts",
	};
	const page = {
		kind: "page" as const,
		name: "/orders",
		client: "web",
		path: "/orders",
		reads: [],
		tools: [],
		resolved: { expression: "urls.x()", helper: "client/src/urls.ts" },
	};
	const key = "orders.list\u0000trpc";
	const file = "backend/src/router.ts";

	test("a sighting's changed access, or access for builder, is one removed and one added under its key", () => {
		const anyone = checked({ sightings: [{ ...sighting, access: "anyone" }] });
		const signedIn = checked({
			sightings: [{ ...sighting, access: "signed-in" }],
		});
		const builder = checked({
			sightings: [{ ...sighting, builder: "publicProcedure" }],
		});
		const pair = [
			{ kind: "removed", what: "surface", key, file },
			{ kind: "added", what: "surface", key, file },
		];
		expect(diffReadings(anyone, signedIn)).toEqual(pair);
		expect(diffReadings(builder, anyone)).toEqual(pair);
		expect(diffReadings(anyone, anyone)).toEqual([]);
	});

	test("a read page's changed access is one removed and one added under its key", () => {
		const a = checked({ reading: { pages: [page] } });
		const b = checked({
			reading: { pages: [{ ...page, access: "signed-in" }] },
		});
		expect(diffReadings(a, b).map((d) => [d.kind, d.what, d.key])).toEqual([
			["removed", "page", "web\u0000/orders"],
			["added", "page", "web\u0000/orders"],
		]);
	});

	test("a declared access is a manifest field difference at the surface's access", () => {
		const a = oracle("hand-written.json");
		const b = oracle("hand-written.json");
		const surface = b.modules.find((m) => m.name === "Orders")?.surfaces[0];
		if (surface === undefined) throw new Error("no surface");
		surface.access = "signed-in";
		expect(diffManifests(a, b)).toEqual([
			{
				path: ["modules", "Orders", "surfaces", surface.name, "access"],
				kind: "added",
				after: "signed-in",
			},
		]);
	});
});

describe("read models in the diff", () => {
	test("a write's key gains inline when inline: an inline and an outside write of one table, op and file are two items", () => {
		const outside = {
			table: "Shelf",
			op: "upsert" as const,
			file: "backend/src/a.ts",
		};
		const a = checked({ reading: { writes: [outside] } });
		const b = checked({
			reading: { writes: [outside, { ...outside, inline: true }] },
		});
		expect(diffReadings(a, b)).toEqual([
			{
				kind: "added",
				what: "write",
				key: "Shelf\u0000upsert\u0000backend/src/a.ts\u0000inline",
				file: "backend/src/a.ts",
			},
		]);
		expect(diffReadings(a, a)).toEqual([]);
	});

	test("a read model removed is one difference under its module's readModels, by name", async () => {
		const root = fileURLToPath(
			new URL("../fixtures/read-models/", import.meta.url),
		);
		const { manifest } = await extract(root, { service: "backend" });
		const without: Manifest = JSON.parse(JSON.stringify(manifest));
		const books = without.modules.find((m) => m.name === "Books");
		if (books?.readModels === undefined) throw new Error("no read models");
		books.readModels = books.readModels.filter((r) => r.name !== "Summaries");
		expect(
			diffManifests(manifest, without).map((d) => [d.kind, ...d.path]),
		).toEqual([["removed", "modules", "Books", "readModels", "Summaries"]]);
	});
});

describe("commands in the diff", () => {
	test("a command added and a command's needs changed are their paths under modules.<M>.commands", () => {
		const base = oracle("hand-written.json");
		const [orders, ...rest] = base.modules;
		if (orders === undefined) throw new Error("fixture");
		const trace = (needs: string[]) => ({
			kind: "command" as const,
			name: "trace",
			module: orders.name,
			needs,
		});
		const a: Manifest = {
			...base,
			modules: [
				{
					...orders,
					commands: [trace(["DATABASE_URL"])],
				},
				...rest,
			],
		};
		const b: Manifest = {
			...base,
			modules: [
				{
					...orders,
					commands: [
						trace(["PORT"]),
						{
							kind: "command",
							name: "add.module",
							module: orders.name,
						},
					],
				},
				...rest,
			],
		};
		expect(
			diffManifests(a, b).map((d) =>
				d.kind === "changed"
					? `~ ${formatPath(d.path)}: ${JSON.stringify(d.before)} -> ${JSON.stringify(d.after)}`
					: `${d.kind === "added" ? "+" : "-"} ${formatPath(d.path)}`,
			),
		).toEqual([
			`+ modules.${orders.name}.commands["add.module"]`,
			`- modules.${orders.name}.commands.trace.needs.DATABASE_URL`,
			`+ modules.${orders.name}.commands.trace.needs.PORT`,
		]);
	});

	test("a command sighting is keyed <name>␀<file>, after the surfaces; a changed needs is one removed and one added", () => {
		const file = "packages/cli/src/commands/index.ts";
		const a = checked({
			reading: {
				commands: [
					{ kind: "command", name: "trace", file, needs: ["DATABASE_URL"] },
					{ kind: "command", name: "check", file, needs: [] },
				],
			},
		});
		const b = checked({
			reading: {
				commands: [
					{ kind: "command", name: "trace", file, needs: ["PORT"] },
					{ kind: "command", name: "check", file, needs: [] },
					{ kind: "command", name: "view", file, needs: ["PORT"] },
				],
			},
		});
		expect(SIGHTING_WHATS.indexOf("command")).toBe(
			SIGHTING_WHATS.indexOf("surface") + 1,
		);
		expect(diffReadings(a, b)).toEqual([
			{ kind: "removed", what: "command", key: `trace\u0000${file}`, file },
			{ kind: "added", what: "command", key: `trace\u0000${file}`, file },
			{ kind: "added", what: "command", key: `view\u0000${file}`, file },
		]);
	});
});

describe("gateways in the diff", () => {
	test("a gateway added, a gateway removed, the system it reaches changed and a configuration value it reads added are one line each under modules.<M>.gateways", () => {
		const base = oracle("hand-written.json");
		const gateway = (name: string, config?: string[], reaches = "an API") => ({
			kind: "gateway" as const,
			name,
			module: "Orders",
			file: `modules/orders/gateways/${name}.ts`,
			reaches,
			...(config === undefined ? {} : { config }),
		});
		const withGateways = (...gateways: ReturnType<typeof gateway>[]) => ({
			...base,
			modules: base.modules.map((x) =>
				x.name === "Orders" ? { ...x, gateways } : x,
			),
		});
		expect(
			diffManifests(
				withGateways(gateway("payments", ["KEY"]), gateway("rates")),
				withGateways(
					gateway("origin"),
					gateway("payments", ["KEY", "URL"], "a payments API"),
				),
			).map((d) => `${d.kind} ${formatPath(d.path)}`),
		).toEqual([
			"added modules.Orders.gateways.origin",
			"added modules.Orders.gateways.payments.config.URL",
			"changed modules.Orders.gateways.payments.reaches",
			"removed modules.Orders.gateways.rates",
		]);
	});

	test("a delivery written beside a gateway, and who answers its retry changed, are one line each under the gateway", () => {
		const base = oracle("hand-written.json");
		const sms = (delivery?: { name: string; retry?: string }) => ({
			kind: "gateway" as const,
			name: "sms",
			module: "Orders",
			file: "modules/orders/gateways/sms.ts",
			sends: true,
			...(delivery === undefined ? {} : { delivery }),
		});
		const withGateway = (gateway: ReturnType<typeof sms>) => ({
			...base,
			modules: base.modules.map((x) =>
				x.name === "Orders" ? { ...x, gateways: [gateway] } : x,
			),
		});
		const lines = (a: ReturnType<typeof sms>, b: ReturnType<typeof sms>) =>
			diffManifests(withGateway(a), withGateway(b)).map(
				(d) => `${d.kind} ${formatPath(d.path)}`,
			);
		expect(lines(sms(), sms({ name: "Orders.sms", retry: "anyone" }))).toEqual([
			"added modules.Orders.gateways.sms.delivery",
		]);
		expect(
			lines(
				sms({ name: "Orders.sms", retry: "anyone" }),
				sms({ name: "Orders.sms", retry: "role:admin" }),
			),
		).toEqual(["changed modules.Orders.gateways.sms.delivery.retry"]);
	});

	test("a webhook written beside a gateway, and the route its calls are proven on, are one line each, under the gateway and under the route; its scheme changed is one line under the webhook", () => {
		const base = oracle("hand-written.json");
		const withWebhook = (
			webhook: boolean,
			scheme: WebhookScheme = "standard",
		) => ({
			...base,
			modules: base.modules.map((x) =>
				x.name === "Orders"
					? {
							...x,
							gateways: [
								{
									kind: "gateway" as const,
									name: "payments",
									module: "Orders",
									file: "modules/orders/gateways/payments.ts",
									sends: true,
									...(webhook
										? { webhook: { name: "Orders.payments", scheme } }
										: {}),
								},
							],
							surfaces: [
								...x.surfaces,
								{
									kind: "surface" as const,
									name: "POST /orders/payments",
									module: "Orders",
									binding: "http" as const,
									...(webhook ? { receives: "Orders.payments" } : {}),
								},
							],
						}
					: x,
			),
		});
		expect(
			diffManifests(withWebhook(false), withWebhook(true)).map(
				(d) => `${d.kind} ${formatPath(d.path)}`,
			),
		).toEqual([
			"added modules.Orders.gateways.payments.webhook",
			"added modules.Orders.surfaces.POST /orders/payments.receives",
		]);
		expect(
			diffManifests(withWebhook(true), withWebhook(true, "stripe")).map(
				(d) => `${d.kind} ${formatPath(d.path)}`,
			),
		).toEqual(["changed modules.Orders.gateways.payments.webhook.scheme"]);
	});
});

describe("ports in the diff", () => {
	type Port = NonNullable<Manifest["modules"][number]["ports"]>[number];
	type Adapter = Port["adapters"][number];
	const adapter = (name: string, runs: string[], module = "Shop"): Adapter => ({
		name,
		module,
		file: `shop/${name}.ts`,
		runs,
	});
	const port = (name: string, adapters: Adapter[] = []): Port => ({
		kind: "port",
		name,
		module: "Orders",
		contract: `${name.toLowerCase()}Contract`,
		file: `modules/orders/${name.toLowerCase()}.ts`,
		members: [],
		adapters,
	});
	const withPorts = (...ports: Port[]): Manifest => {
		const m = oracle("hand-written.json");
		return {
			...m,
			modules: m.modules.map((x) =>
				x.name === "Orders" && ports.length > 0 ? { ...x, ports } : x,
			),
		};
	};
	const lines = (a: Manifest, b: Manifest) =>
		diffPorts(a, b).map(
			(d) => `${d.port} (${d.module}) ${describePortDifference(d)}`,
		);
	const checked = (
		deviations: CheckOutput["report"]["deviations"],
		notRun?: string[],
	) =>
		({
			version: 1,
			options: { service: "", include: [], external: [], reader: "none" },
			report: {
				deviations,
				unresolved: [],
				undeclaredInUnmanaged: [],
				importsIntoUnmanaged: [],
				excused: [],
				unwritten: [],
				...(notRun === undefined ? {} : { notRun }),
			},
			sightings: [],
			reading: null,
			coverage: { managed: 0, total: 0, optedOut: 0, modules: [], clients: [] },
		}) as CheckOutput;

	test("a port added, with each adapter it holds, and a port removed: + port, + adapter with its status, - port", () => {
		const card = adapter("card", ["shop/card.test.ts"]);
		expect(
			lines(withPorts(port("Mailer")), withPorts(port("Payments", [card]))),
		).toEqual([
			"Mailer (Orders) - port",
			"Payments (Orders) + port",
			"Payments (Orders) + adapter card (Shop): contracted",
		]);
	});

	test("an adapter added and an adapter removed, by module then name: the added with its status, the removed by its name", () => {
		const a = withPorts(
			port("Payments", [adapter("card", []), adapter("gone", [], "Other")]),
		);
		const b = withPorts(
			port("Payments", [
				adapter("card", []),
				adapter("fake", ["shop/fake.test.ts"]),
				adapter("lost", []),
			]),
		);
		expect(lines(a, b)).toEqual([
			"Payments (Orders) - adapter gone (Other)",
			"Payments (Orders) + adapter fake (Shop): contracted",
			"Payments (Orders) + adapter lost (Shop): uncontracted",
		]);
	});

	test("an adapter's contract status moved, and with both sides' check outputs the port's ports-contracted mark moving with it; a run added that moves no status, no line", () => {
		const a = withPorts(
			port("Payments", [adapter("card", []), adapter("fake", ["x.test.ts"])]),
		);
		const b = withPorts(
			port("Payments", [
				adapter("card", ["shop/card.test.ts"]),
				adapter("fake", ["x.test.ts", "y.test.ts"]),
			]),
		);
		expect(lines(a, b)).toEqual([
			"Payments (Orders) ~ adapter card (Shop): uncontracted -> contracted",
		]);
		const uncontracted = checked([
			{
				kind: "adapter-uncontracted",
				port: "Payments",
				contract: "paymentsContract",
				adapter: "card",
				module: "Shop",
				file: "shop/card.ts",
			},
		]);
		expect(
			diffPorts(a, b, { a: uncontracted, b: checked([]) }).map(
				describePortDifference,
			),
		).toEqual([
			"~ adapter card (Shop): uncontracted -> contracted",
			"ports-contracted ✗ -> ✓",
		]);
		expect(
			diffPorts(a, a, { a: uncontracted, b: uncontracted }).map(
				describePortDifference,
			),
		).toEqual([]);
	});

	test("an adapter's prices moved: a line for each model whose price differs and for no other, one with no price on a side none there; a table on one side alone one line; prices alike, none", () => {
		const priced = (rates: NonNullable<Adapter["rates"]>) =>
			withPorts(port("Payments", [{ ...adapter("card", []), rates }]));
		const beside = { model: "m-2", price: "5 in · 6 out" };
		const read = priced([{ model: "m-1", price: "1 in · 2 out" }, beside]);
		expect(
			lines(read, priced([{ model: "m-1", price: "3 in · 2 out" }, beside])),
		).toEqual([
			"Payments (Orders) ~ adapter card (Shop) rates: m-1 1 in · 2 out -> 3 in · 2 out",
		]);
		const other = priced([{ model: "m-0", price: "1 in · 1 out" }, beside]);
		expect(lines(read, other)).toEqual([
			"Payments (Orders) ~ adapter card (Shop) rates: m-1 1 in · 2 out -> none",
			"Payments (Orders) ~ adapter card (Shop) rates: m-0 none -> 1 in · 1 out",
		]);
		expect(
			diffManifests(read, other).map((d) => [d.kind, d.path.at(-1)]),
		).toEqual([
			["added", "m-0"],
			["removed", "m-1"],
		]);
		expect(lines(read, priced("in code"))).toEqual([
			"Payments (Orders) ~ adapter card (Shop) rates: m-1 1 in · 2 out; m-2 5 in · 6 out -> priced in code",
		]);
		expect(lines(read, read)).toEqual([]);
	});

	test("the interface and the contract moved", () => {
		const read = port("Payments", [adapter("card", [])]);
		const moved: Port = {
			...read,
			file: "modules/orders/pay.ts",
			contract: "chargeContract",
			adapters: [],
		};
		expect(lines(withPorts(read), withPorts(moved))).toEqual([
			"Payments (Orders) ~ interface modules/orders/payments.ts -> modules/orders/pay.ts",
			"Payments (Orders) ~ contract paymentsContract -> chargeContract",
			"Payments (Orders) - adapter card (Shop)",
		]);
	});

	test("the contract renamed and its run gone: the contract moves, the adapter to uncontracted and the mark to ✗; a side whose report lists ports-contracted not run moves no mark", () => {
		const read = port("Payments", [adapter("card", ["shop/card.test.ts"])]);
		const lost: Port = {
			kind: "port",
			name: "Payments",
			module: "Orders",
			contract: "noSuchContract",
			file: "modules/orders/payments.ts",
			members: [],
			adapters: [adapter("card", [])],
		};
		const missing = checked([
			{
				kind: "adapter-uncontracted",
				port: "Payments",
				contract: "noSuchContract",
				adapter: "card",
				module: "Shop",
				file: "modules/orders/card.ts",
			},
		]);
		expect(
			diffPorts(withPorts(read), withPorts(lost), {
				a: checked([]),
				b: missing,
			}).map(describePortDifference),
		).toEqual([
			"~ contract paymentsContract -> noSuchContract",
			"~ adapter card (Shop): contracted -> uncontracted",
			"ports-contracted ✓ -> ✗",
		]);
		expect(
			diffPorts(withPorts(read), withPorts(read), {
				a: checked([], ["ports-contracted"]),
				b: missing,
			}),
		).toEqual([]);
	});

	test("equal manifests, with or without ports, give none", () => {
		const both = withPorts(port("Payments", [adapter("card", [])]));
		expect(diffPorts(both, both)).toEqual([]);
		expect(
			diffPorts(oracle("hand-written.json"), oracle("hand-written.json")),
		).toEqual([]);
	});
});

describe("the request stack in the diff", () => {
	const base = oracle("hand-written.json");
	const entry = (name: string, line: number) => ({
		kind: "mount" as const,
		name,
		file: "backend/src/wiring/server/app.ts",
		line,
	});
	const a: Manifest = {
		...base,
		requestStack: [entry("mountAuth", 10), entry("mountMcp", 11)],
	};

	test("two entries swapped are one removed and one added; a line moved alone is no difference", () => {
		const swapped = {
			...base,
			requestStack: [entry("mountMcp", 10), entry("mountAuth", 11)],
		};
		expect(
			diffManifests(a, swapped).map((d) => `${d.kind} ${formatPath(d.path)}`),
		).toEqual(["removed requestStack.0", "added requestStack.1"]);
		const lower = {
			...base,
			requestStack: [entry("mountAuth", 12), entry("mountMcp", 13)],
		};
		expect(diffManifests(a, lower)).toEqual([]);
	});
});

describe("the gate and the flows the worker begins in the diff", () => {
	const base = oracle("services.json");
	const order = (gate: "gated" | "open", standing: boolean): Manifest => ({
		...base,
		modules: base.modules.map((m) =>
			m.name === "Order"
				? {
						...m,
						services: (m.services ?? []).map((v) =>
							v.name === "get" ? { ...v, gate } : v,
						),
						flows: (m.flows ?? []).map((f) =>
							standing && f.name === "Order.fulfil"
								? { ...f, standing: true as const }
								: f,
						),
					}
				: m,
		),
	});

	test("a service moving from gated to open, and back, is one line under it; a flow becoming standing one under the flow", () => {
		const at = ["modules", "Order", "services", "get", "gate"];
		expect(diffManifests(order("gated", false), order("open", false))).toEqual([
			{ path: at, kind: "changed", before: "gated", after: "open" },
		]);
		expect(diffManifests(order("open", false), order("gated", false))).toEqual([
			{ path: at, kind: "changed", before: "open", after: "gated" },
		]);
		expect(diffManifests(order("open", false), order("open", true))).toEqual([
			{
				path: ["modules", "Order", "flows", "Order.fulfil", "standing"],
				kind: "added",
				after: true,
			},
		]);
	});
});
