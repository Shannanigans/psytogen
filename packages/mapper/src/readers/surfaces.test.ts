import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { readService } from "./fastify-trpc.js";

const S = "backend/src";

const FILES: Record<string, string> = {
	"providers/procedures/trpc.ts": `import { initTRPC, TRPCError } from "@trpc/server";
const t = initTRPC.context<Context>().create({});
export const router = t.router;
export const publicProcedure = t.procedure;
export const protectedProcedure = t.procedure.use(({ ctx, next }) => {
	if (ctx.session === null) throw new TRPCError({ code: "UNAUTHORIZED" });
	return next({ ctx: { session: ctx.session } });
});
`,
	"providers/offers/offers.ts": "export const serve = 0;\n",
	"modules/Order/services/list.ts": "export const list = 0;\n",
	"modules/Order/services/tick.ts": "export const tick = 0;\n",
	"modules/Journal/services/health.ts": "export const health = 0;\n",
	"modules/Auth/hooks.ts": `export async function requireSession(request, reply) {
	const session = await request.server.auth.api.getSession({});
	if (session === null) {
		await reply.code(401).send({ error: "UNAUTHORIZED" });
	}
}
`,
	"modules/Order/router.ts": `import { serve, serveStream } from "../../providers/offers/offers.ts";
import { protectedProcedure, publicProcedure, router } from "../../providers/procedures/trpc.ts";
import { list as orderList } from "./services/list.ts";
import { tick as orderTick } from "./services/tick.ts";
export const moduleRouter = router({
	list: protectedProcedure.input(orderList.input).query(serve(orderList)),
	tick: publicProcedure.input(orderTick.input).subscription(serveStream(orderTick)),
});
`,
	"wiring/trpc/appRouter.ts": `import { moduleRouter as orderRouter } from "../../modules/Order/router.ts";
import { router } from "../../providers/procedures/trpc.ts";
export const appRouter = router({ order: orderRouter });
`,
	"modules/Order/routes.ts": `import type { FastifyInstance } from "fastify";
import { handle } from "../../providers/offers/offers.ts";
import { requireSession } from "../Auth/hooks.ts";
import { list as orderList } from "./services/list.ts";
export function registerRoutes(app: FastifyInstance): void {
	app.route({ method: "GET", url: "/order/list", onRequest: [requireSession], handler: handle(orderList) });
}
`,
	"modules/Auth/handler.ts": `export function mountAuth(app: FastifyInstance, auth: Auth): void {
	app.route({ method: ["GET", "POST"], url: "/api/auth/*", handler: async () => auth.handler() });
}
`,
	"wiring/mcp/mcp.ts": `import { requireSession } from "../../modules/Auth/hooks.ts";
export function mountMcp(app: FastifyInstance): void {
	app.route({ method: "POST", url: "/mcp", onRequest: [requireSession], handler: async () => 0 });
}
`,
	"wiring/mcp/tools.ts": `import { list as orderList } from "../../modules/Order/services/list.ts";
export const tools: Tool[] = [tool({ name: "order_list", service: orderList, approval: true })];
`,
	"wiring/server/app.ts": `import { fastifyTRPCPlugin } from "@trpc/server/adapters/fastify";
import Fastify from "fastify";
import { mountAuth } from "../../modules/Auth/handler.ts";
import { health } from "../../modules/Journal/services/health.ts";
import { registerRoutes as registerOrderRoutes } from "../../modules/Order/routes.ts";
import { handle } from "../../providers/offers/offers.ts";
import { mountMcp } from "../mcp/mcp.ts";
import { appRouter } from "../trpc/appRouter.ts";
export function buildApp(auth: Auth) {
	const app = Fastify();
	app.route({ method: "GET", url: "/health", handler: handle(health) });
	mountAuth(app, auth);
	registerOrderRoutes(app);
	mountMcp(app);
	app.register(fastifyTRPCPlugin, { prefix: "/trpc", trpcOptions: { router: appRouter } });
	return app;
}
`,
};

const made: string[] = [];
afterAll(() => {
	for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

function project(...edits: [string, string, string][]): string {
	const root = mkdtempSync(join(tmpdir(), "psytogen-surfaces-"));
	made.push(root);
	const files = { ...FILES };
	for (const [path, from, to] of edits) {
		const text = files[path];
		if (text === undefined) files[path] = to;
		else {
			expect(text).toContain(from);
			files[path] = text.replace(from, to);
		}
	}
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(root, S, path)), { recursive: true });
		writeFileSync(join(root, S, path), text);
	}
	return root;
}

