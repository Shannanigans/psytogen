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
import { afterAll, afterEach, describe, expect, test, vi } from "vitest";
import { extract } from "../extract.js";
import type { Binding } from "../vocabulary.js";
import {
	type ReadServiceOptions,
	readScope,
	readService as readWith,
	type ServiceReading,
} from "./fastify-trpc.js";
import { APPROVAL_FORM } from "./flow-calls.js";
import { SEARCH_FORM } from "./sql.js";

const CLIENTS = [{ name: "web", path: "client", form: "spa" as const }];
const PATHS = "backend/src/paths/web.ts";
const FROM = "../../backend/src/paths/web.ts";
const readService = (root: string, options: ReadServiceOptions = {}) =>
	readWith(root, { clients: CLIENTS, ...options });

const withStoreTag = (path: string, text: string): string =>
	path.endsWith(".ts") && !text.includes('"@psytogen/flow"')
		? `import type { PostgresStore } from "@psytogen/flow";\ntype Sql = PostgresStore["sql"];\ndeclare const sql: Sql;\n${text}`
		: text;

const reads = vi.hoisted(() => ({
	counting: false,
	paths: new Map<string, number>(),
}));
vi.mock("node:fs", async (importOriginal) => {
	const actual = await importOriginal<typeof import("node:fs")>();
	const read = actual.readFileSync as (...args: unknown[]) => unknown;
	return {
		...actual,
		readFileSync: (...args: unknown[]) => {
			if (reads.counting) {
				const path = String(args[0]);
				reads.paths.set(path, (reads.paths.get(path) ?? 0) + 1);
			}
			return read(...args);
		},
	};
});

const FIXTURE = fileURLToPath(
	new URL("../../fixtures/reader/ref-shaped/", import.meta.url),
);

const expected = JSON.parse(
	readFileSync(join(FIXTURE, "expected.json"), "utf8"),
) as ServiceReading;

const SPA_FORM =
	"an spa page's route is <Route path={urls.<name>(…)} element={…} />, the path <name> returns in the back end's src/paths/<client>.ts beginning with /";

function besideSurfaces<T extends { form?: string }>(lines: readonly T[]): T[] {
	return lines.filter((l) => !SURFACE_FORMS.includes(l.form ?? ""));
}

const SURFACE_FORMS = ["procedure", "route", "tool", "endpoint"];

function names(reading: ServiceReading, binding: Binding): string[] {
	return reading.sightings
		.filter((s) => s.binding === binding)
		.map((s) => s.name)
		.sort();
}

describe("the reference-shaped fixture", () => {
	const reading = readService(FIXTURE);

	test("yields exactly its hand-written expected.json", () => {
		expect({ ...reading, schema: undefined }).toEqual(expected);
	});

	test("each access read from its builder's or hook's definition, in the generator's form; its own page guards, not in the form, read none", () => {
		expect(
			reading.sightings.map((s) => [
				s.name,
				"builder" in s ? s.builder : "absent",
				"access" in s ? s.access : "absent",
			]),
		).toEqual([
			["GET /api/auth/*", "absent", "anyone"],
			["POST /api/auth/*", "absent", "anyone"],
			["DELETE /api/session", "absent", "signed-in"],
			["products.search", "absent", "anyone"],
			["orders.create", "absent", "signed-in"],
			["orders.drafts", "absent", "signed-in"],
			["orders.list", "absent", "anyone"],
			["orders.refund", "absent", "signed-in"],
			["POST /webhook/orders", "absent", "anyone"],
			["reviews.add", "absent", "signed-in"],
			["reviews.watch", "absent", "anyone"],
			["system.health", "absent", "anyone"],
			["POST /mcp", "absent", "anyone"],
			["orders_list", "absent", "anyone"],
			["products_search", "absent", "anyone"],
			["GET /health", "absent", "anyone"],
		]);
		expect(reading.pages.map((p) => [p.path, p.access ?? "absent"])).toEqual([
			["/", "anyone"],
			["/items/:id", "absent"],
		]);
		expect(reading.sessions).toBe(true);
	});

	test("its declaration exports no settings.access: access is read from the code", async () => {
		const { settings } = await extract(FIXTURE, { service: "backend" });
		expect("access" in settings).toBe(false);
	});

	test("tRPC procedures by name and count: each module's router under its key in the composer", () => {
		expect(names(reading, "trpc")).toEqual([
			"orders.create",
			"orders.drafts",
			"orders.list",
			"orders.refund",
			"products.search",
			"reviews.add",
			"reviews.watch",
			"system.health",
		]);
	});

	test("every tRPC sighting carries a shape, and no HTTP or MCP one does; each with its service's input", () => {
		const shapes = Object.fromEntries(
			reading.sightings
				.filter((s) => s.binding === "trpc")
				.map((s) => [s.name, s.shape]),
		);
		expect(shapes["products.search"]).toBe("query · input catalogSearch.input");
		expect(shapes["orders.list"]).toBe("query · input ordersList.input");
		expect(Object.values(shapes).every((v) => typeof v === "string")).toBe(
			true,
		);
		expect(
			reading.sightings.filter((s) => s.binding !== "trpc" && "shape" in s),
		).toEqual([]);
	});

	test("HTTP routes by name and count: one per method", () => {
		expect(names(reading, "http")).toEqual([
			"DELETE /api/session",
			"GET /api/auth/*",
			"GET /health",
			"POST /api/auth/*",
			"POST /mcp",
			"POST /webhook/orders",
		]);
	});

	test("MCP tools by name and count: from the tools file's array only", () => {
		expect(names(reading, "mcp")).toEqual(["orders_list", "products_search"]);
	});

	test("the in-app agent's tool, a test file's route and a Map's `get` are not sighted", () => {
		const all = reading.sightings.map((s) => s.name);
		expect(all).not.toContain("orders_agent_lookup");
		expect(all).not.toContain("GET /only-in-a-test");
		expect(all.some((n) => n.includes("mode"))).toBe(false);
		expect(reading.sightings.some((s) => s.file.endsWith(".test.ts"))).toBe(
			false,
		);
	});

	test("tables by name and count, pages by path, layout routes left out", () => {
		expect(reading.tables.map((t) => t.name)).toEqual([
			"Customer",
			"Profile",
			"Order",
			"Product",
		]);
		expect(reading.pages.map((p) => p.path)).toEqual(["/", "/items/:id"]);
	});

	test("the helper call resolves through the client's paths file, backend/src/paths/web.ts: `/items/:id`, its expression and helper named", () => {
		expect(reading.pages[1]).toEqual({
			kind: "page",
			name: "item",
			client: "client/src",
			path: "/items/:id",
			reads: [],
			tools: [],
			resolved: {
				expression: 'urls.item(":id")',
				helper: PATHS,
			},
		});
	});
});

describe("options", () => {
	test("the MCP tools are the arrays the MCP server imports: a module's agent tools, which it does not import, are never read as tools", () => {
		const reading = readService(FIXTURE);
		expect(names(reading, "mcp")).toEqual(["orders_list", "products_search"]);
		expect(
			reading.sightings.filter((s) => s.binding === "mcp").map((s) => s.file),
		).toEqual([
			"backend/src/wiring/mcp/tools.ts",
			"backend/src/wiring/mcp/tools.ts",
		]);
	});
});

function hole(name: string): string {
	return ["$", "{", name, "}"].join("");
}

