import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { check, unreadImports } from "../checker.js";
import type { Manifest } from "../manifest.js";
import { readTree } from "../tree.js";
import {
	type ReadServiceOptions,
	readScope,
	readService,
	type ServiceReading,
} from "./fastify-trpc.js";

type Says =
	| { unread: { file: string; text: string } }
	| { sighted: { name: string; binding: string; file: string } }
	| { flow: { name: string; file: string } }
	| { write: { table: string; op: string; file: string } };

type Row = {
	form: string;
	files: Record<string, string>;
	options?: ReadServiceOptions;
} & (
	| {
			says: Extract<Says, { unread: unknown }>;
			reason: string;
	  }
	| { says: Exclude<Says, { unread: unknown }>; reason?: undefined }
);

const SCHEMA = [
	"model Fact {",
	"  id String @id",
	'  @@map("facts")',
	"}",
].join("\n");

const ROWS: readonly Row[] = [
	{
		form: "a route: const fastify = app; fastify.route(…)",
		files: {
			"backend/src/app.ts": [
				"const fastify = app;",
				'fastify.route({ method: "POST", url: "/hidden", handler: async () => ({ ok: true }) });',
			].join("\n"),
		},
		says: {
			sighted: {
				name: "POST /hidden",
				binding: "http",
				file: "backend/src/app.ts",
			},
		},
	},
	{
		form: "a route in a function whose parameter is server: FastifyInstance",
		files: {
			"backend/src/hidden.ts": [
				'import type { FastifyInstance } from "fastify";',
				"export function mount(server: FastifyInstance) {",
				'\tserver.route({ method: "POST", url: "/hidden", handler: async () => ({ ok: true }) });',
				"}",
			].join("\n"),
		},
		says: {
			sighted: {
				name: "POST /hidden",
				binding: "http",
				file: "backend/src/hidden.ts",
			},
		},
	},
	{
		form: "a route inside app.register(async (instance) => { instance.route(…) })",
		files: {
			"backend/src/app.ts": [
				"app.register(async (instance) => {",
				'\tinstance.route({ method: "POST", url: "/hidden", handler: async () => ({ ok: true }) });',
				"});",
			].join("\n"),
		},
		says: {
			sighted: {
				name: "POST /hidden",
				binding: "http",
				file: "backend/src/app.ts",
			},
		},
	},
	{
		form: "a route: app[m](…)",
		files: {
			"backend/src/app.ts": [
				'const m = "post";',
				'app[m]("/hidden", async () => ({ ok: true }));',
			].join("\n"),
		},
		says: {
			unread: {
				file: "backend/src/app.ts",
				text: 'app[m]("/hidden", async () => ({ ok: true }))',
			},
		},
		reason: "a method named by a computed member",
	},
	{
		form: "a route in a .js file under backend/src",
		files: {
			"backend/src/hidden.js": [
				"export function mount(app) {",
				'\tapp.route({ method: "POST", url: "/hidden", handler: async () => ({ ok: true }) });',
				"}",
			].join("\n"),
		},
		says: {
			sighted: {
				name: "POST /hidden",
				binding: "http",
				file: "backend/src/hidden.js",
			},
		},
	},
	{
		form: "a route in an .mts file under backend/src",
		files: {
			"backend/src/hidden.mts": [
				'import type { FastifyInstance } from "fastify";',
				"export function mount(app: FastifyInstance) {",
				'\tapp.route({ method: "POST", url: "/hidden", handler: async () => ({ ok: true }) });',
				"}",
			].join("\n"),
		},
		says: {
			sighted: {
				name: "POST /hidden",
				binding: "http",
				file: "backend/src/hidden.mts",
			},
		},
	},
	{
		form: "a route in a *.spec.ts file production code imports",
		files: {
			"backend/src/hidden.spec.ts": [
				"export function mount(app) {",
				'\tapp.route({ method: "POST", url: "/hidden", handler: async () => ({ ok: true }) });',
				"}",
			].join("\n"),
			"backend/src/app.ts": [
				'import { mount } from "./hidden.spec.ts";',
				"mount(app);",
			].join("\n"),
		},
		says: {
			sighted: {
				name: "POST /hidden",
				binding: "http",
				file: "backend/src/hidden.spec.ts",
			},
		},
	},
	{
		form: "a flow outside flows/, with an unlisted wait",
		files: {
			"backend/src/modules/Order/hidden.ts": [
				'import { flow, waitFor } from "@psytogen/flow";',
				'export const hidden = flow("Order.hidden", function* () {',
				'\tyield* waitFor("unlisted");',
				"});",
			].join("\n"),
		},
		says: {
			flow: {
				name: "Order.hidden",
				file: "backend/src/modules/Order/hidden.ts",
			},
		},
	},
	{
		form: "a write through the store's tag under another name",
		files: {
			"backend/prisma/schema.prisma": SCHEMA,
			"backend/src/purge.ts": [
				'import type { PostgresStore } from "@psytogen/flow";',
				"export const purge = (store: PostgresStore) => {",
				"\tconst q = store.sql;",
				"\treturn q`DELETE FROM facts`;",
				"};",
			].join("\n"),
		},
		says: {
			write: { table: "facts", op: "delete", file: "backend/src/purge.ts" },
		},
	},
	{
		form: "a write through the store's tag under another name, the store bound nowhere",
		files: {
			"backend/prisma/schema.prisma": SCHEMA,
			"backend/src/purge.ts": [
				"const q = store.sql;",
				"export const purge = () => q`DELETE FROM facts`;",
			].join("\n"),
		},
		says: {
			unread: {
				file: "backend/src/purge.ts",
				text: "a write is staged in a repository function, stageStatement((sql) => sql`…`): q`DELETE FROM facts`",
			},
		},
		reason: "a tag whose origin the reader cannot follow",
	},
	{
		form: "a tag named sql bound to String.raw",
		files: {
			"backend/prisma/schema.prisma": SCHEMA,
			"backend/src/doc.ts": [
				"const sql = String.raw;",
				"export const doc = sql`UPDATE facts SET note = 'x'`;",
			].join("\n"),
		},
		says: {
			unread: {
				file: "backend/src/doc.ts",
				text: "a write is staged in a repository function, stageStatement((sql) => sql`\u2026`): sql`UPDATE facts SET note = 'x'`",
			},
		},
		reason: "a tag of no origin the rule reads",
	},
	{
		form: "rule 8: raw SQL on a member receiver, ctx.db.$executeRaw`…`",
		files: {
			"backend/prisma/schema.prisma": SCHEMA,
			"backend/src/purge.ts":
				"export const purge = (ctx) => ctx.db.$executeRaw`DELETE FROM facts`;",
		},
		says: {
			unread: {
				file: "backend/src/purge.ts",
				text: "a write is staged in a repository function, stageStatement((sql) => sql`\u2026`): ctx.db.$executeRaw`DELETE FROM facts`",
			},
		},
		reason: "a tag of no origin the rule reads",
	},
	{
		form: "rule 8: a writing statement under an unknown tag, with no schema",
		files: {
			"backend/src/purge.ts":
				"export const purge = () => db`INSERT INTO facts (id) VALUES (1)`;",
		},
		says: {
			unread: {
				file: "backend/src/purge.ts",
				text: "a write is staged in a repository function, stageStatement((sql) => sql`…`): db`INSERT INTO facts (id) VALUES (1)`",
			},
		},
		reason: "a tag of no origin the rule reads",
	},
	{
		form: "rule 5: a gateway in a .js file under backend/src",
		files: {
			"backend/src/rates.js": [
				'import { gateway } from "@psytogen/flow";',
				"export const rates = gateway(() => undefined, { sends: false });",
			].join("\n"),
		},
		says: {
			unread: {
				file: "backend/src/rates.js",
				text: "a gateway is written in a .ts file, gateway(fn, { sends, reaches }): gateway(() => undefined, { sends: false })",
			},
		},
		reason: "a file the services reader does not read",
	},
	{
		form: "rule 5: a delivery in a .js file under backend/src",
		files: {
			"backend/src/sms.js": [
				'import { deliveryFlow } from "@psytogen/flow";',
				'export const delivery = deliveryFlow("Order.sms", (d) => d, { waits: {} });',
			].join("\n"),
		},
		says: {
			unread: {
				file: "backend/src/sms.js",
				text: 'a delivery is written in its gateway\'s file, export const delivery = deliveryFlow("<Module>.<gateway>", <gateway>, { waits }): deliveryFlow("Order.sms", (d) => d, { waits: {} })',
			},
		},
		reason: "a file the services reader does not read",
	},
	{
		form: "rule 5: a reaction written as a feed of its own, runFeeder(store, [{ name, kinds, take }])",
		files: {
			"backend/src/react.ts": [
				'import { runFeeder, startFlow } from "@psytogen/flow";',
				'export const react = (store) => runFeeder(store, [{ name: "r", kinds: ["OrderCreated"], take: () => startFlow(store, {}) }]);',
			].join("\n"),
		},
		says: {
			unread: {
				file: "backend/src/react.ts",
				text: 'a reaction is its flow\'s on, flow(NAME, (input) => Effect.gen(function* () { … }), { version, input: ReactionInput, waits, on: ["<kind>"] }) in modules/<Module>/flows/<name>.ts: runFeeder(store, [{ name: "r", kinds: ["OrderCreated"], take: () => startFlow(store, {}) }])',
			},
		},
		reason: "the engine's feed, which the generator calls nowhere",
	},
	{
		form: "a route whose handler is a call, server.route({ …, handler: withAuth(handler) }), server: FastifyInstance",
		files: {
			"backend/src/hidden.ts": [
				'import type { FastifyInstance } from "fastify";',
				'import { handler } from "./handler.ts";',
				'import { withAuth } from "./auth.ts";',
				"export function mount(server: FastifyInstance) {",
				'\tserver.route({ method: "POST", url: "/x", handler: withAuth(handler) });',
				"}",
			].join("\n"),
		},
		says: {
			sighted: {
				name: "POST /x",
				binding: "http",
				file: "backend/src/hidden.ts",
			},
		},
	},
	{
		form: 'a route\'s url as a template literal: app.route({ method: "GET", url: `/hid3`, … })',
		files: {
			"backend/src/app.ts":
				'app.route({ method: "GET", url: `/hid3`, handler: async () => ({ ok: true }) });',
		},
		says: {
			sighted: {
				name: "GET /hid3",
				binding: "http",
				file: "backend/src/app.ts",
			},
		},
	},
];

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function tree(files: Record<string, string>): string {
	const root = mkdtempSync(join(tmpdir(), "psytogen-never-silent-"));
	roots.push(root);
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), text);
	}
	return root;
}