function drawn(root: string, modules?: readonly string[]): string[] {
	return readService(
		root,
		modules === undefined ? {} : { modules },
	).sightings.map((s) =>
		[
			`${s.binding} ${s.name} ${s.file.replace(`${S}/`, "")}`,
			`· ${s.access ?? "unread"}`,
			...(s.builder === undefined ? [] : [`builder ${s.builder}`]),
			...(s.approval === undefined ? [] : [`approval ${s.approval}`]),
			...(s.shape === undefined ? [] : [s.shape]),
		].join(" "),
	);
}

const lines = (root: string, modules?: readonly string[]) =>
	readService(root, modules === undefined ? {} : { modules })
		.unresolved.filter((u) => u.form !== undefined)
		.map((u) => `${u.form} ${u.file.replace(`${S}/`, "")}: ${u.text}`);

const READ = [
	"http GET /api/auth/* modules/Auth/handler.ts · anyone",
	"http POST /api/auth/* modules/Auth/handler.ts · anyone",
	"trpc order.list modules/Order/router.ts · signed-in query · input orderList.input",
	"trpc order.tick modules/Order/router.ts · anyone subscription · input orderTick.input",
	"http GET /order/list modules/Order/routes.ts · signed-in",
	"http POST /mcp wiring/mcp/mcp.ts · signed-in",
	"mcp order_list wiring/mcp/tools.ts · signed-in approval true",
	"http GET /health wiring/server/app.ts · anyone",
];

