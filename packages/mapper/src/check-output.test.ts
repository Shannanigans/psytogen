import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import {
	type CheckOutput,
	coverageOf,
	describeAccessUnread,
	describeDeviation,
	describeUnaccepted,
	describeUnmanagedWrite,
	describeUnrecorded,
	describeUnwritten,
	serialiseCheckOutput,
} from "./check-output.js";
import { check, type Deviation, type Sighting } from "./checker.js";
import { extract } from "./extract.js";
import type { Manifest } from "./manifest.js";
import { readService } from "./readers/fastify-trpc.js";
import { readTree } from "./tree.js";

function checkerRoot(name: string): string {
	return fileURLToPath(
		new URL(`../fixtures/checker/${name}/`, import.meta.url),
	);
}

const READER_ROOT = fileURLToPath(
	new URL("../fixtures/reader/ref-shaped/", import.meta.url),
);

function readJson(name: string, file: string): unknown {
	return JSON.parse(readFileSync(`${checkerRoot(name)}${file}`, "utf8"));
}

function output(): CheckOutput {
	const manifest = readJson("undeclared-surface", "manifest.json") as Manifest;
	const tree = readTree(checkerRoot("undeclared-surface"));
	const sightings = readJson(
		"undeclared-surface",
		"sightings.json",
	) as Sighting[];
	const reading = readService(READER_ROOT, {
		clients: [{ name: "web", path: "client", form: "spa" }],
	});
	return {
		version: 1,
		options: {
			service: "",
			include: [],
			external: [],
			reader: "fastify-trpc",
		},
		report: check({ manifest, tree, sightings }),
		sightings,
		reading: {
			pages: reading.pages,
			tables: reading.tables,
			unresolved: reading.unresolved,
			writes: reading.writes,
		},
		coverage: coverageOf(manifest, tree),
	};
}

describe("the check output round trip", () => {
	test("coverage counts the tree's files under a declared module's path", () => {
		expect(output().coverage).toEqual({
			managed: 1,
			total: 3,
			optedOut: 0,
			modules: [{ name: "Orders", managed: 1, optedOut: 0 }],
			clients: [],
			unmanaged: [{ module: "Legacy", files: ["legacy/routes.ts"] }],
		});
	});

	test("a managed file the opt-outs list is counted on its module and in the total; an unmanaged one in neither", () => {
		const manifest = readJson(
			"undeclared-surface",
			"manifest.json",
		) as Manifest;
		const optOut = { why: "w", hash: "h" };
		const coverage = coverageOf(
			{
				...manifest,
				optOuts: {
					"modules/orders/router.ts": optOut,
					"legacy/routes.ts": optOut,
				},
			},
			readTree(checkerRoot("undeclared-surface")),
		);
		expect([coverage.managed, coverage.optedOut, coverage.modules]).toEqual([
			1,
			1,
			[{ name: "Orders", managed: 1, optedOut: 1 }],
		]);
	});
});

describe("coverage counts a declared client", () => {
	test("server only: 10/29; with the client's files: 16/35, the client's six managed", async () => {
		const { manifest } = await extract(READER_ROOT, { service: "backend" });
		const serverOnly = readTree(READER_ROOT, {
			include: ["backend/src/**/*.ts"],
		});
		const unmanaged = [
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
		];
		expect(coverageOf(manifest, serverOnly)).toEqual({
			managed: 10,
			total: 29,
			optedOut: 0,
			modules: [{ name: "Orders", managed: 10, optedOut: 0 }],
			clients: [{ name: "web", managed: 0, optedOut: 0 }],
			unmanaged,
		});
		const withClient = readTree(READER_ROOT, {
			include: [
				"backend/src/**/*.ts",
				"client/src/**/*.ts",
				"client/src/**/*.tsx",
			],
		});
		expect(coverageOf(manifest, withClient)).toEqual({
			managed: 16,
			total: 35,
			optedOut: 0,
			modules: [{ name: "Orders", managed: 10, optedOut: 0 }],
			clients: [{ name: "web", managed: 6, optedOut: 0 }],
			unmanaged,
		});
	});
});

