import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import * as ordersEntities from "./fixtures/hand-written/modules/orders/entities.js";
import * as ordersModule from "./fixtures/hand-written/modules/orders/module.js";
import * as pages from "./fixtures/hand-written/modules/orders/pages.js";
import * as ordersSurfaces from "./fixtures/hand-written/modules/orders/surfaces.js";
import * as pricingModule from "./fixtures/hand-written/modules/pricing/module.js";
import * as pricingSurfaces from "./fixtures/hand-written/modules/pricing/surfaces.js";
import * as root from "./fixtures/hand-written/psytogen.js";
import type { Manifest } from "./manifest.js";
import {
	DeclarationError,
	defineClient,
	defineEntity,
	defineEval,
	defineFlow,
	defineLayer,
	defineModule,
	definePage,
	defineReadModel,
	defineStore,
	defineSurface,
} from "./primitives.js";
import { type Noun, readFieldMessage } from "./vocabulary.js";

function kinds(ns: Record<string, unknown>): string[] {
	return Object.values(ns)
		.map((v) =>
			typeof v === "object" && v !== null && "kind" in v
				? String(v.kind)
				: "plain",
		)
		.sort();
}

describe("each primitive returns a frozen value with its kind", () => {
	test("defineLayer", () => {
		const mayImport = ["providers"];
		const v = defineLayer({ name: "modules", mayImport });
		expect(v).toEqual({ kind: "layer", name: "modules", mayImport });
		expect(Object.isFrozen(v)).toBe(true);
		expect(Object.isFrozen(v.mayImport)).toBe(true);
		expect(v.mayImport).not.toBe(mayImport);
	});

	test("defineClient", () => {
		const v = defineClient({
			name: "web",
			path: "client",
			layer: "client",
			form: "spa",
		});
		expect(v).toEqual({
			kind: "client",
			name: "web",
			path: "client",
			layer: "client",
			form: "spa",
		});
		expect(Object.isFrozen(v)).toBe(true);
	});

	test("defineStore", () => {
		const v = defineStore({ name: "main", engine: "postgres" });
		expect(v).toEqual({ kind: "store", name: "main", engine: "postgres" });
		expect(Object.isFrozen(v)).toBe(true);
	});

	test("defineTable is gone: a table is a model of the schema, read and never declared", async () => {
		const primitives: Record<string, unknown> = await import("./primitives.js");
		expect("defineTable" in primitives).toBe(false);
	});

	test("defineSurface, definePage and defineFlow refuse each field the reader reads, naming it and the declaration (a flow's asks and offers, its starts and models; a surface's writes)", () => {
		const surface = { name: "s", module: "M" };
		const page = {
			name: "/p",
			client: "web",
			reads: [],
			tools: [],
		};
		const flow = { name: "A.go", module: "A" };
		const cases: [() => unknown, string][] = [
			[
				() => defineSurface({ ...surface, binding: "trpc" } as never),
				"binding",
			],
			[() => defineSurface({ ...surface, shape: "query" } as never), "shape"],
			[
				() => defineSurface({ ...surface, access: "anyone" } as never),
				"access",
			],
			[() => defineSurface({ ...surface, writes: [] } as never), "writes"],
			[() => defineSurface({ ...surface, reads: [] } as never), "reads"],
			[() => definePage({ ...page, path: "/p" } as never), "path"],
			[() => definePage({ ...page, render: "server" } as never), "render"],
			[() => definePage({ ...page, access: "signed-in" } as never), "access"],
			[() => defineFlow({ ...flow, waits: {} } as never), "waits"],
			[() => defineFlow({ ...flow, asks: [] } as never), "asks"],
			[() => defineFlow({ ...flow, offers: [] } as never), "offers"],
			[() => defineFlow({ ...flow, starts: [] } as never), "starts"],
			[() => defineFlow({ ...flow, models: [] } as never), "models"],
			[() => defineFlow({ ...flow, reads: ["chunks"] } as never), "reads"],
		];
		for (const [declare, field] of cases) {
			expect(declare).toThrow(DeclarationError);
			expect(declare).toThrow(`${field} is read from the code, never declared`);
		}
		expect(() =>
			defineSurface({ ...surface, access: "anyone" } as never),
		).toThrow(readFieldMessage("surface", "s", "access"));
		expect(() =>
			defineSurface({ ...surface, writes: ["Order"] } as never),
		).toThrow(readFieldMessage("surface", "s", "writes"));
		expect(() =>
			defineSurface({ ...surface, reads: ["Order"] } as never),
		).toThrow(readFieldMessage("surface", "s", "reads"));
		expect(
			defineSurface({ ...surface, binding: undefined } as never).kind,
		).toBe("surface");
	});

	test("definePage with streams: copied frozen when given, the key absent when not given or empty", () => {
		const page = {
			name: "/p",
			client: "web",
			reads: [],
			tools: [],
		} as const;
		const p = definePage({ ...page, streams: ["Order.ship"] });
		expect(p.streams).toEqual(["Order.ship"]);
		expect(Object.isFrozen(p.streams)).toBe(true);
		expect(Object.keys(definePage(page))).not.toContain("streams");
		expect(Object.keys(definePage({ ...page, streams: [] }))).not.toContain(
			"streams",
		);
	});

	test("definePage holds no path, render or access key", () => {
		const page = {
			name: "/p",
			client: "web",
			reads: [],
			tools: [],
		} as const;
		expect(Object.keys(definePage(page))).toEqual([
			"kind",
			"name",
			"client",
			"reads",
			"tools",
		]);
	});

	test("defineModule: no imports, which are read from its files", () => {
		const v = defineModule({
			name: "M",
			path: "modules/m",
			layer: "modules",
			pages: ["P"],
			tables: ["t"],
		});
		expect(v).toEqual({
			kind: "module",
			name: "M",
			path: "modules/m",
			layer: "modules",
			pages: ["P"],
			tables: ["t"],
		});
		expect("imports" in v).toBe(false);
		expect(Object.isFrozen(v)).toBe(true);
		expect(Object.isFrozen(v.pages)).toBe(true);
		expect(Object.isFrozen(v.tables)).toBe(true);
	});

	test("defineEntity: no facts, which are read from its module's facts.ts", () => {
		const v = defineEntity({
			name: "E",
			module: "M",
			history: true,
			tables: ["e_fact"],
		});
		expect(v).toEqual({
			kind: "entity",
			name: "E",
			module: "M",
			history: true,
			tables: ["e_fact"],
		});
		expect("facts" in v).toBe(false);
		expect(Object.isFrozen(v)).toBe(true);
		expect(Object.isFrozen(v.tables)).toBe(true);
	});

	test("defineSurface", () => {
		const v = defineSurface({ name: "s", module: "M" });
		expect(v).toEqual({ kind: "surface", name: "s", module: "M" });
		expect("writes" in v).toBe(false);
		expect(Object.isFrozen(v)).toBe(true);
	});

	test("definePage", () => {
		const v = definePage({
			name: "P",
			client: "web",
			reads: ["E"],
			tools: ["t"],
		});
		expect(v).toEqual({
			kind: "page",
			name: "P",
			client: "web",
			reads: ["E"],
			tools: ["t"],
		});
		expect(Object.isFrozen(v)).toBe(true);
		expect(Object.isFrozen(v.reads)).toBe(true);
		expect(Object.isFrozen(v.tools)).toBe(true);
	});
});