describe("the surface rule: the one form read, everything else drawn unread", () => {
	test("each surface in its one form is read with its access from its gate's definition, and is no line", () => {
		const root = project();
		expect(drawn(root)).toEqual(READ);
		expect(lines(root)).toEqual([]);
	});

	test("access is read from the gate's definition, never its name: a builder or hook defined otherwise is unread, and a tool follows its endpoint", () => {
		const root = project(
			[
				"providers/procedures/trpc.ts",
				"if (ctx.session === null)",
				"if (ctx.session === undefined)",
			],
			["modules/Auth/hooks.ts", "code(401)", "code(403)"],
		);
		expect(drawn(root)).toEqual([
			"http GET /api/auth/* modules/Auth/handler.ts · anyone",
			"http POST /api/auth/* modules/Auth/handler.ts · anyone",
			"trpc order.list modules/Order/router.ts · unread builder protectedProcedure query · input orderList.input",
			"trpc order.tick modules/Order/router.ts · anyone subscription · input orderTick.input",
			"http GET /order/list modules/Order/routes.ts · unread builder requireSession",
			"http POST /mcp wiring/mcp/mcp.ts · unread builder requireSession",
			"mcp order_list wiring/mcp/tools.ts · unread approval true",
			"http GET /health wiring/server/app.ts · anyone",
		]);
	});

	test.each<[string, string, string]>([
		['"onRequest", async () => {}', "unread", "a hook that may refuse"],
		[
			'"onRequest", countArrival(sessions)',
			"anyone",
			"one of the run time's a generated server mounts, which asks nobody who they are",
		],
		[
			'"onRequest", useRequestCaps(sessions)',
			"unread",
			"another call of the run time's",
		],
		["HOOK, async () => {}", "unread", "a hook not written as a string"],
		['"onError", async () => {}', "anyone", "a hook that refuses nothing"],
	])(
		"a scope's addHook(%s) leaves a route with no hook %s (%s)",
		(hook, access) => {
			const root = project(
				[
					"wiring/server/app.ts",
					"\tmountAuth(app, auth);",
					`\tapp.addHook(${hook});\n\tmountAuth(app, auth);`,
				],
				[
					"wiring/server/app.ts",
					'import Fastify from "fastify";\n',
					'import Fastify from "fastify";\nimport { countArrival, useRequestCaps } from "@psytogen/runtime";\n',
				],
			);
			expect(
				drawn(root).filter(
					(d) => d.includes("/health") || d.includes("/api/auth"),
				),
			).toEqual([
				`http GET /api/auth/* modules/Auth/handler.ts · ${access}`,
				`http POST /api/auth/* modules/Auth/handler.ts · ${access}`,
				`http GET /health wiring/server/app.ts · ${access}`,
			]);
		},
	);

	test.each<[string, [string, string, string][], string[], string[]]>([
		[
			"a procedure with a call between its input and its offer",
			[
				[
					"modules/Order/router.ts",
					".input(orderList.input)",
					".input(orderList.input).meta({})",
				],
			],
			[
				"trpc order.list modules/Order/router.ts · unread query · input orderList.input",
			],
			["procedure modules/Order/router.ts: order.list"],
		],
		[
			"a module router composed another way",
			[
				[
					"modules/Order/router.ts",
					"export const moduleRouter = router(",
					"export const moduleRouter = mergeRouters(router(",
				],
				["modules/Order/router.ts", "});\n", "}));\n"],
			],
			["trpc order modules/Order/router.ts · unread"],
			["procedure modules/Order/router.ts: order"],
		],
		[
			"a route with two hooks",
			[
				[
					"modules/Order/routes.ts",
					"[requireSession]",
					"[requireSession, requireSession]",
				],
			],
			["http GET /order/list modules/Order/routes.ts · unread"],
			["route modules/Order/routes.ts: GET /order/list"],
		],
		[
			"a route in a plugin of its own",
			[
				[
					"wiring/extra.ts",
					"",
					'export const extra = async (scope) => {\n\tscope.route({ method: "DELETE", url: "/wipe", handler: async () => 0 });\n};\n',
				],
			],
			["http DELETE /wipe wiring/extra.ts · unread"],
			["route wiring/extra.ts: DELETE /wipe"],
		],
		[
			"a computed route, a spread of shared procedures and a tool from a spec",
			[
				[
					"modules/Order/routes.ts",
					"\tapp.route({",
					'\tapp[m]("/order/any", handle(orderList));\n\tapp.route({',
				],
				[
					"modules/Order/router.ts",
					"export const moduleRouter = router({\n",
					"export const moduleRouter = router({\n\t...shared,\n",
				],
				[
					"wiring/mcp/tools.ts",
					"approval: true })]",
					"approval: true }), fromSpec(spec)]",
				],
			],
			[
				'http app[m]("/order/any", handle(orderList)) modules/Order/routes.ts · unread',
				"trpc ...shared modules/Order/router.ts · unread",
				"mcp fromSpec(spec) wiring/mcp/tools.ts · unread",
			],
			[
				'route modules/Order/routes.ts: app[m]("/order/any", handle(orderList))',
				"procedure modules/Order/router.ts: ...shared",
				"tool wiring/mcp/tools.ts: fromSpec(spec)",
			],
		],
		[
			"the sign-in mount at another path",
			[["modules/Auth/handler.ts", '"/api/auth/*"', '"/auth/*"']],
			[
				"http GET /auth/* modules/Auth/handler.ts · unread",
				"http POST /auth/* modules/Auth/handler.ts · unread",
			],
			[
				"route modules/Auth/handler.ts: GET /auth/*",
				"route modules/Auth/handler.ts: POST /auth/*",
			],
		],
		[
			"the MCP endpoint outside its form, so no tool's access is read",
			[["wiring/mcp/mcp.ts", 'url: "/mcp",', 'url: "/mcp", bodyLimit: 1,']],
			[
				"http POST /mcp wiring/mcp/mcp.ts · unread",
				"mcp order_list wiring/mcp/tools.ts · unread approval true",
			],
			["route wiring/mcp/mcp.ts: POST /mcp"],
		],
		[
			"a tool with a role",
			[
				[
					"wiring/mcp/tools.ts",
					"approval: true",
					'approval: true, role: "admin"',
				],
			],
			["mcp order_list wiring/mcp/tools.ts · unread"],
			["tool wiring/mcp/tools.ts: order_list"],
		],
		[
			"a route given its path or its options as a value, in a file importing fastify",
			[
				[
					"wiring/extra.ts",
					"",
					'import type { FastifyInstance } from "fastify";\nexport function extra(app: FastifyInstance, path: string, options: RouteOptions) {\n\tapp.get(path, async () => 0);\n\tfor (const o of [options]) app.route(o);\n}\n',
				],
			],
			[
				"http app.get(path, async () => 0) wiring/extra.ts · unread",
				"http app.route(o) wiring/extra.ts · unread",
			],
			[
				"route wiring/extra.ts: app.get(path, async () => 0)",
				"route wiring/extra.ts: app.route(o)",
			],
		],
		[
			"the tRPC endpoint serving a router other than the composer's, so no procedure's access is read",
			[
				[
					"wiring/server/app.ts",
					'from "../trpc/appRouter.ts"',
					'from "../trpc/other.ts"',
				],
			],
			[
				"trpc order.list modules/Order/router.ts · unread query · input orderList.input",
				"trpc order.tick modules/Order/router.ts · unread subscription · input orderTick.input",
			],
			["endpoint wiring/server/app.ts: a tRPC endpoint at /trpc"],
		],
		[
			"an MCP server that imports no tools from the tools file, so no tool's access is read",
			[
				[
					"wiring/mcp/mcp.ts",
					"import { requireSession }",
					'import { McpServer } from "@modelcontextprotocol/server";\nimport { requireSession }',
				],
			],
			["mcp order_list wiring/mcp/tools.ts · unread approval true"],
			["tool wiring/mcp/mcp.ts: an MCP server"],
		],
	])(
		"%s: drawn with its access unread, never open, and one line naming its form",
		(_, edits, sighted, named) => {
			const root = project(...edits);
			const all = drawn(root);
			for (const s of sighted) expect(all).toContain(s);
			expect(all.filter((d) => !READ.includes(d)).sort()).toEqual(
				[...sighted].sort().filter((s) => !READ.includes(s)),
			);
			expect(lines(root).sort()).toEqual([...named].sort());
		},
	);

	test("a second tRPC endpoint is one line naming the endpoint, its routers' procedures unread where they lie", () => {
		const root = project([
			"wiring/server/app.ts",
			"\treturn app;",
			'\tapp.register(fastifyTRPCPlugin, { prefix: "/v2", trpcOptions: { router: appRouter } });\n\treturn app;',
		]);
		expect(lines(root)).toEqual([
			"endpoint wiring/server/app.ts: a tRPC endpoint at /v2",
		]);
		expect(drawn(root)).toEqual(READ);
	});

	test("a module declared at another path has its router, routes and services read there; declared at the path it left, its router is a line", () => {
		const root = mkdtempSync(join(tmpdir(), "psytogen-surfaces-"));
		made.push(root);
		const moved = (text: string) =>
			text
				.replaceAll("modules/Order/", "features/Order/")
				.replace('"../Auth/hooks.ts"', '"../../modules/Auth/hooks.ts"');
		for (const [path, text] of Object.entries(FILES)) {
			mkdirSync(dirname(join(root, S, moved(path))), { recursive: true });
			writeFileSync(join(root, S, moved(path)), moved(text));
		}
		const declared = ["features/Order", "modules/Auth", "modules/Journal"];
		expect(
			drawn(
				root,
				declared.map((m) => `${S}/${m}`),
			).sort(),
		).toEqual(READ.map(moved).sort());
		expect(
			lines(
				root,
				declared.map((m) => `${S}/${m}`),
			),
		).toEqual([]);
		expect(lines(root, [`${S}/modules/Order`])).toContain(
			"procedure wiring/trpc/appRouter.ts: order",
		);
	});
});