describe("describeDeviation names every field", () => {
	const cases: [Deviation, string[]][] = [
		[
			{ kind: "unmanaged-file", file: "stray.ts" },
			["unmanaged-file", "stray.ts"],
		],
		[
			{
				kind: "out-of-place",
				file: "m/lib/out.ts",
				sighted: "adapter",
				name: "smtp",
				place: "m/adapters/mailer/smtp/index.ts",
			},
			[
				"out-of-place",
				"m/lib/out.ts",
				"adapter",
				"smtp",
				"m/adapters/mailer/smtp/index.ts",
			],
		],
		// Values chosen so that no field's text contains another's: each
		// `toContain` can fail on its own.
		[
			{
				kind: "forbidden-import",
				file: "src/caller.ts",
				specifier: "./target.js",
				fromLayer: "lower",
				toLayer: "upper",
			},
			["forbidden-import", "src/caller.ts", "./target.js", "lower", "upper"],
		],
		[
			{
				kind: "undeclared-surface",
				name: "orders.cancel",
				binding: "trpc",
				file: "modules/orders/router.ts",
			},
			[
				"undeclared-surface",
				"orders.cancel",
				"trpc",
				"modules/orders/router.ts",
			],
		],
		[
			{
				kind: "facts-mutated",
				table: "Ledger",
				op: "delete",
				file: "modules/books/erase.ts",
			},
			["facts-mutated", "Ledger", "delete", "modules/books/erase.ts"],
		],
		[
			{
				kind: "exception-unused",
				table: "Ledger",
				op: "delete",
				file: "modules/books/erase.ts",
			},
			["exception-unused", "Ledger", "delete", "modules/books/erase.ts"],
		],
		[
			{
				kind: "surface-ambiguous",
				name: "orders.list",
				binding: "mcp",
				file: "modules/orders/tools.ts",
			},
			["surface-ambiguous", "orders.list", "mcp", "modules/orders/tools.ts"],
		],
	];
	for (const [deviation, fields] of cases) {
		test(deviation.kind, () => {
			const line = describeDeviation(deviation);
			expect(line).not.toContain("\n");
			for (const field of fields) expect(line).toContain(field);
			expect(Object.values(deviation).sort()).toEqual([...fields].sort());
		});
	}

	test("the exact line for a forbidden import", () => {
		expect(
			describeDeviation({
				kind: "forbidden-import",
				file: "a.ts",
				specifier: "./b.ts",
				fromLayer: "low",
				toLayer: "high",
			}),
		).toBe(
			"forbidden-import a.ts: imports ./b.ts, from layer low into layer high",
		);
	});
});

describe("writes and facts-mutated in the output", () => {
	const mutated: Deviation = {
		kind: "facts-mutated",
		table: "Ledger",
		op: "delete",
		file: "backend/src/books.ts",
	};

	test("the exact lines: an op the code performs, and a cascade the schema declares", () => {
		expect(describeDeviation(mutated)).toBe(
			"facts-mutated backend/src/books.ts: Ledger is declared facts but the code calls delete on it",
		);
		expect(
			describeDeviation({
				kind: "facts-mutated",
				table: "Profile",
				op: "cascade",
				file: "backend/prisma/schema.prisma",
			}),
		).toBe(
			"facts-mutated backend/prisma/schema.prisma: Profile is declared facts but the schema cascades deletes into it",
		);
	});
});

describe("excused writes and exception-unused in the output", () => {
	const unused: Deviation = {
		kind: "exception-unused",
		table: "Ledger",
		op: "delete",
		file: "modules/books/other.ts",
	};

	test("the exact line for an exception no write matches", () => {
		expect(describeDeviation(unused)).toBe(
			"exception-unused modules/books/other.ts: Ledger declares an exception for delete here, but no such write was read",
		);
	});
});

