import { describe, expect, test } from "vitest";
import type { Sighting } from "./checker.js";
import type { Manifest, ManifestModule } from "./manifest.js";
import type { FlowSighting, HandlerReading } from "./readers/fastify-trpc.js";
import type { PageSighting } from "./readers/pages/index.js";
import { ownSightings, shapeKey, supply, tableResolver } from "./supply.js";
import type { EntryPoint, Page, Surface, Table } from "./vocabulary.js";

const surface = (over: Partial<Surface> & { name: string }): Surface => ({
	kind: "surface",
	module: "Order",
	...over,
});

const manifest = (
	surfaces: Surface[],
	extra: Partial<Manifest> = {},
): Manifest => ({
	version: 3,
	service: { name: "s", path: "backend" },
	layers: [{ kind: "layer", name: "modules", mayImport: [] }],
	clients: [],
	stores: [],
	modules: [
		{
			kind: "module",
			name: "Order",
			path: "backend/src/modules/Order",
			layer: "modules",
			imports: [],
			pages: [],
			tables: [],
			entities: [],
			surfaces,
		},
	],
	unmanaged: { modules: [], files: [] },
	...extra,
});

const sighted = (over: Partial<Sighting> & { name: string }): Sighting => ({
	kind: "surface",
	binding: "trpc",
	file: "backend/src/modules/Order/router.ts",
	...over,
});

const surfacesOf = (m: Manifest) => m.modules.flatMap((x) => x.surfaces);

describe("a surface's binding, shape and access", () => {
	test("each read from the sightings of its name, under its one binding, its file the one they are in; one with none read is absent", () => {
		const m = manifest([
			surface({ name: "order.get" }),
			surface({ name: "GET /order/ping" }),
			surface({ name: "order_get" }),
			surface({ name: "order.gone" }),
		]);
		const supplied = surfacesOf(
			supply(m, {
				sightings: [
					sighted({
						name: "order.get",
						shape: "query · input z.object({ id: z.string() })",
						access: "signed-in",
					}),
					sighted({
						name: "GET /order/ping",
						binding: "http",
						file: "backend/src/modules/Order/routes.ts",
						access: "anyone",
					}),
					sighted({
						name: "order_get",
						binding: "mcp",
						file: "backend/src/providers/mcp/tools.ts",
						builder: "protectedProcedure",
					}),
				],
			}),
		);
		expect(supplied).toEqual([
			surface({
				name: "order.get",
				binding: "trpc",
				shape: "query · input z.object({ id: z.string() })",
				access: "signed-in",
				file: "backend/src/modules/Order/router.ts",
			}),
			surface({
				name: "GET /order/ping",
				binding: "http",
				access: "anyone",
				file: "backend/src/modules/Order/routes.ts",
			}),
			surface({
				name: "order_get",
				binding: "mcp",
				file: "backend/src/providers/mcp/tools.ts",
			}),
			surface({ name: "order.gone" }),
		]);
	});

	test("two sightings that disagree supply nothing of the field, two files no file; a name sighted under two bindings supplies nothing at all", () => {
		const m = manifest([
			surface({ name: "order.get" }),
			surface({ name: "x" }),
		]);
		const supplied = surfacesOf(
			supply(m, {
				sightings: [
					sighted({ name: "order.get", access: "anyone", shape: "query" }),
					sighted({
						name: "order.get",
						file: "backend/src/modules/Order/other.ts",
						access: "signed-in",
						shape: "query",
					}),
					sighted({ name: "x", access: "anyone" }),
					sighted({ name: "x", binding: "mcp", access: "anyone" }),
				],
			}),
		);
		expect(supplied).toEqual([
			surface({ name: "order.get", binding: "trpc", shape: "query" }),
			surface({ name: "x" }),
		]);
	});

	test("with no reading, the manifest itself", () => {
		const m = manifest([surface({ name: "order.get" })]);
		expect(supply(m, undefined)).toBe(m);
	});

	test("ownSightings: each declared surface at its declaration file, under the binding read; one with none read has none", () => {
		const m = manifest([
			surface({ name: "order.get" }),
			surface({ name: "y" }),
		]);
		const supplied = supply(m, { sightings: [sighted({ name: "order.get" })] });
		const file = "backend/src/modules/Order/surfaces.ts";
		expect(
			ownSightings(
				[
					{ name: "order.get", file },
					{ name: "y", file },
				],
				supplied,
			),
		).toEqual([{ kind: "surface", name: "order.get", binding: "trpc", file }]);
	});
});