describe("the request stack", () => {
	const SECURITY = `import cors from "@fastify/cors";
export function mountSecurity(app: FastifyInstance): void {
	app.register(cors, { credentials: true });
	app.addHook("onSend", async (_request, _reply, payload) => payload);
}
`;
	const stacked = (...edits: [string, string, string][]) => {
		const reading = readService(
			project(["wiring/server/security.ts", "", SECURITY], ...edits),
		);
		return (reading.stack ?? []).map(
			(e) =>
				`${e.kind} ${e.name}${e.from === undefined ? "" : ` (${e.from.replace(`${S}/`, "")})`} ${e.file.replace(`${S}/`, "")}:${e.line}`,
		);
	};
	const registered: [string, string, string] = [
		"wiring/server/app.ts",
		"	const app = Fastify();\n",
		`	const app = Fastify({ trustProxy: true });
	mountSecurity(app);
	app.addHook("onError", async () => {});
	app.setErrorHandler((error, _request, reply) => reply.send(error));
	app.decorate("sessions", NO_SESSIONS);
`,
	];
	const imported: [string, string, string] = [
		"wiring/server/app.ts",
		'import Fastify from "fastify";\n',
		'import Fastify from "fastify";\nimport { mountSecurity } from "./security.ts";\n',
	];

	test("each registration of buildApp in its order, a mount of the server's directory read one step, and no line", () => {
		expect(stacked(registered, imported)).toEqual([
			"server Fastify: trustProxy wiring/server/app.ts:11",
			"mount mountSecurity (wiring/server/security.ts) wiring/server/app.ts:12",
			"plugin @fastify/cors wiring/server/security.ts:3",
			"hook onSend wiring/server/security.ts:4",
			"hook onError wiring/server/app.ts:13",
			"errors error handler wiring/server/app.ts:14",
			"decoration sessions: NO_SESSIONS wiring/server/app.ts:15",
			"route GET /health wiring/server/app.ts:16",
			"mount mountAuth (modules/Auth/handler.ts) wiring/server/app.ts:17",
			"mount registerOrderRoutes (modules/Order/routes.ts) wiring/server/app.ts:18",
			"mount mountMcp (wiring/mcp/mcp.ts) wiring/server/app.ts:19",
			"plugin @trpc/server/adapters/fastify at /trpc wiring/server/app.ts:20",
		]);
		expect(
			lines(
				project(
					["wiring/server/security.ts", "", SECURITY],
					registered,
					imported,
				),
			),
		).toEqual([]);
	});

	test("the project's hooks, a mount of the server's directory, are one mount entry never read into: what they register is neither an entry nor a line; the same body in another file there is read", () => {
		const body = `import type { FastifyInstance } from "fastify";
const floor = async (_app: FastifyInstance) => {};
export function NAME(app: FastifyInstance): void {
	app.addHook("onRequest", async () => {});
	app.register(floor);
	floor(app);
	app.addContentTypeParser("text/plain", parse);
}
`;
		const mountedAs = (
			file: string,
			name: string,
		): [string, string, string][] => [
			registered,
			imported,
			[`wiring/server/${file}`, "", body.replace("NAME", name)],
			[
				"wiring/server/app.ts",
				'import { mountSecurity } from "./security.ts";\n',
				`import { ${name} } from "./${file}";\nimport { mountSecurity } from "./security.ts";\n`,
			],
			[
				"wiring/server/app.ts",
				"	mountSecurity(app);\n",
				`	mountSecurity(app);\n	${name}(app);\n`,
			],
		];
		const hooks = mountedAs("hooks.ts", "mountHooks");
		expect(stacked(...hooks).slice(1, 6)).toEqual([
			"mount mountSecurity (wiring/server/security.ts) wiring/server/app.ts:13",
			"plugin @fastify/cors wiring/server/security.ts:3",
			"hook onSend wiring/server/security.ts:4",
			"mount mountHooks (wiring/server/hooks.ts) wiring/server/app.ts:14",
			"hook onError wiring/server/app.ts:15",
		]);
		expect(
			lines(project(["wiring/server/security.ts", "", SECURITY], ...hooks)),
		).toEqual([]);
		const extra = mountedAs("extra.ts", "mountExtra");
		expect(stacked(...extra).slice(4, 6)).toEqual([
			"mount mountExtra (wiring/server/extra.ts) wiring/server/app.ts:14",
			"hook onRequest wiring/server/extra.ts:4",
		]);
		expect(
			lines(project(["wiring/server/security.ts", "", SECURITY], ...extra)),
		).toHaveLength(3);
	});

	test("two registrations swapped swap in the stack; a statement in no form of the stack that registers on app is one line naming it, a route outside its form only the route's, a local statement or a log line none", () => {
		const swapped: [string, string, string] = [
			"wiring/server/app.ts",
			"	mountAuth(app, auth);\n	registerOrderRoutes(app);\n",
			'	registerOrderRoutes(app);\n	mountAuth(app, auth);\n	app.addContentTypeParser("text/plain", parse);\n	app.get(PATH, handle(health));\n	const limit = 1;\n	app.log.info("ready");\n	if (limit > 0) app.addHook("onRequest", async () => {});\n',
		];
		expect(stacked(swapped).slice(2, 4)).toEqual([
			"mount registerOrderRoutes (modules/Order/routes.ts) wiring/server/app.ts:12",
			"mount mountAuth (modules/Auth/handler.ts) wiring/server/app.ts:13",
		]);
		expect(lines(project(swapped))).toEqual([
			'stack wiring/server/app.ts: app.addContentTypeParser("text/plain", parse)',
			"route wiring/server/app.ts: app.get(PATH, handle(health))",
			'stack wiring/server/app.ts: if (limit > 0) app.addHook("onRequest", async () => {})',
		]);
	});
});