describe("read models unwritten in the output", () => {
	const summary = {
		readModel: "orderSummary",
		module: "Order",
		tables: ["order_summary", "order_line"],
	};

	test("the exact line for an entry", () => {
		expect(describeUnwritten(summary)).toBe(
			"orderSummary (Order): no write read on order_summary, order_line",
		);
	});
});

describe("access in the output", () => {
	test("surface-ambiguous's text", () => {
		expect(
			describeDeviation({
				kind: "surface-ambiguous",
				name: "orders.list",
				binding: "mcp",
				file: "modules/orders/tools.ts",
			}),
		).toBe(
			"surface-ambiguous modules/orders/tools.ts: orders.list (mcp) is declared once and sighted under more than one binding; a surface's name is unique, so rename one",
		);
	});
});

describe("read models in the output", () => {
	const kept: Deviation = {
		kind: "kept-differs",
		readModel: "Tallies",
		table: "Tally",
		op: "update",
		file: "backend/src/modules/Books/commands.ts",
		way: "after",
	};
	const missing: Deviation = {
		kind: "rebuild-missing",
		readModel: "Tallies",
		file: "backend/src/modules/Books/missing.ts",
	};

	test("describeDeviation writes the two kinds", () => {
		expect(describeDeviation(kept)).toBe(
			"kept-differs backend/src/modules/Books/commands.ts: Tally is written after (update), which read model Tallies does not declare",
		);
		expect(describeDeviation(missing)).toBe(
			"rebuild-missing backend/src/modules/Books/missing.ts: read model Tallies declares this rebuild, but no such file was read",
		);
	});
});

describe("flows in the output", () => {
	const undeclared: Deviation = {
		kind: "undeclared-flow",
		name: "Order.ship",
		file: "backend/src/modules/Order/flows/ship.ts",
	};

	test("describeDeviation writes undeclared-flow", () => {
		expect(describeDeviation(undeclared)).toBe(
			"undeclared-flow backend/src/modules/Order/flows/ship.ts: Order.ship is sighted as a flow but not declared",
		);
	});
});

describe("page tools in the output", () => {
	const unknown: Deviation = {
		kind: "page-tool-unknown",
		page: "/orders/:id",
		tool: "refund",
		file: "client/pages.ts",
	};

	test("describeDeviation writes page-tool-unknown", () => {
		expect(describeDeviation(unknown)).toBe(
			'page-tool-unknown client/pages.ts: page /orders/:id names the tool "refund", which no module defines with tool() from @psytogen/flow',
		);
	});
});

describe("page streams in the output", () => {
	const undeclared: Deviation = {
		kind: "page-stream-undeclared",
		page: "/stock",
		flow: "Order.nothere",
		file: "client/pages.ts",
	};

	test("describeDeviation writes page-stream-undeclared", () => {
		expect(describeDeviation(undeclared)).toBe(
			'page-stream-undeclared client/pages.ts: page /stock streams the flow "Order.nothere", which no module declares',
		);
	});
});

describe("a flow's openings in the output", () => {
	const unlisted: Deviation = {
		kind: "wait-unlisted",
		flow: "Order.pack",
		wait: "review",
		file: "backend/src/modules/Order/flows/pack.ts",
	};

	test("wait-unlisted: described", () => {
		expect(describeDeviation(unlisted)).toBe(
			'wait-unlisted backend/src/modules/Order/flows/pack.ts: flow Order.pack opens the wait "review", which its waits do not list',
		);
	});
});

describe("a wait no one can answer in the output", () => {
	test("wait-unanswerable: described", () => {
		const unanswerable: Deviation[] = [
			{
				kind: "wait-unanswerable",
				flow: "Order.ship",
				wait: "approval",
				answer: "starter",
				file: "backend/src/modules/Order/flows.ts",
			},
		];
		expect(unanswerable.map(describeDeviation)).toEqual([
			'wait-unanswerable backend/src/modules/Order/flows.ts: flow Order.ship\'s wait "approval" is answered by starter, which this project cannot honour: it has no sessions (no builder, hook or guard is read as needing one)',
		]);
	});
});