function said(
	reading: ServiceReading,
	says: Says,
): "unread" | "sighted" | "flow" | "write" | "nothing" {
	if ("flow" in says) {
		const { name, file } = says.flow;
		return (reading.flows ?? []).some((f) => f.name === name && f.file === file)
			? "flow"
			: "nothing";
	}
	if ("sighted" in says) {
		const { name, binding, file } = says.sighted;
		return reading.sightings.some(
			(s) => s.name === name && s.binding === binding && s.file === file,
		)
			? "sighted"
			: "nothing";
	}
	if ("write" in says) {
		const { table, op, file } = says.write;
		return reading.writes.some(
			(w) => w.table === table && w.op === op && w.file === file,
		)
			? "write"
			: "nothing";
	}
	const { file, text } = says.unread;
	return reading.unresolved.some((u) => u.file === file && u.text === text)
		? "unread"
		: "nothing";
}

describe("the check is never silent", () => {
	test.each(ROWS.map((row) => [row.form, row] as const))(
		"%s: at least unread text, never nothing",
		(_form, row) => {
			const reading = readService(tree(row.files), row.options ?? {});
			const expected = Object.keys(row.says)[0];
			expect(said(reading, row.says)).toBe(expected);
		},
	);

	test("the rows by verdict, and why the reader cannot read each unread form", () => {
		const by = (verdict: string) =>
			ROWS.filter((row) => verdict in row.says).map((row) => row.form);
		expect(by("sighted")).toEqual([
			"a route: const fastify = app; fastify.route(…)",
			"a route in a function whose parameter is server: FastifyInstance",
			"a route inside app.register(async (instance) => { instance.route(…) })",
			"a route in a .js file under backend/src",
			"a route in an .mts file under backend/src",
			"a route in a *.spec.ts file production code imports",
			"a route whose handler is a call, server.route({ …, handler: withAuth(handler) }), server: FastifyInstance",
			'a route\'s url as a template literal: app.route({ method: "GET", url: `/hid3`, … })',
		]);
		expect(by("flow")).toEqual([
			"a flow outside flows/, with an unlisted wait",
		]);
		expect(by("write")).toEqual([
			"a write through the store's tag under another name",
		]);
		expect(by("unread")).toEqual([
			"a route: app[m](\u2026)",
			"a write through the store's tag under another name, the store bound nowhere",
			"a tag named sql bound to String.raw",
			"rule 8: raw SQL on a member receiver, ctx.db.$executeRaw`\u2026`",
			"rule 8: a writing statement under an unknown tag, with no schema",
			"rule 5: a gateway in a .js file under backend/src",
			"rule 5: a delivery in a .js file under backend/src",
			"rule 5: a reaction written as a feed of its own, runFeeder(store, [{ name, kinds, take }])",
		]);
		for (const row of ROWS) {
			expect(row.reason !== undefined && row.reason !== "", row.form).toBe(
				"unread" in row.says,
			);
		}
	});
});