describe("a surface's writes, read from its handler", () => {
	const ROUTER = "backend/src/modules/Order/router.ts";
	const TOOLS = "backend/src/providers/mcp/tools.ts";
	const table = (name: string): Table => ({
		kind: "table",
		name,
		store: "db",
		derived: false,
		relations: [],
	});
	const entity = (name: string, module: string, tables: string[]) => ({
		kind: "entity" as const,
		name,
		module,
		history: true,
		tables,
	});
	const module = (
		name: string,
		entities: ReturnType<typeof entity>[],
		surfaces: Surface[] = [],
	) => ({
		kind: "module" as const,
		name,
		path: `backend/src/modules/${name}`,
		layer: "modules",
		imports: [],
		pages: [],
		tables: [],
		entities,
		surfaces,
	});
	const declared = (surfaces: Surface[]): Manifest =>
		manifest([], {
			stores: [{ kind: "store", name: "db", engine: "postgres", tables: [] }],
			modules: [
				module("Order", [entity("Order", "Order", ["facts"])], surfaces),
				module("Shop", [
					entity("Cart", "Shop", ["facts"]),
					entity("Till", "Shop", ["tills"]),
				]),
				module("Plain", []),
			],
		});
	const tables = [table("facts"), table("tills"), table("user")];
	const handler = (
		surface: string,
		writes: HandlerReading["writes"],
		over: Partial<HandlerReading> = {},
	): HandlerReading => ({
		surface,
		binding: "trpc",
		file: ROUTER,
		writes,
		reads: [],
		...over,
	});
	const append = (file: string) => ({ append: true as const, file });

	test("an append names the one entity of the module whose file it is in; a table write its table; sorted, each once; [] for a handler that writes nothing", () => {
		const m = supply(
			declared([
				surface({ name: "order.place" }),
				surface({ name: "order.list" }),
			]),
			{
				sightings: [
					sighted({ name: "order.place" }),
					sighted({ name: "order.list" }),
				],
				tables,
				handlers: [
					handler("order.list", []),
					handler("order.place", [
						append("backend/src/modules/Order/commands.ts"),
						append("backend/src/modules/Order/other.ts"),
						{
							table: "user",
							op: "update",
							file: "backend/src/modules/Auth/users.ts",
						},
						{
							table: "facts",
							op: "create",
							file: "backend/src/providers/facts.ts",
						},
					]),
				],
			},
		);
		expect(surfacesOf(m).map((s) => [s.name, s.writes])).toEqual([
			["order.place", ["Order", "facts", "user"]],
			["order.list", []],
		]);
	});

	test("an append in a module with two entities names their tables; in a module with none, in unmanaged code or under nothing, each facts table of the stores; the append's file decides, never the handler's", () => {
		const m = supply(
			declared([
				surface({ name: "order.shop" }),
				surface({ name: "order.plain" }),
				surface({ name: "order.loose" }),
			]),
			{
				sightings: ["order.shop", "order.plain", "order.loose"].map((name) =>
					sighted({ name }),
				),
				tables,
				handlers: [
					handler("order.shop", [append("backend/src/modules/Shop/cart.ts")]),
					handler("order.plain", [append("backend/src/modules/Plain/x.ts")]),
					handler("order.loose", [append("backend/src/providers/store.ts")]),
				],
			},
		);
		expect(surfacesOf(m).map((s) => [s.name, s.writes])).toEqual([
			["order.shop", ["facts", "tills"]],
			["order.plain", ["facts", "tills"]],
			["order.loose", ["facts", "tills"]],
		]);
	});

	test("absent, drawn unchecked: no sighting; a sighting with no entry; a reach that stopped; an append with no facts table to name; no handlers read", () => {
		const surfaces = [
			surface({ name: "order.none" }),
			surface({ name: "GET /sitemap.xml" }),
			surface({ name: "order.stuck" }),
			surface({ name: "order.plain" }),
		];
		const reading = {
			sightings: [
				sighted({
					name: "GET /sitemap.xml",
					binding: "http" as const,
					file: "client/src/seo/sitemap.ts",
				}),
				sighted({ name: "order.stuck" }),
				sighted({ name: "order.plain" }),
			],
			handlers: [
				handler("order.stuck", [], {
					stops: [{ file: ROUTER, text: "repo.save(input)" }],
				}),
				handler("order.plain", [append("backend/src/modules/Plain/x.ts")]),
			],
		};
		const writesOf = (m: Manifest) => surfacesOf(m).map((s) => "writes" in s);
		expect(
			writesOf(
				supply(declared(surfaces), { ...reading, tables: [table("user")] }),
			),
		).toEqual([false, false, false, false]);
		expect(
			writesOf(supply(declared(surfaces), { ...reading, tables })),
		).toEqual([false, false, false, true]);
		const { handlers: _, ...unread } = reading;
		expect(writesOf(supply(declared(surfaces), { ...unread, tables }))).toEqual(
			[false, false, false, false],
		);
	});

	test("an MCP tool's writes are its own entry's; every sighting of a surface needs its entry", () => {
		const m = supply(
			declared([
				surface({ name: "order_place" }),
				surface({ name: "order.twice" }),
			]),
			{
				sightings: [
					sighted({ name: "order_place", binding: "mcp", file: TOOLS }),
					sighted({ name: "order.twice" }),
					sighted({
						name: "order.twice",
						file: "backend/src/modules/Order/admin.ts",
					}),
				],
				tables,
				handlers: [
					handler("order_place", [append("backend/src/modules/Order/x.ts")], {
						binding: "mcp",
						file: TOOLS,
					}),
					handler("order.twice", []),
				],
			},
		);
		expect(surfacesOf(m).map((s) => [s.name, s.writes])).toEqual([
			["order_place", ["Order"]],
			["order.twice", undefined],
		]);
	});
});

