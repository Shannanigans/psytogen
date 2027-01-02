import {
	cpSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	addAgent,
	addAgentType,
	addClient,
	addEntity,
	addFiles,
	addFlow,
	addGdpr,
	addModule,
	addPage,
	addReadModel,
	addSeo,
	addService,
	addSurface,
	addTable,
	newProject,
} from "@psytogen/generator";
import {
	describeDeviation,
	diffManifests,
	GENERATED_PARTS,
	type ManifestModule,
} from "@psytogen/mapper";
import { mapModel } from "@psytogen/observatory/model";
import { afterEach, describe, expect, test, vi } from "vitest";
import { mapperDirectory } from "./diff.js";
import { runPipeline } from "./pipeline.js";
import { siteMap } from "./site-map.js";
import { siteMapText } from "./site-map-text.js";

vi.setConfig({ testTimeout: 30_000 });

const SIGN_IN_CALLS = ["GET /api/auth/*", "POST /api/auth/*"];

const ORDER_CALLS = ["order.follow", "order.get"];

const SHIP_CALLS = ["order.shipFollow", "order.shipSignal", "order.shipStart"];

const callsAt = (file: string) => (surface: string) => ({
	surface,
	file: file.startsWith("../")
		? `clients/web/src/${file.slice(3)}`
		: `clients/web/src/pages/${file}`,
});

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

function expectEveryFileManaged(coverage: {
	managed: number;
	total: number;
}): void {
	expect(coverage.total).toBeGreaterThan(0);
	expect(coverage.managed).toBe(coverage.total);
}

function generated(auth?: boolean): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-generated-"));
	made.push(dir);
	newProject(dir, {
		name: "demo",
		mapper: `link:${mapperDirectory()}`,
		flow: "link:/unused/by/the/pipeline",
		runtime: "link:/r",
		cli: "link:/unused/by/the/pipeline",
		...(auth === undefined ? {} : { auth }),
	});
	mkdirSync(join(dir, "node_modules", "@psytogen"), { recursive: true });
	symlinkSync(
		mapperDirectory(),
		join(dir, "node_modules", "@psytogen", "mapper"),
		"dir",
	);
	return dir;
}

const HEALTH = {
	kind: "service",
	name: "health",
	module: "Journal",
	file: "backend/src/modules/Journal/services/health.ts",
	description:
		"Whether the server serves, and whether something is wrong, never what: the server's log says that.",
	input: "Schema.Struct({})",
	admits: "anyone",
	reads: [],
	writes: [],
	gateways: [],
	services: [],
	steps: [
		{ kind: "read", name: "healthNow", module: "Journal", text: "healthNow()" },
		{
			kind: "branch",
			when: 'now.state === "starting"',
			steps: [
				{
					kind: "refuse",
					reason: '"the server is starting and serves nobody yet"',
					next: '"ask again in a few seconds"',
					refusal: "unavailable",
				},
			],
		},
		{ kind: "answer", text: "now" },
	],
};

const repository = (
	module: string,
	file: string,
	name: string,
	reads: string[] | undefined,
	writes: string[] | undefined,
) => ({
	kind: "repository",
	name,
	module,
	file: `backend/src/modules/${module}/${file}`,
	reads,
	writes,
});

const journalRepositories = (facts: string[] | undefined) => [
	repository("Journal", "registry.ts", "agentHolding", facts, []),
	repository("Journal", "registry.ts", "agentRun", facts, []),
	{
		...repository("Journal", "registry.ts", "begin", [], facts),
		...(facts === undefined ? {} : { staged: facts }),
	},
	repository("Journal", "registry.ts", "endOf", facts, []),
	repository("Journal", "registry.ts", "healthNow", [], []),
	repository("Journal", "registry.ts", "holding", facts, []),
	{
		...repository("Journal", "registry.ts", "send", [], facts),
		...(facts === undefined ? {} : { staged: facts }),
	},
	repository("Journal", "registry.ts", "starterOf", facts, []),
	repository("Journal", "registry.ts", "startsBy", facts, []),
];

const JOURNAL = {
	kind: "module",
	name: "Journal",
	path: "backend/src/modules/Journal",
	layer: "modules",
	entities: [],
	surfaces: [],
	services: [HEALTH],
	repositories: journalRepositories(undefined),
	pages: [],
	tables: [
		"facts",
		"instances",
		"open_requests",
		"person_streams",
		"person_marks",
		"model_costs",
	],
	imports: ["Env", "Offers"],
	gateways: [
		{
			kind: "gateway",
			module: "Journal",
			name: "telemetry",
			file: "backend/src/modules/Journal/gateways/telemetry.ts",
			sends: false,
			reaches: "the metrics and traces collector",
			config: [
				"OTEL_EXPORTER_OTLP_ENDPOINT",
				"OTEL_EXPORTER_OTLP_HEADERS",
				"OTEL_EXPORTER_OTLP_TRACES_ENDPOINT",
				"OTEL_TRACES_SAMPLER_ARG",
			],
			atStart: true,
		},
	],
};

const purposeOf = (name: string) =>
	GENERATED_PARTS.find((p) => p.name === name)?.purpose;

const OFFERS = {
	kind: "module",
	name: "Offers",
	path: "backend/src/providers/offers",
	layer: "providers",
	purpose: purposeOf("Offers"),
	entities: [],
	surfaces: [],
	pages: [],
	tables: [],
	imports: ["Procedures"],
};

const ME = {
	kind: "service",
	module: "Auth",
	name: "me",
	file: "backend/src/modules/Auth/services/me.ts",
	description: "Answers the signed-in caller's email.",
	input: "Schema.Struct({})",
	admits: "signed-in",
	reads: ["user"],
	writes: [],
	services: [],
	gateways: [],
	steps: [
		{ kind: "caller" },
		{
			kind: "rule",
			module: "Auth",
			name: "mayAskMe",
			text: "mayAskMe(caller)",
		},
		{
			kind: "branch",
			when: "caller.user === undefined || !mayAskMe(caller)",
			steps: [
				{
					kind: "refuse",
					reason: "ASK_ME_REFUSED.reason",
					next: "ASK_ME_REFUSED.next",
				},
			],
		},
		{
			kind: "read",
			module: "Auth",
			name: "emailOf",
			text: "emailOf(caller.user.id)",
		},
		{ kind: "answer", text: "emailOf(caller.user.id)" },
	],
};

const END_ACCESS = {
	kind: "service",
	module: "Auth",
	name: "endAccess",
	file: "backend/src/modules/Auth/services/endAccess.ts",
	description:
		"Ends an account's sessions, its keys and its reset links but the one being used, before its password is reset and after. It asks no rule and no surface offers it: Auth's own code runs it.",
	input: `Schema.Struct({
		id: Schema.String,
		using: Schema.optional(Schema.String),
	})`,
	admits: "anyone",
	reads: [],
	writes: ["apiKey", "session", "verification"],
	services: [],
	gateways: [],
	steps: [
		{
			kind: "write",
			module: "Auth",
			name: "endAccessOf",
			text: "endAccessOf(id, using ?? null)",
		},
	],
};

const SEND_MAIL = {
	kind: "service",
	module: "Auth",
	name: "sendMail",
	file: "backend/src/modules/Auth/services/sendMail.ts",
	description:
		"Sends one email. It asks no rule and no surface offers it: Auth's own code runs it.",
	input: `Schema.Struct({
		to: Schema.String,
		subject: Schema.String,
		text: Schema.String,
	})`,
	admits: "anyone",
	reads: [],
	writes: [],
	sends: ["Auth.mail"],
	services: [],
	gateways: ["Auth.mail"],
	steps: [
		{ kind: "gateway", module: "Auth", name: "mail", text: "mail(message)" },
	],
};

const MARK_ACTIVE = {
	kind: "service",
	module: "Auth",
	name: "markActive",
	file: "backend/src/modules/Auth/services/markActive.ts",
	description: "Keeps today as the last day its caller was active.",
	input: "Schema.Struct({})",
	admits: "signed-in",
	reads: [],
	writes: ["user"],
	services: [],
	gateways: [],
	steps: [
		{ kind: "caller" },
		{
			kind: "rule",
			module: "Auth",
			name: "mayMarkActive",
			text: "mayMarkActive(caller)",
		},
		{
			kind: "branch",
			when: "caller.user === undefined || !mayMarkActive(caller)",
			steps: [
				{
					kind: "refuse",
					reason: "MARK_ACTIVE_REFUSED.reason",
					next: "MARK_ACTIVE_REFUSED.next",
				},
			],
		},
		{
			kind: "write",
			module: "Auth",
			name: "activeToday",
			text: "activeToday(caller.user.id)",
		},
	],
};

const AUTH = {
	kind: "module",
	name: "Auth",
	path: "backend/src/modules/Auth",
	layer: "modules",
	entities: [],
	surfaces: [
		...["GET", "POST"].map((method) => ({
			kind: "surface",
			name: `${method} /api/auth/*`,
			module: "Auth",
			writes: ["account", "apiKey", "session", "user", "verification"],
			reads: ["account", "apiKey", "session", "user", "verification"],
			binding: "http",
			access: "anyone",
			file: "backend/src/modules/Auth/handler.ts",
		})),
		{
			kind: "surface",
			name: "auth.me",
			module: "Auth",
			offers: "Auth.me",
			writes: [],
			reads: ["user"],
			binding: "trpc",
			shape: "query · input authMe.input",
			access: "signed-in",
			file: "backend/src/modules/Auth/router.ts",
		},
	],
	pages: [],
	services: [END_ACCESS, MARK_ACTIVE, ME, SEND_MAIL],
	repositories: [
		{
			...repository("Auth", "activity.ts", "activeToday", [], ["user"]),
			staged: ["user"],
		},
		repository("Auth", "activity.ts", "isQuiet", ["user"], []),
		repository("Auth", "activity.ts", "quietSince", ["user"], []),
		repository("Auth", "repository.ts", "accountOf", ["session", "user"], []),
		{
			...repository("Auth", "repository.ts", "addKey", [], ["apiKey"]),
			staged: ["apiKey"],
		},
		{
			...repository(
				"Auth",
				"repository.ts",
				"addUser",
				[],
				["account", "user"],
			),
			staged: ["account", "user"],
		},
		repository("Auth", "repository.ts", "callerStatement", ["user"], []),
		repository("Auth", "repository.ts", "emailOf", ["user"], []),
		{
			...repository(
				"Auth",
				"repository.ts",
				"endAccessOf",
				[],
				["apiKey", "session", "verification"],
			),
			staged: ["apiKey", "session", "verification"],
		},
		repository("Auth", "repository.ts", "fromTable", ["user"], []),
		repository("Auth", "repository.ts", "holderOf", ["apiKey", "user"], []),
		repository("Auth", "repository.ts", "holdersOf", ["user"], []),
		repository("Auth", "repository.ts", "holdsPassword", ["account"], []),
		repository("Auth", "repository.ts", "keyOwnerOf", ["apiKey"], []),
		repository("Auth", "repository.ts", "keysOf", ["apiKey"], []),
		{
			...repository("Auth", "repository.ts", "removeKey", [], ["apiKey"]),
			staged: ["apiKey"],
		},
		repository("Auth", "repository.ts", "roleOf", ["user"], []),
		{
			...repository(
				"Auth",
				"repository.ts",
				"setRoleOf",
				["session", "user"],
				["user"],
			),
			staged: ["user"],
		},
		repository(
			"Auth",
			"repository.ts",
			"unprovedOf",
			["account", "apiKey", "session", "user"],
			[],
		),
		repository("Auth", "repository.ts", "userOf", ["user"], []),
	],
	gateways: [
		{
			kind: "gateway",
			module: "Auth",
			name: "mail",
			file: "backend/src/modules/Auth/gateways/mail.ts",
			sends: true,
			reaches: "the mail port's adapters",
			config: ["AUTH_MAIL", "MAIL_FROM", "RESEND_API_KEY"],
		},
	],
	ports: [
		{
			kind: "port",
			module: "Auth",
			name: "mail",
			file: "backend/src/modules/Auth/ports/mail.ts",
			members: ["ready", "send"],
			contract: "mailPort.contract",
			adapters: ["development", "resend"].map((name) => ({
				name,
				module: "Auth",
				file: `backend/src/modules/Auth/adapters/mail/${name}/index.ts`,
				packages: [],
				runs: [`backend/src/modules/Auth/adapters/mail/${name}/index.test.ts`],
			})),
			variable: "AUTH_MAIL",
			gateways: ["Auth.mail"],
		},
	],
	tables: ["user", "session", "account", "verification", "apiKey"],
	imports: ["Database", "Env", "Journal", "Offers", "Procedures"],
};

const ENV = {
	kind: "module",
	name: "Env",
	path: "backend/src/providers/env",
	layer: "providers",
	purpose: purposeOf("Env"),
	entities: [],
	surfaces: [],
	pages: [],
	tables: [],
	imports: [],
};

const CSP = {
	kind: "module",
	name: "Csp",
	path: "backend/src/providers/csp",
	layer: "providers",
	purpose: purposeOf("Csp"),
	entities: [],
	surfaces: [],
	pages: [],
	tables: [],
	imports: [],
};

const DATABASE = {
	kind: "module",
	name: "Database",
	path: "backend/src/providers/database",
	layer: "providers",
	purpose: purposeOf("Database"),
	entities: [],
	surfaces: [],
	pages: [],
	tables: [],
	imports: ["Env"],
};

const PROCEDURES = {
	kind: "module",
	name: "Procedures",
	path: "backend/src/providers/procedures",
	layer: "providers",
	purpose: purposeOf("Procedures"),
	entities: [],
	surfaces: [],
	pages: [],
	tables: [],
	imports: ["Env"],
};

const trpc = (auth: boolean, imports: string[] = ["Procedures"]) => ({
	kind: "module",
	name: "Trpc",
	path: "backend/src/wiring/trpc",
	layer: "wiring",
	purpose: purposeOf("Trpc"),
	entities: [],
	surfaces: [],
	pages: [],
	tables: [],
	imports: auth ? [...imports, "Auth"].sort() : imports,
});

const ROUTER = {
	kind: "module",
	name: "Router",
	path: "backend/src/api/router",
	layer: "api",
	entities: [],
	surfaces: [],
	pages: [],
	tables: [],
	imports: ["Trpc"],
};

const server = (auth: boolean) => ({
	kind: "module",
	name: "Server",
	path: "backend/src/wiring/server",
	layer: "wiring",
	purpose: purposeOf("Server"),
	entities: [],
	surfaces: [
		{
			kind: "surface",
			name: "GET /health",
			module: "Server",
			writes: [],
			reads: [],
			binding: "http",
			access: "anyone",
			offers: "Journal.health",
			file: "backend/src/wiring/server/app.ts",
		},
	],
	pages: [],
	tables: [],
	imports: auth
		? [
				"Auth",
				"Csp",
				"Database",
				"Env",
				"Journal",
				"Offers",
				"Procedures",
				"Trpc",
				"Worker",
			]
		: ["Csp", "Env", "Journal", "Offers", "Procedures", "Trpc", "Worker"],
});