describe("shapes that cannot be read go to unresolved", () => {
	const roots: string[] = [];
	afterEach(() => {
		for (const each of roots.splice(0)) {
			rmSync(each, { recursive: true, force: true });
		}
	});

	function service(files: Record<string, string>): string {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-reader-"));
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), text);
		}
		roots.push(dir);
		return dir;
	}

	test("an spa route in any form but its one is one line naming the form, not drawn, nothing under it read: a literal path, a string in braces, an expression, a template, a relative path through the helper, an index route", () => {
		const dir = service({
			[PATHS]:
				"export const urls = { a: () => '/a', rel: () => 'rel', b: () => '/b' };",
			"client/src/r.tsx": [
				`import { urls } from '${FROM}';`,
				"export const r = <>",
				'  <Route path="/x"><Route path={urls.b()} /></Route>',
				'  <Route path={"*"} />',
				"  <Route path={paths.b} />",
				"  <Route path={`/c`} />",
				"  <Route path={urls.rel()} />",
				"  <Route path={urls.a()}><Route index /></Route>",
				"</>;",
			].join("\n"),
		});
		const reading = readService(dir);
		expect(reading.pages.map((p) => p.path)).toEqual(["/a"]);
		expect(besideSurfaces(reading.unresolved)).toEqual(
			[
				"<Route index />",
				'<Route path="/x">',
				'<Route path={"*"} />',
				"<Route path={`/c`} />",
				"<Route path={paths.b} />",
				"<Route path={urls.rel()} />",
			].map((route) => ({
				file: "client/src/r.tsx",
				text: `${SPA_FORM}: ${route}`,
			})),
		);
	});

	test("routes of one client at one path, a parameter's name aside, are each read and each a route at its file, no line", () => {
		const dir = service({
			[PATHS]: `export const urls = { a: (id: string) => \`/a/${hole("id")}\`, b: () => '/a/:x' };`,
			"client/src/one.tsx": `import { urls } from '${FROM}';\nexport const r = <Route path={urls.a(':id')} />;`,
			"client/src/two.tsx": `import { urls } from '${FROM}';\nexport const r = <><Route path={urls.b()} /><Route path={urls.a(':id')} /></>;`,
		});
		const reading = readService(dir);
		expect(reading.pages.map((p) => p.path)).toEqual([
			"/a/:id",
			"/a/:x",
			"/a/:id",
		]);
		expect(reading.routes).toEqual([
			{ file: "client/src/one.tsx", name: "/a/:id" },
			{ file: "client/src/two.tsx", name: "/a/:x" },
			{ file: "client/src/two.tsx", name: "/a/:id" },
		]);
		expect(besideSurfaces(reading.unresolved)).toEqual([]);
	});

	test("the helper rule's resolvable shapes: `as const`, `satisfies`, an alias, a function expression, a string body, holes by name", () => {
		const dir = service({
			"client/src/h.ts": [
				"export const h = {",
				"  plain: () => '/plain',",
				`  two: (a: string, b: string) => \`/x/${hole("b")}/${hole("a")}\`,`,
				`  fn: function (id: string) { return \`/f/${hole("id")}\`; },`,
				"} as const;",
				`export const s = { one: (id: string) => \`/s/${hole("id")}\` } satisfies object;`,
			].join("\n"),
			"client/src/r.tsx": [
				"import { h as alias, s } from './h.ts';",
				"export const r = <>",
				"  <Route path={alias.plain()} />",
				"  <Route path={alias.two('A', 'B')} />",
				"  <Route path={s.one(':id')} />",
				"  <Route path={alias.fn(':id')} />",
				"</>;",
			].join("\n"),
		});
		expect(
			readService(dir).pages.map((p) => [p.path, p.resolved.expression]),
		).toEqual([
			["/plain", "alias.plain()"],
			["/x/B/A", "alias.two('A', 'B')"],
			["/s/:id", "s.one(':id')"],
			["/f/:id", "alias.fn(':id')"],
		]);
	});

	test.each([
		["no helper import", "", "urls.a()"],
		["no such property", "import { urls } from './urls.ts';", "urls.missing()"],
		[
			"a non-literal argument",
			"import { urls } from './urls.ts';",
			"urls.b(id)",
		],
		[
			"a hole that is not a parameter",
			"import { urls } from './urls.ts';",
			"urls.c('x')",
		],
		[
			"a wrong argument count, too few",
			"import { urls } from './urls.ts';",
			"urls.b()",
		],
		[
			"a wrong argument count, too many",
			"import { urls } from './urls.ts';",
			"urls.a('x')",
		],
		["a default import", "import urls from './urls.ts';", "urls.a()"],
		["a namespace import", "import * as urls from './urls.ts';", "urls.a()"],
		["a missing helper file", "import { urls } from './gone.ts';", "urls.a()"],
		["a package specifier", "import { urls } from 'urls';", "urls.a()"],
		["a computed member", "import { urls } from './urls.ts';", "urls['a']()"],
		[
			"a property that is not a function",
			"import { urls } from './urls.ts';",
			"urls.d()",
		],
		[
			"a function with a statement body",
			"import { urls } from './urls.ts';",
			"urls.e()",
		],
		[
			"a destructured parameter",
			"import { urls } from './urls.ts';",
			"urls.f('x')",
		],
		[
			"a hole that is an expression",
			"import { urls } from './urls.ts';",
			"urls.g('x')",
		],
		[
			"a helper composing a helper",
			"import { urls } from './urls.ts';",
			"urls.h()",
		],
	])("%s: one line naming the form, no page", (_, importLine, call) => {
		const dir = service({
			"client/src/urls.ts": [
				"const base = '/base';",
				"export const urls = {",
				"  a: () => '/a',",
				`  b: (id: string) => \`/b/${hole("id")}\`,`,
				`  c: (id: string) => \`/c/${hole("other")}\`,`,
				"  d: '/d',",
				"  e: () => { const x = '/e'; return x; },",
				`  f: ({ id }: { id: string }) => \`/f/${hole("id")}\`,`,
				`  g: (id: string) => \`/g/${hole("id.trim()")}\`,`,
				`  h: () => \`${hole("base")}/h\`,`,
				"};",
				"export default urls;",
			].join("\n"),
			"client/src/r.tsx": [
				importLine,
				`export const r = <Route path={${call}} />;`,
			].join("\n"),
		});
		const reading = readService(dir);
		expect(reading.pages).toEqual([]);
		expect(besideSurfaces(reading.unresolved)).toEqual([
			{
				file: "client/src/r.tsx",
				text: `${SPA_FORM}: <Route path={${call}} />`,
			},
		]);
	});

	test("a file that does not parse throws, naming the file", () => {
		const dir = service({ "backend/src/broken.ts": "app.get(" });
		expect(() => readService(dir)).toThrow("backend/src/broken.ts");
	});

	test("a procedure's shape: its kind, then ` · input ` and the whole `.input(…)` argument, whitespace runs collapsed, never cut; a procedure outside its form keeps it, a route has none", () => {
		const long = `z.object({ ${"field: z.string(), ".repeat(6)}last: z.number() })`;
		const dir = service({
			"backend/src/providers/procedures/trpc.ts": "export const router = 0;",
			"backend/src/modules/A/router.ts": [
				'import { router } from "../../providers/procedures/trpc.ts";',
				"export const moduleRouter = router({",
				"  plain: p.query(() => 1),",
				"  typed: p.input(z.string()).mutation(() => 1),",
				"  chained: p.use(m).input(schema).meta({ a: 1 }).query(() => 1),",
				"  live: p.subscription(() => 1),",
				"  multi: p",
				"    .input(",
				"      z.object({",
				"        id:   z.string(),",
				"        n: z.number(),",
				"      }),",
				"    )",
				"    .query(() => 1),",
				`  long: p.input(${long}).query(() => 1),`,
				"});",
			].join("\n"),
			"backend/src/wiring/trpc/appRouter.ts": [
				'import { moduleRouter as aRouter } from "../../modules/A/router.ts";',
				'import { router } from "../../providers/procedures/trpc.ts";',
				"export const appRouter = router({ a: aRouter });",
			].join("\n"),
			"backend/src/app.ts": "app.route({ method: 'GET', url: '/x', handler });",
		});
		const collapsed = long.replace(/\s+/g, " ");
		expect(collapsed.length).toBeGreaterThan(80);
		expect(
			readService(dir).sightings.map((s) => [
				s.name,
				"shape" in s ? s.shape : "absent",
			]),
		).toEqual([
			["GET /x", "absent"],
			["a.chained", "query · input schema"],
			["a.live", "subscription"],
			["a.long", `query · input ${collapsed}`],
			["a.multi", "query · input z.object({ id: z.string(), n: z.number(), })"],
			["a.plain", "query"],
			["a.typed", "mutation · input z.string()"],
		]);
	});

	test("a missing schema, client and tools file read as nothing, not as errors", () => {
		const dir = service({
			"backend/src/app.ts":
				"app.route({ method: 'GET', url: '/a', handler: h });",
		});
		expect({ ...readService(dir), schema: undefined }).toEqual({
			sightings: [
				{
					kind: "surface",
					name: "GET /a",
					binding: "http",
					file: "backend/src/app.ts",
				},
			],
			sessions: false,
			tables: [],
			pages: [],
			unresolved: [
				{ file: "backend/src/app.ts", text: "GET /a", form: "route" },
			],
			writes: [],
		});
	});
});

const WRITES = fileURLToPath(
	new URL("../../fixtures/writes/", import.meta.url),
);

describe("the writes fixture", () => {
	const expectedWrites = JSON.parse(
		readFileSync(join(WRITES, "expected.json"), "utf8"),
	) as { reading: ServiceReading };

	test("yields exactly the reading its hand-written expected.json holds: four writes, nothing unresolved", () => {
		const reading = readService(WRITES);
		expect({ ...reading, schema: undefined }).toEqual(expectedWrites.reading);
		expect(reading.writes).toHaveLength(4);
		expect(besideSurfaces(reading.unresolved)).toHaveLength(0);
	});
});

const TEMPLATES = fileURLToPath(
	new URL("../../../generator/templates/", import.meta.url),
);
const TEMPLATE = {
	trpc: readFileSync(
		join(
			TEMPLATES,
			"../fixtures/add-surface/auth/backend/src/providers/procedures/trpc.ts",
		),
		"utf8",
	),
	trpcNoAuth: readFileSync(
		join(TEMPLATES, "project/backend/src/providers/procedures/trpc.ts"),
		"utf8",
	),
	hooks: readFileSync(
		join(TEMPLATES, "auth/backend/src/modules/Auth/hooks.ts"),
		"utf8",
	),
	spaGuard: readFileSync(
		join(
			TEMPLATES,
			"clients/spa/client-auth/src/components/AuthRequiredRoute.tsx",
		),
		"utf8",
	),
	ssrGuard: readFileSync(
		join(
			TEMPLATES,
			"clients/ssr/client-auth/src/components/AuthRequiredRoute.tsx",
		),
		"utf8",
	),
};