describe("a surface's reads, read from its handler", () => {
	const ROUTER = "backend/src/modules/Order/router.ts";
	const JOURNAL = "backend/src/modules/Journal/entity.ts";
	const table = (name: string, derived = false): Table => ({
		kind: "table",
		name,
		store: "db",
		derived,
		relations: [],
	});
	const entity = (name: string, module: string, tables: string[]) => ({
		kind: "entity" as const,
		name,
		module,
		history: true,
		tables,
	});
	const module = (
		name: string,
		entities: ReturnType<typeof entity>[],
		surfaces: Surface[] = [],
		readModels: NonNullable<Manifest["modules"][number]["readModels"]> = [],
	) => ({
		kind: "module" as const,
		name,
		path: `backend/src/modules/${name}`,
		layer: "modules",
		imports: [],
		pages: [],
		tables: [],
		entities,
		surfaces,
		...(readModels.length === 0 ? {} : { readModels }),
	});
	const declared = (bySurfaceModule: Record<string, Surface[]>): Manifest =>
		manifest([], {
			stores: [{ kind: "store", name: "db", engine: "postgres", tables: [] }],
			modules: [
				module(
					"Order",
					[entity("Order", "Order", ["facts"])],
					bySurfaceModule.Order ?? [],
					[
						{
							kind: "readmodel",
							name: "Shelves",
							module: "Order",
							from: ["Order"],
							kept: ["inline"],
							tables: ["Shelf"],
						},
					],
				),
				module(
					"Shop",
					[
						entity("Cart", "Shop", ["facts"]),
						entity("Till", "Shop", ["tills"]),
					],
					bySurfaceModule.Shop ?? [],
				),
				module("Journal", [], bySurfaceModule.Journal ?? []),
				module("Plain", [], bySurfaceModule.Plain ?? []),
			],
		});
	const tables = [
		table("facts"),
		table("tills"),
		table("shelves", true),
		table("visits"),
		{ ...table("user"), stateful: true as const },
	];
	const models = [{ model: "Shelf", table: "shelves" }];
	const handler = (
		surface: string,
		reads: HandlerReading["reads"],
		over: Partial<HandlerReading> = {},
	): HandlerReading => ({
		surface,
		binding: "trpc",
		file: ROUTER,
		writes: [],
		reads,
		...over,
	});
	const journal = (file: string) => ({ journal: true as const, file });
	const readsOf = (m: Manifest) =>
		Object.fromEntries(
			m.modules.flatMap((x) => x.surfaces.map((s) => [s.name, s.reads])),
		);

	test("a table read names the read model keeping its table, by the table's database name, else the table; a journal read in a module with one entity names it; sorted, each once; [] for a handler that reads nothing", () => {
		const m = supply(
			declared({
				Order: [
					surface({ name: "order.get" }),
					surface({ name: "order.list" }),
					surface({ name: "order.ping" }),
				],
			}),
			{
				sightings: ["order.get", "order.list", "order.ping"].map((name) =>
					sighted({ name }),
				),
				tables,
				models,
				handlers: [
					handler("order.get", [
						journal("backend/src/modules/Order/load.ts"),
						journal("backend/src/modules/Order/other.ts"),
					]),
					handler("order.list", [
						{ table: "shelves", file: ROUTER },
						{ table: "visits", file: ROUTER },
						{ table: "shelves", file: "backend/src/modules/Order/q.ts" },
					]),
					handler("order.ping", []),
				],
			},
		);
		expect(readsOf(m)).toEqual({
			"order.get": ["Order"],
			"order.list": ["Shelves", "visits"],
			"order.ping": [],
		});
	});

	test("a journal read in a module declaring no entity is named by the surface's own module: its one entity, its entities' tables when it declares several, each facts table of the stores when it declares none; a read in a module with entities is named by that module, never the surface's", () => {
		const m = supply(
			declared({
				Order: [
					surface({ name: "order.get" }),
					surface({ name: "order.start" }),
				],
				Shop: [surface({ name: "shop.get", module: "Shop" })],
				Plain: [surface({ name: "plain.get", module: "Plain" })],
			}),
			{
				sightings: ["order.get", "order.start", "shop.get", "plain.get"].map(
					(name) => sighted({ name }),
				),
				tables,
				models,
				handlers: [
					handler("order.get", [journal(JOURNAL)]),
					handler("order.start", [
						journal("backend/src/modules/Shop/configuration.ts"),
					]),
					handler("shop.get", [journal(JOURNAL)]),
					handler("plain.get", [journal(JOURNAL)]),
				],
			},
		);
		expect(readsOf(m)).toEqual({
			"order.get": ["Order"],
			"order.start": ["facts", "tills"],
			"shop.get": ["facts", "tills"],
			"plain.get": ["facts", "tills"],
		});
	});

	test("absent, drawn unchecked, where writes is: a reach that stopped; a sighting with no entry; no sighting; no handlers read; and a journal read with no facts table to name", () => {
		const m = declared({
			Plain: [
				surface({ name: "plain.stuck", module: "Plain" }),
				surface({ name: "GET /sitemap.xml", module: "Plain" }),
				surface({ name: "plain.none", module: "Plain" }),
				surface({ name: "plain.loose", module: "Plain" }),
			],
		});
		const reading = {
			sightings: [
				sighted({ name: "plain.stuck" }),
				sighted({
					name: "GET /sitemap.xml",
					binding: "http" as const,
					file: "client/src/seo/sitemap.ts",
				}),
				sighted({ name: "plain.loose" }),
			],
			models,
			handlers: [
				handler("plain.stuck", [{ table: "shelves", file: ROUTER }], {
					stops: [{ file: ROUTER, text: "repo.find(input)" }],
				}),
				handler("plain.loose", [journal("backend/src/providers/store.ts")]),
			],
		};
		const absent = {
			"plain.stuck": undefined,
			"GET /sitemap.xml": undefined,
			"plain.none": undefined,
		};
		expect(readsOf(supply(m, { ...reading, tables: [table("user")] }))).toEqual(
			{ ...absent, "plain.loose": undefined },
		);
		expect(readsOf(supply(m, { ...reading, tables }))).toEqual({
			...absent,
			"plain.loose": ["facts", "tills"],
		});
		const { handlers: _, ...unread } = reading;
		expect(readsOf(supply(m, { ...unread, tables }))).toEqual({
			...absent,
			"plain.loose": undefined,
		});
	});
});