const WORKER = {
	kind: "module",
	name: "Worker",
	path: "backend/src/wiring/worker",
	layer: "wiring",
	purpose: purposeOf("Worker"),
	entities: [],
	surfaces: [],
	pages: [],
	tables: [],
	imports: [],
};

const declaredOf = (modules: readonly ManifestModule[]) =>
	modules.map(({ takes: _, ...m }) => m);

describe("the pipeline on a project generated without auth", () => {
	test("maps clean: 0 deviations, 0 unresolved, nothing undeclared in unmanaged code: GET /health declared by Server", async () => {
		const dir = generated(false);
		const { manifest, output } = await runPipeline(dir);

		expect(output.options.service).toBe("backend");
		expect(output.options.reader).toBe("fastify-trpc");
		expect(output.options.include).toEqual([
			"backend/src/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}",
		]);
		expect(manifest.service).toEqual({ name: "demo", path: "backend" });
		expect(declaredOf(manifest.modules)).toEqual([
			ROUTER,
			JOURNAL,
			CSP,
			DATABASE,
			ENV,
			OFFERS,
			PROCEDURES,
			server(false),
			trpc(false),
			WORKER,
		]);
		expect(manifest.unmanaged).toEqual({ modules: [], files: [] });
		expect(manifest.layers.map((l) => l.name)).toEqual([
			"modules",
			"providers",
			"paths",
			"wiring",
			"api",
		]);

		expect(output.report.deviations).toEqual([]);
		expect(output.report.unresolved).toEqual([]);
		expect(output.reading?.unresolved).toEqual([]);
		expect(output.report.undeclaredInUnmanaged).toEqual([]);
		expectEveryFileManaged(output.coverage);
	});

	test("reads every access anyone, from its definition, with no settings.access; no builder left unread", async () => {
		const dir = generated(false);
		const { output } = await runPipeline(dir);
		expect(output.sightings).toEqual([
			{
				kind: "surface",
				name: "GET /health",
				binding: "http",
				file: "backend/src/wiring/server/surfaces.ts",
			},
			{
				kind: "surface",
				name: "GET /health",
				binding: "http",
				file: "backend/src/wiring/server/app.ts",
				access: "anyone",
				offers: {
					file: "backend/src/modules/Journal/services/health.ts",
					name: "health",
				},
			},
		]);
		expect(JSON.stringify(output)).not.toMatch(/"builder"/);
		expect(
			readFileSync(join(dir, "backend", "psytogen.ts"), "utf8"),
		).not.toMatch(/\baccess\b/);
	});
});

describe("the pipeline on a project generated with auth, the default", () => {
	test("maps clean: 0 deviations, 0 unresolved, nothing undeclared in unmanaged code; Auth, Journal and the plumbing declared, the auth routes Auth's, GET /health Server's and me Trpc's, read signed-in", async () => {
		const dir = generated();
		const { manifest, output } = await runPipeline(dir);

		expect(output.options.include).toEqual([
			"backend/src/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}",
		]);
		expect(declaredOf(manifest.modules)).toEqual([
			ROUTER,
			AUTH,
			{ ...JOURNAL, imports: ["Env", "Offers"] },
			CSP,
			DATABASE,
			ENV,
			OFFERS,
			PROCEDURES,
			server(true),
			trpc(true),
			WORKER,
		]);
		const src = (file: string) => `backend/src/${file}`;
		const taking = (name: string) => {
			const at = `${manifest.modules.find((m) => m.name === name)?.path}/`;
			const takes = manifest.modules.find((m) => m.name === name)?.takes;
			return [
				manifest.modules
					.flatMap((m) =>
						Object.entries(m.takes ?? {}).flatMap(([file, targets]) =>
							targets.some((t) => t.startsWith(at)) ? [file] : [],
						),
					)
					.sort(),
				[...new Set(Object.values(takes ?? {}).flat())].sort(),
			];
		};
		expect(manifest.modules.every((m) => m.takes !== undefined)).toBe(true);
		expect([taking("Database"), taking("Trpc")]).toEqual([
			[
				[src("modules/Auth/generate.ts"), src("wiring/server/index.ts")],
				[src("providers/env/env.ts")],
			],
			[
				[
					src("api/router/router.ts"),
					src("wiring/server/app.ts"),
					src("wiring/server/telemetry.ts"),
				],
				[src("modules/Auth/router.ts"), src("providers/procedures/trpc.ts")],
			],
		]);
		expect(manifest.unmanaged).toEqual({ modules: [], files: [] });

		expect(output.report.deviations).toEqual([]);
		expect(output.report.unresolved).toEqual([]);
		expect(output.reading?.unresolved).toEqual([]);
		expect(output.report.undeclaredInUnmanaged).toEqual([]);
		expectEveryFileManaged(output.coverage);
	});

	test("the declaration holds no settings.access, and no builder is left unread: each access read from its definition, sessions read", async () => {
		const dir = generated();
		const { output } = await runPipeline(dir);
		expect(JSON.stringify(output)).not.toMatch(/"builder"/);
		expect(
			readFileSync(join(dir, "backend", "psytogen.ts"), "utf8"),
		).not.toMatch(/\baccess\b/);
	});
});

describe("the pipeline on a project with one module added", () => {
	for (const [auth, undeclared] of [
		[false, 0],
		[true, 0],
	] as const) {
		test(`${auth ? "with" : "without"} auth: 0 deviations, 0 unresolved, ${undeclared} undeclared, 0 imports into unmanaged code, every file managed`, async () => {
			const dir = generated(auth);
			addModule(dir, { name: "Order" });
			addEntity(dir, { name: "Order" });
			const { manifest, output } = await runPipeline(dir);

			expect(output.report.deviations).toEqual([]);
			expect(output.report.unresolved).toEqual([]);
			expect(output.reading?.unresolved).toEqual([]);
			expect(output.report.undeclaredInUnmanaged).toHaveLength(undeclared);
			expect(output.report.importsIntoUnmanaged).toEqual([]);
			expectEveryFileManaged(output.coverage);

			expect(declaredOf(manifest.modules)).toEqual([
				ROUTER,
				...(auth ? [AUTH] : []),
				{
					...JOURNAL,
					repositories: journalRepositories(["facts"]),
					...(auth ? { imports: ["Env", "Offers"] } : {}),
				},
				{
					kind: "module",
					name: "Order",
					path: "backend/src/modules/Order",
					layer: "modules",
					imports: ["Procedures"],
					pages: [],
					tables: [],
					entities: [
						{
							kind: "entity",
							name: "Order",
							module: "Order",
							history: true,
							facts: [
								{
									name: "OrderCreated",
									version: 1,
									fields: [
										{ name: "id", type: "Schema.String" },
										{
											name: "by",
											type: "Schema.String",
											optional: true,
										},
									],
									marks: { by: { mark: "person" } },
								},
							],
							tables: ["facts"],
							file: "backend/src/modules/Order/facts.ts",
						},
					],
					surfaces: [],
					repositories: [
						{
							...repository("Order", "repository.ts", "append", [], ["Order"]),
							staged: ["Order"],
						},
						repository("Order", "repository.ts", "load", ["Order"], []),
					],
				},
				CSP,
				DATABASE,
				ENV,
				OFFERS,
				PROCEDURES,
				server(auth),
				trpc(auth, ["Order", "Procedures"]),
				{ ...WORKER, imports: ["Order"] },
			]);
		});
	}
});

describe("the pipeline on a project with surfaces added", () => {
	type Spec = {
		name: string;
		binding: string;
		kind?: string;
		method?: string;
		access?: string;
	};
	const WITH_AUTH: Spec[] = [
		{ name: "get", binding: "trpc" },
		{ name: "find", binding: "trpc", access: "anyone" },
		{ name: "remove", binding: "trpc", kind: "mutation", access: "role:admin" },
		{ name: "status", binding: "http", method: "get" },
		{ name: "purge", binding: "http", method: "post", access: "role:admin" },
		{ name: "ping", binding: "http", method: "get", access: "anyone" },
		{ name: "watch", binding: "trpc", kind: "subscription" },
	];
	const WITHOUT_AUTH: Spec[] = [
		{ name: "find", binding: "trpc" },
		{ name: "ping", binding: "http", method: "get" },
		{ name: "watch", binding: "trpc", kind: "subscription" },
	];
	const SIGHTED: Record<string, [string, string, string | undefined]> = {
		get: ["order.get", "router.ts", "signed-in"],
		find: ["order.find", "router.ts", "anyone"],
		remove: ["order.remove", "router.ts", "signed-in"],
		status: ["GET /order/status", "routes.ts", "signed-in"],
		purge: ["POST /order/purge", "routes.ts", "signed-in"],
		ping: ["GET /order/ping", "routes.ts", "anyone"],
		watch: ["order.watch", "router.ts", "signed-in"],
	};

	for (const [auth, specs, undeclared, imports] of [
		[true, WITH_AUTH, 0, 0],
		[false, WITHOUT_AUTH, 0, 0],
	] as const) {
		test(`${auth ? "with" : "without"} auth: 0 deviations, 0 unresolved, each surface sighted, its binding, shape and access read and supplied; ${undeclared} undeclared, ${imports} imports into unmanaged code, every file managed`, async () => {
			const dir = generated(auth);
			addModule(dir, { name: "Order" });
			addEntity(dir, { name: "Order" });
			for (const spec of specs) addSurface(dir, { module: "Order", ...spec });
			const { manifest, output } = await runPipeline(dir);

			expect(output.report.deviations).toEqual([]);
			expect(output.report.unresolved).toEqual([]);
			expect(output.reading?.unresolved).toEqual([]);
			expect(output.report.undeclaredInUnmanaged).toHaveLength(undeclared);
			expect(output.report.importsIntoUnmanaged).toHaveLength(imports);
			expectEveryFileManaged(output.coverage);

			const declared =
				manifest.modules.find((m) => m.name === "Order")?.surfaces ?? [];
			expect(declared.map((s) => s.name)).toEqual(
				specs.map((spec) => SIGHTED[spec.name]?.[0]),
			);
			for (const spec of specs) {
				const [name, file, access] = SIGHTED[spec.name] ?? [];
				const surface = declared.find((s) => s.name === name);
				const read = output.sightings.filter(
					(s) =>
						s.name === name && s.file === `backend/src/modules/Order/${file}`,
				);
				expect(read, `${name} sighted in ${file}`).toHaveLength(1);
				const [sighting] = read;
				expect(sighting?.binding, name).toBe(spec.binding);
				expect(surface?.binding, name).toBe(spec.binding);
				expect(surface?.shape, name).toBe(sighting?.shape);
				expect(surface?.access, name).toBe(sighting?.access);
				expect(sighting?.access, name).toBe(auth ? access : "anyone");
				expect(sighting?.builder, name).toBeUndefined();
			}
		});
	}
});

describe("the pipeline on a project with a tool added", () => {
	for (const [auth, surfaces, given] of [
		[
			true,
			[
				{ name: "get", binding: "trpc" },
				{ name: "find", binding: "trpc", access: "anyone" },
				{
					name: "remove",
					binding: "trpc",
					kind: "mutation",
					access: "role:admin",
				},
				{ name: "status", binding: "http", method: "get" },
				{
					name: "purge",
					binding: "http",
					method: "post",
					access: "role:admin",
				},
				{ name: "ping", binding: "http", method: "get", access: "anyone" },
			],
			{ name: "getTool", offers: "get", access: "signed-in" },
		],
		[
			false,
			[
				{ name: "find", binding: "trpc" },
				{ name: "ping", binding: "http", method: "get" },
			],
			{ name: "findTool", offers: "find", access: "anyone" },
		],
	] as const) {
		for (const same of [false, true]) {
			const tool = same ? { ...given, name: given.offers } : given;
			test(`${auth ? "with" : "without"} auth, the tool ${tool.name}: 0 deviations, 0 unresolved; the tool declared by Mcp and sighted offering its service, its access the endpoint's, wrapping nothing; the server's route read as its tools' union; nothing undeclared or imported into unmanaged code, every file managed, its approval read and drawn`, async () => {
				const dir = generated(auth);
				addModule(dir, { name: "Order" });
				addEntity(dir, { name: "Order" });
				for (const spec of surfaces) {
					addSurface(dir, { module: "Order", ...spec });
				}
				addSurface(dir, {
					module: "Order",
					name: tool.name,
					binding: "mcp",
					offers: tool.offers,
				});
				const { manifest, output } = await runPipeline(dir);

				expect(output.report.deviations).toEqual([]);
				expect(output.report.unresolved).toEqual([]);
				expect(output.reading?.unresolved).toEqual([]);
				const offered = {
					name: tool.offers,
					file: `backend/src/modules/Order/services/${tool.offers}.ts`,
				};
				expect(
					output.reading?.handlers?.find((h) => h.binding === "mcp"),
				).toMatchObject({
					surface: `order_${tool.name}`,
					binding: "mcp",
					file: "backend/src/wiring/mcp/tools.ts",
					writes: [],
					reads: [],
				});
				expect(output.report.undeclaredInUnmanaged).toEqual([]);
				expect(output.report.importsIntoUnmanaged).toEqual([]);
				expectEveryFileManaged(output.coverage);
				expect(manifest.unmanaged.modules).toEqual([]);
				const mcp = manifest.modules.find((m) => m.name === "Mcp");
				expect(mcp?.path).toBe("backend/src/wiring/mcp");
				expect(mcp?.layer).toBe("wiring");
				expect(
					manifest.modules.find((m) => m.name === "Server")?.imports,
				).toContain("Mcp");
				expect(mcp?.imports).not.toContain("Server");
				expect(mcp?.surfaces.find((s) => s.name === "POST /mcp")).toMatchObject(
					{
						module: "Mcp",
						binding: "http",
						access: auth ? "signed-in" : "anyone",
						reads: [],
						writes: [],
					},
				);

				const name = `order_${tool.name}`;
				expect(
					(
						manifest.modules.find((m) => m.name === "Order")?.surfaces ?? []
					).find((s) => s.name === name),
				).toBeUndefined();
				expect(mcp?.surfaces.find((s) => s.name === name)).toMatchObject({
					kind: "surface",
					name,
					module: "Mcp",
					binding: "mcp",
					writes: [],
					reads: [],
					offers: `Order.${tool.offers}`,
					access: auth ? "signed-in" : "anyone",
					approval: true,
				});

				const sighted = output.sightings.filter(
					(s) =>
						s.name === name && s.file === "backend/src/wiring/mcp/tools.ts",
				);
				expect(sighted, `${name} sighted in tools.ts`).toHaveLength(1);
				const [sighting] = sighted;
				expect(sighting?.binding).toBe("mcp");
				expect(sighting?.offers).toEqual(offered);
				expect(sighting?.approval).toBe(true);
				const procedure = output.sightings.find(
					(s) =>
						s.name === `order.${tool.offers}` &&
						s.binding === "trpc" &&
						s.file === "backend/src/modules/Order/router.ts",
				);
				expect(procedure?.offers).toEqual(offered);
				expect(procedure?.access).toBe(tool.access);

				const card = mapModel(manifest, output).cards.find(
					(c) => c.kind === "surface" && c.module === "Mcp" && c.name === name,
				);
				const fact = (n: string) =>
					card?.facts.find((f) => f.name === n)?.value;
				expect([card?.tag, fact("gate"), fact("offers")]).toEqual([
					"approval",
					auth ? "signed-in" : "anyone",
					`Order.${tool.offers}`,
				]);
			});
		}
	}

	for (const auth of [true, false]) {
		test(`${auth ? "with" : "without"} auth: no settings.mcpTools written; a tool written into tools.ts by hand and declared nowhere is undeclared-surface, and with every tool's declaration removed, each tool is`, async () => {
			const dir = generated(auth);
			addModule(dir, { name: "Order" });
			addEntity(dir, { name: "Order" });
			addSurface(dir, { module: "Order", name: "find", binding: "trpc" });
			addSurface(dir, {
				module: "Order",
				name: "findTool",
				binding: "mcp",
				offers: "find",
			});
			expect(
				readFileSync(join(dir, "backend", "psytogen.ts"), "utf8"),
			).not.toContain("mcpTools");
			const tools = join(dir, "backend/src/wiring/mcp/tools.ts");
			writeFileSync(
				tools,
				readFileSync(tools, "utf8").replace(
					"\t// psytogen:tools",
					'\ttool({ name: "written_by_hand", service: orderFind }),\n\t// psytogen:tools',
				),
			);
			const undeclared = (name: string) => ({
				kind: "undeclared-surface",
				name,
				binding: "mcp",
				file: "backend/src/wiring/mcp/tools.ts",
			});
			const handWritten = await runPipeline(dir);
			expect(handWritten.output.report.deviations).toEqual([
				undeclared("written_by_hand"),
			]);
			const surfaces = join(dir, "backend/src/wiring/mcp/surfaces.ts");
			const declared = readFileSync(surfaces, "utf8");
			writeFileSync(
				surfaces,
				declared.replace(
					/export const order_findToolTool = defineSurface\(\{[^}]*\}\);\n/,
					"",
				),
			);
			expect(readFileSync(surfaces, "utf8")).not.toContain("order_findTool");
			const noneDeclared = await runPipeline(dir);
			expect(noneDeclared.output.report.deviations).toEqual([
				undeclared("order_findTool"),
				undeclared("written_by_hand"),
			]);
		});
	}
});