test("a primitive keeps nothing: the same fields twice give equal, distinct values", () => {
	const fields = {
		name: "web",
		path: "client",
		layer: "client",
		form: "spa" as const,
	};
	const a = defineClient(fields);
	const b = defineClient(fields);
	expect(a).toEqual(b);
	expect(a).not.toBe(b);
});

test("the types reject a declared binding", () => {
	expect(() =>
		defineSurface({
			name: "s",
			module: "M",
			// @ts-expect-error a surface declares no binding: it is read
			binding: "trpc",
		}),
	).toThrow(DeclarationError);
});

test("the types reject a surface's declared writes, read from its handler", () => {
	expect(() =>
		defineSurface({
			name: "s",
			module: "M",
			// @ts-expect-error a surface declares no writes: they are read
			writes: ["Order"],
		}),
	).toThrow(readFieldMessage("surface", "s", "writes"));
});

test("the types reject a surface's declared reads, read from its handler", () => {
	expect(() =>
		defineSurface({
			name: "s",
			module: "M",
			// @ts-expect-error a surface declares no reads: they are read
			reads: ["Order"],
		}),
	).toThrow(readFieldMessage("surface", "s", "reads"));
});

describe("the hand-written fixture", () => {
	test("psytogen.ts exports the service, its module paths, two layers, a client and a store", () => {
		expect(root.service).toEqual({ name: "shop", path: "" });
		expect(root.modulePaths).toEqual(["modules/orders", "modules/pricing"]);
		expect(kinds(root)).toEqual([
			"client",
			"layer",
			"layer",
			"plain",
			"plain",
			"store",
		]);
	});

	test("every module.ts exports exactly one module", () => {
		expect(kinds(ordersModule)).toEqual(["module"]);
		expect(kinds(pricingModule)).toEqual(["module"]);
		expect(ordersModule.orders.name).toBe("Orders");
		expect(pricingModule.pricing.name).toBe("Pricing");
	});

	test("entities.ts, surfaces.ts and pages.ts export values of their kinds", () => {
		expect(kinds(ordersEntities)).toEqual(["entity"]);
		expect(kinds(ordersSurfaces)).toEqual(["surface", "surface"]);
		expect(kinds(pricingSurfaces)).toEqual(["surface"]);
		expect(kinds(pages)).toEqual(["page", "page"]);
	});
});