describe("access, read from Psytogen's own definitions: builders, route hooks, page guards and a tool's copy", () => {
	const roots: string[] = [];
	afterEach(() => {
		for (const each of roots.splice(0)) {
			rmSync(each, { recursive: true, force: true });
		}
	});

	function service(files: Record<string, string>): string {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-access-"));
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), text);
		}
		roots.push(dir);
		return dir;
	}

	function fields(reading: ServiceReading): string[][] {
		return reading.sightings.map((s) => [
			s.name,
			"builder" in s ? String(s.builder) : "absent",
			"access" in s ? String(s.access) : "absent",
		]);
	}

	test("the no-auth template's publicProcedure is anyone and the project has no sessions; the session check in another style (single quotes, a spread context, no semicolons), or in words a name holds, is signed-in, and a refusal of any other form is unread", () => {
		const offered = (builder: string, name: string) => ({
			"backend/src/providers/offers/offers.ts": "export const serve = 0;",
			[`backend/src/modules/A/services/${name}.ts`]: `export const ${name} = 0;`,
			"backend/src/modules/A/router.ts": [
				'import { serve } from "../../providers/offers/offers.ts";',
				`import { ${builder}, router } from "../../providers/procedures/trpc.ts";`,
				`import { ${name} as a${name} } from "./services/${name}.ts";`,
				`export const moduleRouter = router({ ${name}: ${builder}.input(a${name}.input).query(serve(a${name})) });`,
			].join("\n"),
			"backend/src/wiring/trpc/appRouter.ts": [
				'import { moduleRouter as aRouter } from "../../modules/A/router.ts";',
				'import { router } from "../../providers/procedures/trpc.ts";',
				"export const appRouter = router({ a: aRouter });",
			].join("\n"),
		});
		const noAuth = service({
			"backend/src/providers/procedures/trpc.ts": TEMPLATE.trpcNoAuth,
			...offered("publicProcedure", "open"),
		});
		const plain = readService(noAuth);
		expect(fields(plain)).toEqual([["a.open", "absent", "anyone"]]);
		expect(plain.sessions).toBe(false);
		const styled = service({
			...offered("protectedProcedure", "me"),
			"backend/src/providers/procedures/trpc.ts": [
				"import { TRPCError, initTRPC } from '@trpc/server'",
				"const t = initTRPC.context<Context>().create({ isDev: true })",
				"export const router = t.router",
				"export const protectedProcedure = t.procedure.use(({ ctx, next }) => {",
				"  if (ctx.session === null) throw new TRPCError({ code: 'UNAUTHORIZED' })",
				"  return next({ ctx: { ...ctx, session: ctx.session } })",
				"})",
			].join("\n"),
		});
		expect(fields(readService(styled))).toEqual([
			["a.me", "absent", "signed-in"],
		]);
		const worded = (refusal: string) =>
			readService(
				service({
					...offered("protectedProcedure", "me"),
					"backend/src/providers/procedures/trpc.ts": [
						'import { TRPCError, initTRPC } from "@trpc/server";',
						"const t = initTRPC.context<Context>().create({});",
						"export const router = t.router;",
						'export const NOT_SIGNED_IN = "nobody is signed in";',
						"export const protectedProcedure = t.procedure.use(({ ctx, next }) => {",
						`\tif (ctx.session === null) throw new TRPCError({ ${refusal} });`,
						"\treturn next({ ctx: { session: ctx.session } });",
						"});",
					].join("\n"),
				}),
			);
		const code = 'code: "UNAUTHORIZED"';
		const told = worded(`${code}, message: NOT_SIGNED_IN`);
		expect(fields(told)).toEqual([["a.me", "absent", "signed-in"]]);
		expect(told.sessions).toBe(true);
		for (const other of [
			`${code}, message: wordsOf(ctx)`,
			`${code}, cause: NOT_SIGNED_IN`,
			'code: "FORBIDDEN", message: NOT_SIGNED_IN',
		]) {
			expect(fields(worded(other)), other).toEqual([
				["a.me", "protectedProcedure", "absent"],
			]);
		}
	});

	test("page guards followed to their definitions in the generator's form (`AuthRequiredRoute`): a layout's guard reaches its pages; under none, anyone; under a layout of the project's own, a page's own element wrapping another, a member name or a fragment, no access", () => {
		const dir = service({
			"client/src/components/AuthRequiredRoute.tsx": TEMPLATE.spaGuard,
			"client/src/components/Imitation.tsx":
				"export function Imitation() {\n\treturn <Outlet />;\n}\n",
			"client/src/urls.ts": `export const urls = { ${[
				"home: () => '/'",
				"inside: () => '/in'",
				"admin: () => '/admin'",
				"deeper: () => '/deeper'",
				"imitated: () => '/imitated'",
				"member: () => '/member'",
				"fragment: () => '/fragment'",
			].join(", ")} };`,
			"client/src/r.tsx": [
				'import { AuthRequiredRoute } from "./components/AuthRequiredRoute.tsx";',
				'import { Imitation } from "./components/Imitation.tsx";',
				'import { urls } from "./urls.ts";',
				"export const r = <Routes>",
				"  <Route path={urls.home()} element={<HomePage />} />",
				"  <Route element={<AuthRequiredRoute />}>",
				"    <Route path={urls.inside()} element={<InPage />} />",
				"    <Route path={urls.admin()} element={<Guard><AdminPage /></Guard>} />",
				"    <Route element={<Layout />}>",
				"      <Route path={urls.deeper()} element={<DeepPage />} />",
				"    </Route>",
				"  </Route>",
				"  <Route element={<Imitation />}>",
				"    <Route path={urls.imitated()} element={<P />} />",
				"  </Route>",
				"  <Route path={urls.member()} element={<Auth.Required><P /></Auth.Required>} />",
				"  <Route path={urls.fragment()} element={<><P /></>} />",
				"</Routes>;",
			].join("\n"),
		});
		const reading = readService(dir);
		expect(
			reading.pages.map((p) => [p.path, "access" in p ? p.access : "absent"]),
		).toEqual([
			["/", "anyone"],
			["/in", "signed-in"],
			["/admin", "absent"],
			["/deeper", "absent"],
			["/imitated", "absent"],
			["/member", "absent"],
			["/fragment", "absent"],
		]);
		expect(reading.sessions).toBe(true);
	});

	test("an ssr layout module in the generator's form (`AuthRequiredRoute`, its loader and its default export) reads signed-in", () => {
		const dir = service({
			"client/src/components/AuthRequiredRoute.tsx": TEMPLATE.ssrGuard,
			"client/src/pages/Home.tsx":
				"export default function Home() {\n\treturn null;\n}\n",
			"client/src/pages/Open.tsx":
				"export default function Open() {\n\treturn null;\n}\n",
			"client/src/routes.ts": [
				'import { layout, route } from "@react-router/dev/routes";',
				'import { urls } from "./urls.ts";',
				"export default [",
				'\troute(urls.open(), "./pages/Open.tsx"),',
				'\tlayout("./components/AuthRequiredRoute.tsx", [',
				'\t\troute(urls.home(), "./pages/Home.tsx"),',
				"\t]),",
				"];",
			].join("\n"),
			"client/src/urls.ts":
				'export const urls = {\n\thome: () => "/",\n\topen: () => "/open",\n};\n',
		});
		const reading = readService(dir, {
			clients: [{ name: "client", path: "client", form: "ssr" }],
		});
		expect(reading.pages.map((p) => [p.path, p.access])).toEqual([
			["/open", "anyone"],
			["/", "signed-in"],
		]);
	});
});

const READ_MODELS = fileURLToPath(
	new URL("../../fixtures/read-models/", import.meta.url),
);

describe("the read-models fixture", () => {
	const expectedReading = JSON.parse(
		readFileSync(join(READ_MODELS, "expected.json"), "utf8"),
	).reading as Pick<ServiceReading, "writes" | "reads">;

	test("with its registration, gives exactly the expected writes, each with its inline, and the expected reads", () => {
		const reading = readService(READ_MODELS);
		expect(reading.writes).toEqual(expectedReading.writes);
		expect(reading.reads).toEqual(expectedReading.reads);
		expect(besideSurfaces(reading.unresolved)).toEqual([]);
	});

	test("books.add reads nothing; every procedure is sighted with its access, read from its builder's definition", () => {
		const reading = readService(READ_MODELS);
		expect(
			(reading.reads ?? []).filter((r) => r.surface === "books.add"),
		).toEqual([]);
		expect(
			reading.sightings.map((s) => [s.name, s.access ?? s.builder]),
		).toEqual([
			["books.add", "signed-in"],
			["books.list", "anyone"],
			["books.stats", "signed-in"],
		]);
	});
});