describe("a page's render and access, a flow's waits", () => {
	const read = (
		over: Partial<PageSighting> & { name: string },
	): PageSighting => ({
		kind: "page",
		client: "client/src",
		path: over.name,
		reads: [],
		tools: [],
		...over,
	});

	test("render and access as the page of its name was read on its client, its path from that route; one not read, none of them", () => {
		const declared = (name: string): Page => ({
			kind: "page",
			name,
			client: "web",
			reads: [],
			tools: [],
		});
		const m = manifest([], {
			clients: [
				{
					kind: "client",
					name: "web",
					path: "client",
					layer: "modules",
					form: "ssr",
					pages: [
						declared("home"),
						declared("signIn"),
						declared("about"),
						declared("gone"),
					],
				},
			],
		});
		const pages = supply(m, {
			sightings: [],
			pages: [
				read({
					name: "home",
					path: "/",
					render: "server",
					access: "signed-in",
				}),
				read({
					name: "signIn",
					path: "/sign-in",
					render: "server",
					access: "anyone",
				}),
				read({ name: "about", path: "/about/", render: "static" }),
				read({
					name: "gone",
					client: "site/src",
					path: "/gone",
					access: "anyone",
				}),
			],
		}).clients[0]?.pages;
		expect(pages?.map((p) => [p.name, p.path, p.render, p.access])).toEqual([
			["home", "/", "server", "signed-in"],
			["signIn", "/sign-in", "server", "anyone"],
			["about", "/about/", "static", undefined],
			["gone", undefined, undefined, undefined],
		]);
	});

	test("waits, asks, offers, starts and models read from the flow's own module's sightings, {} when it lists no wait; a sighting in another module's file is not read; asks, offers, starts and models over every own sighting, its waits read or not, two that differ or one stating none supplying nothing (B); and reads the same way, and the file they agree on", () => {
		const base = manifest([]);
		const declared = [
			"Order.ship",
			"Order.plain",
			"Order.lost",
			"Order.split",
			"Order.half",
			"Order.unread",
		];
		const m: Manifest = {
			...base,
			modules: base.modules.map((x) => ({
				...x,
				flows: declared.map((name) => ({
					kind: "flow" as const,
					name,
					module: "Order",
				})),
			})),
		};
		const flow = (
			name: string,
			waits?: FlowSighting["waits"],
			more: Pick<
				FlowSighting,
				"asks" | "offers" | "starts" | "models" | "reads"
			> = {},
			file = name,
		): FlowSighting => ({
			name,
			file: `backend/src/modules/Order/flows/${file}.ts`,
			...(waits === undefined ? {} : { waits }),
			...more,
		});
		const flows = supply(m, {
			sightings: [],
			flows: [
				flow(
					"Order.ship",
					{ retry: { answer: "signed-in" } },
					{
						asks: [{ name: "turn-*", turns: 5 }],
						offers: ["lookup"],
						starts: ["Order.plain"],
						models: ["deep", "fast"],
						reads: ["chunks"],
					},
				),
				flow("Order.plain", {}),
				{
					name: "Order.lost",
					file: "elsewhere/lost.ts",
					waits: {},
					asks: [{ name: "lost" }],
					offers: ["lost"],
					starts: ["Order.lost"],
					models: ["lost"],
					reads: ["lost"],
				},
				flow(
					"Order.split",
					{},
					{
						asks: [{ name: "a" }],
						offers: ["t"],
						starts: ["Order.a"],
						models: ["m"],
					},
					"a",
				),
				flow(
					"Order.split",
					{},
					{
						asks: [{ name: "b" }],
						offers: ["t"],
						starts: ["Order.b"],
						models: ["m"],
					},
					"b",
				),
				flow("Order.half", {}, { asks: [{ name: "a" }] }, "c"),
				flow("Order.half", {}, {}, "d"),
				flow("Order.unread", undefined, { asks: [{ name: "q" }] }),
			],
		}).modules[0]?.flows;
		expect(flows).toEqual([
			{
				kind: "flow",
				name: "Order.ship",
				module: "Order",
				waits: { retry: { answer: "signed-in" } },
				asks: [{ name: "turn-*", turns: 5 }],
				offers: ["lookup"],
				starts: ["Order.plain"],
				models: ["deep", "fast"],
				reads: ["chunks"],
				file: "backend/src/modules/Order/flows/Order.ship.ts",
			},
			{
				kind: "flow",
				name: "Order.plain",
				module: "Order",
				waits: {},
				file: "backend/src/modules/Order/flows/Order.plain.ts",
			},
			{ kind: "flow", name: "Order.lost", module: "Order" },
			{
				kind: "flow",
				name: "Order.split",
				module: "Order",
				waits: {},
				offers: ["t"],
				models: ["m"],
			},
			{ kind: "flow", name: "Order.half", module: "Order", waits: {} },
			{
				kind: "flow",
				name: "Order.unread",
				module: "Order",
				asks: [{ name: "q" }],
				file: "backend/src/modules/Order/flows/Order.unread.ts",
			},
		]);
		expect(flows?.map((f) => Object.keys(f).sort())).toEqual([
			[
				"asks",
				"file",
				"kind",
				"models",
				"module",
				"name",
				"offers",
				"reads",
				"starts",
				"waits",
			],
			["file", "kind", "module", "name", "waits"],
			["kind", "module", "name"],
			["kind", "models", "module", "name", "offers", "waits"],
			["kind", "module", "name", "waits"],
			["asks", "file", "kind", "module", "name"],
		]);
	});
});