const DECLARED: Manifest = {
	version: 3,
	service: { name: "s", path: "backend" },
	layers: [{ kind: "layer", name: "modules", mayImport: [] }],
	clients: [
		{
			kind: "client",
			name: "web",
			path: "client",
			layer: "modules",
			form: "spa",
			pages: [
				{
					kind: "page",
					name: "/",
					client: "web",
					path: "/",
					reads: [],
					tools: [],
				},
			],
		},
	],
	stores: [],
	modules: ["Order", "Auth", "Document"].map((name) => ({
		kind: "module" as const,
		name,
		path: `backend/src/modules/${name}`,
		layer: "modules",
		imports: [],
		pages: [],
		tables: name === "Auth" ? ["user"] : [],
		entities: [],
		surfaces:
			name === "Order"
				? [
						{
							kind: "surface" as const,
							name: "GET /ping",
							module: "Order",
						},
					]
				: [],
	})),
	unmanaged: { modules: [], files: [] },
};

const URLS =
	'export const urls = { home: () => "/", secret: () => "/secret" };';

const routes = (extra: string) =>
	[
		'import { Route, Routes } from "react-router-dom";',
		'import { urls } from "./urls.ts";',
		"export function AppRoutes() {",
		"\treturn (",
		"\t\t<Routes>",
		"\t\t\t<Route path={urls.home()} element={<p />} />",
		`\t\t\t${extra}`,
		"\t\t</Routes>",
		"\t);",
		"}",
	].join("\n");