describe("the reach rule", () => {
	const roots: string[] = [];
	afterEach(() => {
		for (const each of roots.splice(0)) {
			rmSync(each, { recursive: true, force: true });
		}
	});

	const SCHEMA = [
		"model Fact {",
		"  id String @id",
		"}",
		"model Shelf {",
		"  id String @id",
		"}",
	].join("\n");

	function service(files: Record<string, string>): string {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-reach-"));
		for (const [path, text] of Object.entries({
			"backend/prisma/schema.prisma": SCHEMA,
			...files,
		})) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), withStoreTag(path, text));
		}
		roots.push(dir);
		return dir;
	}

	test("an inline and an outside write of one table, op and file are two writes", () => {
		const dir = service({
			"backend/src/a.ts": [
				"export const registration = { inline: [add] };",
				"export async function add() {",
				'  await sql`UPDATE "Shelf" SET id = 1`;',
				"}",
				"export async function touch() {",
				'  await sql`UPDATE "Shelf" SET id = 2`;',
				"}",
			].join("\n"),
		});
		expect(readService(dir).writes).toEqual([
			{ table: "Shelf", op: "update", file: "backend/src/a.ts" },
			{ table: "Shelf", op: "update", file: "backend/src/a.ts", inline: true },
		]);
	});

	test("the reading's schema: the file looked for and each model; no models without the file", () => {
		const dir = service({ "backend/src/a.ts": "export const a = 1;" });
		const { schema } = readService(dir);
		expect(schema?.file).toBe("backend/prisma/schema.prisma");
		expect(schema?.models?.map((m) => [m.model, m.table])).toEqual([
			["Fact", "Fact"],
			["Shelf", "Shelf"],
		]);
		expect(schema?.models?.[1]?.primaryKey).toEqual({
			name: "Shelf_pkey",
			columns: ["id"],
		});
		expect(readService(dir, { schema: "backend/none.prisma" }).schema).toEqual({
			file: "backend/none.prisma",
		});
	});

	test("a registration's projection, followed through a same-file const arrow and a named relative import, transitively", () => {
		const dir = service({
			"backend/src/a.ts": [
				'import { project } from "./b.js";',
				"const keep = async () => { await project(); };",
				"export const registration = { inline: [keep] };",
			].join("\n"),
			"backend/src/b.ts": [
				'import { deeper } from "./c";',
				"export async function project() { await deeper(); }",
			].join("\n"),
			"backend/src/c.ts":
				'export async function deeper() { await sql`INSERT INTO "Shelf" (id) VALUES (1) ON CONFLICT (id) DO UPDATE SET id = 1`; }',
		});
		expect(readService(dir).writes).toEqual([
			{ table: "Shelf", op: "upsert", file: "backend/src/c.ts", inline: true },
		]);
	});

	test("not followed: a member call, a default import, a namespace import, a call through a variable", () => {
		const dir = service({
			"backend/src/a.ts": [
				'import d from "./d.ts";',
				'import * as n from "./n.ts";',
				'import { o } from "./o.ts";',
				"export const registration = { inline: [add] };",
				"export async function add() {",
				"  await o.write();",
				"  await d();",
				"  await n.write();",
				"  const f = d;",
				"  await f();",
				"}",
			].join("\n"),
			"backend/src/d.ts":
				'export default async function () { await sql`INSERT INTO "Shelf" (id) VALUES (1)`; }',
			"backend/src/n.ts":
				'export async function write() { await sql`DELETE FROM "Shelf"`; }',
			"backend/src/o.ts":
				'export const o = { write: async () => { await sql`INSERT INTO "Shelf" (id) VALUES (1) ON CONFLICT (id) DO UPDATE SET id = 1`; } };',
		});
		const writes = readService(dir).writes;
		expect(writes.some((w) => "inline" in w)).toBe(false);
		expect(writes).toHaveLength(3);
	});

	test("a service with no read reads nothing: the key is absent", () => {
		const dir = service({
			"backend/src/a.ts":
				'export async function f() { await sql`INSERT INTO "Fact" (id) VALUES (1)`; }',
		});
		expect("reads" in readService(dir)).toBe(false);
	});
});