describe("an agent's offer of a service on a flow", () => {
	test("named as a surface's offers is: <Module>.<name>, the module covering the service's file, else its name alone; a tool by its name; sorted, each once; two own sightings naming the same service agree, two naming services of one name in two modules' files do not", () => {
		const base = manifest([]);
		const agentTypes = ["Order.triage", "Order.split", "Order.twins"];
		const m: Manifest = {
			...base,
			modules: base.modules.map((x) => ({
				...x,
				flows: agentTypes.map((name) => ({
					kind: "flow" as const,
					name,
					module: "Order",
				})),
			})),
		};
		const LOOKUP = {
			name: "lookup",
			file: "backend/src/modules/Order/services/lookup.ts",
		};
		const flow = (
			name: string,
			offers: NonNullable<FlowSighting["offers"]>,
			file: string,
		): FlowSighting => ({
			name,
			file: `backend/src/modules/Order/flows/${file}.ts`,
			offers,
		});
		const flows = supply(m, {
			sightings: [],
			flows: [
				flow(
					"Order.triage",
					[
						"delegate",
						{ name: "get", file: "backend/src/elsewhere/get.ts" },
						LOOKUP,
						"navigate",
					],
					"triage",
				),
				flow("Order.split", [LOOKUP], "a"),
				flow("Order.split", [LOOKUP], "b"),
				flow("Order.twins", [LOOKUP], "c"),
				flow(
					"Order.twins",
					[{ name: "lookup", file: "backend/src/elsewhere/lookup.ts" }],
					"d",
				),
			],
		}).modules[0]?.flows;
		expect(flows?.map((f) => [f.name, f.offers])).toEqual([
			["Order.triage", ["Order.lookup", "delegate", "get", "navigate"]],
			["Order.split", ["Order.lookup"]],
			["Order.twins", undefined],
		]);
	});
});

describe("shapeKey, the text form a body is compared by", () => {
	test("whitespace outside a string literal and a comma before a closing bracket are set aside; a string literal is kept byte for byte", () => {
		const read =
			"mutation · input z.object({ id: z.string(), from: z .object({ page: z.string(), tools: z.array(z.string()).optional(), }) .optional(), })";
		const declared =
			"mutation · input z.object({ id: z.string(), from: z.object({ page: z.string(), tools: z.array(z.string()).optional() }).optional() })";
		expect(shapeKey(read)).toBe(shapeKey(declared));
		expect(shapeKey('query · input z.enum(["a b", "c"])')).not.toBe(
			shapeKey('query · input z.enum(["ab", "c"])'),
		);
		expect(shapeKey("query · input z.literal('x, )')")).toBe(
			"query·inputz.literal('x, )')",
		);
		expect(shapeKey("query · input Input")).not.toBe(shapeKey("query"));
	});
});

describe("entry points", () => {
	const point: EntryPoint = {
		kind: "entrypoint",
		name: "@s/backend/router",
		file: "backend/src/providers/trpc/router.ts",
		values: [],
		types: ["AppRouter"],
	};

	test("the reading's entry points are set as the manifest's entryPoints, the rest supplied as before", () => {
		const m = manifest([surface({ name: "order.get" })]);
		const sightings = [sighted({ name: "order.get" })];
		const supplied = supply(m, { sightings, entryPoints: [point] });
		expect(supplied.entryPoints).toEqual([point]);
		const { entryPoints: _, ...rest } = supplied;
		expect(rest).toEqual(supply(m, { sightings }));
	});

	test("none read, absent or empty, and no reading: no entryPoints key", () => {
		const m = manifest([surface({ name: "order.get" })]);
		expect("entryPoints" in supply(m, { sightings: [] })).toBe(false);
		expect("entryPoints" in supply(m, { sightings: [], entryPoints: [] })).toBe(
			false,
		);
		expect("entryPoints" in supply(m, undefined)).toBe(false);
	});
});

describe("templates", () => {
	test("each directory read under a module's templates root is its template, with its files, hash and slots, a sighting of another module's supplying nothing to it; with none read, the manifest's templates stand", () => {
		const HASH = "a".repeat(64);
		const declared = (name: string) => ({
			kind: "template" as const,
			name,
			module: "Order",
		});
		const base = manifest([]);
		const [order] = base.modules;
		if (order === undefined) throw new Error("fixture");
		const m: Manifest = {
			...base,
			modules: [
				{
					...order,
					templates: [declared("receipt"), declared("welcome")],
				},
			],
		};
		const read = (
			module: string,
			name: string,
			files: Record<string, string>,
		) => ({
			module,
			name,
			directory: `backend/templates/${name}`,
			files,
			hash: HASH,
			slots: [],
		});
		const supplied = supply(m, {
			sightings: [],
			templates: [
				{ ...read("Order", "receipt", { "body.md": HASH }), slots: ["name"] },
				read("Other", "welcome", { "x.md": HASH }),
				read("Order", "invoice", {}),
			],
		});
		expect(supplied.modules[0]?.templates).toEqual([
			{
				...declared("receipt"),
				files: { "body.md": HASH },
				hash: HASH,
				slots: ["name"],
			},
			{ ...declared("invoice"), files: {}, hash: HASH, slots: [] },
		]);
		expect(supply(m, { sightings: [] }).modules[0]?.templates).toEqual([
			declared("receipt"),
			declared("welcome"),
		]);
	});
});