describe("evals in the output", () => {
	const deviations: Deviation[] = [
		{
			kind: "undeclared-eval",
			name: "stray",
			file: "m/evals/stray/stray.eval.ts",
		},
		{
			kind: "eval-file-missing",
			eval: "ghost",
			file: "m/evals/ghost/ghost.eval.ts",
		},
		{
			kind: "eval-flow-unknown",
			eval: "lost",
			flow: "M.lost",
			file: "m/evals.ts",
		},
		{
			kind: "eval-cases-refused",
			eval: "odd",
			file: "m/evals/odd/cases",
			refused: "eval: m/evals/odd/cases/Odd.history.json is no case",
		},
	];

	test("describeDeviation writes the four kinds", () => {
		expect(deviations.map(describeDeviation)).toEqual([
			"undeclared-eval m/evals/stray/stray.eval.ts: stray is sighted as an eval but not declared",
			"eval-file-missing m/evals/ghost/ghost.eval.ts: eval ghost is declared, but no such file was read",
			'eval-flow-unknown m/evals.ts: eval lost names the flow "M.lost", which no module declares',
			"eval-cases-refused m/evals/odd/cases: eval: m/evals/odd/cases/Odd.history.json is no case",
		]);
	});

	test("an output with no eval sighted has no evals key and no unaccepted, and parses as before", () => {
		const text = serialiseCheckOutput(output());
		expect(JSON.parse(text).evals).toBeUndefined();
		expect(text.includes('"evals"')).toBe(false);
		expect(text.includes('"unaccepted"')).toBe(false);
	});

	test("describeUnaccepted: the eval, its module and the result file it lacks, a warning; under psytogen check, the accept that gives it one", () => {
		expect(
			describeUnaccepted({
				eval: "never",
				module: "Order",
				file: "m/evals/never/never.json",
			}),
		).toBe("never (Order): no result at m/evals/never/never.json");
		expect(
			describeUnaccepted(
				{ eval: "never", module: "Order", file: "m/evals/never/never.json" },
				{ accept: true },
			),
		).toBe(
			"never (Order): no result at m/evals/never/never.json; accept a run with psytogen eval Order.never --accept",
		);
	});
});

describe("the not-found kinds and wait-reserved in the output", () => {
	const found: Deviation[] = [
		{
			kind: "surface-not-found",
			name: "order.list",
			file: "backend/src/modules/Order/surfaces.ts",
		},
		{
			kind: "flow-not-found",
			name: "Order.fulfil",
			file: "backend/src/modules/Order/flows.ts",
		},
		{ kind: "page-not-found", page: "/chat/:id", file: "client/pages.ts" },
		{
			kind: "wait-reserved",
			flow: "Order.pack",
			wait: "retry",
			file: "backend/src/modules/Order/flows/pack.ts",
		},
		{
			kind: "module-not-found",
			module: "Stock",
			path: "backend/src/modules/Stock",
			file: "backend/psytogen.ts",
		},
	];

	test("each kind's exact line", () => {
		expect(found.map(describeDeviation)).toEqual([
			"surface-not-found backend/src/modules/Order/surfaces.ts: order.list is declared but not sighted",
			"flow-not-found backend/src/modules/Order/flows.ts: Order.fulfil is declared as a flow but not sighted in its module",
			"page-not-found client/pages.ts: page /chat/:id is declared but no route of its client was read for it",
			'wait-reserved backend/src/modules/Order/flows/pack.ts: flow Order.pack opens the wait "retry", which is reserved: a signal of it resumes a held flow',
			"module-not-found backend/psytogen.ts: modulePaths lists backend/src/modules/Stock (module Stock), which is no directory",
		]);
	});
});

describe("the templates' kind in the output", () => {
	const kinds: Deviation[] = [
		{
			kind: "template-hole-unslotted",
			name: "welcome",
			module: "Mail",
			hole: "name",
			file: "backend/src/modules/Mail/templates/welcome/welcome.ts",
		},
	];

	test("its exact line", () => {
		expect(kinds.map(describeDeviation)).toEqual([
			"template-hole-unslotted backend/src/modules/Mail/templates/welcome/welcome.ts: {{name}} in template welcome (Mail) is none of its slots; add the slot or remove the hole",
		]);
	});
});