describe("tools", () => {
	const PAGE_TOOLS = fileURLToPath(
		new URL("../../fixtures/page-tools/", import.meta.url),
	);
	const reading = readService(PAGE_TOOLS);

	test("sights `@psytogen/flow`'s `tool` by a literal name, sorted by file then name", () => {
		expect(reading.tools).toEqual([
			{ name: "lookup", file: "backend/src/modules/Order/tools.ts" },
			{ name: "refund", file: "backend/src/providers/agent/tools.ts" },
		]);
	});

	test("sights nothing for another package's `tool`, a file's own `tool` or a test file; a hole is unresolved with the call's first line", () => {
		const files = (reading.tools ?? []).map((t) => t.file);
		for (const file of [
			"backend/src/modules/Order/other.ts",
			"backend/src/modules/Order/local.ts",
			"backend/src/modules/Order/tools.test.ts",
			"backend/src/modules/Order/hole.ts",
		]) {
			expect(files, file).not.toContain(file);
		}
		expect(besideSurfaces(reading.unresolved)).toEqual([
			{ file: "backend/src/modules/Order/hole.ts", text: "tool({" },
		]);
	});

	test("sights a tool named by a const, exported or not, as a flow's name is; a let is unresolved", () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-reader-tools-"));
		try {
			const file = join(dir, "backend/src/modules/Order/tools.ts");
			mkdirSync(dirname(file), { recursive: true });
			writeFileSync(
				file,
				[
					'import { tool } from "@psytogen/flow";',
					'const LOOKUP = "lookup";',
					'export const REFUND = "refund";',
					'let LATER = "later";',
					"export const lookup = tool({ name: LOOKUP });",
					"export const refund = tool({ name: REFUND });",
					"export const later = tool({ name: LATER });",
					"",
				].join("\n"),
			);
			const r = readService(dir);
			expect(r.tools).toEqual([
				{ name: "lookup", file: "backend/src/modules/Order/tools.ts" },
				{ name: "refund", file: "backend/src/modules/Order/tools.ts" },
			]);
			expect(besideSurfaces(r.unresolved)).toEqual([
				{
					file: "backend/src/modules/Order/tools.ts",
					text: "tool({ name: LATER })",
				},
			]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("a tool({ approval: true }) and approval: false are sighted with that mark; no key, none; APPROVE and flag are a line each, the tool sighted without the mark", () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-reader-approval-"));
		try {
			const file = join(dir, "backend/src/modules/Order/tools.ts");
			mkdirSync(dirname(file), { recursive: true });
			writeFileSync(
				file,
				[
					'import { tool } from "@psytogen/flow";',
					"const APPROVE = true;",
					"declare const flag: true;",
					'export const refund = tool({ name: "refund", approval: true });',
					'export const close = tool({ name: "close", approval: APPROVE });',
					'export const open = tool({ name: "open", approval: false });',
					'export const lookup = tool({ name: "lookup" });',
					'export const maybe = tool({ name: "maybe", approval: flag });',
					"",
				].join("\n"),
			);
			const r = readService(dir);
			const at = "backend/src/modules/Order/tools.ts";
			expect(r.tools).toEqual([
				{ name: "close", file: at },
				{ name: "lookup", file: at },
				{ name: "maybe", file: at },
				{ name: "open", file: at, approval: false },
				{ name: "refund", file: at, approval: true },
			]);
			expect(besideSurfaces(r.unresolved)).toEqual([
				{
					file: at,
					text: `${APPROVAL_FORM}: tool({ name: "close", approval: APPROVE })`,
				},
				{
					file: at,
					text: `${APPROVAL_FORM}: tool({ name: "maybe", approval: flag })`,
				},
			]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("a hand-written tool() whose run acts on its own is one line naming its first act; a helper of another file, a local and Effect's other members are none", () => {
		const at = "backend/src/modules/Order/tools.ts";
		const other = "backend/src/modules/Order/other.ts";
		const line = (name: string, what: string, text: string) =>
			`the tool ${name} acts on its own, through ${what}: offer a service as agentTool(<service>, <rule>, { approval }) instead: ${text}`;
		const unread = (name: string, what: string, text: string) => ({
			file: at,
			text: line(name, what, text),
		});
		const made: string[] = [];
		const project = (files: Record<string, string>) => {
			const dir = mkdtempSync(join(tmpdir(), "psytogen-reader-acts-"));
			made.push(dir);
			for (const [path, text] of Object.entries(files)) {
				const file = join(dir, path);
				mkdirSync(dirname(file), { recursive: true });
				writeFileSync(file, text);
			}
			return readService(dir);
		};
		const source = (body: readonly string[]) => body.join("\n");
		const flow =
			'import { FlowContext, inStep, runService, runUnitOfWork, signal, startFlow, step, tool } from "@psytogen/flow";';
		try {
			const reading = project({
				[other]: source([
					'import { runService } from "@psytogen/flow";',
					"export const elsewhere = (svc: string) => runService(svc);",
					"",
				]),
				[at]: source([
					flow,
					'import { Context, Effect } from "effect";',
					'import { elsewhere } from "./other.ts";',
					"const here = (svc: string) => runService(svc);",
					'export class Pages extends Context.Service<Pages, string>()("Pages") {}',
					"const fill = (value: string) => value;",
					'export const runServiceTool = tool({ name: "runService", run: (svc: string) => runService(svc) });',
					'export const inStepTool = tool({ name: "inStep", run: (svc: string) => inStep(svc) });',
					'export const unit = tool({ name: "unit", run: (svc: string) => runUnitOfWork(svc) });',
					'export const stepTool = tool({ name: "step", run: (svc: string) => step(svc) });',
					'export const startFlowTool = tool({ name: "startFlow", run: (svc: string) => startFlow(svc) });',
					'export const signalTool = tool({ name: "signal", run: (svc: string) => signal(svc) });',
					'export const store = tool({ name: "store", run: () => FlowContext });',
					'export const runtime = tool({ name: "runtime", run: () => Effect.runPromise(Effect.succeed(1)) });',
					'export const helper = tool({ name: "helper", run: (svc: string) => here(svc) });',
					'export const away = tool({ name: "elsewhere", run: (svc: string) => elsewhere(svc) });',
					'export const local = tool({ name: "local", run: (runService: (svc: string) => void) => runService(svc) });',
					'export const succeed = tool({ name: "succeed", run: () => Effect.succeed(1) });',
					'export const navigate = tool({ name: "navigate", run: (input: string) => Effect.map(Effect.serviceOption(Pages), () => fill(input)) });',
					'export const effectRuntime = tool({ name: "effectRuntime", run: () => Effect.runtime() });',
					'export const bare = tool({ name: "bare" });',
					'export const first = tool({ name: "first", run: (svc: string) => { signal(svc); return runService(svc); } });',
					"",
				]),
			});
			expect(reading.tools).toEqual(
				[
					"bare",
					"effectRuntime",
					"elsewhere",
					"first",
					"helper",
					"inStep",
					"local",
					"navigate",
					"runService",
					"runtime",
					"signal",
					"startFlow",
					"step",
					"store",
					"succeed",
					"unit",
				].map((name) => ({ name, file: at })),
			);
			expect(besideSurfaces(reading.unresolved)).toEqual([
				unread("first", "signal", "signal(svc)"),
				unread("helper", "runService", "runService(svc)"),
				unread("inStep", "inStep", "inStep(svc)"),
				unread("runService", "runService", "runService(svc)"),
				unread(
					"runtime",
					"Effect.runPromise",
					"Effect.runPromise(Effect.succeed(1))",
				),
				unread("signal", "signal", "signal(svc)"),
				unread("startFlow", "startFlow", "startFlow(svc)"),
				unread("step", "step", "step(svc)"),
				unread("store", "FlowContext", "FlowContext"),
				unread("unit", "runUnitOfWork", "runUnitOfWork(svc)"),
			]);
		} finally {
			for (const dir of made) rmSync(dir, { recursive: true, force: true });
		}
	});

	test("absent when nothing is sighted, never an empty list", () => {
		const FLOWS = fileURLToPath(
			new URL("../../fixtures/flows/", import.meta.url),
		);
		expect("tools" in readService(FLOWS)).toBe(false);
	});
});

describe("SQL writes under the store's tag", () => {
	const roots: string[] = [];
	afterEach(() => {
		for (const dir of roots.splice(0)) {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	const SCHEMA = [
		'model Shelf {\n  id String @id\n  @@map("shelf")\n}',
		'model Tally {\n  id String @id\n  @@map("tally")\n}',
		"model Badge {\n  id String @id\n}",
		"",
	].join("\n");

	function service(files: Record<string, string>, schema = true): string {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-sql-"));
		const all = {
			...(schema ? { "backend/prisma/schema.prisma": SCHEMA } : {}),
			...files,
		};
		for (const [path, text] of Object.entries(all)) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), withStoreTag(path, text));
		}
		roots.push(dir);
		return dir;
	}

	test("INSERT INTO, UPDATE and DELETE FROM a table of the schema read create, update and delete; ON CONFLICT … DO UPDATE reads upsert", () => {
		const dir = service({
			"backend/src/a.ts": [
				"export const one = (sql: Sql) => sql`INSERT INTO shelf (id) VALUES (" +
					hole("1") +
					")`;",
				"export const two = (sql: Sql) => sql`insert into SHELF (id) VALUES (1) ON CONFLICT (id) DO UPDATE SET id = EXCLUDED.id`;",
				"export const three = (sql: Sql) => sql`UPDATE tally SET n = 1`;",
				"export const four = (sql: Sql) => sql`",
				['  DELETE FROM "Badge" WHERE id = ', hole("1"), "`;"].join(""),
				"export const five = (sql: Sql) => sql<Row>`UPDATE shelf(id) SET id = 1`;",
				"export const six = (store: PostgresStore) => store.sql`INSERT INTO tally(id) VALUES (1) ON CONFLICT DO NOTHING`;",
				"export const seven = (sql: Sql) => sql`INSERT INTO shelf (id) VALUES (" +
					hole("1") +
					") ON CONFLICT (id) DO UPDATE SET n = " +
					hole("2") +
					"`;",
			].join("\n"),
			"backend/src/a.test.ts":
				"export const t = (sql: Sql) => sql`DELETE FROM shelf`;",
		});
		const reading = readService(dir);
		expect(besideSurfaces(reading.unresolved)).toEqual([]);
		expect(reading.tables.map((t) => t.name)).toEqual([
			"shelf",
			"tally",
			"Badge",
		]);
		expect(reading.writes).toEqual([
			{ table: "Badge", op: "delete", file: "backend/src/a.ts" },
			{ table: "shelf", op: "create", file: "backend/src/a.ts" },
			{ table: "shelf", op: "update", file: "backend/src/a.ts" },
			{ table: "shelf", op: "upsert", file: "backend/src/a.ts" },
			{ table: "tally", op: "create", file: "backend/src/a.ts" },
			{ table: "tally", op: "update", file: "backend/src/a.ts" },
		]);
	});

	test("unresolved, with the first line: an undeclared table, a quoted name of another case and another schema's prefix the table form's, public's prefix, WITH, MERGE, TRUNCATE and COPY the statement form's; a hole as the table and a template starting with a hole unread text", () => {
		const dir = service({
			"backend/src/a.ts": [
				"export const a = (sql: Sql, t) => sql`INSERT INTO " +
					hole("t") +
					" (id) VALUES (1)`;",
				"export const b = (sql: Sql) => sql`UPDATE nowhere SET n = 1`;",
				'export const c = (sql: Sql) => sql`DELETE FROM "Shelf"`;',
				"export const d = (sql: Sql) => sql`WITH x AS (SELECT 1) INSERT INTO shelf SELECT * FROM x`;",
				"export const e = (sql: Sql) => sql`MERGE INTO shelf USING x ON true`;",
				"export const f = (sql: Sql) => sql`TRUNCATE shelf`;",
				"export const g = (sql: Sql) => sql`COPY shelf FROM STDIN`;",
				[
					"export const h = (sql: Sql, s) => sql`",
					hole("s"),
					" FROM shelf`;",
				].join(""),
				"export const j = (sql: Sql) => sql`DELETE FROM public.shelf`;",
				'export const k = (sql: Sql) => sql`DELETE FROM ext."shelf"`;',
			].join("\n"),
		});
		const reading = readService(dir);
		expect(reading.writes).toEqual([]);
		expect(besideSurfaces(reading.unresolved)).toEqual(
			(
				[
					['sql`DELETE FROM "Shelf"`', "table"],
					["sql`DELETE FROM public.shelf`", "statement"],
					['sql`DELETE FROM ext."shelf"`', "table"],
					["sql`COPY shelf FROM STDIN`", "statement"],
					[["sql`INSERT INTO ", hole("t"), " (id) VALUES (1)`"].join("")],
					["sql`MERGE INTO shelf USING x ON true`", "statement"],
					["sql`TRUNCATE shelf`", "statement"],
					["sql`UPDATE nowhere SET n = 1`", "table"],
					[
						"sql`WITH x AS (SELECT 1) INSERT INTO shelf SELECT * FROM x`",
						"statement",
					],
					[["sql`", hole("s"), " FROM shelf`"].join("")],
				] as [string, string?][]
			)
				.map(([text, form]) => ({
					file: "backend/src/a.ts",
					text,
					...(form === undefined ? {} : { form }),
				}))
				.sort((a, b) => (a.text < b.text ? -1 : a.text > b.text ? 1 : 0)),
		);
	});

	test("not a write and not unresolved: SELECT, CREATE TABLE, ALTER, DROP, an empty template; another tag's writing statement is no write, one line of unread text", () => {
		const dir = service({
			"backend/src/a.ts": [
				"export const a = (sql: Sql) => sql`SELECT * FROM shelf`;",
				"export const b = (sql: Sql) => sql`CREATE TABLE IF NOT EXISTS shelf (id text)`;",
				"export const c = (sql: Sql) => sql`ALTER TABLE shelf ADD n int`;",
				"export const d = (sql: Sql) => sql`DROP TABLE shelf`;",
				"export const e = (sql: Sql) => sql``;",
				"export const f = (db) => db`DELETE FROM shelf`;",
			].join("\n"),
		});
		const reading = readService(dir);
		expect(reading.writes).toEqual([]);
		expect(besideSurfaces(reading.unresolved)).toEqual([
			{
				file: "backend/src/a.ts",
				text: "a write is staged in a repository function, stageStatement((sql) => sql`…`): db`DELETE FROM shelf`",
			},
		]);
	});

	test("under the store's tag a write on no table of the schema is the table form's line, a hole for its table one line of unread text, with or without a schema", () => {
		const code = {
			"backend/src/a.ts": [
				"export const a = (sql: Sql) => sql`DELETE FROM shelf`;",
				"export const b = (sql: Sql, t) => sql`INSERT INTO " +
					hole("t") +
					" (id) VALUES (1)`;",
			].join("\n"),
		};
		const unread = [
			{
				file: "backend/src/a.ts",
				text: "sql`DELETE FROM shelf`",
				form: "table",
			},
			{
				file: "backend/src/a.ts",
				text: `sql\`INSERT INTO ${hole("t")} (id) VALUES (1)\``,
			},
		];
		const bare = readService(service(code, false));
		expect(bare.writes).toEqual([]);
		expect(besideSurfaces(bare.unresolved)).toEqual(unread);
		const withSchema = readService(
			service({
				"backend/prisma/schema.prisma": "model Shelf {\n  id String @id\n}\n",
				...code,
			}),
		);
		expect(withSchema.writes).toEqual([]);
		expect(besideSurfaces(withSchema.unresolved)).toEqual(unread);
	});

	test("with a schema: the SQL writes sorted and de-duplicated", () => {
		const dir = service({
			"backend/src/a.ts": [
				"export const d = (sql: Sql) => sql`UPDATE shelf SET id = 1`;",
				"export const a = (sql: Sql) => sql`DELETE FROM shelf`;",
				"export const b = (sql: Sql) => sql`DELETE FROM shelf WHERE id = 1`;",
			].join("\n"),
		});
		expect(readService(dir).writes).toEqual([
			{ table: "shelf", op: "delete", file: "backend/src/a.ts" },
			{ table: "shelf", op: "update", file: "backend/src/a.ts" },
		]);
	});
});

describe("the reach of a registration's inline list", () => {
	const roots: string[] = [];
	afterEach(() => {
		for (const each of roots.splice(0)) {
			rmSync(each, { recursive: true, force: true });
		}
	});

	const SCHEMA = ["shelf", "tally", "badge", "feed"]
		.map((t) => `model M_${t} {\n  id String @id\n  @@map("${t}")\n}\n`)
		.join("");

	function service(files: Record<string, string>): string {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-sql-reach-"));
		const all = { "backend/prisma/schema.prisma": SCHEMA, ...files };
		for (const [path, text] of Object.entries(all)) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), withStoreTag(path, text));
		}
		roots.push(dir);
		return dir;
	}

	test("a registration's inline list is followed with no settings: its projection's write is inline and another export's is not", () => {
		const dir = service({
			"backend/src/shelf.ts": [
				'import type { PostgresStore } from "@psytogen/flow";',
				'type Sql = PostgresStore["sql"];',
				"export const projectShelf = (sql: Sql) => (written) =>",
				"  sql`INSERT INTO shelf (id) VALUES (1) ON CONFLICT (id) DO UPDATE SET id = EXCLUDED.id`;",
				"export const projectTally = (sql: Sql) => (written) =>",
				"  sql`UPDATE tally SET n = 1`;",
			].join("\n"),
			"backend/src/registration.ts": [
				'import { projectShelf, projectTally } from "./shelf.ts";',
				"export const registration = { inline: [projectShelf] };",
				"export const other = { inline: [projectTally] };",
			].join("\n"),
		});
		const reading = readService(dir);
		expect(besideSurfaces(reading.unresolved)).toEqual([]);
		expect(reading.writes).toEqual([
			{
				table: "shelf",
				op: "upsert",
				file: "backend/src/shelf.ts",
				inline: true,
			},
			{ table: "tally", op: "update", file: "backend/src/shelf.ts" },
		]);
	});

	test("a projection listed in an append's own call is one line naming the registration's list; a list of spreads alone is none", () => {
		const dir = service({
			"backend/src/store.ts": [
				"export const a = (store, writes, inline) => store.append(writes, { inline: [...inline] });",
				"export const b = (store, writes, project) => store.append(writes, { inline: [...[], project] });",
			].join("\n"),
		});
		expect(besideSurfaces(readService(dir).unresolved)).toEqual([
			{
				file: "backend/src/store.ts",
				text: "an inline projection is listed in its module's registration, inline: [projectX], never in an append's call: store.append(writes, { inline: [...[], project] })",
			},
		]);
	});
});

describe("the page rule, chosen by each client's form", () => {
	const made: string[] = [];
	afterEach(() => {
		for (const dir of made.splice(0))
			rmSync(dir, { recursive: true, force: true });
	});
	const ROUTE = `import { Route } from "react-router";\nimport { urls } from "./urls.ts";\nexport const r = <Route path={urls.x()} element={<p />} />;\n`;
	const URLS = (path: string) =>
		`export const urls = { x: () => "${path}" };\n`;
	function at(files: Record<string, string>): string {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-forms-"));
		made.push(dir);
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), text);
		}
		return dir;
	}
	const sighted = (r: ServiceReading) => r.pages.map((p) => [p.client, p.path]);

	test("spa: the <Route> rule over <path>/src; no client given, no page read", () => {
		const dir = at({
			"client/src/routes.tsx": ROUTE,
			"client/src/urls.ts": URLS("/x"),
		});
		expect(
			sighted(
				readService(dir, {
					clients: [{ name: "client", path: "client", form: "spa" }],
				}),
			),
		).toEqual([["client/src", "/x"]]);
		expect(sighted(readWith(dir))).toEqual([]);
	});

	test("ssr: the routes.ts rule; a <Route> under it is no page", () => {
		const dir = at({ "client/src/routes.tsx": ROUTE });
		expect(
			readService(dir, {
				clients: [{ name: "client", path: "client", form: "ssr" }],
			}).pages,
		).toEqual([]);
	});

	test("a client at web: web/src is read, client/src is not", () => {
		const dir = at({
			"web/src/routes.tsx": ROUTE,
			"web/src/urls.ts": URLS("/x"),
			"client/src/routes.tsx": ROUTE,
			"client/src/urls.ts": URLS("/stray"),
		});
		expect(
			sighted(
				readService(dir, {
					clients: [{ name: "web", path: "web", form: "spa" }],
				}),
			),
		).toEqual([["web/src", "/x"]]);
	});
});