describe("a module's imports, an entity's facts and an eval's fields", () => {
	const declared = (): Manifest => {
		const base = manifest([]);
		const [order] = base.modules;
		if (order === undefined) throw new Error("fixture");
		const { imports: _, ...bare } = order;
		return {
			...base,
			modules: [
				{
					...bare,
					entities: [
						{
							kind: "entity",
							name: "Order",
							module: "Order",
							history: true,
							tables: [],
						},
					],
					evals: [
						{ kind: "eval", name: "fulfil", module: "Order", flow: "Order.go" },
						{ kind: "eval", name: "ghost", module: "Order", flow: "Order.go" },
					],
				},
				{
					kind: "module",
					name: "Stock",
					path: "backend/src/modules/Stock",
					layer: "modules",
					pages: [],
					tables: [],
					entities: [],
					surfaces: [],
				},
			],
		};
	};
	const fulfil = {
		name: "fulfil",
		module: "Order",
		file: "backend/src/modules/Order/evals/fulfil/fulfil.eval.ts",
		cases: ["recorded"],
		points: [{ name: "after-start", after: "start" }],
		changes: ["none", "fast"],
		pass: { differing: 0 },
		result: null,
	};

	test("with no reading, each module's imports as read (every module, [] for none) and each declared eval's points, changes and pass as its file's; without the third input, the manifest itself", () => {
		const m = declared();
		const supplied = supply(m, undefined, {
			imports: { Order: ["Stock"] },
			evals: [fulfil],
		});
		expect(supplied.modules.map((x) => [x.name, x.imports])).toEqual([
			["Order", ["Stock"]],
			["Stock", []],
		]);
		expect(supplied.modules[0]?.evals?.[0]).toEqual({
			kind: "eval",
			name: "fulfil",
			module: "Order",
			flow: "Order.go",
			cases: ["recorded"],
			points: [{ name: "after-start", after: "start" }],
			changes: ["none", "fast"],
			pass: { differing: 0 },
		});
		expect(supplied.modules[0]?.entities[0]).not.toHaveProperty("facts");
		expect(supply(m, undefined)).toBe(m);
	});

	test("each module takes, from each of its files importing another module's file, those files, tests never counted", () => {
		const m = manifest([surface({ name: "order.add" })], {
			modules: [
				...manifest([surface({ name: "order.add" })]).modules,
				{
					kind: "module",
					name: "Database",
					path: "backend/src/providers/database",
					layer: "modules",
					pages: [],
					tables: [],
					entities: [],
					surfaces: [],
				},
			],
		});
		const order = (f: string) => `backend/src/modules/Order/${f}`;
		const db = "backend/src/providers/database/client.ts";
		const files = [
			{
				file: order("router.ts"),
				module: "Order",
				target: db,
				into: "Database",
			},
			{
				file: order("repository.ts"),
				module: "Order",
				target: db,
				into: "Database",
			},
			{
				file: order("router.test.ts"),
				module: "Order",
				target: db,
				into: "Database",
			},
			{
				file: order("router.ts"),
				module: "Order",
				target: db,
				into: "Database",
			},
			{ file: db, module: "Database", target: order("rule.ts"), into: "Order" },
		];
		const supplied = supply(m, undefined, { imports: {}, evals: [], files });
		expect(supplied.modules.map((x) => [x.name, x.takes])).toEqual([
			["Order", { [order("repository.ts")]: [db], [order("router.ts")]: [db] }],
			["Database", { [db]: [order("rule.ts")] }],
		]);
		const web = {
			kind: "client" as const,
			name: "web",
			path: "clients/web",
			layer: "client",
			form: "spa" as const,
			pages: [],
		};
		const app = "clients/web/src/app.tsx";
		const clientFiles = [
			{ file: app, client: "web", target: db, into: "Database" },
			{ file: app, client: "web", target: db, into: "Database" },
			{
				file: "clients/web/src/app.test.tsx",
				client: "web",
				target: db,
				into: "Database",
			},
			{
				file: "clients/admin/src/app.tsx",
				client: "admin",
				target: db,
				into: "Database",
			},
		];
		const withClient = supply({ ...m, clients: [web] }, undefined, {
			imports: {},
			evals: [],
			files,
			clientFiles,
		});
		expect(withClient.clients.map((c) => [c.name, c.takes])).toEqual([
			["web", { [app]: [db] }],
		]);
	});

	test("with a reading, each entity's facts are the facts unit's of its module and name, each at its kind's version where its module's versions were read", () => {
		const supplied = supply(
			declared(),
			{
				sightings: [],
				facts: [
					{
						module: "Order",
						entity: "Order",
						file: "backend/src/modules/Order/facts.ts",
						facts: [
							{
								name: "OrderCreated",
								fields: [{ name: "id", type: "Schema.String" }],
							},
							{ name: "OrderShipped" },
						],
					},
					{
						module: "Stock",
						entity: "Order",
						file: "backend/src/modules/Stock/facts.ts",
						facts: [{ name: "Elsewhere", fields: [] }],
					},
				],
			},
			{
				imports: {},
				evals: [],
				evolution: [
					{
						module: "Order",
						file: "backend/src/modules/Order/facts.ts",
						versions: { OrderShipped: 2 },
						upcast: ["OrderShipped@1"],
					},
				],
			},
		);
		expect(supplied.modules[0]?.entities[0]?.facts).toEqual([
			{
				name: "OrderCreated",
				version: 1,
				fields: [{ name: "id", type: "Schema.String" }],
			},
			{ name: "OrderShipped", version: 2 },
		]);
	});

	test("a field not read stays absent: an eval with no file, a side its file does not state, an entity no facts were read for", () => {
		const { pass: _, changes: __, ...partial } = fulfil;
		const supplied = supply(
			declared(),
			{ sightings: [] },
			{ imports: {}, evals: [partial] },
		);
		const [read, ghost] = supplied.modules[0]?.evals ?? [];
		expect(read).toEqual({
			kind: "eval",
			name: "fulfil",
			module: "Order",
			flow: "Order.go",
			cases: ["recorded"],
			points: [{ name: "after-start", after: "start" }],
		});
		expect(ghost).toEqual({
			kind: "eval",
			name: "ghost",
			module: "Order",
			flow: "Order.go",
		});
		expect(supplied.modules[0]?.entities[0]).not.toHaveProperty("facts");
	});
});