describe("table-shape-missing in the output", () => {
	test("each piece's line names it as the store's verify does", () => {
		const file = "backend/prisma/schema.prisma";
		const pieces: Deviation[] = [
			{
				kind: "table-shape-missing",
				table: "facts",
				expected: "the table",
				file,
			},
			{
				kind: "table-shape-missing",
				table: "facts",
				column: "seq",
				expected: "integer",
				file,
			},
			{
				kind: "table-shape-missing",
				table: "facts",
				column: "seq",
				expected: "NOT NULL",
				found: "nullable",
				file,
			},
			{
				kind: "table-shape-missing",
				table: "facts",
				primaryKey: true,
				expected: "(id)",
				found: "(entity_id)",
				file,
			},
			{
				kind: "table-shape-missing",
				table: "facts",
				unique: "facts_entity_id_seq_key",
				expected: "(entity_id, seq) unique",
				file,
			},
			{
				kind: "table-shape-missing",
				table: "facts",
				index: "facts_kind_entity",
				expected: "(kind, entity_id)",
				found: "facts_kind_entity_id_idx (kind, entity_id)",
				file,
			},
		];
		expect(pieces.map(describeDeviation)).toEqual([
			`table-shape-missing ${file}: facts: the table expected, none found; the engine requires it`,
			`table-shape-missing ${file}: facts.seq: integer expected, none found; the engine requires it`,
			`table-shape-missing ${file}: facts.seq: NOT NULL expected, nullable found; the engine requires it`,
			`table-shape-missing ${file}: facts primary key: (id) expected, (entity_id) found; the engine requires it`,
			`table-shape-missing ${file}: facts unique facts_entity_id_seq_key: (entity_id, seq) unique expected, none found; the engine requires it`,
			`table-shape-missing ${file}: facts index facts_kind_entity: (kind, entity_id) expected, facts_kind_entity_id_idx (kind, entity_id) found; the engine requires it`,
		]);
	});
});

describe("table-owned-twice in the output", () => {
	test("its line names the table and its modules, sorted, two joined by and, three by a comma and and", () => {
		const file = "backend/prisma/schema.prisma";
		const owned: Deviation[] = [
			{
				kind: "table-owned-twice",
				table: "shelf",
				modules: ["Books", "Extra"],
				file,
			},
			{
				kind: "table-owned-twice",
				table: "facts",
				modules: ["Books", "Extra", "Third"],
				file,
			},
		];
		expect(owned.map(describeDeviation)).toEqual([
			`table-owned-twice ${file}: table "shelf" is owned by modules "Books" and "Extra"; a table belongs to one module`,
			`table-owned-twice ${file}: table "facts" is owned by modules "Books", "Extra" and "Third"; a table belongs to one module`,
		]);
	});
});

describe("a fact's evolution in the output", () => {
	test("upcaster-missing and describeUnrecorded's line", () => {
		const missing: Deviation = {
			kind: "upcaster-missing",
			module: "Order",
			fact: "OrderCreated",
			from: 2,
			version: 3,
			file: "backend/src/modules/Order/facts.ts",
		};
		expect(describeDeviation(missing)).toBe(
			'upcaster-missing backend/src/modules/Order/facts.ts: OrderCreated is at version 3 in versions, but upcast holds no "OrderCreated@2"; a OrderCreated recorded at version 2 cannot be read',
		);
		expect(
			describeUnrecorded({ module: "Order", fact: "OrderCreated", version: 2 }),
		).toBe(
			"Order.OrderCreated@2: no committed history records a fact of this version",
		);
	});
});