describe("the pipeline on a project with a client added", () => {
	const HELPER = "backend/src/paths/web.ts";

	for (const [auth, undeclared] of [
		[true, 0],
		[false, 0],
	] as const) {
		test(`${auth ? "with" : "without"} auth: 0 deviations, 0 unresolved, nothing undeclared or imported into unmanaged code, the router's type imported from Router, every file managed, each page read once through the helper`, async () => {
			const without = await runPipeline(generated(auth));
			expectEveryFileManaged(without.output.coverage);
			const dir = generated(auth);
			addClient(dir, { client: "web", form: "spa", base: "/" });
			const { manifest, output } = await runPipeline(dir);

			expect(output.options.include).toEqual([
				"backend/src/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}",
				"clients/web/src/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}",
			]);
			expect(output.report.deviations).toEqual([]);
			expect(output.report.unresolved).toEqual([]);
			expect(output.reading?.unresolved).toEqual([]);
			expect(output.report.undeclaredInUnmanaged).toHaveLength(undeclared);
			expect(output.report.importsIntoUnmanaged).toEqual([]);
			expectEveryFileManaged(output.coverage);
			expect(output.coverage.total).toBeGreaterThan(
				without.output.coverage.total,
			);

			expect(
				manifest.layers.find((l) => l.name === "client")?.mayImport,
			).toEqual(["api", "paths"]);
			const home = ["clients/web/src/pages/HomePage.tsx"];
			const declared = auth
				? [
						{
							name: "home",
							path: "/",
							access: "signed-in",
							calls: [],
							files: home,
						},
						{
							name: "signIn",
							path: "/sign-in",
							access: "anyone",
							calls: SIGN_IN_CALLS,
							files: [
								"clients/web/src/auth.ts",
								"clients/web/src/live.ts",
								"clients/web/src/pages/SignInPage.tsx",
							],
						},
						{
							name: "signUp",
							path: "/sign-up",
							access: "anyone",
							calls: SIGN_IN_CALLS,
							files: [
								"clients/web/src/AnotherLink.tsx",
								"clients/web/src/SignUp.tsx",
								"clients/web/src/auth.ts",
								"clients/web/src/live.ts",
								"clients/web/src/pages/SignUpPage.tsx",
							],
						},
						{
							name: "verifyEmail",
							path: "/verify-email",
							access: "anyone",
							calls: SIGN_IN_CALLS,
							files: [
								"clients/web/src/AnotherLink.tsx",
								"clients/web/src/VerifyEmail.tsx",
								"clients/web/src/auth.ts",
								"clients/web/src/live.ts",
								"clients/web/src/pages/VerifyEmailPage.tsx",
							],
						},
						{
							name: "resetPassword",
							path: "/reset-password",
							access: "anyone",
							calls: SIGN_IN_CALLS,
							files: [
								"clients/web/src/ResetPassword.tsx",
								"clients/web/src/auth.ts",
								"clients/web/src/live.ts",
								"clients/web/src/pages/ResetPasswordPage.tsx",
							],
						},
					]
				: [
						{
							name: "home",
							path: "/",
							access: "anyone",
							calls: [],
							files: home,
						},
					];
			expect(manifest.clients).toEqual([
				{
					kind: "client",
					name: "web",
					path: "clients/web",
					layer: "client",
					form: "spa",
					base: "/",
					pages: declared.map((p) => ({
						kind: "page",
						client: "web",
						reads: [],
						tools: [],
						...p,
					})),
					takes: {
						"clients/web/src/app-routes.tsx": ["backend/src/paths/web.ts"],
						...(auth
							? {
									"clients/web/src/components/AuthRequiredRoute.tsx": [
										"backend/src/paths/web.ts",
									],
									"clients/web/src/AnotherLink.tsx": [
										"backend/src/paths/web.ts",
									],
									"clients/web/src/ResetPassword.tsx": [
										"backend/src/paths/web.ts",
									],
									"clients/web/src/SignUp.tsx": ["backend/src/paths/web.ts"],
									"clients/web/src/VerifyEmail.tsx": [
										"backend/src/paths/web.ts",
									],
									"clients/web/src/pages/SignInPage.tsx": [
										"backend/src/paths/web.ts",
									],
								}
							: {}),
						"clients/web/src/trpc.ts": ["backend/src/api/router/router.ts"],
					},
				},
			]);

			const read = (output.reading?.pages ?? []).map((p) => ({
				name: p.name,
				path: p.path,
				resolved: p.resolved,
				access: p.access,
			}));
			const resolvedBy = (expression: string) => ({
				expression,
				helper: HELPER,
			});
			expect(read).toEqual(
				auth
					? [
							{
								name: "signIn",
								path: "/sign-in",
								resolved: resolvedBy("urls.signIn()"),
								access: "anyone",
							},
							{
								name: "signUp",
								path: "/sign-up",
								resolved: resolvedBy("urls.signUp()"),
								access: "anyone",
							},
							{
								name: "verifyEmail",
								path: "/verify-email",
								resolved: resolvedBy("urls.verifyEmail()"),
								access: "anyone",
							},
							{
								name: "resetPassword",
								path: "/reset-password",
								resolved: resolvedBy("urls.resetPassword()"),
								access: "anyone",
							},
							{
								name: "home",
								path: "/",
								resolved: resolvedBy("urls.home()"),
								access: "signed-in",
							},
						]
					: [
							{
								name: "home",
								path: "/",
								resolved: resolvedBy("urls.home()"),
								access: "anyone",
							},
						],
			);

			const text = siteMapText(siteMap(manifest, output));
			const lines = text.split("\n").filter((l) => /reads: /.test(l));
			expect(lines).toHaveLength(declared.length);
			for (const page of declared) {
				const line = lines.find((l) =>
					new RegExp(
						`\\s${(page.path ?? page.name).replaceAll("/", "\\/")}\\s+\\S+\\s+reads:`,
					).test(l),
				);
				expect(line, page.name).toMatch(
					new RegExp(`reads: -\\s+tools: -\\s+access: ${page.access}$`),
				);
			}
		});
	}

	function editDeclaration(dir: string, edit: (text: string) => string) {
		const path = join(dir, "backend", "psytogen.ts");
		const before = readFileSync(path, "utf8");
		const after = edit(before);
		expect(after).not.toBe(before);
		writeFileSync(path, after);
	}

	test("the client layer's mayImport without api gives exactly one forbidden-import, clients/web/src/trpc.ts client -> api", async () => {
		const dir = generated();
		addClient(dir, { client: "web", form: "spa", base: "/" });
		editDeclaration(dir, (text) =>
			text.replace(
				'name: "client",\n\tmayImport: ["api", "paths"],',
				'name: "client",\n\tmayImport: ["paths"],',
			),
		);
		const { output } = await runPipeline(dir);
		expect(output.report.deviations).toEqual([
			{
				kind: "forbidden-import",
				file: "clients/web/src/trpc.ts",
				specifier: "@demo/backend/router",
				fromLayer: "client",
				toLayer: "api",
			},
		]);
	});

	test("a client file importing any file of the server but the router's type and its paths is one forbidden-import, into the layer it imports; the router's type and its paths, by the package or by the file, none", async () => {
		const dir = generated();
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addSurface(dir, { module: "Order", name: "get", binding: "trpc" });
		addSurface(dir, {
			module: "Order",
			name: "getTool",
			binding: "mcp",
			offers: "get",
		});
		addSurface(dir, { module: "Order", name: "report", binding: "command" });
		addClient(dir, { client: "web", form: "spa", base: "/" });
		const probe = join(dir, "clients/web/src/probe.ts");
		const server = "../../../backend/src";
		const deviationsOf = async (text: string) => {
			writeFileSync(probe, `${text}\n`);
			const { output } = await runPipeline(dir);
			rmSync(probe);
			return output.report.deviations;
		};
		for (const [specifier, text, toLayer] of [
			[`${server}/wiring/server/app.ts`, 'import "#";', "wiring"],
			[
				`${server}/wiring/server/app.ts`,
				'import type { buildApp } from "#";\nexport type B = typeof buildApp;',
				"wiring",
			],
			[
				`${server}/wiring/trpc/appRouter.ts`,
				'import { appRouter } from "#";\nexport const r = appRouter;',
				"wiring",
			],
			[
				`${server}/wiring/trpc/appRouter.ts`,
				'import type { AppRouter } from "#";\nexport type R = AppRouter;',
				"wiring",
			],
			[`${server}/wiring/mcp/mcp.ts`, 'import "#";', "wiring"],
			[`${server}/wiring/command-runner/commands.ts`, 'import "#";', "wiring"],
			[`${server}/providers/env/env.ts`, 'import "#";', "providers"],
			[`${server}/providers/procedures/trpc.ts`, 'import "#";', "providers"],
			[`${server}/modules/Order/router.ts`, 'import "#";', "modules"],
		] as const) {
			expect(
				await deviationsOf(text.replace("#", specifier)),
				specifier,
			).toEqual([
				{
					kind: "forbidden-import",
					file: "clients/web/src/probe.ts",
					specifier,
					fromLayer: "client",
					toLayer,
				},
			]);
		}
		for (const specifier of [
			"@demo/backend/router",
			`${server}/api/router/router.ts`,
		]) {
			expect(
				await deviationsOf(
					`import type { AppRouter } from "${specifier}";\nexport type R = AppRouter;`,
				),
				specifier,
			).toEqual([]);
		}
		for (const specifier of [
			"@demo/backend/paths/web",
			`${server}/paths/web.ts`,
		]) {
			expect(
				await deviationsOf(
					`import { urls } from "${specifier}";\nexport const u = urls;`,
				),
				specifier,
			).toEqual([]);
		}
	}, 30_000);

	test("with AuthRequiredRoute's body edited out of the generated form, the home page reads no access", async () => {
		const dir = generated();
		addClient(dir, { client: "web", form: "spa", base: "/" });
		const guard = join(dir, "clients/web/src/components/AuthRequiredRoute.tsx");
		const before = readFileSync(guard, "utf8");
		const after = before.replace(
			"\tif (isPending) return null;\n",
			"\tif (isPending) return null;\n\tconsole.log(data);\n",
		);
		expect(after).not.toBe(before);
		writeFileSync(guard, after);
		const { output } = await runPipeline(dir);
		const home = output.reading?.pages.find((p) => p.name === "home");
		expect(home).toBeDefined();
		expect(home?.access).toBeUndefined();
	});

	test("the server's ./router export renamed leaves the client's import unresolved", async () => {
		const dir = generated();
		addClient(dir, { client: "web", form: "spa", base: "/" });
		const path = join(dir, "backend", "package.json");
		const json = JSON.parse(readFileSync(path, "utf8"));
		const { "./router": router, ...rest } = json.exports;
		json.exports = { ...rest, "./types": router };
		writeFileSync(path, JSON.stringify(json));
		const { output } = await runPipeline(dir);
		expect(output.report.unresolved).toEqual([
			{ file: "clients/web/src/trpc.ts", specifier: "@demo/backend/router" },
		]);
	});
});