describe("where the reader looks", () => {
	const roots: string[] = [];
	afterAll(() => {
		for (const r of roots) rmSync(r, { recursive: true, force: true });
	});
	function project(files: Record<string, string>): string {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-scope-"));
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), text);
		}
		roots.push(dir);
		return dir;
	}

	test("a client with its src; no binding: a declared surface is looked for wherever the reader read", () => {
		const bare = project({ "backend/src/app.ts": "" });
		expect(readScope(bare)).toEqual({ clients: [] });
		const whole = project({
			"backend/src/wiring/trpc/appRouter.ts": "",
			"backend/src/providers/mcp/tools.ts": "",
			"client/src/routes.ts": "",
			"admin/pages.ts": "",
		});
		expect(
			readScope(whole, {
				clients: [
					{ name: "client", path: "client", form: "spa" },
					{ name: "admin", path: "admin", form: "spa" },
				],
			}),
		).toEqual({ clients: ["client"] });
	});
});

describe("SQL reads under the store's tag", () => {
	const roots: string[] = [];
	afterEach(() => {
		for (const dir of roots.splice(0)) {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	const SCHEMA = [
		'model Chunk {\n  id String @id\n  @@map("chunks")\n}',
		'model ChunkPassage {\n  id String @id\n  @@map("chunk_passage")\n}',
		'model Fact {\n  id String @id\n  @@map("facts")\n}',
		"model Badge {\n  id String @id\n}",
		"",
	].join("\n");

	function project(
		statements: Record<string, string>,
		schema = true,
		tag = "sql",
	): string {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-sql-reads-"));
		roots.push(dir);
		const files: Record<string, string> = schema
			? { "backend/prisma/schema.prisma": SCHEMA }
			: {};
		const receiver = tag.split(".")[0] as string;
		for (const [label, text] of Object.entries(statements)) {
			files[`backend/src/${label}.ts`] =
				`export const q = (${tag === "sql" ? "sql: Sql" : receiver}, id, t, q) => ${tag}\`${text}\`;\n`;
		}
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), withStoreTag(path, text));
		}
		return dir;
	}

	function tablesBy(
		reading: ServiceReading,
		labels: readonly string[],
	): Record<string, string[]> {
		return Object.fromEntries(
			labels.map((label) => [
				label,
				(reading.tableReads ?? [])
					.filter((r) => r.file === `backend/src/${label}.ts`)
					.map((r) => r.table),
			]),
		);
	}

	test("a statement starting SELECT, or WITH and writing nothing, reads each table of the schema a FROM or a JOIN names; nothing is written or unread", () => {
		const statements: Record<string, string> = {
			plain: `SELECT text FROM chunk_passage WHERE document_id = ${hole("id")}`,
			hybrid: [
				`WITH q AS (SELECT embedding AS v FROM chunks WHERE id = ${hole("id")}),`,
				"sem AS (SELECT id, row_number() OVER (ORDER BY embedding <=> (SELECT v FROM q)) AS r",
				"        FROM chunks ORDER BY embedding <=> (SELECT v FROM q) LIMIT 20),",
				`kw AS (SELECT id, row_number() OVER (ORDER BY ts_rank_cd(tsv, websearch_to_tsquery('english', ${hole("q")})) DESC) AS r`,
				`       FROM chunks WHERE tsv @@ websearch_to_tsquery('english', ${hole("q")})`,
				`       ORDER BY ts_rank_cd(tsv, websearch_to_tsquery('english', ${hole("q")})) DESC LIMIT 20)`,
				"SELECT coalesce(sem.id, kw.id) AS id, sem.r AS semantic_rank, kw.r AS keyword_rank,",
				"       round(coalesce(1.0 / (60 + sem.r), 0) + coalesce(1.0 / (60 + kw.r), 0), 5) AS rrf",
				"FROM sem FULL OUTER JOIN kw ON sem.id = kw.id ORDER BY rrf DESC LIMIT 5",
			].join("\n"),
			qualified:
				'SELECT * FROM "public"."chunk_passage" p JOIN public.chunks c ON c.id = p.document_id',
			subquery: "SELECT * FROM (SELECT document_id FROM chunk_passage) x",
			extract:
				"SELECT EXTRACT(year FROM facts), SUBSTRING(facts FROM 1 FOR 2), 'FROM facts' FROM chunks",
			shadow: "WITH chunks AS (SELECT 1 AS id) SELECT * FROM chunks",
			hole: `SELECT * FROM ${hole("t")} WHERE id = ${hole("id")}`,
			none: "SELECT now()",
			comment: "select id -- from facts\n from chunks /* JOIN facts */",
			lateral:
				"SELECT * FROM chunks c CROSS JOIN LATERAL (SELECT 1 FROM chunk_passage p WHERE p.id = c.id) x",
			only: "SELECT * FROM ONLY chunks",
			functions:
				"SELECT * FROM generate_series(1, 3) g JOIN chunks ON true, unnest(ARRAY[1]) u",
			call: "SELECT * FROM chunk_passage(1)",
			values: "SELECT * FROM (VALUES (1), (2)) v(n)",
			cased:
				'SELECT * FROM "Chunks" a JOIN CHUNK_PASSAGE b ON true JOIN "Badge" c ON true JOIN Badge d ON true',
			distinct: "SELECT * FROM chunks WHERE seq IS DISTINCT FROM facts",
			list: "SELECT * FROM chunks, chunk_passage",
			recursive:
				"WITH RECURSIVE walk(id) AS (SELECT id FROM chunks UNION ALL SELECT id FROM walk) SELECT * FROM walk",
			string: `SELECT * FROM chunks WHERE text LIKE '%${hole("q")}% FROM facts'`,
			dollar: "SELECT $$ FROM facts $$ AS x, $q$ JOIN facts $q$ FROM chunks",
			escaped: "SELECT E'it\\'s FROM facts' FROM chunks",
			locked:
				"WITH x AS (SELECT id FROM chunks FOR NO KEY UPDATE) SELECT * FROM x",
		};
		const reading = readService(project(statements));
		expect(tablesBy(reading, Object.keys(statements))).toEqual({
			plain: ["chunk_passage"],
			hybrid: ["chunks"],
			qualified: ["chunk_passage", "chunks"],
			subquery: ["chunk_passage"],
			extract: ["chunks"],
			shadow: [],
			hole: [],
			none: [],
			comment: ["chunks"],
			lateral: ["chunk_passage", "chunks"],
			only: ["chunks"],
			functions: ["chunks"],
			call: [],
			values: [],
			cased: ["Badge", "chunk_passage"],
			distinct: ["chunks"],
			list: ["chunks"],
			recursive: ["chunks"],
			string: ["chunks"],
			dollar: ["chunks"],
			escaped: ["chunks"],
			locked: ["chunks"],
		});
		expect(reading.writes).toEqual([]);
		expect(besideSurfaces(reading.unresolved)).toEqual([]);
	});

	test("not a read: a WITH that writes is the statement form's line, its whole first line; INSERT … SELECT, UPDATE … FROM and DELETE … USING write their target alone; another tag reads nothing, nor does a tag that is a member, store.sql", () => {
		const statements: Record<string, string> = {
			modifying:
				"WITH gone AS (DELETE FROM chunks RETURNING id) SELECT * FROM gone",
			insert: "INSERT INTO chunks SELECT * FROM chunk_passage",
			update:
				"UPDATE chunks SET seq = p.seq FROM chunk_passage p WHERE p.id = chunks.id",
			remove: "DELETE FROM chunks USING chunk_passage p WHERE p.id = chunks.id",
		};
		const reading = readService(project(statements));
		expect(reading.tableReads).toBeUndefined();
		expect(reading.writes).toEqual([
			{ table: "chunks", op: "create", file: "backend/src/insert.ts" },
			{ table: "chunks", op: "delete", file: "backend/src/remove.ts" },
			{ table: "chunks", op: "update", file: "backend/src/update.ts" },
		]);
		expect(besideSurfaces(reading.unresolved)).toEqual([
			{
				file: "backend/src/modifying.ts",
				text: "sql`WITH gone AS (DELETE FROM chunks RETURNING id) SELECT * FROM gone`",
				form: "statement",
			},
		]);
		const other = project({ db: "SELECT * FROM chunks" }, true, "db");
		expect(readService(other).tableReads).toBeUndefined();
		const member = project(
			{ member: "SELECT * FROM chunks" },
			true,
			"store.sql",
		);
		expect(readService(member).tableReads).toBeUndefined();
	});

	test("with no schema a pure WITH … SELECT reads nothing and is no unread text; under a tag not the store's nothing is read and the read is one line", () => {
		const statements = {
			pure: "WITH x AS (SELECT 1) SELECT * FROM x JOIN chunks ON true",
		};
		const bare = readService(project(statements, false));
		expect(bare.tableReads).toBeUndefined();
		expect(besideSurfaces(bare.unresolved)).toEqual([]);
		const untagged = readService(project(statements, true, "db"));
		expect(untagged.tableReads).toBeUndefined();
		expect(besideSurfaces(untagged.unresolved)).toEqual([
			{
				file: "backend/src/pure.ts",
				text: "a read is made in a repository function, query((sql) => sql`SELECT …`): db`WITH x AS (SELECT 1) SELECT * FROM x JOIN chunks ON true`",
			},
		]);
	});

	test("a call of @psytogen/runtime's nearestIn naming its two tables in string literals reads both, handed, in its repository function's reach; another first argument, or a call through a namespace import, is one line naming the form", () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-search-reads-"));
		roots.push(dir);
		const search = '{ text, vector: [], model: "m", k: 5, found: [] }';
		const spaced = `runtime.nearestIn({ index: "chunk_passage", chunk: "chunks" }, ${search})`;
		const files: Record<string, string> = {
			"backend/prisma/schema.prisma": SCHEMA,
			"backend/src/named.ts": [
				'import { repository } from "@psytogen/flow";',
				'import { nearestIn } from "@psytogen/runtime";',
				"export const nearest = repository((text: string) =>",
				`\tnearestIn({ index: "chunk_passage", chunk: "chunks" }, ${search}),`,
				");",
				"",
			].join("\n"),
			"backend/src/given.ts": [
				'import { repository } from "@psytogen/flow";',
				'import { nearestIn } from "@psytogen/runtime";',
				'const tables = { index: "chunk_passage", chunk: "chunks" };',
				`export const nearest = repository((text: string) => nearestIn(tables, ${search}));`,
				"",
			].join("\n"),
			"backend/src/spaced.ts": [
				'import { repository } from "@psytogen/flow";',
				'import * as runtime from "@psytogen/runtime";',
				`export const nearest = repository((text: string) => ${spaced});`,
				"",
			].join("\n"),
		};
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), text);
		}
		const reading = readService(dir);
		expect(reading.tableReads).toEqual([
			{ table: "chunk_passage", file: "backend/src/named.ts", handed: true },
			{ table: "chunks", file: "backend/src/named.ts", handed: true },
		]);
		expect((reading.repositories ?? []).map((r) => [r.file, r.reads])).toEqual([
			["backend/src/given.ts", []],
			[
				"backend/src/named.ts",
				[
					{ table: "chunk_passage", file: "backend/src/named.ts" },
					{ table: "chunks", file: "backend/src/named.ts" },
				],
			],
			["backend/src/spaced.ts", []],
		]);
		expect(besideSurfaces(reading.unresolved)).toEqual([
			{
				file: "backend/src/given.ts",
				text: `${SEARCH_FORM}: nearestIn(tables, ${search})`,
			},
			{ file: "backend/src/spaced.ts", text: `${SEARCH_FORM}: ${spaced}` },
		]);
	});
});