describe("what the checker compares that it already reads, in the output", () => {
	const deviations: Deviation[] = [
		{ kind: "undeclared-page", page: "/secret", file: "client/pages.ts" },
		{
			kind: "write-outside-owner",
			table: "user",
			op: "update",
			module: "Order",
			owner: "Auth",
			file: "backend/src/modules/Order/routes.ts",
		},
		{
			kind: "surface-outside-module",
			name: "GET /ping",
			binding: "http",
			module: "Order",
			sightedIn: "Document",
			file: "backend/src/modules/Document/routes.ts",
		},
	];
	const accessUnread = [
		{ file: "client/src", name: "/items/:id", binding: "page" as const },
		{
			file: "backend/src/modules/Order/routes.ts",
			name: "GET /x",
			binding: "http" as const,
			builder: "requireOwner",
		},
	];
	const unmanagedWrites = [
		{ file: "backend/src/hidden.ts", table: "user", op: "create" as const },
	];

	test("each deviation's exact line", () => {
		expect(deviations.map(describeDeviation)).toEqual([
			"undeclared-page client/pages.ts: /secret is sighted as a page but not declared",
			'write-outside-owner backend/src/modules/Order/routes.ts: module "Order" calls update on user, which module "Auth" owns',
			'surface-outside-module backend/src/modules/Document/routes.ts: GET /ping (http) is declared by module "Order" and sighted in module "Document"',
		]);
	});

	test("each counted line's words: a sighting with its builder, a page by its client root, each naming its gate's one form; a write by its op and table", () => {
		expect(accessUnread.map(describeAccessUnread)).toEqual([
			"client/src: /items/:id (page): put its route under AuthRequiredRoute or under no guard",
			"backend/src/modules/Order/routes.ts: GET /x (http) · builder: requireOwner: give its route no hook or onRequest: [requireSession], a role asked in its service's rule",
		]);
		expect(unmanagedWrites.map(describeUnmanagedWrite)).toEqual([
			"backend/src/hidden.ts: create on user",
		]);
	});
});

describe("a page outside its client's base, in the output", () => {
	test("its exact line", () => {
		const d: Deviation = {
			kind: "page-outside-base",
			file: "backend/src/paths/admin.ts",
			client: "admin",
			base: "/admin",
			path: "/help",
		};
		expect(describeDeviation(d)).toBe(
			"page-outside-base backend/src/paths/admin.ts: the client admin is served at /admin, its page /help outside it; write its path under /admin",
		);
	});
});

describe("a route registered twice, in the output", () => {
	const deviations: Deviation[] = [
		{
			kind: "route-registered-twice",
			name: "GET /ping",
			others: ["backend/src/modules/Order/routes.ts"],
			file: "backend/src/app.ts",
		},
		{
			kind: "route-registered-twice",
			name: "GET /twice",
			others: [],
			file: "backend/src/app.ts",
		},
	];

	test("its exact line: here and in the other files, sorted and joined by a comma; here twice when no other file holds it", () => {
		expect(deviations.map(describeDeviation)).toEqual([
			"route-registered-twice backend/src/app.ts: GET /ping is registered here and in backend/src/modules/Order/routes.ts",
			"route-registered-twice backend/src/app.ts: GET /twice is registered here twice",
		]);
	});
});

describe("a loop between modules, in the output", () => {
	const deviations: Deviation[] = [
		{
			kind: "module-cycle",
			modules: ["Server", "Web"],
			imports: [
				{
					from: "Server",
					to: "Web",
					files: ["backend/src/wiring/server/app.ts"],
				},
				{
					from: "Web",
					to: "Server",
					files: [
						"backend/src/wiring/web/a.ts",
						"backend/src/wiring/web/web.ts",
					],
				},
			],
			file: "backend/src/wiring/server/app.ts",
		},
	];

	test("its exact line: the modules quoted, each import with its files, the last joined by and, then what undoes it", () => {
		expect(deviations.map(describeDeviation)).toEqual([
			'module-cycle backend/src/wiring/server/app.ts: modules "Server" and "Web" import each other (Server imports Web in backend/src/wiring/server/app.ts; Web imports Server in backend/src/wiring/web/a.ts and backend/src/wiring/web/web.ts); move what they share into a module they each import',
		]);
	});
});