describe("the hand-written manifest (the oracle for the round trip)", () => {
	const text = readFileSync(
		new URL("./fixtures/manifests/hand-written.json", import.meta.url),
		"utf8",
	);

	function oracle(): Manifest {
		const result = JSON.parse(text) as Manifest;
		return result;
	}

	test("holds exactly the fixture's declared values", () => {
		const m = oracle();
		const declared: Noun[] = [
			root,
			ordersModule,
			ordersEntities,
			ordersSurfaces,
			pricingModule,
			pricingSurfaces,
			pages,
		].flatMap((ns) =>
			Object.values(ns).filter(
				(v): v is Noun => typeof v === "object" && "kind" in v,
			),
		);
		const inOracle: Noun[] = [
			...m.layers,
			...m.clients.map(({ pages: _, ...client }) => client),
			...m.clients.flatMap((x) => x.pages),
			...m.stores.map(({ tables: _, ...store }) => store),
			...m.modules.map(({ entities: _, surfaces: __, ...mod }) => mod),
			...m.modules.flatMap((mod) => [...mod.entities, ...mod.surfaces]),
		];
		const key = (n: Noun) => `${n.kind}:${n.name}`;
		const byKey = (a: Noun, b: Noun) => key(a).localeCompare(key(b));
		expect([...declared].sort(byKey)).toEqual([...inOracle].sort(byKey));
		expect(m.service).toEqual(root.service);
		expect(m.unmanaged).toEqual({ modules: [], files: [] });
	});
});

describe("read models", () => {
	test("defineReadModel returns a frozen value, its lists frozen, its optional keys absent when not given", () => {
		const v = defineReadModel({
			name: "Search",
			module: "Books",
			from: ["Book"],
			kept: ["on-read"],
			tables: [],
		});
		expect(v).toEqual({
			kind: "readmodel",
			name: "Search",
			module: "Books",
			from: ["Book"],
			kept: ["on-read"],
			tables: [],
		});
		expect(Object.keys(v)).toEqual([
			"kind",
			"name",
			"module",
			"from",
			"kept",
			"tables",
		]);
		expect(Object.isFrozen(v)).toBe(true);
		expect(Object.isFrozen(v.from)).toBe(true);
		expect(Object.isFrozen(v.kept)).toBe(true);
		expect(Object.isFrozen(v.tables)).toBe(true);
	});

	test("defineReadModel copies rebuild, also, grants and after when given", () => {
		const v = defineReadModel({
			name: "Summaries",
			module: "Books",
			from: ["Shelves"],
			kept: ["after", "snapshot"],
			tables: ["Summary"],
			rebuild: "backend/src/modules/Books/rebuild.ts",
			also: "a nightly refresh",
			grants: "role:reader",
			after: "Shelves",
		});
		expect(v).toEqual({
			kind: "readmodel",
			name: "Summaries",
			module: "Books",
			from: ["Shelves"],
			kept: ["after", "snapshot"],
			tables: ["Summary"],
			rebuild: "backend/src/modules/Books/rebuild.ts",
			also: "a nightly refresh",
			grants: "role:reader",
			after: "Shelves",
		});
	});

	test("defineSurface refuses reads, read from its handler, given a list or an empty one; without it the value holds none", () => {
		const surface = {
			name: "books.list",
			module: "Books",
		} as const;
		expect(() =>
			defineSurface({ ...surface, reads: ["Shelves"] } as never),
		).toThrow(readFieldMessage("surface", "books.list", "reads"));
		expect(() => defineSurface({ ...surface, reads: [] } as never)).toThrow(
			DeclarationError,
		);
		expect("reads" in defineSurface(surface)).toBe(false);
	});
});