describe("the table-reads fixture", () => {
	const TABLE_READS = fileURLToPath(
		new URL("../../fixtures/table-reads/", import.meta.url),
	);
	const reading = () => readService(TABLE_READS);

	test("the retrieval file's tagged reads, by file then table: the passages' SELECT and the hybrid query's chunks, none of its CTEs; its WITH … SELECT is no unread text, and the lines left are its four flows outside the one form", () => {
		const r = reading();
		expect(r.tableReads).toEqual([
			{
				table: "chunk_passage",
				file: "backend/src/modules/Document/retrieval.ts",
			},
			{ table: "chunks", file: "backend/src/modules/Document/retrieval.ts" },
		]);
		expect(besideSurfaces(r.unresolved)).toEqual(
			["answer", "relay", "research", "twice"].map((name) => ({
				file: `backend/src/modules/Document/flows/${name}.ts`,
				text: expect.stringMatching(new RegExp(`^Document\\.${name}: `)),
				form: "flow",
			})),
		);
	});

	test("a route's handler reaching a tagged read through a helper reads its table, at the helper's file", () => {
		expect(reading().reads).toEqual([
			{
				surface: "GET /passages",
				binding: "http",
				table: "chunk_passage",
				file: "backend/src/modules/Document/retrieval.ts",
			},
		]);
	});
});