describe("the pipeline on a project with the ssr client added", () => {
	for (const [auth, undeclared] of [
		[true, 0],
		[false, 0],
	] as const) {
		test(`${auth ? "with" : "without"} auth: 0 deviations, 0 unresolved, no line of unread text, ${undeclared} undeclared, nothing imported into unmanaged code, every file managed, the client form ssr, each declared page rendered on the server and sighted once from routes.ts`, async () => {
			const dir = generated(auth);
			addClient(dir, { client: "web", form: "ssr", base: "/" });
			const { manifest, output } = await runPipeline(dir);
			expect(output.report.deviations).toEqual([]);
			expect(output.report.unresolved).toEqual([]);
			const importsOf = (name: string) =>
				manifest.modules.find((m) => m.name === name)?.imports ?? [];
			expect(importsOf("WebClient")).toContain("Csp");
			expect(importsOf("WebClient")).not.toContain("Server");
			expect(importsOf("Server")).toEqual(
				expect.arrayContaining(["Csp", "WebClient"]),
			);
			expect(output.reading?.unresolved).toEqual([]);
			expect(output.report.undeclaredInUnmanaged).toHaveLength(undeclared);
			expect(
				output.report.undeclaredInUnmanaged.filter(
					(s) => s.file === "backend/src/wiring/clients/web/web.ts",
				),
			).toEqual([]);
			expect(output.report.importsIntoUnmanaged).toEqual([]);
			expectEveryFileManaged(output.coverage);
			const declared = auth
				? [
						{
							name: "home",
							path: "/",
							access: "signed-in",
							calls: ["auth.me"],
							files: [
								"clients/web/src/context.ts",
								"clients/web/src/pages/HomePage.server.ts",
								"clients/web/src/pages/HomePage.tsx",
								"clients/web/src/seo/site.ts",
							],
						},
						{
							name: "signIn",
							path: "/sign-in",
							access: "anyone",
							calls: SIGN_IN_CALLS,
							files: [
								"clients/web/src/auth.ts",
								"clients/web/src/live.ts",
								"clients/web/src/pages/SignInPage.tsx",
								"clients/web/src/seo/site.ts",
							],
						},
						{
							name: "signUp",
							path: "/sign-up",
							access: "anyone",
							calls: SIGN_IN_CALLS,
							files: [
								"clients/web/src/AnotherLink.tsx",
								"clients/web/src/SignUp.tsx",
								"clients/web/src/auth.ts",
								"clients/web/src/live.ts",
								"clients/web/src/pages/SignUpPage.tsx",
								"clients/web/src/seo/site.ts",
							],
						},
						{
							name: "verifyEmail",
							path: "/verify-email",
							access: "anyone",
							calls: SIGN_IN_CALLS,
							files: [
								"clients/web/src/AnotherLink.tsx",
								"clients/web/src/VerifyEmail.tsx",
								"clients/web/src/auth.ts",
								"clients/web/src/live.ts",
								"clients/web/src/pages/VerifyEmailPage.tsx",
								"clients/web/src/seo/site.ts",
							],
						},
						{
							name: "resetPassword",
							path: "/reset-password",
							access: "anyone",
							calls: SIGN_IN_CALLS,
							files: [
								"clients/web/src/ResetPassword.tsx",
								"clients/web/src/auth.ts",
								"clients/web/src/live.ts",
								"clients/web/src/pages/ResetPasswordPage.tsx",
								"clients/web/src/seo/site.ts",
							],
						},
					]
				: [
						{
							name: "home",
							path: "/",
							access: "anyone",
							calls: [],
							files: [
								"clients/web/src/pages/HomePage.tsx",
								"clients/web/src/seo/site.ts",
							],
						},
					];
			expect(manifest.clients).toEqual([
				{
					kind: "client",
					name: "web",
					path: "clients/web",
					layer: "client",
					form: "ssr",
					base: "/",
					pages: declared.map(({ access, ...p }) => ({
						kind: "page",
						client: "web",
						reads: [],
						tools: [],
						...p,
						render: "server",
						access,
					})),
					takes: {
						...(auth
							? {
									"clients/web/src/components/AuthRequiredRoute.tsx": [
										"backend/src/paths/web.ts",
									],
								}
							: {}),
						"clients/web/src/context.ts": ["backend/src/api/router/router.ts"],
						...(auth
							? {
									"clients/web/src/AnotherLink.tsx": [
										"backend/src/paths/web.ts",
									],
									"clients/web/src/ResetPassword.tsx": [
										"backend/src/paths/web.ts",
									],
									"clients/web/src/SignUp.tsx": ["backend/src/paths/web.ts"],
									"clients/web/src/VerifyEmail.tsx": [
										"backend/src/paths/web.ts",
									],
									"clients/web/src/pages/SignInPage.tsx": [
										"backend/src/paths/web.ts",
									],
								}
							: {}),
						"clients/web/src/routes.ts": ["backend/src/paths/web.ts"],
						"clients/web/src/trpc.ts": ["backend/src/api/router/router.ts"],
					},
				},
			]);
			const sighted = auth
				? [
						{
							name: "signIn",
							path: "/sign-in",
							call: "urls.signIn()",
							access: "anyone",
							calls: SIGN_IN_CALLS.map(callsAt("SignInPage.tsx")),
						},
						{
							name: "signUp",
							path: "/sign-up",
							call: "urls.signUp()",
							access: "anyone",
							calls: ["../SignUp.tsx", "../AnotherLink.tsx"].flatMap((file) =>
								SIGN_IN_CALLS.map(callsAt(file)),
							),
						},
						{
							name: "verifyEmail",
							path: "/verify-email",
							call: "urls.verifyEmail()",
							access: "anyone",
							calls: ["../VerifyEmail.tsx", "../AnotherLink.tsx"].flatMap(
								(file) => SIGN_IN_CALLS.map(callsAt(file)),
							),
						},
						{
							name: "resetPassword",
							path: "/reset-password",
							call: "urls.resetPassword()",
							access: "anyone",
							calls: SIGN_IN_CALLS.map(callsAt("../ResetPassword.tsx")),
						},
						{
							name: "home",
							path: "/",
							call: "urls.home()",
							access: "signed-in",
							calls: ["auth.me"].map(callsAt("HomePage.server.ts")),
						},
					]
				: [
						{
							name: "home",
							path: "/",
							call: "urls.home()",
							access: "anyone",
							calls: [],
						},
					];
			expect(output.reading?.pages).toEqual(
				sighted.map(({ call, path, ...p }) => ({
					kind: "page",
					client: "clients/web/src",
					path,
					reads: [],
					tools: [],
					resolved: { expression: call, helper: "backend/src/paths/web.ts" },
					render: "server",
					...p,
					files: declared.find((d) => d.name === p.name)?.files,
				})),
			);
			const lines = siteMapText(siteMap(manifest, output))
				.split("\n")
				.filter((l) => /reads: /.test(l));
			expect(lines).toHaveLength(declared.length);
			for (const line of lines) {
				expect(line).toContain("render: server");
				expect(line).not.toContain("not sighted");
			}
		});
	}
});

describe("the pipeline on an ssr project after add seo Order", () => {
	for (const auth of [true, false]) {
		test(`${auth ? "with" : "without"} auth: 0 deviations, 0 unresolved, no unread text; GET /sitemap.xml, GET /sitemaps/:file, GET /robots.txt and GET /rss.xml sighted in Order's routes.ts, anyone, none in the client, the pages read unchanged`, async () => {
			const dir = generated(auth);
			addModule(dir, { name: "Order" });
			addEntity(dir, { name: "Order" });
			addFlow(dir, {
				module: "Order",
				name: "ship",
				flow: "link:/f",
				runtime: "link:/r",
			});
			addClient(dir, { client: "web", form: "ssr", base: "/" });
			const before = (await runPipeline(dir)).output.reading?.pages;
			addSeo(dir, { module: "Order" });
			const { output } = await runPipeline(dir);
			expect(output.report.deviations).toEqual([]);
			expect(output.report.unresolved).toEqual([]);
			expect(output.reading?.unresolved).toEqual([]);
			for (const name of [
				"GET /sitemap.xml",
				"GET /sitemaps/:file",
				"GET /robots.txt",
				"GET /rss.xml",
			]) {
				const read = output.sightings.filter(
					(s) => s.name === name && !s.file.endsWith("surfaces.ts"),
				);
				expect(
					read.map((s) => [s.binding, s.file, s.access]),
					name,
				).toEqual([["http", "backend/src/modules/Order/routes.ts", "anyone"]]);
			}
			expect(output.reading?.pages).toEqual(before);
		});
	}
});

describe("the pipeline on an ssr project with three pages: order, about and chat", () => {
	for (const auth of [true, false]) {
		test(`${auth ? "with" : "without"} auth: 0 deviations, 0 unresolved; order, about and chat each sighted once from routes.ts with its access; the manifest's render, reads, tools and streams; the site map's render`, async () => {
			const dir = generated(auth);
			addModule(dir, { name: "Order" });
			addEntity(dir, { name: "Order" });
			addFlow(dir, {
				module: "Order",
				name: "ship",
				flow: "link:/f",
				runtime: "link:/r",
			});
			addClient(dir, { client: "web", form: "ssr", base: "/" });
			writeFileSync(
				join(dir, "backend/src/modules/Order/tools.ts"),
				[
					'import { tool } from "@psytogen/flow";',
					"",
					"export const lookup = tool({",
					'\tname: "lookup",',
					'\tdescription: "Look an order up",',
					"\trun: () => undefined,",
					"});",
					"",
				].join("\n"),
			);
			addPage(dir, {
				name: "order",
				path: "/orders/:id",
				reads: "Order",
				render: "server",
			});
			addPage(dir, {
				name: "about",
				path: "/about",
				render: "static",
				access: "anyone",
			});
			addPage(dir, {
				name: "chat",
				path: "/orders/:id/chat",
				streams: "Order.ship",
				tools: ["lookup"],
				render: "client",
			});
			const { manifest, output } = await runPipeline(dir);
			expect(output.report.deviations).toEqual([]);
			expect(output.report.unresolved).toEqual([]);
			const guarded = auth ? "signed-in" : "anyone";
			const declared = [
				[
					"/orders/:id",
					"server",
					["Order"],
					[],
					undefined,
					guarded,
					ORDER_CALLS,
					[
						callsAt("OrderPage.tsx")("order.follow"),
						callsAt("OrderPage.server.ts")("order.get"),
					],
				],
				["/about", "static", [], [], undefined, "anyone", [], []],
				[
					"/orders/:id/chat",
					"client",
					[],
					["lookup"],
					["Order.ship"],
					guarded,
					SHIP_CALLS,
					["order.shipStart", "order.shipFollow", "order.shipSignal"].map(
						callsAt("ChatPage.tsx"),
					),
				],
			] as const;
			const calls: Record<string, string> = {
				"/orders/:id": 'urls.order(":id")',
				"/about": "urls.about()",
				"/orders/:id/chat": 'urls.chat(":id")',
			};
			const names: Record<string, string> = {
				"/orders/:id": "order",
				"/about": "about",
				"/orders/:id/chat": "chat",
			};
			const files: Record<string, string[]> = {
				"/orders/:id": [
					"context.ts",
					"live.ts",
					"pages/OrderPage.server.ts",
					"pages/OrderPage.tsx",
					"seo/http.ts",
					"seo/site.ts",
					"trpc.ts",
				],
				"/about": ["pages/AboutPage.tsx", "seo/site.ts"],
				"/orders/:id/chat": [
					"ChatPanel.tsx",
					"chat.ts",
					"live.ts",
					"pages/ChatPage.tsx",
					"trpc.ts",
				],
			};
			for (const [
				path,
				render,
				reads,
				tools,
				streams,
				access,
				called,
				sightedCalls,
			] of declared) {
				expect(
					manifest.clients[0]?.pages.find((p) => p.path === path),
					path,
				).toEqual({
					kind: "page",
					name: names[path],
					client: "web",
					path,
					reads: [...reads],
					tools: [...tools],
					...(streams === undefined ? {} : { streams: [...streams] }),
					render,
					access,
					calls: [...called],
					files: files[path]?.map((f) => `clients/web/src/${f}`),
				});
				const read = (output.reading?.pages ?? []).filter(
					(p) => p.name === names[path],
				);
				expect(read, path).toEqual([
					{
						kind: "page",
						name: names[path],
						client: "clients/web/src",
						path,
						reads: [],
						tools: [],
						resolved: {
							expression: calls[path],
							helper: "backend/src/paths/web.ts",
						},
						render,
						access,
						calls: [...sightedCalls],
						files: files[path]?.map((f) => `clients/web/src/${f}`),
					},
				]);
				const line = siteMapText(siteMap(manifest, output))
					.split("\n")
					.find((l) => new RegExp(`\\s${path}\\s+\\S+\\s+reads:`).test(l));
				expect(line, path).toContain(`render: ${render}`);
				expect(line, path).not.toContain("not sighted");
			}
		});
	}
});