describe("a module's commands, read from its registry", () => {
	const command = (name: string) => ({
		kind: "command" as const,
		name,
		module: "Order",
	});
	const REGISTRY = "backend/src/modules/Order/commands/index.ts";
	const LIST = {
		name: "list",
		file: "backend/src/modules/Order/services/list.ts",
	};

	test("each name sighted in a file its module covers is one command, its needs, offers and file those every sighting of the name agrees on; another module's registry supplies nothing to it; no sighting, no commands key", () => {
		const base = manifest([]);
		const billing = {
			...base.modules[0],
			name: "Billing",
			path: "backend/src/modules/Billing",
		} as ManifestModule;
		const supplied = supply(
			{ ...base, modules: [...base.modules, billing] },
			{
				sightings: [],
				commands: [
					{ kind: "command", name: "dump", file: REGISTRY, needs: ["A", "B"] },
					{
						kind: "command",
						name: "list",
						file: REGISTRY,
						needs: [],
						offers: LIST,
					},
					{ kind: "command", name: "split", file: REGISTRY, needs: ["A"] },
					{
						kind: "command",
						name: "split",
						file: REGISTRY,
						needs: ["B"],
						offers: LIST,
					},
					{ kind: "command", name: "serve", file: REGISTRY },
					{
						kind: "command",
						name: "gone",
						file: "backend/src/elsewhere/commands/index.ts",
						needs: [],
					},
					{
						kind: "command",
						name: "bill",
						file: "backend/src/modules/Billing/commands/index.ts",
						needs: [],
					},
				],
			},
		);
		expect(supplied.modules[0]?.commands).toEqual([
			{ ...command("dump"), needs: ["A", "B"], file: REGISTRY },
			{ ...command("list"), needs: [], offers: "Order.list", file: REGISTRY },
			{ ...command("split"), file: REGISTRY },
			{ ...command("serve"), file: REGISTRY },
		]);
		expect(supplied.modules[1]?.commands).toEqual([
			{
				kind: "command",
				name: "bill",
				module: "Billing",
				needs: [],
				file: "backend/src/modules/Billing/commands/index.ts",
			},
		]);
		expect(
			"commands" in (supply(manifest([]), { sightings: [] }).modules[0] ?? {}),
		).toBe(false);
	});
});

describe("a module's ports, read in place", () => {
	const base = manifest([]);
	const adapters = [
		{
			name: "fake",
			module: "Order",
			file: "backend/src/modules/Order/adapters/payments/fake/index.ts",
			runs: ["backend/src/modules/Order/adapters/payments/fake/index.test.ts"],
		},
	];
	const file = "backend/src/modules/Order/ports/payments.ts";

	test("each port read under a module is its port: its file as interface and contract file, the contract's form a function, its adapters, members, variable and gateways, each <Module>.<name>; another module's supplies nothing to it", () => {
		const supplied = supply(base, {
			sightings: [],
			ports: [
				{
					name: "payments",
					module: "Order",
					file,
					contract: "paymentsPort.contract",
					members: ["charge"],
					adapters,
					variable: "ORDER_PAYMENTS",
					gateways: [
						{
							name: "charge",
							file: "backend/src/modules/Order/gateways/payments.ts",
						},
					],
				},
				{
					name: "clock",
					module: "Other",
					file: "backend/src/modules/Other/ports/clock.ts",
					contract: "clockPort.contract",
					members: [],
					adapters: [],
				},
			],
		});
		expect(supplied.modules[0]?.ports).toEqual([
			{
				kind: "port",
				name: "payments",
				module: "Order",
				contract: "paymentsPort.contract",
				file,
				adapters,
				members: ["charge"],
				variable: "ORDER_PAYMENTS",
				gateways: ["Order.charge"],
			},
		]);
	});

	test("with no ports read, or no reading, a module has none", () => {
		expect(supply(base, { sightings: [] }).modules[0]?.ports).toBeUndefined();
		expect(supply(base, undefined).modules[0]?.ports).toBeUndefined();
	});
});