describe("the check is never silent: what is a line and what is not (never-silent.test.ts holds more of its forms)", () => {
	const made: string[] = [];
	afterAll(() => {
		for (const dir of made) rmSync(dir, { recursive: true, force: true });
	});

	function service(files: Record<string, string>): string {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-silent-"));
		made.push(dir);
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), text);
		}
		return dir;
	}

	test("no line for a call that is no route: a map's get, a client's post of a body, a path with no handler, a handler with no path; a statement given as text outside a repository function's reach is no line, whatever runs it", () => {
		const reading = readService(
			service({
				"backend/src/a.ts": [
					'import { handler } from "./handler.ts";',
					'const map = new Map(); map.get("/x");',
					'api.post("/x", body);',
					'cache.delete("/x", { force: true });',
					"server.get(path, handler);",
					'server.get("users", handler);',
					'pool.query("SELECT * FROM facts");',
					"pool.query(text);",
					'logger.execute("update the docs later");',
				].join("\n"),
			}),
		);
		expect(besideSurfaces(reading.unresolved)).toEqual([]);
	});

	test("in a repository function's reach a database client's call is a stop, by spelling: a delegate's query method on a member or a name spelt as a model's delegate, and the client's raw tag; a member so spelt given another method is none, and outside a reach such a call is no line", () => {
		const reading = readService(
			service({
				"backend/prisma/schema.prisma":
					'model Fact {\n  id String @id\n  @@map("facts")\n}\n',
				"backend/src/a.ts": [
					'import { repository, stageStatement } from "@psytogen/flow";',
					'import { Effect } from "effect";',
					"export const viaMember = repository(() => Effect.promise(() => prisma.fact.deleteMany({})));",
					"export const viaName = repository(() => Effect.promise(() => { const { fact } = prisma; return fact.findMany(); }));",
					"export const viaRaw = repository(() => Effect.promise(() => prisma.$queryRaw`SELECT 1`));",
					`export const trimmed = repository((input: { fact: string }) => stageStatement((sql) => sql\`DELETE FROM facts WHERE id = ${hole("input.fact.trim()")}\`));`,
					"export const outside = () => prisma.fact.deleteMany({});",
					"export const listed = (t, list) => t.procedure.query(list);",
					"export const me = (ctx) => ctx.session.user.email.toLowerCase();",
				].join("\n"),
			}),
		);
		expect(
			Object.fromEntries(
				(reading.repositories ?? []).map((r) => [
					r.name,
					r.stops?.map((each) => each.text),
				]),
			),
		).toEqual({
			trimmed: undefined,
			viaMember: ["prisma.fact.deleteMany({})"],
			viaName: ["fact.findMany()"],
			viaRaw: ["prisma.$queryRaw`SELECT 1`"],
		});
		expect(besideSurfaces(reading.unresolved)).toEqual([
			{
				file: "backend/src/a.ts",
				text: "the repository function viaMember reaches prisma.fact.deleteMany({})",
				form: "repository",
			},
		]);
	});

	test("no line for a type-only import of a test file, which is not read, nor for a re-export of one, which is read", () => {
		const reading = readService(
			service({
				"backend/src/modules/A/fixtures.test.ts": "export type T = 1;",
				"backend/src/modules/A/types.ts": [
					'import type { T } from "./fixtures.test.ts";',
					'export * from "./fixtures.test.ts";',
					"export type U = T;",
				].join("\n"),
			}),
		);
		expect(besideSurfaces(reading.unresolved)).toEqual([]);
	});

	test("a file of another form that does not parse is one line naming it, never an error of the reading; a test file of another form is not read", () => {
		const reading = readService(
			service({
				"backend/src/broken.cjs": "module.exports = {",
				"backend/src/hidden.test.mjs":
					'app.route({ method: "POST", url: "/x", handler: async () => 1 });',
				"backend/src/hidden.cjs": [
					"module.exports = (app) => {",
					'\tapp.route({ method: "GET", url: "/known", handler: async () => 1 });',
					"};",
				].join("\n"),
			}),
		);
		expect(besideSurfaces(reading.unresolved).map((u) => u.file)).toEqual([
			"backend/src/broken.cjs",
		]);
		expect(reading.unresolved[0]?.text).toMatch(/^does not parse: /);
		expect(reading.sightings.map((s) => [s.name, s.file])).toEqual([
			["GET /known", "backend/src/hidden.cjs"],
		]);
	});
});

describe("the tag, by where its value comes from", () => {
	const made: string[] = [];
	afterAll(() => {
		for (const dir of made) rmSync(dir, { recursive: true, force: true });
	});

	function service(files: Record<string, string>): string {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-origin-writes-"));
		made.push(dir);
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), text);
		}
		return dir;
	}

	const SCHEMA = 'model Fact {\n  id String @id\n  @@map("facts")\n}\n';
	const A = "backend/src/a.ts";
	const writesOf = (reading: ServiceReading) =>
		reading.writes.map((w) => `${w.op} ${w.table} ${w.file}`);
	const linesOf = (reading: ServiceReading) =>
		reading.unresolved.map((u) => `${u.file}: ${u.text}`);

	test("the store's tag under any name is read: a value annotated PostgresStore['sql'], the member sql of a PostgresStore; a tag of unknown origin, the client's raw tag among them, one line", () => {
		const reading = readService(
			service({
				"backend/prisma/schema.prisma": SCHEMA,
				[A]: [
					'import type { PostgresStore } from "@psytogen/flow";',
					'type Q = PostgresStore["sql"];',
					"export const a = (q: Q) => q`DELETE FROM facts`;",
					"export const b = (store: PostgresStore) => store.sql`UPDATE facts SET kind = 'x'`;",
					"export const c = (q: Q) => q`SELECT id FROM facts`;",
					"export const d = () => prisma.$executeRaw`INSERT INTO facts (id) VALUES (1)`;",
					"export const e = () => prisma.$queryRaw`SELECT id FROM facts`;",
					"const fake = { $executeRaw() {} };",
					"export const f = () => fake.$executeRaw`DELETE FROM facts`;",
					"export const g = () => String.raw`DELETE FROM facts`;",
					"export const h = () => prisma.$executeRawUnsafe`DELETE FROM facts`;",
					"export const i = (db) => db`DELETE FROM facts`;",
				].join("\n"),
			}),
		);
		expect(writesOf(reading)).toEqual([
			`delete facts ${A}`,
			`update facts ${A}`,
		]);
		expect(reading.tableReads).toEqual([{ table: "facts", file: A }]);
		expect(linesOf(reading)).toEqual([
			`${A}: a read is made in a repository function, query((sql) => sql\`SELECT …\`): prisma.$queryRaw\`SELECT id FROM facts\``,
			`${A}: a write is staged in a repository function, stageStatement((sql) => sql\`…\`): String.raw\`DELETE FROM facts\``,
			`${A}: a write is staged in a repository function, stageStatement((sql) => sql\`…\`): db\`DELETE FROM facts\``,
			`${A}: a write is staged in a repository function, stageStatement((sql) => sql\`…\`): fake.$executeRaw\`DELETE FROM facts\``,
			`${A}: a write is staged in a repository function, stageStatement((sql) => sql\`…\`): prisma.$executeRawUnsafe\`DELETE FROM facts\``,
			`${A}: a write is staged in a repository function, stageStatement((sql) => sql\`…\`): prisma.$executeRaw\`INSERT INTO facts (id) VALUES (1)\``,
		]);
	});

	test("a read under a tag of no origin the SQL rule reads is one line, never nothing", () => {
		const reading = readService(
			service({
				"backend/prisma/schema.prisma": SCHEMA,
				[A]: [
					'import type { PostgresStore, StoreReads } from "@psytogen/flow";',
					"export const a = (store: StoreReads) => {",
					"  const { sql } = store as PostgresStore;",
					"  return sql`SELECT id FROM facts`;",
					"};",
				].join("\n"),
			}),
		);
		expect(reading.tableReads).toBeUndefined();
		expect(linesOf(reading)).toEqual([
			`${A}: a read is made in a repository function, query((sql) => sql\`SELECT …\`): sql\`SELECT id FROM facts\``,
		]);
	});

	test("a package's tag is not the store's: its write is one line; String.raw's too", () => {
		const reading = readService(
			service({
				"backend/prisma/schema.prisma": SCHEMA,
				[A]: [
					'import { sql } from "@vercel/postgres";',
					"export const a = () => sql`DELETE FROM facts`;",
				].join("\n"),
				"backend/src/b.ts": [
					"const sql = String.raw;",
					"export const b = () => sql`DELETE FROM facts`;",
				].join("\n"),
			}),
		);
		expect(writesOf(reading)).toEqual([]);
		expect(linesOf(reading)).toEqual([
			`${A}: a write is staged in a repository function, stageStatement((sql) => sql\`…\`): sql\`DELETE FROM facts\``,
			"backend/src/b.ts: a write is staged in a repository function, stageStatement((sql) => sql`…`): sql`DELETE FROM facts`",
		]);
	});

	test("query's and stageStatement's tags hand a read", () => {
		const B = "backend/src/b.ts";
		const reading = readService(
			service({
				"backend/prisma/schema.prisma": SCHEMA,
				[A]: [
					'import { query } from "@psytogen/flow";',
					"export const read = () => query((sql) => sql`SELECT id FROM facts`);",
				].join("\n"),
				[B]: [
					'import { stageStatement } from "@psytogen/flow";',
					"export const read = () => stageStatement((sql) => sql`SELECT id FROM facts`);",
				].join("\n"),
			}),
		);
		expect(reading.tableReads).toEqual([
			{ table: "facts", file: A, handed: true },
			{ table: "facts", file: B, handed: true },
		]);
	});
});