const PING =
	'export function registerRoutes(app) { app.route({ method: "GET", url: "/ping", handler: async () => ({ ok: true }) }); }';

const DEVIATING_FORMS: readonly {
	form: string;
	files: Record<string, string>;
	deviation: { kind: string; file: string };
}[] = [
	{
		form: "an undeclared client route: <Route path={urls.secret()}> beside the declared /",
		files: {
			"backend/src/modules/Order/routes.ts": PING,
			"client/src/app-routes.tsx": routes(
				"<Route path={urls.secret()} element={<p />} />",
			),
			"client/src/urls.ts": URLS,
		},
		deviation: {
			kind: "undeclared-page",
			file: "backend/src/providers/pages/pages.ts",
		},
	},
	{
		form: "a cross-module write: Order's handler updates Auth's user table",
		files: {
			"backend/prisma/schema.prisma": [
				"model User {",
				"  id String @id",
				'  @@map("user")',
				"}",
			].join("\n"),
			"backend/src/modules/Order/routes.ts": [
				'import type { PostgresStore } from "@psytogen/flow";',
				PING,
				'export const rename = (sql: PostgresStore["sql"]) => sql`UPDATE "user" SET id = \'x\'`;',
			].join("\n"),
			"client/src/app-routes.tsx": routes(""),
			"client/src/urls.ts": URLS,
		},
		deviation: {
			kind: "write-outside-owner",
			file: "backend/src/modules/Order/routes.ts",
		},
	},
	{
		form: "a surface moved to another module: Order's GET /ping in Document's routes.ts",
		files: {
			"backend/src/modules/Document/routes.ts": PING,
			"client/src/app-routes.tsx": routes(""),
			"client/src/urls.ts": URLS,
		},
		deviation: {
			kind: "surface-outside-module",
			file: "backend/src/modules/Document/routes.ts",
		},
	},
];

describe("forms the reader already read, each now a deviation", () => {
	test.each(DEVIATING_FORMS.map((row) => [row.form, row] as const))(
		"%s",
		(_form, row) => {
			const root = tree(row.files);
			const options: ReadServiceOptions = {
				clients: [{ name: "client", path: "client", form: "spa" }],
			};
			const reading = readService(root, options);
			const report = check({
				manifest: DECLARED,
				tree: readTree(root),
				sightings: reading.sightings,
				writes: reading.writes,
				pages: reading.pages,
				models: reading.schema?.models ?? [],
				...(reading.schema === undefined
					? {}
					: { schemaFile: reading.schema.file }),
				scope: readScope(root, options),
			});
			expect(
				report.deviations.map((d) => ({ kind: d.kind, file: d.file })),
			).toContainEqual(row.deviation);
		},
	);
});

const FORMS = "{ts,tsx,js,jsx,mjs,cjs,mts,cts}";

const LAYERED: Manifest = {
	version: 3,
	service: { name: "s", path: "backend" },
	layers: [
		{ kind: "layer", name: "modules", mayImport: [] },
		{ kind: "layer", name: "client", mayImport: [] },
	],
	clients: [
		{
			kind: "client",
			name: "web",
			path: "client",
			layer: "client",
			form: "spa",
			pages: [],
		},
	],
	stores: [],
	modules: [
		["Order", "backend/src/modules/Order"],
		["Legacy", "client/src/legacy"],
	].map(([name, path]) => ({
		kind: "module" as const,
		name: name as string,
		path: path as string,
		layer: "modules",
		imports: [],
		pages: [],
		tables: [],
		entities: [],
		surfaces: [],
	})),
	unmanaged: { modules: [], files: [] },
};