describe("the pipeline on a project with pages added", () => {
	const HELPER = "backend/src/paths/web.ts";

	function withPages(auth: boolean, pages = true): string {
		const dir = generated(auth);
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addFlow(dir, {
			module: "Order",
			name: "ship",
			flow: "link:/f",
			runtime: "link:/r",
		});
		addClient(dir, { client: "web", form: "spa", base: "/" });
		if (pages) {
			addPage(dir, {
				name: "order",
				path: "/orders/:id",
				reads: "Order",
				tools: ["lookup", "refund"],
			});
			addPage(dir, { name: "about", path: "/about", access: "anyone" });
		}
		return dir;
	}

	for (const [auth, undeclared, imports] of [
		[true, 0, 0],
		[false, 0, 0],
	] as const) {
		test(`${auth ? "with" : "without"} auth: two page-tool-unknown (lookup, refund) at the pages' file, 0 unresolved, ${undeclared} undeclared, ${imports} imports into unmanaged code, every file managed, the pages' files read, each page read once through the helper, order declaring reads Order`, async () => {
			const without = await runPipeline(withPages(auth, false));
			expectEveryFileManaged(without.output.coverage);
			const dir = withPages(auth);
			const { manifest, output } = await runPipeline(dir);

			expect(output.report.deviations).toEqual(
				["lookup", "refund"].map((tool) => ({
					kind: "page-tool-unknown",
					page: "order",
					tool,
					file: "backend/src/providers/pages/pages.ts",
				})),
			);
			expect(output.report.unresolved).toEqual([]);
			expect(output.reading?.unresolved).toEqual([]);
			expect(output.report.undeclaredInUnmanaged).toHaveLength(undeclared);
			expect(output.report.importsIntoUnmanaged).toHaveLength(imports);
			expectEveryFileManaged(output.coverage);
			expect(output.coverage.total).toBeGreaterThan(
				without.output.coverage.total,
			);

			const declared = manifest.clients[0]?.pages ?? [];
			expect(declared.find((p) => p.path === "/orders/:id")).toEqual({
				kind: "page",
				name: "order",
				client: "web",
				path: "/orders/:id",
				reads: ["Order"],
				tools: ["lookup", "refund"],
				access: auth ? "signed-in" : "anyone",
				calls: ORDER_CALLS,
				files: [
					"clients/web/src/live.ts",
					"clients/web/src/pages/OrderPage.tsx",
					"clients/web/src/trpc.ts",
				],
			});
			expect(declared.find((p) => p.path === "/about")).toEqual({
				kind: "page",
				name: "about",
				client: "web",
				path: "/about",
				reads: [],
				tools: [],
				access: "anyone",
				calls: [],
				files: ["clients/web/src/pages/AboutPage.tsx"],
			});

			const byName = (a: { name: string }, b: { name: string }) =>
				a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
			const read = (output.reading?.pages ?? [])
				.map((p) => ({
					name: p.name,
					path: p.path,
					resolved: p.resolved,
					access: p.access,
				}))
				.sort(byName);
			const page = (
				name: string,
				path: string,
				expression: string,
				access: string | undefined,
			) => ({
				name,
				path,
				resolved: { expression, helper: HELPER },
				access,
			});
			expect(read).toEqual(
				[
					page("home", "/", "urls.home()", auth ? "signed-in" : "anyone"),
					page("about", "/about", "urls.about()", "anyone"),
					page(
						"order",
						"/orders/:id",
						'urls.order(":id")',
						auth ? "signed-in" : "anyone",
					),
					...(auth
						? [
								page("signIn", "/sign-in", "urls.signIn()", "anyone"),
								page("signUp", "/sign-up", "urls.signUp()", "anyone"),
								page(
									"verifyEmail",
									"/verify-email",
									"urls.verifyEmail()",
									"anyone",
								),
								page(
									"resetPassword",
									"/reset-password",
									"urls.resetPassword()",
									"anyone",
								),
							]
						: []),
				].sort(byName),
			);

			const text = siteMapText(siteMap(manifest, output));
			const line = text
				.split("\n")
				.find((l) => /\s\/orders\/:id\s+\S+\s+reads:/.test(l));
			expect(line).toMatch(
				new RegExp(
					`reads: Order\\s+tools: lookup · refund\\s+access: ${auth ? "signed-in" : "anyone"}$`,
				),
			);
		});
	}

	test("a tool defined under the module resolves the page's lookup: refund alone", async () => {
		const dir = withPages(true);
		const file = "backend/src/modules/Order/tools.ts";
		writeFileSync(
			join(dir, file),
			[
				'import { tool } from "@psytogen/flow";',
				"",
				"export const lookup = tool({",
				'\tname: "lookup",',
				'\tdescription: "Look an order up",',
				"\trun: () => undefined,",
				"});",
				"",
			].join("\n"),
		);
		const { output } = await runPipeline(dir);
		expect(output.report.deviations).toEqual([
			{
				kind: "page-tool-unknown",
				page: "order",
				tool: "refund",
				file: "backend/src/providers/pages/pages.ts",
			},
		]);
		expectEveryFileManaged(output.coverage);
		expect(output.reading?.tools).toEqual([
			{ name: "lookup", file },
			{ name: "navigate", file: "backend/src/providers/pages/navigate.ts" },
		]);
	});

	test("a chat page by addPage with streams: Order.ship resolves, lookup defined under the module resolves, 0 deviations, every file managed, the page sighted once through the helper and drawn with streams and tools", async () => {
		const dir = withPages(true, false);
		addPage(dir, {
			name: "chat",
			path: "/orders/:id/chat",
			streams: "Order.ship",
			tools: ["lookup"],
		});
		writeFileSync(
			join(dir, "backend/src/modules/Order/tools.ts"),
			[
				'import { tool } from "@psytogen/flow";',
				"",
				"export const lookup = tool({",
				'\tname: "lookup",',
				'\tdescription: "Look an order up",',
				"\trun: () => undefined,",
				"});",
				"",
			].join("\n"),
		);
		const { manifest, output } = await runPipeline(dir);
		expect(output.report.deviations).toEqual([]);
		expect(output.report.unresolved).toEqual([]);
		expectEveryFileManaged(output.coverage);
		expect(
			manifest.clients[0]?.pages.find((p) => p.path === "/orders/:id/chat"),
		).toEqual({
			kind: "page",
			name: "chat",
			client: "web",
			path: "/orders/:id/chat",
			reads: [],
			tools: ["lookup"],
			streams: ["Order.ship"],
			access: "signed-in",
			calls: SHIP_CALLS,
			files: [
				"clients/web/src/ChatPanel.tsx",
				"clients/web/src/chat.ts",
				"clients/web/src/live.ts",
				"clients/web/src/pages/ChatPage.tsx",
				"clients/web/src/trpc.ts",
			],
		});
		expect(
			(output.reading?.pages ?? [])
				.filter((p) => p.name === "chat")
				.map((p) => ({ resolved: p.resolved, access: p.access })),
		).toEqual([
			{
				resolved: { expression: 'urls.chat(":id")', helper: HELPER },
				access: "signed-in",
			},
		]);
		const line = siteMapText(siteMap(manifest, output))
			.split("\n")
			.find((l) => /\s\/orders\/:id\/chat\s+\S+\s+reads:/.test(l));
		expect(line).toMatch(
			/reads: -\s+streams: Order\.ship\s+tools: lookup\s+access: signed-in$/,
		);
	});

	test("a page declaring streams by hand: Order.ship, declared by add flow, resolves; Order.nothere is page-stream-undeclared at the pages' file; the site map draws them", async () => {
		const dir = withPages(true);
		const pages = join(dir, "backend/src/providers/pages/pages.ts");
		writeFileSync(
			pages,
			readFileSync(pages, "utf8").replace(
				'\ttools: ["lookup", "refund"],\n',
				'\ttools: ["lookup", "refund"],\n\tstreams: ["Order.ship", "Order.nothere"],\n',
			),
		);
		const { manifest, output } = await runPipeline(dir);
		expect(
			output.report.deviations.filter(
				(d) => d.kind === "page-stream-undeclared",
			),
		).toEqual([
			{
				kind: "page-stream-undeclared",
				page: "order",
				flow: "Order.nothere",
				file: "backend/src/providers/pages/pages.ts",
			},
		]);
		expect(
			manifest.clients[0]?.pages.find((p) => p.path === "/orders/:id")?.streams,
		).toEqual(["Order.ship", "Order.nothere"]);
		const line = siteMapText(siteMap(manifest, output))
			.split("\n")
			.find((l) => /\s\/orders\/:id\s+\S+\s+reads:/.test(l));
		expect(line).toMatch(
			/reads: Order\s+streams: Order\.ship · Order\.nothere\s+tools: lookup · refund/,
		);
	});
});

describe("a page's access, read from its route", () => {
	test("a generated spa project's signed-in page routed outside AuthRequiredRoute: no deviation, nothing declared to compare; the page's access read anyone, on the manifest the map draws", async () => {
		const dir = generated(true);
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addClient(dir, { client: "web", form: "spa", base: "/" });
		addPage(dir, { name: "order", path: "/orders" });
		const before = await runPipeline(dir);
		expect(before.output.report.deviations).toEqual([]);
		expect(
			before.manifest.clients[0]?.pages.find((p) => p.name === "order")?.access,
		).toBe("signed-in");
		const routes = join(dir, "clients/web/src/app-routes.tsx");
		const route =
			"\t\t\t\t<Route path={urls.order()} element={<OrderPage />} />\n";
		const text = readFileSync(routes, "utf8");
		expect(text).toContain(route);
		writeFileSync(
			routes,
			text
				.replace(route, "")
				.replace(
					"\t\t\t{/* psytogen:page-routes */}\n",
					`\t\t\t{/* psytogen:page-routes */}\n${route.slice(1)}`,
				),
		);
		const { manifest, output } = await runPipeline(dir);
		expect(output.report.deviations).toEqual([]);
		expect(
			manifest.clients[0]?.pages.find((p) => p.name === "order")?.access,
		).toBe("anyone");
	});
});

describe("a page's render, read from its module", () => {
	test("a generated ssr project's server page given a clientLoader: no deviation, nothing declared to compare; its render read client, on the manifest the map draws", async () => {
		const dir = generated(true);
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addClient(dir, { client: "web", form: "ssr", base: "/" });
		addPage(dir, { name: "news", path: "/news", render: "server" });
		const before = await runPipeline(dir);
		expect(before.output.report.deviations).toEqual([]);
		expect(
			before.manifest.clients[0]?.pages.find((p) => p.name === "news")?.render,
		).toBe("server");
		const page = join(dir, "clients/web/src/pages/NewsPage.tsx");
		writeFileSync(
			page,
			`${readFileSync(page, "utf8")}\nexport async function clientLoader() {\n\treturn null;\n}\n`,
		);
		const { manifest, output } = await runPipeline(dir);
		expect(output.report.deviations).toEqual([]);
		expect(
			manifest.clients[0]?.pages.find((p) => p.name === "news")?.render,
		).toBe("client");
	});
});

describe("a flow's waits, read from its code", () => {
	test("a generated flow listing approval as starter: no deviation, nothing declared to compare; its card listing the waits read by name, each with its payload's schema as written, approval (starter) Schema.Struct({ ok: Schema.Boolean }), retry (role:admin)", async () => {
		const dir = generated(true);
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addFlow(dir, {
			module: "Order",
			name: "ship",
			flow: "link:/f",
			runtime: "link:/r",
		});
		expect((await runPipeline(dir)).output.report.deviations).toEqual([]);
		const edit = (path: string, from: string, to: string) => {
			const text = readFileSync(join(dir, path), "utf8");
			expect(text, path).toContain(from);
			writeFileSync(join(dir, path), text.replace(from, to));
		};
		edit(
			"backend/src/modules/Order/flows/ship.ts",
			'{\n\t\t\tversion: "1",\n\t\t\tinput: Input,\n\t\t\twaits: { retry: { answer: "role:admin" } },\n\t\t\tmigrations: {\n\t\t\t\t// psytogen:migrations\n\t\t\t},\n\t\t},\n\t);\n',
			'{\n\t\t\tversion: "1",\n\t\t\tinput: Input,\n\t\t\twaits: {\n\t\t\t\tretry: { answer: "role:admin" },\n\t\t\t\tapproval: { answer: "starter", payload: Schema.Struct({ ok: Schema.Boolean }) },\n\t\t\t},\n\t\t},\n\t);\n',
		);
		const { manifest, output } = await runPipeline(dir);
		expect(output.report.deviations).toEqual([]);
		const ship = mapModel(manifest, output).cards.find(
			(c) => c.kind === "flow" && c.module === "Order",
		);
		expect(ship?.facts.find((f) => f.name === "waits")?.value).toBe(
			"approval (starter) Schema.Struct({ ok: Schema.Boolean }), retry (role:admin)",
		);
	});

	test("a generated flow whose body waits for approval and lists nothing: one wait-unlisted at the flow's file; listed, clean", async () => {
		const dir = generated(true);
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addFlow(dir, {
			module: "Order",
			name: "ship",
			flow: "link:/f",
			runtime: "link:/r",
		});
		const edit = (path: string, from: string, to: string) => {
			const text = readFileSync(join(dir, path), "utf8");
			expect(text, path).toContain(from);
			writeFileSync(join(dir, path), text.replace(from, to));
		};
		const file = "backend/src/modules/Order/flows/ship.ts";
		edit(file, "\t\t(input) =>", "\t\t(input, { waitFor }) =>");
		edit(
			file,
			'\t\t\tyield* wait("pause", deps.pause);\n',
			'\t\t\tyield* wait("pause", deps.pause);\n\t\t\tyield* waitFor("approval");\n',
		);
		expect((await runPipeline(dir)).output.report.deviations).toEqual([
			{ kind: "wait-unlisted", flow: "Order.ship", wait: "approval", file },
		]);
		edit(
			file,
			'{\n\t\t\tversion: "1",\n\t\t\tinput: Input,\n\t\t\twaits: { retry: { answer: "role:admin" } },\n\t\t\tmigrations: {\n\t\t\t\t// psytogen:migrations\n\t\t\t},\n\t\t},\n\t);\n',
			'{\n\t\t\tversion: "1",\n\t\t\tinput: Input,\n\t\t\twaits: {\n\t\t\t\tretry: { answer: "role:admin" },\n\t\t\t\tapproval: { answer: "starter" },\n\t\t\t},\n\t\t},\n\t);\n',
		);
		expect((await runPipeline(dir)).output.report.deviations).toEqual([]);
	});
});

describe("a wait no one can answer", () => {
	function answered(auth: boolean, answer: string): string {
		const dir = generated(auth);
		const retry = auth ? "role:admin" : "anyone";
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addFlow(dir, {
			module: "Order",
			name: "ship",
			flow: "link:/f",
			runtime: "link:/r",
		});
		const edit = (path: string, from: string, to: string) => {
			const text = readFileSync(join(dir, path), "utf8");
			expect(text, path).toContain(from);
			writeFileSync(join(dir, path), text.replace(from, to));
		};
		edit(
			"backend/src/modules/Order/flows/ship.ts",
			`{\n\t\t\tversion: "1",\n\t\t\tinput: Input,\n\t\t\twaits: { retry: { answer: "${retry}" } },\n\t\t\tmigrations: {\n\t\t\t\t// psytogen:migrations\n\t\t\t},\n\t\t},\n\t);\n`,
			`{\n\t\t\tversion: "1",\n\t\t\tinput: Input,\n\t\t\twaits: {\n\t\t\t\tretry: { answer: "${retry}" },\n\t\t\t\tapproval: { answer: "${answer}" },\n\t\t\t},\n\t\t},\n\t);\n`,
		);
		return dir;
	}
	const deviations = async (dir: string, reader?: "none") =>
		(await runPipeline(dir, reader === undefined ? {} : { reader })).output
			.report.deviations;

	test("a --no-auth project listing approval answered signed-in: one wait-unanswerable at the module's flows.ts; with the reader none, its waits unread, nothing", async () => {
		const dir = answered(false, "signed-in");
		const one = [
			{
				kind: "wait-unanswerable",
				flow: "Order.ship",
				wait: "approval",
				answer: "signed-in",
				file: "backend/src/modules/Order/flows.ts",
			},
		];
		expect(await deviations(dir)).toEqual(one);
		expect(await deviations(dir, "none")).toEqual([]);
	});

	test("the same in a project with auth: none", async () => {
		expect(await deviations(answered(true, "signed-in"))).toEqual([]);
	});

	test("a --no-auth project listing approval answered anyone: none", async () => {
		expect(await deviations(answered(false, "anyone"))).toEqual([]);
	});
});