describe("the tables, read from the schema", () => {
	const read = (
		name: string,
		store = "db",
		relations: Table["relations"] = [],
	): Table => ({ kind: "table", name, store, derived: false, relations });
	const declared = (): Manifest =>
		manifest([], {
			stores: [
				{ kind: "store", name: "db", engine: "postgres", tables: [] },
				{ kind: "store", name: "other", engine: "postgres", tables: [] },
			],
			modules: [
				{
					kind: "module",
					name: "Order",
					path: "backend/src/modules/Order",
					layer: "modules",
					imports: [],
					pages: [],
					tables: ["totals"],
					entities: [
						{
							kind: "entity",
							name: "Order",
							module: "Order",
							history: true,
							tables: ["Fact", "both"],
						},
					],
					surfaces: [],
					readModels: [
						{
							kind: "readmodel",
							name: "totals",
							module: "Order",
							from: ["Order"],
							kept: ["inline"],
							tables: ["totals", "both"],
						},
					],
				},
			],
		});

	test("every table the reading's, on the store its datasource names, in the schema's order: derived by a read model's tables (one an entity names too), facts by an entity's (a model's name resolved to its table), stateful the rest; relations as read; settings.exceptions on its table", () => {
		const m = supply(declared(), {
			sightings: [],
			tables: [
				read("facts"),
				read("user", "db", [{ to: "session", cardinality: "1-n" }]),
				read("totals"),
				read("both"),
				read("session"),
				read("elsewhere", "other"),
			],
			models: [
				{ model: "Fact", table: "facts" },
				{ model: "User", table: "user" },
			],
			exceptions: [
				{
					table: "Fact",
					op: "delete",
					file: "backend/src/erase.ts",
					why: "erasure",
				},
			],
		});
		expect(m.stores.map((s) => s.tables)).toEqual([
			[
				{
					...read("facts"),
					exceptions: [
						{ op: "delete", file: "backend/src/erase.ts", why: "erasure" },
					],
				},
				{
					...read("user", "db", [{ to: "session", cardinality: "1-n" }]),
					stateful: true,
				},
				{ ...read("totals"), derived: true },
				{ ...read("both"), derived: true },
				{ ...read("session"), stateful: true },
			],
			[{ ...read("elsewhere", "other"), stateful: true }],
		]);
	});

	test("no reading, or a reading with no tables: no table, as extracted", () => {
		expect(supply(declared(), undefined).stores[0]?.tables).toEqual([]);
		expect(supply(declared(), { sightings: [] }).stores[0]?.tables).toEqual([]);
	});

	test("a relation a column holds alone keeps its held on the manifest's table; a key's relation is written without the key", () => {
		const relations: Table["relations"] = [
			{ to: "session", cardinality: "1-n" },
			{ to: "totals", cardinality: "1-n", held: "column" },
			{ to: "totals", cardinality: "1-1", held: "column" },
		];
		const m = supply(declared(), {
			sightings: [],
			tables: [read("user", "db", relations), read("session"), read("totals")],
		});
		const user = m.stores[0]?.tables.find((t) => t.name === "user");
		expect(user?.relations).toEqual(relations);
		expect(user?.relations.map((r) => Object.keys(r))).toEqual([
			["to", "cardinality"],
			["to", "cardinality", "held"],
			["to", "cardinality", "held"],
		]);
	});
});

describe("every table name as its table's database name", () => {
	const read = (name: string): Table => ({
		kind: "table",
		name,
		store: "db",
		derived: false,
		relations: [],
	});
	const models = [
		{ model: "Shelf", table: "shelf" },
		{ model: "Shelves", table: "Shelf" },
		{ model: "Order", table: "orders" },
		{ model: "Fact", table: "facts" },
		{ model: "Volume", table: "books" },
	];
	const tables = models.map((m) => read(m.table));
	const declared = (): Manifest =>
		manifest([], {
			stores: [{ kind: "store", name: "db", engine: "postgres", tables: [] }],
			modules: [
				{
					kind: "module",
					name: "Order",
					path: "backend/src/modules/Order",
					layer: "modules",
					imports: [],
					pages: [],
					tables: ["Order", "orders", "Shelf", "Gone"],
					entities: [
						{
							kind: "entity",
							name: "Order",
							module: "Order",
							history: true,
							tables: ["Fact"],
						},
						{
							kind: "entity",
							name: "books",
							module: "Order",
							history: true,
							tables: [],
						},
					],
					surfaces: [surface({ name: "order.place" })],
					readModels: [
						{
							kind: "readmodel",
							name: "totals",
							module: "Order",
							from: ["Order"],
							kept: ["inline"],
							tables: ["Order"],
						},
					],
				},
			],
		});
	const lists = (m: Manifest) =>
		m.modules.map((x) => ({
			tables: x.tables,
			entities: x.entities.map((e) => e.tables),
			readModels: (x.readModels ?? []).map((r) => r.tables),
		}));

	test("tableResolver: the table of that database name, else the table of the model of that name, else the name itself", () => {
		const resolve = tableResolver(
			tables.map((t) => t.name),
			models,
		);
		expect(["shelf", "Shelf", "Order", "orders", "Gone"].map(resolve)).toEqual([
			"shelf",
			"Shelf",
			"orders",
			"orders",
			"Gone",
		]);
	});

	test("with a reading that holds the tables, a module's, an entity's and a read model's tables name each table by its database name, in order, a table reached twice once; a table's own name (Shelf) and a name naming nothing (Gone) stay", () => {
		const m = supply(declared(), { sightings: [], tables, models });
		expect(lists(m)).toEqual([
			{
				tables: ["orders", "Shelf", "Gone"],
				entities: [["facts"], []],
				readModels: [["orders"]],
			},
		]);
	});

	test("a table's file is the schema file its reading names; a read model's its projection where the tree's paths hold it, none where they do not", () => {
		const schemaFile = "backend/prisma/schema.prisma";
		const projection = "backend/src/modules/Order/readModels/totals.ts";
		const files = (paths: string[]) => {
			const m = supply(
				declared(),
				{ sightings: [], tables, models, schemaFile },
				{ imports: {}, evals: [], paths },
			);
			return {
				tables: m.stores.flatMap((s) => s.tables.map((t) => t.file)),
				readModels: m.modules.flatMap((x) =>
					(x.readModels ?? []).map((r) => r.file),
				),
			};
		};
		expect(files([projection])).toEqual({
			tables: tables.map(() => schemaFile),
			readModels: [projection],
		});
		expect(files([]).readModels).toEqual([undefined]);
	});

	test("no reading, a reading with no tables, or the tree reading alone: every name as written", () => {
		const asWritten = lists(declared());
		expect(asWritten).toEqual([
			{
				tables: ["Order", "orders", "Shelf", "Gone"],
				entities: [["Fact"], []],
				readModels: [["Order"]],
			},
		]);
		expect(lists(supply(declared(), undefined))).toEqual(asWritten);
		expect(lists(supply(declared(), { sightings: [], models }))).toEqual(
			asWritten,
		);
		expect(
			lists(supply(declared(), undefined, { imports: {}, evals: [] })),
		).toEqual(asWritten);
	});
});