const DECIDE = "../../backend/src/modules/Order/decide.ts";

const unreadAt = (file: string, reason: string, text: string) => ({
	unread: { file, text: `the layer rule cannot read ${reason}: ${text}` },
});

const IMPORTS: readonly {
	form: string;
	files: Record<string, string>;
	says: { forbidden: string } | { unread: { file: string; text: string } };
}[] = [
	{
		form: "a .jsx file",
		files: {
			"client/src/view.jsx": `import { decide } from "${DECIDE}";\nexport const View = () => <p>{decide}</p>;`,
		},
		says: { forbidden: "client/src/view.jsx" },
	},
	{
		form: "a .mjs file",
		files: {
			"client/src/probe.mjs": `import { decide } from "${DECIDE}";\nexport const probe = decide;`,
		},
		says: { forbidden: "client/src/probe.mjs" },
	},
	{
		form: "a require createRequire makes, imported by name",
		files: {
			"client/src/named.ts": [
				'import { createRequire } from "node:module";',
				"const load = createRequire(import.meta.url);",
				`export const d = load("${DECIDE}");`,
			].join("\n"),
		},
		says: unreadAt(
			"client/src/named.ts",
			"Node's module loader",
			'import { createRequire } from "node:module";',
		),
	},
	{
		form: "createRequire destructured in a .then callback",
		files: {
			"client/src/then.ts": `export const d = import("node:module").then(({ createRequire }) => createRequire(import.meta.url)("${DECIDE}"));`,
		},
		says: unreadAt(
			"client/src/then.ts",
			"Node's module loader",
			`export const d = import("node:module").then(({ createRequire }) => createRequire(import.meta.url)("${DECIDE}"));`,
		),
	},
	{
		form: "everything of node:module re-exported, its createRequire imported and called by another client file",
		files: {
			"client/src/mod.ts": 'export * from "node:module";',
			"client/src/use.ts": [
				'import { createRequire } from "./mod.ts";',
				`export const d = createRequire(import.meta.url)("${DECIDE}");`,
			].join("\n"),
		},
		says: unreadAt(
			"client/src/mod.ts",
			"Node's module loader",
			'export * from "node:module";',
		),
	},
	{
		form: "a name bound to require",
		files: {
			"client/src/bound.ts": `const load = require;\nexport const d = load("${DECIDE}");`,
		},
		says: unreadAt("client/src/bound.ts", "a require", "const load = require;"),
	},
	{
		form: "an alias of a client tsconfig.json's paths",
		files: {
			"client/tsconfig.json": JSON.stringify({
				compilerOptions: { paths: { "@/shared/*": ["../backend/src/*"] } },
			}),
			"client/src/alias.ts":
				'import { decide } from "@/shared/modules/Order/decide.ts";\nexport const d = decide;',
		},
		says: {
			unread: {
				file: "client/tsconfig.json",
				text: "the layer rule cannot read a tsconfig paths alias",
			},
		},
	},
	{
		form: "an import() of a computed specifier",
		files: {
			"client/src/computed.ts": `export async function load(name: string) { return import(\`../../backend/src/modules/Order/\${name}.ts\`); }`,
		},
		says: unreadAt(
			"client/src/computed.ts",
			"a computed specifier",
			`export async function load(name: string) { return import(\`../../backend/src/modules/Order/\${name}.ts\`); }`,
		),
	},
];

describe("imports across a layer however written", () => {
	test.each(IMPORTS.map((row) => [row.form, row] as const))(
		"%s",
		(_form, row) => {
			const root = tree({
				"backend/src/modules/Order/decide.ts": "export const decide = 1;",
				"client/src/legacy/decide.ts": "export const decide = 2;",
				...row.files,
			});
			const read = readTree(root, {
				include: [
					`backend/src/**/*.${FORMS}`,
					`client/src/**/*.${FORMS}`,
					"client/pages.ts",
				],
			});
			const report = check({ manifest: LAYERED, tree: read, sightings: [] });
			if ("forbidden" in row.says) {
				expect(
					report.deviations
						.filter((d) => d.kind === "forbidden-import")
						.map((d) => d.file),
				).toEqual([row.says.forbidden]);
			} else {
				expect(unreadImports(LAYERED, read)).toEqual([
					{ ...row.says.unread, form: "import" },
				]);
			}
		},
	);
});