describe("a declaration whose code is gone", () => {
	const edit = (dir: string, path: string, from: RegExp | string, to = "") => {
		const text = readFileSync(join(dir, path), "utf8");
		const next = text.replace(from, to);
		expect(next, path).not.toBe(text);
		writeFileSync(join(dir, path), next);
	};

	test("a procedure's code deleted: one surface-not-found at the module's surfaces.ts, and the service it offered offered by nothing; with reader none, nothing", async () => {
		const dir = generated(true);
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addSurface(dir, {
			module: "Order",
			name: "list",
			binding: "trpc",
			kind: "query",
		});
		expect((await runPipeline(dir)).output.report.deviations).toEqual([]);
		edit(
			dir,
			"backend/src/modules/Order/router.ts",
			/\tlist: [^\n]*\n(\t\t[^\n]*\n)*/,
		);
		const notFound = {
			kind: "surface-not-found",
			name: "order.list",
			file: "backend/src/modules/Order/surfaces.ts",
		};
		expect((await runPipeline(dir)).output.report.deviations).toEqual([
			{
				kind: "service-unoffered",
				name: "list",
				file: "backend/src/modules/Order/services/list.ts",
			},
			notFound,
		]);
		expect(
			(await runPipeline(dir, { reader: "none" })).output.report.deviations,
		).toEqual([]);
	});

	test("an agent type offered another module's service: drawn under the agent type as that module's, no line; the offer's import renamed to a name no service defines: offer-unknown at the agent type's file, its RULES line naming a tool no longer offered, and the service it offered offered by nothing", async () => {
		const dir = generated(true);
		const flow = "link:/f";
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addFlow(dir, { module: "Order", name: "fulfil", flow, runtime: "link:/r" });
		addAgent(dir, {});
		addAgentType(dir, {
			module: "Order",
			name: "triage",
			flow,
			runtime: "link:/r",
			model: "link:/model",
		});
		addModule(dir, { name: "Tool" });
		addService(dir, {
			module: "Tool",
			name: "inspect",
			access: "role:reviewer",
		});
		addSurface(dir, {
			module: "Tool",
			name: "inspect",
			binding: "agent",
			flow: "Order.triage",
		});
		const clean = await runPipeline(dir);
		expect(clean.output.report.deviations).toEqual([]);
		expect(
			clean.manifest.modules
				.flatMap((m) => m.flows ?? [])
				.find((f) => f.name === "Order.triage")?.offers,
		).toContain("Tool.inspect");
		edit(
			dir,
			"backend/src/modules/Order/flows/triage.tools.ts",
			"import { inspect as toolInspect }",
			"import { inspected as toolInspect }",
		);
		expect((await runPipeline(dir)).output.report.deviations).toEqual([
			{
				kind: "offer-unknown",
				name: "Order.triage",
				service: "Tool.inspected",
				file: "backend/src/modules/Order/flows/triage.ts",
			},
			{
				kind: "rule-unmatched",
				name: "Order.triage",
				tool: "inspect",
				file: "backend/src/modules/Order/flows/triage.ts",
			},
			{
				kind: "service-unoffered",
				name: "inspect",
				file: "backend/src/modules/Tool/services/inspect.ts",
			},
		]);
	});

	test("an agent type draws who may answer each tool from its service's access where RULES names it, the flow's get by mayRead as add surface names it, the role moved shows on the agent type, and a RULES line and an offer whose rule admits a role, alone or beside the owner, that miss each other are rule-unmatched; each tool's escalation path drawn by its offer, diff comparing its rungs by place", async () => {
		const dir = generated(true);
		const flow = "link:/f";
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addFlow(dir, { module: "Order", name: "fulfil", flow, runtime: "link:/r" });
		addAgent(dir, {});
		addAgentType(dir, {
			module: "Order",
			name: "triage",
			flow,
			runtime: "link:/r",
			model: "link:/model",
		});
		addModule(dir, { name: "Tool" });
		addService(dir, {
			module: "Tool",
			name: "inspect",
			access: "role:reviewer",
		});
		addSurface(dir, {
			module: "Tool",
			name: "inspect",
			binding: "agent",
			flow: "Order.triage",
		});
		addSurface(dir, {
			module: "Order",
			name: "get",
			binding: "agent",
			flow: "Order.triage",
		});
		const agentType = (run: Awaited<ReturnType<typeof runPipeline>>) =>
			run.manifest.modules
				.flatMap((m) => m.flows ?? [])
				.find((f) => f.name === "Order.triage");
		const before = await runPipeline(dir);
		expect(before.output.report.deviations).toEqual([]);
		expect(agentType(before)?.approvers).toEqual({
			"Order.get": "the person it acts for or role:admin",
			"Tool.inspect": "role:reviewer",
			delegate: "the person it acts for",
			navigate: "the person it acts for",
		});
		edit(
			dir,
			"backend/src/modules/Tool/rule.ts",
			"rule(hasRole(REVIEWER))",
			'rule(hasRole("admin"))',
		);
		const moved = await runPipeline(dir);
		expect(diffManifests(before.manifest, moved.manifest)).toContainEqual({
			path: [
				"modules",
				"Order",
				"flows",
				"Order.triage",
				"approvers",
				"Tool.inspect",
			],
			kind: "changed",
			before: "role:reviewer",
			after: "role:admin",
		});
		const tools = "backend/src/modules/Order/flows/triage.tools.ts";
		const paths = (path: string) =>
			edit(
				dir,
				tools,
				/ESCALATION: Escalation = \{.*\};/,
				`ESCALATION: Escalation = { inspect: ${path} };`,
			);
		expect(agentType(before)).not.toHaveProperty("escalation");
		paths('["role:reviewer", "role:admin"]');
		const pathed = await runPipeline(dir);
		expect(agentType(pathed)?.escalation).toEqual({
			"Tool.inspect": ["role:reviewer", "role:admin"],
		});
		paths('["role:admin", "role:reviewer"]');
		const swapped = await runPipeline(dir);
		const at = ["modules", "Order", "flows", "Order.triage", "escalation"];
		expect(diffManifests(pathed.manifest, swapped.manifest)).toEqual([
			{
				path: [...at, "Tool.inspect", "0"],
				kind: "changed",
				before: "role:reviewer",
				after: "role:admin",
			},
			{
				path: [...at, "Tool.inspect", "1"],
				kind: "changed",
				before: "role:admin",
				after: "role:reviewer",
			},
		]);
		edit(
			dir,
			tools,
			/ESCALATION: Escalation = \{.*\};/,
			"ESCALATION: Escalation = {};",
		);
		edit(dir, tools, "\tinspect: ToolRules.holdsReviewer,\n", "");
		const unnamed = await runPipeline(dir);
		expect(agentType(unnamed)?.approvers?.["Tool.inspect"]).toBe(
			"the person it acts for",
		);
		expect(unnamed.output.report.deviations).toEqual([
			{
				kind: "rule-unmatched",
				name: "Order.triage",
				tool: "Tool.inspect",
				admits: "role:admin",
				file: "backend/src/modules/Order/flows/triage.ts",
			},
		]);
		edit(
			dir,
			tools,
			"\t// psytogen:rules",
			"\tgone: ToolRules.holdsReviewer,\n\t// psytogen:rules",
		);
		expect(
			(await runPipeline(dir)).output.report.deviations.map((d) =>
				d.kind === "rule-unmatched" ? d.tool : d.kind,
			),
		).toEqual(["Tool.inspect", "gone"]);
		edit(dir, tools, "\tget: OrderRules.mayRead,\n", "");
		const bare = await runPipeline(dir);
		expect(agentType(bare)?.approvers?.["Order.get"]).toBe(
			"the person it acts for",
		);
		expect(bare.output.report.deviations).toContainEqual({
			kind: "rule-unmatched",
			name: "Order.triage",
			tool: "Order.get",
			admits: "owner or role:admin",
			file: "backend/src/modules/Order/flows/triage.ts",
		});
		expect(
			bare.output.report.deviations.map((d) =>
				d.kind === "rule-unmatched" ? d.tool : d.kind,
			),
		).toEqual(["Order.get", "Tool.inspect", "gone"]);
	});

	test("an agent type's escalation path beside who may answer each tool: a role under a signed-in rule or another role's, a person under a signed-in rule and a rung outside the form are each rung-unreachable at its flow's file, naming the rule to state; a role and a person a role's rule admits are none, and so is no path, as add agent-type writes it", async () => {
		const dir = generated(true);
		const flow = "link:/f";
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addFlow(dir, { module: "Order", name: "fulfil", flow, runtime: "link:/r" });
		addAgent(dir, {});
		addAgentType(dir, {
			module: "Order",
			name: "triage",
			flow,
			runtime: "link:/r",
			model: "link:/model",
		});
		addService(dir, { module: "Order", name: "inspect" });
		addService(dir, {
			module: "Order",
			name: "audit",
			access: "role:reviewer",
		});
		for (const name of ["inspect", "audit"]) {
			addSurface(dir, {
				module: "Order",
				name,
				binding: "agent",
				flow: "Order.triage",
			});
		}
		const inspect = "backend/src/modules/Order/services/inspect.ts";
		edit(
			dir,
			inspect,
			"import { service }",
			"import { Caller, refuse, service }",
		);
		edit(
			dir,
			inspect,
			'import { Effect, Schema } from "effect";',
			'import { Effect, Schema } from "effect";\nimport { LIST_REFUSED, mayList } from "../rule.ts";',
		);
		edit(
			dir,
			inspect,
			"\t\t\treturn { id };",
			"\t\t\tif (!mayList(yield* Caller)) {\n\t\t\t\treturn yield* refuse(LIST_REFUSED.reason, LIST_REFUSED.next);\n\t\t\t}\n\t\t\treturn { id };",
		);
		const tools = "backend/src/modules/Order/flows/triage.tools.ts";
		edit(
			dir,
			tools,
			"\t// psytogen:rules",
			"\tinspect: OrderRules.mayList,\n\t// psytogen:rules",
		);
		expect((await runPipeline(dir)).output.report.deviations).toEqual([]);
		edit(
			dir,
			tools,
			"ESCALATION: Escalation = {};",
			'ESCALATION: Escalation = { inspect: ["role:reviewer", "user:bob"], audit: ["role:reviewer", "user:bob", "role:admin", "reviewer"] };',
		);
		const pathed = await runPipeline(dir);
		const at = "backend/src/modules/Order/flows/triage.ts";
		expect(pathed.output.report.deviations.map(describeDeviation)).toEqual([
			`rung-unreachable ${at}: the escalation path of Order.audit names "reviewer", neither user:<id> nor role:<name>, so every access for it is refused: write the rung as user:<id> or role:<name>`,
			`rung-unreachable ${at}: the escalation path of Order.audit names role:admin, and a request for it is answered by role:reviewer, so every access for it is refused: state the rule its service asks, named in RULES, as one admitting role:admin, or remove the rung`,
			`rung-unreachable ${at}: the escalation path of Order.inspect names role:reviewer, and a request for it is answered by the person it acts for, so every access for it is refused: state the rule its service asks, named in RULES, as one admitting role:reviewer, or remove the rung`,
			`rung-unreachable ${at}: the escalation path of Order.inspect names user:bob, and a request for it is answered by the person it acts for, so the rung notifies user:bob only when the agent acts for them: state the rule its service asks, named in RULES, as one admitting a role user:bob holds, or remove the rung`,
		]);
	});

	test("add files in a project with no agent leaves no service unoffered, and add agent and add agent-type after it none", async () => {
		const dir = generated();
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addFlow(dir, {
			module: "Order",
			name: "fulfil",
			flow: "link:/f",
			runtime: "link:/r",
		});
		addFiles(dir);
		expect((await runPipeline(dir)).output.report.deviations).toEqual([]);
		addAgent(dir);
		addAgentType(dir, {
			module: "Order",
			name: "triage",
			flow: "link:/f",
			runtime: "link:/r",
			model: "link:/model",
		});
		expect((await runPipeline(dir)).output.report.deviations).toEqual([]);
	});

	test("a flow's code and procedures deleted, its declarations kept: flow-not-found and its three surfaces not found; its start service, which its start offered, and the services its follow and its signal offered are offered by nothing: service-unoffered", async () => {
		const dir = generated(true);
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addFlow(dir, {
			module: "Order",
			name: "ship",
			flow: "link:/f",
			runtime: "link:/r",
		});
		expect((await runPipeline(dir)).output.report.deviations).toEqual([]);
		rmSync(join(dir, "backend/src/modules/Order/flows/ship.ts"));
		edit(
			dir,
			"backend/src/modules/Order/router.ts",
			/\tship(Start|Follow|Signal): [\s\S]*?serve(Stream)?\((orderShipStart|orderShipFollow|orderShipSignal)\)\),\n/g,
		);
		const surfaces = "backend/src/modules/Order/surfaces.ts";
		const { output } = await runPipeline(dir);
		expect(output.report.deviations).toEqual([
			{
				kind: "flow-not-found",
				name: "Order.ship",
				file: "backend/src/modules/Order/flows.ts",
			},
			{
				kind: "service-unoffered",
				name: "make",
				file: "backend/src/modules/Order/services/make.ts",
			},
			{
				kind: "service-unoffered",
				name: "shipFollow",
				file: "backend/src/modules/Order/services/shipFollow.ts",
			},
			{
				kind: "service-unoffered",
				name: "shipSignal",
				file: "backend/src/modules/Order/services/shipSignal.ts",
			},
			{
				kind: "service-unoffered",
				name: "shipStart",
				file: "backend/src/modules/Order/services/shipStart.ts",
			},
			...["order.shipFollow", "order.shipSignal", "order.shipStart"].map(
				(name) => ({
					kind: "surface-not-found",
					name,
					file: surfaces,
				}),
			),
		]);
	});

	test("a page's route removed: one page-not-found at the pages' file", async () => {
		const dir = generated(true);
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addClient(dir, { client: "web", form: "ssr", base: "/" });
		addPage(dir, { name: "news", path: "/news", render: "server" });
		expect((await runPipeline(dir)).output.report.deviations).toEqual([]);
		edit(dir, "clients/web/src/routes.ts", /[^\n]*NewsPage[^\n]*\n/);
		expect((await runPipeline(dir)).output.report.deviations).toEqual([
			{
				kind: "page-not-found",
				page: "news",
				file: "backend/src/providers/pages/pages.ts",
			},
		]);
	});

	test("a page's declaration removed: one undeclared-page at the pages' file, where the client's other pages are declared", async () => {
		const dir = generated(true);
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addClient(dir, { client: "web", form: "ssr", base: "/" });
		addPage(dir, { name: "news", path: "/news", render: "server" });
		edit(
			dir,
			"backend/src/providers/pages/pages.ts",
			/export const webNewsPage = definePage\(\{[^}]*\}\);\n/,
		);
		expect((await runPipeline(dir)).output.report.deviations).toEqual([
			{
				kind: "undeclared-page",
				page: "news",
				file: "backend/src/providers/pages/pages.ts",
			},
		]);
	});
});

describe("a service renamed", () => {
	const filesUnder = (dir: string): string[] =>
		readdirSync(dir, { recursive: true, withFileTypes: true })
			.filter(
				(e) =>
					e.isFile() && !join(e.parentPath, e.name).includes("node_modules"),
			)
			.map((e) => join(e.parentPath, e.name));

	test("backend/ renamed api/ consistently: read at api/src, the planted deviation reported (a procedure renamed in its code), not a clean pass", async () => {
		const dir = generated(true);
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addSurface(dir, {
			module: "Order",
			name: "list",
			binding: "trpc",
			kind: "query",
		});
		const router = join(dir, "backend/src/modules/Order/router.ts");
		writeFileSync(
			router,
			readFileSync(router, "utf8").replace(
				"\tlist: protectedProcedure",
				"\tlisted: protectedProcedure",
			),
		);
		renameSync(join(dir, "backend"), join(dir, "api"));
		for (const file of filesUnder(join(dir, "api"))) {
			if (!/\.tsx?$/.test(file)) continue;
			const text = readFileSync(file, "utf8");
			const next = text
				.replaceAll('"backend/', '"api/')
				.replace('path: "backend"', 'path: "api"');
			if (next !== text) writeFileSync(file, next);
		}
		const { output } = await runPipeline(dir);
		expect(output.options.service).toBe("api");
		expect(output.report.deviations).toEqual([
			{
				kind: "undeclared-surface",
				name: "order.listed",
				binding: "trpc",
				file: "api/src/modules/Order/router.ts",
			},
			{
				kind: "surface-not-found",
				name: "order.list",
				file: "api/src/modules/Order/surfaces.ts",
			},
		]);
	});

	test("backend/src renamed backend/lib, the declaration kept: the reader finds no server, an error", async () => {
		const dir = generated(true);
		renameSync(join(dir, "backend/src"), join(dir, "backend/lib"));
		await expect(runPipeline(dir)).rejects.toThrow(
			`the reader fastify-trpc found no server at backend/src; the service's path is "backend"`,
		);
	});
});