describe("flows", () => {
	test("defineFlow returns a frozen value with its kind, its name and its module, and nothing else", () => {
		const v = defineFlow({ name: "Order.fulfil", module: "Order" });
		expect(v).toEqual({
			kind: "flow",
			name: "Order.fulfil",
			module: "Order",
		});
		expect(Object.keys(v)).toEqual(["kind", "name", "module"]);
		expect(Object.isFrozen(v)).toBe(true);
	});

	test("defineFlow keeps nothing: the same fields twice give equal, distinct values", () => {
		const fields = { name: "Order.fulfil", module: "Order" };
		expect(defineFlow(fields)).toEqual(defineFlow(fields));
		expect(defineFlow(fields)).not.toBe(defineFlow(fields));
	});
});

describe("a client's form", () => {
	test("defineClient copies its form, which every client gives", () => {
		const ssr = defineClient({
			name: "web",
			path: "client",
			layer: "client",
			form: "ssr",
		});
		expect(ssr).toEqual({
			kind: "client",
			name: "web",
			path: "client",
			layer: "client",
			form: "ssr",
		});
		expect(Object.isFrozen(ssr)).toBe(true);
		// @ts-expect-error every client gives its form
		defineClient({ name: "web", path: "client", layer: "client" });
		defineClient({
			name: "web",
			path: "client",
			layer: "client",
			// @ts-expect-error a form names one of "spa", "ssr"
			form: "nope",
		});
	});
});

describe("evals", () => {
	test("defineEval: its name, module and flow, frozen; its points, changes and pass are read from its file; no file or result field", () => {
		const v = defineEval({
			name: "fulfil",
			module: "Order",
			flow: "Order.fulfil",
		});
		expect(v).toEqual({
			kind: "eval",
			name: "fulfil",
			module: "Order",
			flow: "Order.fulfil",
		});
		expect(Object.keys(v)).toEqual(["kind", "name", "module", "flow"]);
		expect(Object.isFrozen(v)).toBe(true);
	});

	test.each([
		[
			"defineModule",
			"imports",
			() =>
				defineModule({
					name: "M",
					path: "m",
					layer: "core",
					imports: [],
					pages: [],
					tables: [],
				} as never),
			readFieldMessage("module", "M", "imports"),
		],
		[
			"defineEntity",
			"facts",
			() =>
				defineEntity({
					name: "E",
					module: "M",
					history: true,
					facts: [],
					tables: [],
				} as never),
			readFieldMessage("entity", "E", "facts"),
		],
		[
			"defineEval",
			"points",
			() =>
				defineEval({
					name: "x",
					module: "M",
					flow: "M.x",
					points: [],
				} as never),
			readFieldMessage("eval", "x", "points"),
		],
		[
			"defineEval",
			"changes",
			() =>
				defineEval({
					name: "x",
					module: "M",
					flow: "M.x",
					changes: ["none"],
				} as never),
			readFieldMessage("eval", "x", "changes"),
		],
		[
			"defineEval",
			"pass",
			() =>
				defineEval({
					name: "x",
					module: "M",
					flow: "M.x",
					pass: { differing: 0 },
				} as never),
			readFieldMessage("eval", "x", "pass"),
		],
	])(
		"%s refuses %s, which is read from the code: a DeclarationError naming the declaration and the field",
		(_, field, declare, message) => {
			expect(declare).toThrow(DeclarationError);
			expect(declare).toThrow(message);
			expect(message).toContain(
				`${field} is read from the code, never declared; remove it`,
			);
		},
	);
});