describe("a generated project's entry point", () => {
	const ROUTER = [
		{
			kind: "entrypoint",
			name: "@demo/backend/router",
			file: "backend/src/api/router/router.ts",
			values: [],
			types: ["AppRouter"],
			exports: ["backend/src/wiring/trpc/appRouter.ts"],
		},
	];

	test("without auth: the manifest's entryPoints exactly the server's ./router, its one type AppRouter, exporting the file it comes from; nothing unread", async () => {
		const { manifest, output } = await runPipeline(generated(false));
		expect(manifest.entryPoints).toEqual(ROUTER);
		expect(output.reading?.unresolved).toEqual([]);
	});

	test("with auth: the manifest's entryPoints exactly the server's ./router, its one type AppRouter, exporting the file it comes from; nothing unread", async () => {
		const { manifest, output } = await runPipeline(generated());
		expect(manifest.entryPoints).toEqual(ROUTER);
		expect(output.reading?.unresolved).toEqual([]);
	});

	test('with reader: "none": no entryPoints key', async () => {
		const { manifest } = await runPipeline(generated(), { reader: "none" });
		expect("entryPoints" in manifest).toBe(false);
	});
});

describe("the tables a generated project has", () => {
	const SCHEMA = "backend/prisma/schema.prisma";
	const drop = (dir: string, line: RegExp) => {
		const text = readFileSync(join(dir, SCHEMA), "utf8");
		expect(text.match(new RegExp(line, "gm"))).toHaveLength(1);
		writeFileSync(join(dir, SCHEMA), text.replace(line, ""));
	};

	test("with a flow: the eleven tables read from the schema, each kind read (facts by the entity, instances, open_requests, person_streams, person_marks, model_costs, better-auth's four and Auth's apiKey stateful), their relations the schema's; seq, the unique or the index dropped is one table-shape-missing; the reading's JSON holds no schema", async () => {
		const dir = generated();
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addFlow(dir, {
			module: "Order",
			name: "ship",
			flow: "link:/f",
			runtime: "link:/r",
		});
		const clean = await runPipeline(dir);
		expect(clean.output.report.deviations).toEqual([]);
		expect(
			clean.manifest.stores.flatMap((s) =>
				s.tables.map((t) => [s.name, t.name, t.derived, t.stateful === true]),
			),
		).toEqual([
			["db", "facts", false, false],
			["db", "instances", false, true],
			["db", "open_requests", false, true],
			["db", "person_streams", false, true],
			["db", "person_marks", false, true],
			["db", "model_costs", false, true],
			["db", "user", false, true],
			["db", "session", false, true],
			["db", "account", false, true],
			["db", "verification", false, true],
			["db", "apiKey", false, true],
		]);
		expect(clean.manifest.stores[0]?.tables.map((t) => t.relations)).toEqual([
			[],
			[],
			[],
			[],
			[],
			[],
			[
				{ to: "session", cardinality: "1-n" },
				{ to: "account", cardinality: "1-n" },
			],
			[],
			[],
			[],
			[],
		]);
		const order = clean.manifest.modules.find((m) => m.name === "Order");
		expect(order?.entities[0]?.tables).toEqual(["facts"]);
		expect(clean.manifest.modules.map((m) => [m.name, m.tables])).toEqual([
			["Router", []],
			["Auth", ["user", "session", "account", "verification", "apiKey"]],
			[
				"Journal",
				[
					"facts",
					"instances",
					"open_requests",
					"person_streams",
					"person_marks",
					"model_costs",
				],
			],
			["Order", []],
			["Csp", []],
			["Database", []],
			["Env", []],
			["Offers", []],
			["Pages", []],
			["Procedures", []],
			["Server", []],
			["Trpc", []],
			["Worker", []],
		]);
		expect(clean.output.reading?.tables.map((t) => t.name)).toEqual([
			"facts",
			"instances",
			"open_requests",
			"person_streams",
			"person_marks",
			"model_costs",
			"user",
			"session",
			"account",
			"verification",
			"apiKey",
		]);
		expect(clean.output.reading).not.toBeNull();
		expect(Object.keys(clean.output.reading ?? {})).not.toContain("schema");
		expect(JSON.stringify(clean.output)).not.toContain('"models"');
		const whole = readFileSync(join(dir, SCHEMA), "utf8");
		for (const [line, piece] of [
			[/^ {2}seq +Int\n/m, { column: "seq", expected: "integer" }],
			[
				/^ {2}@@unique\(\[entityId, seq\].*\n/m,
				{
					unique: "facts_entity_id_seq_key",
					expected: "(entity_id, seq) unique",
				},
			],
			[
				/^ {2}@@index\(\[kind, entityId\].*\n/m,
				{ index: "facts_kind_entity", expected: "(kind, entity_id)" },
			],
		] as const) {
			writeFileSync(join(dir, SCHEMA), whole);
			drop(dir, line);
			expect((await runPipeline(dir)).output.report.deviations).toEqual([
				{ kind: "table-shape-missing", table: "facts", ...piece, file: SCHEMA },
			]);
		}
	});

	test("with a read model of each stored kind and one on-read: each stored table's model compared, seq dropped from one is one table-shape-missing at the schema file, a model removed also table-not-found where the module and the read model name it and each of its writes the table form's line; the on-read one compared not at all", async () => {
		const dir = generated();
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addFlow(dir, {
			module: "Order",
			name: "ship",
			flow: "link:/f",
			runtime: "link:/r",
		});
		for (const [name, kept] of [
			["totals", "inline"],
			["feed", "after"],
			["snap", "snapshot"],
			["live", "on-read"],
		] as const) {
			addReadModel(dir, { module: "Order", name, from: "Order", kept: [kept] });
		}
		expect((await runPipeline(dir)).output.report.deviations).toEqual([]);
		const whole = readFileSync(join(dir, SCHEMA), "utf8");
		drop(dir, /(?<=^model Feed \{\n.*\n) {2}seq +Int\n/m);
		expect((await runPipeline(dir)).output.report.deviations).toEqual([
			{
				kind: "table-shape-missing",
				table: "feed",
				column: "seq",
				expected: "integer",
				file: SCHEMA,
			},
		]);
		const snap = /^model Snap \{[^}]*\}\n\n/m;
		expect(whole).toMatch(snap);
		writeFileSync(join(dir, SCHEMA), whole.replace(snap, ""));
		expect((await runPipeline(dir)).output.report.deviations).toEqual([
			{
				kind: "table-shape-missing",
				table: "snap",
				expected: "the table",
				file: SCHEMA,
			},
			{
				kind: "table-not-found",
				name: "snap",
				file: "backend/src/modules/Order/module.ts",
			},
			{
				kind: "table-not-found",
				name: "snap",
				file: "backend/src/modules/Order/readModels.ts",
			},
			{
				kind: "outside-the-form",
				file: "backend/src/modules/Order/readModels/snap.ts",
				form: "table",
				text: expect.stringMatching(
					/^sql`INSERT INTO "snap" .* ON CONFLICT \(id\) DO UPDATE SET /,
				),
			},
			{
				kind: "outside-the-form",
				file: "backend/src/modules/Order/registration.ts",
				form: "table",
				text: expect.stringMatching(/^sql`DELETE FROM "snap" WHERE /),
			},
		]);
	});

	test("with a read model whose child table the engineer added (fixtures/child-table/): the root compared, the child not; its writes read inline, its relation read from the schema; the first of its tables compared whatever relates to it; its relation removed, the child is compared as a root", async () => {
		const dir = generated();
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addFlow(dir, {
			module: "Order",
			name: "fulfil",
			flow: "link:/f",
			runtime: "link:/r",
		});
		addReadModel(dir, {
			module: "Order",
			name: "orderView",
			from: "Order",
			kept: ["inline"],
			now: new Date("2026-11-04T12:00:00Z"),
		});
		cpSync(
			join(import.meta.dirname, "../../generator/fixtures/child-table"),
			dir,
			{ recursive: true },
		);
		const clean = await runPipeline(dir);
		expect(clean.output.report.deviations).toEqual([]);
		expect(clean.output.report.unwritten).toEqual([]);
		const projector = "backend/src/modules/Order/readModels/orderView.ts";
		expect(
			clean.output.reading?.writes.filter((w) => w.table === "order_view_line"),
		).toEqual([
			{ table: "order_view_line", op: "cascade", file: SCHEMA },
			{ table: "order_view_line", op: "create", file: projector, inline: true },
			{ table: "order_view_line", op: "delete", file: projector, inline: true },
		]);
		expect(
			clean.output.reading?.tables.find((t) => t.name === "order_view")
				?.relations,
		).toEqual([{ to: "order_view_line", cardinality: "1-n" }]);
		expect(
			clean.manifest.modules
				.find((m) => m.name === "Order")
				?.readModels?.find((r) => r.name === "orderView")?.tables,
		).toEqual(["order_view", "order_view_line"]);
		const child = [
			{
				kind: "table-shape-missing",
				table: "order_view_line",
				primaryKey: true,
				expected: "(id)",
				found: "(order_id, line)",
				file: SCHEMA,
			},
			{
				kind: "table-shape-missing",
				table: "order_view_line",
				column: "id",
				expected: "text",
				file: SCHEMA,
			},
			{
				kind: "table-shape-missing",
				table: "order_view_line",
				column: "seq",
				expected: "integer",
				file: SCHEMA,
			},
		];
		const declarations = join(dir, "backend/src/modules/Order/readModels.ts");
		const declared = readFileSync(declarations, "utf8");
		writeFileSync(
			declarations,
			declared.replace(
				'tables: ["order_view", "order_view_line"]',
				'tables: ["order_view_line", "order_view"]',
			),
		);
		expect((await runPipeline(dir)).output.report.deviations).toEqual(child);
		writeFileSync(declarations, declared);
		drop(dir, /^ {2}order +OrderView @relation.*\n/m);
		drop(dir, /^ {2}lines +OrderViewLine\[\]\n/m);
		expect((await runPipeline(dir)).output.report.deviations).toEqual(child);
		const unkeyed = readFileSync(join(dir, SCHEMA), "utf8");
		expect(unkeyed.match(/^ {2}order_id String\n/gm)).toHaveLength(1);
		writeFileSync(
			join(dir, SCHEMA),
			unkeyed.replace(
				/^ {2}order_id String\n/m,
				"  /// relation: OrderView\n  order_id String\n",
			),
		);
		const noted = await runPipeline(dir);
		expect(
			noted.output.reading?.tables.find((t) => t.name === "order_view")
				?.relations,
		).toEqual([{ to: "order_view_line", cardinality: "1-n", held: "column" }]);
		expect(noted.output.reading?.unresolved).toEqual([]);
		expect(noted.output.report.deviations).toEqual(child);
	});

	test("from new, the engine a dependency of the server, the facts table is compared before any flow, and with the schema file gone is missing whole; with the reader none, nothing is compared", async () => {
		const dir = generated();
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		drop(dir, /^ {2}seq +Int\n/m);
		expect(
			(await runPipeline(dir, { reader: "none" })).output.report.deviations,
		).toEqual([]);
		expect(
			(await runPipeline(dir)).output.report.deviations.map((d) => d.kind),
		).toEqual(["table-shape-missing"]);
		rmSync(join(dir, SCHEMA));
		expect((await runPipeline(dir)).output.report.deviations).toContainEqual({
			kind: "table-shape-missing",
			table: "facts",
			expected: "the table",
			file: SCHEMA,
		});
	});

	test("a planted UPDATE of facts is facts-mutated, named by the table; a create is not; each in Order's file is a write on the table Journal owns", async () => {
		const dir = generated();
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addFlow(dir, {
			module: "Order",
			name: "ship",
			flow: "link:/f",
			runtime: "link:/r",
		});
		const file = "backend/src/modules/Order/mutate.ts";
		const plant = (statement: string) =>
			writeFileSync(
				join(dir, file),
				[
					'import type { PostgresStore } from "@psytogen/flow";',
					"",
					'export const rewrite = (sql: PostgresStore["sql"]) =>',
					`\tsql\`${statement}\`;`,
					"",
				].join("\n"),
			);
		const outside = (op: "update" | "create") => ({
			kind: "write-outside-owner",
			table: "facts",
			op,
			module: "Order",
			owner: "Journal",
			file,
		});
		plant("UPDATE facts SET kind = 'Other' WHERE seq = 1");
		expect((await runPipeline(dir)).output.report.deviations).toEqual([
			{ kind: "facts-mutated", table: "facts", op: "update", file },
			outside("update"),
		]);
		plant(
			"INSERT INTO facts (entity_id, seq, kind, payload) VALUES ('x', 1, 'Other', '{}')",
		);
		expect((await runPipeline(dir)).output.report.deviations).toEqual([
			outside("create"),
		]);
	});
});

describe("a loop between modules a project adds (module-cycle)", () => {
	const plant = (
		dir: string,
		module: string,
		name: string,
		next?: { module: string; name: string },
	) =>
		writeFileSync(
			join(dir, "backend", "src", "modules", module, "link.ts"),
			[
				...(next === undefined
					? []
					: [
							`import { ${next.name} } from "../${next.module}/value.ts";`,
							"",
							`export const ${name}Link = ${next.name};`,
						]),
				"",
			].join("\n"),
		);
	const value = (dir: string, module: string, name: string) =>
		writeFileSync(
			join(dir, "backend", "src", "modules", module, "value.ts"),
			`export const ${name} = "${module}";\n`,
		);

	for (const names of [
		["Billing", "Order"],
		["Billing", "Order", "Stock"],
	] as const) {
		test(`${names.length} modules each importing the next and the last the first: one module-cycle naming ${names.join(", ")}, at Billing's link.ts`, async () => {
			const dir = generated(false);
			for (const name of names) {
				addModule(dir, { name });
				addEntity(dir, { name });
				value(dir, name, name.toLowerCase());
			}
			names.forEach((name, i) => {
				const next = names[(i + 1) % names.length] ?? name;
				plant(dir, name, name.toLowerCase(), {
					module: next,
					name: next.toLowerCase(),
				});
			});
			const { manifest, output } = await runPipeline(dir);
			const link = (m: string) => `backend/src/modules/${m}/link.ts`;
			expect(output.report.deviations).toEqual([
				{
					kind: "module-cycle",
					modules: [...names],
					imports: names.map((name, i) => ({
						from: name,
						to: names[(i + 1) % names.length],
						files: [link(name)],
					})),
					file: link("Billing"),
				},
			]);
			names.forEach((name, i) => {
				expect(
					manifest.modules.find((m) => m.name === name)?.imports,
					name,
				).toContain(names[(i + 1) % names.length]);
			});
		});
	}

	test("a chain of the same modules, the last importing none: no deviation", async () => {
		const dir = generated(false);
		for (const name of ["Billing", "Order", "Stock"]) {
			addModule(dir, { name });
			addEntity(dir, { name });
			value(dir, name, name.toLowerCase());
		}
		plant(dir, "Billing", "billing", { module: "Order", name: "order" });
		plant(dir, "Order", "order", { module: "Stock", name: "stock" });
		expect((await runPipeline(dir)).output.report.deviations).toEqual([]);
	});
});

describe("a write a GET reaches", () => {
	const ORDER = "backend/src/modules/Order";
	const edit = (dir: string, path: string, from: string, to: string) => {
		const text = readFileSync(join(dir, path), "utf8");
		expect(text, path).toContain(from);
		writeFileSync(join(dir, path), text.replace(from, to));
	};

	test("the flow's start offered by a query and by a GET route, by commands: write-by-get at the router and at the routes; as a mutation and a POST route, none", async () => {
		const dir = generated(true);
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addFlow(dir, {
			module: "Order",
			name: "ship",
			flow: "link:/f",
			runtime: "link:/r",
		});
		addSurface(dir, {
			module: "Order",
			name: "make",
			binding: "trpc",
			offers: "shipStart",
			kind: "query",
		});
		addSurface(dir, {
			module: "Order",
			name: "makeByLink",
			binding: "http",
			method: "get",
			path: "/order/make",
			offers: "shipStart",
		});
		const deviations = async () =>
			(await runPipeline(dir)).output.report.deviations;
		expect(await deviations()).toEqual([
			{
				kind: "write-by-get",
				name: "order.make",
				binding: "trpc",
				form: "query",
				service: "shipStart",
				file: `${ORDER}/router.ts`,
			},
			{
				kind: "write-by-get",
				name: "GET /order/make",
				binding: "http",
				form: "GET",
				service: "shipStart",
				file: `${ORDER}/routes.ts`,
			},
		]);
		edit(
			dir,
			`${ORDER}/router.ts`,
			".query(serve(orderShipStart))",
			".mutation(serve(orderShipStart))",
		);
		edit(dir, `${ORDER}/routes.ts`, 'method: "GET"', 'method: "POST"');
		edit(dir, `${ORDER}/surfaces.ts`, "GET /order/make", "POST /order/make");
		expect(await deviations()).toEqual([]);
	});
});

describe("what a project with add gdpr holds of a person", () => {
	const HOLDINGS = "backend/src/modules/Erasure/holdings.ts";
	const SCHEMA = "backend/prisma/schema.prisma";
	const GDPR = { flow: "link:/f", runtime: "link:/r" };
	const AGAIN = "run psytogen add gdpr again, which writes its entry, or ";
	const unheld = (table: string, fields = "by names", again = AGAIN) =>
		`table-unheld ${HOLDINGS}: no entry erases the rows of ${table}, whose ${fields} a person, so no export shows them and an erasure leaves them, unless a cascade takes them; ${again}add <name>: { erase: <erase>, read: <read> } to holdings there, <name> one no entry has, <erase> and <read> two repository functions of the table's module`;

	function project(gdpr: boolean) {
		const dir = generated();
		addModule(dir, { name: "Order" });
		addTable(dir, { module: "Order", name: "note" });
		if (gdpr) addGdpr(dir, GDPR);
		const read = (path: string) => readFileSync(join(dir, path), "utf8");
		const edit = (path: string, change: (text: string) => string) => {
			const text = read(path);
			expect(change(text), path).not.toBe(text);
			writeFileSync(join(dir, path), change(text));
		};
		return {
			dir,
			edit,
			byHand() {
				const visit = (text: string) =>
					text.replaceAll("note", "visit").replaceAll("Note", "Visit");
				const tables = "backend/src/modules/Order/tables";
				writeFileSync(
					join(dir, tables, "visit.ts"),
					visit(read(`${tables}/note.ts`)),
				);
				edit(
					SCHEMA,
					(text) =>
						`${text}\n${visit(/^model Note \{[^}]*\}/m.exec(text)?.[0] ?? "")}\n`,
				);
				edit("backend/src/modules/Order/module.ts", (text) =>
					text.replace('"note",', '"note",\n\t\t"visit",'),
				);
			},
			async check() {
				const { manifest, output } = await runPipeline(dir);
				return {
					lines: output.report.deviations
						.filter((d) => d.kind !== "service-unoffered")
						.map(describeDeviation),
					heldBy: (table: string) =>
						manifest.stores[0]?.tables.find((t) => t.name === table)?.heldBy,
				};
			},
		};
	}

	test("a table of add table, before add gdpr or after it, one named as an entry of the list too, is held, and so is the request to be erased: no line; an entry deleted is one line, one of its name standing or not", async () => {
		const { dir, edit, check } = project(true);
		addTable(dir, { module: "Order", name: "memo" });
		addTable(dir, { module: "Order", name: "request" });
		const whole = await check();
		expect(whole.lines).toEqual([]);
		expect(
			["note", "memo", "request", "erasure_request"].map(whole.heldBy),
		).toEqual(["note", "memo", "request_rows", "request"]);
		edit(HOLDINGS, (text) =>
			text.replace(/^\t(note|request_rows): .*\n/gm, ""),
		);
		const { lines, heldBy } = await check();
		expect(lines).toEqual([unheld("note"), unheld("request")]);
		expect(["note", "memo", "request"].map(heldBy)).toEqual([
			undefined,
			"memo",
			undefined,
		]);
	});

	test("a table written by hand is one line, each of its fields naming a person in it, none once its mark is off or add gdpr is run again; the list built another way is one line of its own, and no table is then told of", async () => {
		const { dir, edit, byHand, check } = project(true);
		byHand();
		expect((await check()).lines).toEqual([unheld("visit")]);
		const table = "backend/src/modules/Order/tables/visit.ts";
		const held = readFileSync(join(dir, table), "utf8");
		edit(table, (text) =>
			text.replace(
				"\ttext: Schema.String,",
				"\ttext: Schema.Struct({ to: person(Schema.String) }),",
			),
		);
		expect((await check()).lines).toEqual([
			unheld("visit", "text.to and by name", ""),
		]);
		writeFileSync(
			join(dir, table),
			held.replace("person(Schema.String)", "Schema.String"),
		);
		expect((await check()).lines).toEqual([]);
		writeFileSync(join(dir, table), held);
		addGdpr(dir, GDPR);
		const listed = await check();
		expect(listed.lines).toEqual([]);
		expect(listed.heldBy("visit")).toBe("visit");
		edit(HOLDINGS, (text) =>
			text.replace("\trequest: {", "\t...{},\n\trequest: {"),
		);
		const { lines } = await check();
		expect(lines.filter((line) => line.includes("holdings: "))).toHaveLength(1);
		expect(lines.join("\n")).toContain(
			`outside-the-form ${HOLDINGS}: holdings: {; write <name>: { erase: <erase>, read: <read> } as an entry of`,
		);
		expect(lines.join("\n")).not.toContain("table-unheld");
	});

	test("an eraser the reader stops in is a line of the list no opt-out silences, and no table is told of on a guess", async () => {
		const { edit, byHand, check } = project(true);
		byHand();
		const eraser = "backend/src/modules/Order/noteErasure.ts";
		edit(eraser, (text) =>
			text.replace(
				/\(sql\) => sql`\s+DELETE FROM "note"[^`]*`/,
				'(sql) => sql.unsafe("DELETE FROM note")',
			),
		);
		edit("backend/psytogen.ts", (text) =>
			text.replace(
				"\t// psytogen:settings",
				`\toptOuts: [\n\t\t{ file: "${eraser}", why: "w" },\n\t\t{ file: "${HOLDINGS}", why: "w" },\n\t],\n\t// psytogen:settings`,
			),
		);
		const { lines } = await check();
		expect(lines.join("\n")).not.toContain("table-unheld");
		expect(lines.filter((line) => line.includes("outside-the-form"))).toEqual([
			expect.stringMatching(
				/^outside-the-form \S+holdings\.ts: holdings: the erase of note, eraseNote, is not read whole, so no table is checked; write (?!.*settings\.optOuts)/,
			),
		]);
	});

	test("without add gdpr a table naming a person has no line and is held by nothing", async () => {
		const { byHand, check } = project(false);
		byHand();
		const { lines, heldBy } = await check();
		expect(lines).toEqual([]);
		expect(heldBy("visit")).toBeUndefined();
	});

	const RETENTIONS = "backend/src/modules/Erasure/retentions.ts";
	const period = (name: string, kind: string, after = "30 days") =>
		`export const ${name} = retention({ kind: "${kind}", after: "${after}" });\n`;

	function keeping() {
		const { dir, edit } = project(true);
		addEntity(dir, { name: "Order" });
		addFlow(dir, { module: "Order", name: "ship", ...GDPR });
		addFiles(dir);
		addAgent(dir);
		addAgentType(dir, {
			module: "Order",
			name: "triage",
			...GDPR,
			model: "link:/model",
		});
		return {
			edit,
			state: (...periods: string[]) =>
				writeFileSync(
					join(dir, RETENTIONS),
					`import { retention } from "@psytogen/runtime";\n\n${periods.join("")}`,
				),
			async check() {
				const { manifest, output } = await runPipeline(dir);
				return {
					manifest,
					lines: output.report.deviations
						.filter((d) => d.kind !== "service-unoffered")
						.map(describeDeviation),
				};
			},
		};
	}

	test("each kind a period reaches says it on the map and any other that it is kept until its person is erased, or why it stays; no line where every period names what one may", async () => {
		const { state, check } = keeping();
		const kept = async () => {
			const { manifest, lines } = await check();
			expect(lines).toEqual([]);
			return Object.fromEntries(
				(manifest.retentions ?? []).map((r) => [r.name, r.kept]),
			);
		};
		const until = "until its person is erased";
		const written = {
			acceptances: "it is kept as proof",
			remainder: "it says what an erasure left in a flow until it is over",
			files: until,
			note: until,
			request: "it has its own period, waiting in deps.ts",
			accounts: "the account stays until its person is erased",
			Memory: until,
			"Order.triage": until,
		};
		expect(await kept()).toEqual(written);
		state(
			period("notes", "note", "365 days"),
			period("files", "files"),
			period("ships", "Order.ship", "1 days"),
			period("orders", "Order"),
			period("chats", "Order.triage", "90 days"),
			period("remembered", "Memory", "45 days"),
		);
		expect(await kept()).toEqual({
			...written,
			note: "365 days after their last active day",
			files: "30 days after their last active day",
			"Order.ship": "1 days after their last active day",
			Order: "30 days after their last active day",
			"Order.triage": "90 days after their last active day",
			Memory: "45 days after their last active day, never an always-on agent's",
		});
	});

	test("a period outside its form is a line no opt-out silences, and nothing is then said to be kept until its person is erased", async () => {
		const { edit, state, check } = keeping();
		state(
			period("files", "files"),
			'export const notes = retention({ kind: "note", after: months(1) });\n',
		);
		edit("backend/psytogen.ts", (text) =>
			text.replace(
				"\t// psytogen:settings",
				`\toptOuts: [{ file: "${RETENTIONS}", why: "w" }],\n\t// psytogen:settings`,
			),
		);
		const { manifest, lines } = await check();
		expect(lines.filter((line) => line.includes("outside-the-form"))).toEqual([
			expect.stringMatching(
				/^outside-the-form \S+retentions\.ts: retention: export const notes = .*; write export const <name> = retention\((?!.*settings\.optOuts)/,
			),
		]);
		const kept = (manifest.retentions ?? []).map((r) => r.kept);
		expect(kept).toContain("30 days after their last active day");
		expect(kept).not.toContain("until its person is erased");
	});

	test("a period no walk may keep is a line: on an entry that stays, nothing held, and a kind stated twice", async () => {
		const { state, check } = keeping();
		const NAMES =
			"name an entry of holdings.ts, a flow or an agent type, as Order.fulfil, or an entity, as Order";
		const refused: Record<string, string> = {
			accounts: "the account stays until its person is erased",
			streams: "it holds every flow and entity: name one of its kinds",
			"agent:support": `it names nothing this project holds: ${NAMES}`,
			"Order.shipp": `it names nothing this project holds: ${NAMES}`,
			Order: "it is stated twice: state one period a kind",
		};
		state(
			...Object.keys(refused).map((kind, i) => period(`of${i}`, kind)),
			period("again", "Order"),
		);
		expect((await check()).lines.sort()).toEqual(
			Object.entries(refused)
				.map(
					([kind, why]) =>
						`retention-refused ${RETENTIONS}: the retention of ${kind}: ${why}`,
				)
				.sort(),
		);
	});

	test("what a period may name is one rule: check refuses each kind a project's server refuses as it starts, in the same words, and each number of days", async () => {
		const { kindProblem, retention } = await vi.importActual<{
			kindProblem: (
				kind: string,
				entries: object,
				streams: object,
			) => string | undefined;
			retention: (stated: { kind: string; after: string }) => object;
		}>("../../runtime/src/retention.ts");
		const { state, check } = keeping();
		const entries: Record<string, { stays?: string }> = {
			streams: {
				stays: "it holds every flow and entity: name one of its kinds",
			},
			accounts: { stays: "the account stays until its person is erased" },
			files: {},
			note: {},
		};
		const streams = {
			flows: ["Order.ship", "Order.triage"],
			entities: ["Order", "Memory"],
		};
		const kinds = [
			...Object.keys(entries),
			"Order",
			"Order.ship",
			"Order.shipp",
			"Order.triage",
			"Memory",
			"agent:support",
		];
		state(...kinds.map((kind, at) => period(`of${at}`, kind)));
		const refused = kinds.flatMap((kind) => {
			const why = kindProblem(kind, entries, streams);
			return why === undefined
				? []
				: [`retention-refused ${RETENTIONS}: the retention of ${kind}: ${why}`];
		});
		expect(refused).toHaveLength(4);
		expect((await check()).lines.sort()).toEqual(refused.sort());
		for (const after of ["1 days", "99999 days"]) {
			state(period("it", "files", after));
			expect((await check()).lines, after).toEqual([]);
			expect(() => retention({ kind: "files", after }), after).not.toThrow();
		}
		for (const after of ["0 days", "100000 days", "1.5 days"]) {
			state(period("it", "files", after));
			expect((await check()).lines, after).toHaveLength(1);
			expect(() => retention({ kind: "files", after }), after).toThrow();
		}
	});
});
