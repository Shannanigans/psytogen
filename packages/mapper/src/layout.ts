export const PLACES = {
	root: { path: "", holds: "workspace, CLAUDE.md, compose", open: true },
	vendor: {
		in: "root",
		path: "vendor/psytogen/",
		holds: "Psytogen's packages, as tarballs",
		open: true,
	},
	docs: { in: "root", path: "docs/", holds: "the way of working", open: true },
	docsPart: {
		in: "docs",
		path: "<part>/",
		holds: "its briefs, arcs, specs, guides",
		open: true,
	},
	service: {
		in: "root",
		path: "backend/",
		holds: "the back end: package, config",
		open: true,
	},
	declaration: {
		in: "service",
		path: "psytogen.ts",
		holds: "the project's declaration",
	},
	schema: {
		in: "service",
		path: "prisma/schema.prisma",
		holds: "the database's schema",
	},
	migrations: {
		in: "service",
		path: "prisma/migrations/",
		holds: "the migrations and their lock",
		open: true,
	},
	migration: {
		in: "migrations",
		path: "<migration>/migration.sql",
		holds: "a migration, by stamp and name",
	},
	tests: {
		in: "service",
		path: "test/",
		holds: "the integrated tests' support",
		open: true,
	},
	integrated: {
		in: "tests",
		path: "integrated/",
		holds: "the integrated tests",
		open: true,
	},
	live: {
		in: "tests",
		path: "live/",
		holds: "the live contract tests",
		open: true,
	},
	source: { in: "service", path: "src/", holds: "the source root" },
	modules: { in: "source", path: "modules/", holds: "the modules layer" },
	module: {
		in: "modules",
		path: "<Module>/",
		holds: "a module (add module)",
		open: true,
	},
	moduleDeclaration: {
		in: "module",
		path: "module.ts",
		holds: "its declaration",
	},
	entities: { in: "module", path: "entities.ts", holds: "its entities" },
	surfaces: { in: "module", path: "surfaces.ts", holds: "its surfaces" },
	flowDeclarations: {
		in: "module",
		path: "flows.ts",
		holds: "its flows' declarations",
	},
	readModelDeclarations: {
		in: "module",
		path: "readModels.ts",
		holds: "its read models' declarations",
	},
	evalDeclarations: {
		in: "module",
		path: "evals.ts",
		holds: "its evals' declarations",
	},
	facts: { in: "module", path: "facts.ts", holds: "its facts" },
	state: { in: "module", path: "state.ts", holds: "its state, from its facts" },
	decide: { in: "module", path: "decide.ts", holds: "its decisions" },
	rule: { in: "module", path: "rule.ts", holds: "its rules: who may" },
	router: { in: "module", path: "router.ts", holds: "its tRPC router" },
	routes: { in: "module", path: "routes.ts", holds: "its HTTP routes" },
	repository: {
		in: "module",
		path: "repository.ts",
		holds: "its reads and writes",
	},
	moduleService: {
		in: "module",
		path: "services/<name>.ts",
		holds: "a service",
	},
	gateway: {
		in: "module",
		path: "gateways/<name>.ts",
		holds: "a gateway, reaching outside",
	},
	port: { in: "module", path: "ports/<name>.ts", holds: "a port" },
	adapterDirectory: {
		in: "module",
		path: "adapters/<port>/<name>/",
		holds: "an adapter of a port",
		open: true,
	},
	adapter: { in: "adapterDirectory", path: "index.ts", holds: "the adapter" },
	template: {
		in: "module",
		path: "templates/<name>/<name>.ts",
		holds: "a template and its slots",
	},
	policyText: {
		in: "module",
		path: "policies/<name>/<n>.md",
		holds: "a policy's text at a version",
	},
	registration: {
		in: "module",
		path: "registration.ts",
		holds: "its flows, read models and facts",
	},
	flow: { in: "module", path: "flows/<name>.ts", holds: "a flow" },
	flowTools: {
		in: "module",
		path: "flows/<name>.tools.ts",
		holds: "an agent's tools",
	},
	flowMigration: {
		in: "module",
		path: "flows/<name>.from-<v>.ts",
		holds: "a flow's migration",
	},
	flowLint: {
		in: "module",
		path: "flows/biome.json",
		holds: "the lint rules flow code keeps",
	},
	evalDirectory: {
		in: "module",
		path: "evals/<flow>/",
		holds: "an eval's cases and result",
		open: true,
	},
	eval: { in: "evalDirectory", path: "<flow>.eval.ts", holds: "the eval" },
	readModel: {
		in: "module",
		path: "readModels/<name>.ts",
		holds: "a read model's projection",
	},
	table: {
		in: "module",
		path: "tables/<name>.ts",
		holds: "a table of rows, no history",
	},
	commandRegistry: {
		in: "module",
		path: "commands/index.ts",
		holds: "its commands' registry",
	},
	command: {
		in: "module",
		path: "commands/<name>.ts",
		holds: "a command (add surface)",
	},
	signIn: {
		in: "modules",
		path: "Auth/handler.ts",
		holds: "the sign-in library's mount",
	},
	hooks: {
		in: "modules",
		path: "Auth/hooks.ts",
		holds: "requireSession, a route's hook",
	},
	holdings: {
		in: "modules",
		path: "Erasure/holdings.ts",
		holds: "what is held of a person",
	},
	retentions: {
		in: "modules",
		path: "Erasure/retentions.ts",
		holds: "how long each kind is kept",
	},
	limits: {
		in: "modules",
		path: "Journal/limits.ts",
		holds: "the project's and flows' caps",
	},
	providers: { in: "source", path: "providers/", holds: "the providers layer" },
	provider: {
		in: "providers",
		path: "<provider>/",
		holds: "a provider modules build on",
		open: true,
	},
	procedures: {
		in: "providers",
		path: "procedures/trpc.ts",
		holds: "tRPC and its procedures",
	},
	roles: {
		in: "providers",
		path: "procedures/roles.ts",
		holds: "the roles",
	},
	pageDeclarations: {
		in: "providers",
		path: "pages/pages.ts",
		holds: "every client's pages, declared",
	},
	env: { in: "providers", path: "env/env.ts", holds: "the environment" },
	offers: {
		in: "providers",
		path: "offers/offers.ts",
		holds: "how a surface runs its service",
	},
	modelNames: {
		in: "providers",
		path: "models/names.ts",
		holds: "the models' names",
	},
	models: {
		in: "providers",
		path: "models/models.ts",
		holds: "the models",
	},
	modelKeys: {
		in: "providers",
		path: "models/keys.ts",
		holds: "the models' keys",
	},
	modelRates: {
		in: "providers",
		path: "models/rates.ts",
		holds: "a bound model's rate",
	},
	modelPort: {
		in: "providers",
		path: "models/ports/<port>.ts",
		holds: "a port of the models",
	},
	modelAdapterDirectory: {
		in: "providers",
		path: "models/adapters/<port>/",
		holds: "its providers' adapters",
		open: true,
	},
	modelAdapter: {
		in: "modelAdapterDirectory",
		path: "<name>/index.ts",
		holds: "an adapter of the port",
	},
	embedder: {
		in: "providers",
		path: "models/gateways/embed.ts",
		holds: "the project's one embedder",
	},
	paths: { in: "source", path: "paths/", holds: "the paths layer" },
	pathsDeclaration: {
		in: "paths",
		path: "module.ts",
		holds: "its declaration",
	},
	clientPaths: {
		in: "paths",
		path: "<client>.ts",
		holds: "a client's page paths",
	},
	wiring: { in: "source", path: "wiring/", holds: "the wiring layer" },
	host: {
		in: "wiring",
		path: "<host>/",
		holds: "a host: server, worker, …",
		open: true,
	},
	registrations: {
		in: "wiring",
		path: "worker/registrations.ts",
		holds: "the modules' registrations",
	},
	composer: {
		in: "wiring",
		path: "trpc/appRouter.ts",
		holds: "the composed tRPC router",
	},
	server: {
		in: "wiring",
		path: "server/app.ts",
		holds: "the server, buildApp",
	},
	serverHooks: {
		in: "wiring",
		path: "server/hooks.ts",
		holds: "the project's hooks, mountHooks",
	},
	serverStart: {
		in: "wiring",
		path: "server/index.ts",
		holds: "the server's start",
	},
	serverTelemetry: {
		in: "wiring",
		path: "server/telemetry.ts",
		holds: "what is measured, mountTelemetry",
	},
	mcp: { in: "wiring", path: "mcp/mcp.ts", holds: "the MCP endpoint" },
	tools: { in: "wiring", path: "mcp/tools.ts", holds: "the MCP tools" },
	webProviders: {
		in: "wiring",
		path: "clients/",
		holds: "the clients' web providers",
	},
	webProvider: {
		in: "webProviders",
		path: "<client>/",
		holds: "a client's web provider",
		open: true,
	},
	web: { in: "webProvider", path: "web.ts", holds: "its base, served" },
	api: {
		in: "source",
		path: "api/router/",
		holds: "the api layer: the router's type",
		open: true,
	},
	clients: { in: "root", path: "clients/", holds: "the clients" },
	client: {
		in: "clients",
		path: "<client>/",
		holds: "a client: its package, build",
		open: true,
	},
	prerender: {
		in: "client",
		path: "react-router.config.ts",
		holds: "an ssr client's prerender list",
	},
	clientPublic: {
		in: "client",
		path: "public/",
		holds: "its files served as they are",
		open: true,
	},
	clientSource: {
		in: "client",
		path: "src/",
		holds: "its source root",
		open: true,
	},
	clientTrpc: { in: "clientSource", path: "trpc.ts", holds: "the tRPC client" },
	clientCaller: {
		in: "clientSource",
		path: "context.ts",
		holds: "an ssr client's server caller",
	},
	clientSignIn: {
		in: "clientSource",
		path: "auth.ts",
		holds: "the sign-in library's client",
	},
	clientRoutes: {
		in: "clientSource",
		path: "routes.ts",
		holds: "an ssr client's routes",
	},
	page: {
		in: "clientSource",
		path: "pages/<Page>Page.tsx",
		holds: "a page",
	},
	pageLoader: {
		in: "clientSource",
		path: "pages/<Page>Page.server.ts",
		holds: "an ssr page's server loader",
	},
	components: {
		in: "clientSource",
		path: "components/",
		holds: "its components",
		open: true,
	},
	seo: {
		in: "clientSource",
		path: "seo/",
		holds: "its site map, robots and feed",
		open: true,
	},
} as const;

export type PlaceName = keyof typeof PLACES;

type Place = {
	readonly in?: PlaceName;
	readonly path: string;
	readonly holds: string;
	readonly open?: boolean;
};

const NAMES = Object.keys(PLACES) as PlaceName[];

const row = (name: PlaceName): Place => PLACES[name];

const isDirectory = (path: string) => path === "" || path.endsWith("/");

function pattern(
	name: PlaceName,
	from: PlaceName = "root",
): string | undefined {
	if (name === from) return "";
	const { in: parent, path } = row(name);
	if (parent === undefined) return undefined;
	const above = pattern(parent, from);
	return above === undefined ? undefined : above + path;
}

export function placeUnder(
	name: PlaceName,
	from: PlaceName,
	names: Readonly<Record<string, string>> = {},
): string {
	const path = pattern(name, from);
	if (path === undefined)
		throw new Error(`the place ${name} is not in ${from}`);
	return path
		.replace(/\/$/, "")
		.replace(/<([^>]+)>/g, (whole, key: string) => names[key] ?? whole);
}

export function place(
	name: PlaceName,
	names: Readonly<Record<string, string>> = {},
): string {
	return placeUnder(name, "root", names);
}

const matcher = (path: string): RegExp =>
	new RegExp(
		`^${path
			.split(/(<[^>]+>)/)
			.map((part) =>
				part.startsWith("<")
					? "[^/.]+"
					: part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
			)
			.join("")}$`,
	);

export function placeOf(file: string): PlaceName | undefined {
	return placeOfUnder(file, "root");
}

export function placeOfUnder(
	file: string,
	from: PlaceName,
): PlaceName | undefined {
	const tested = file
		.replace(/\.test(\.[^./]+)$/, "$1")
		.replace(/(\.from-[^./]+)\.history\.json$/, "$1.ts");
	const directory = tested.slice(0, tested.lastIndexOf("/") + 1);
	let found: PlaceName | undefined;
	let named = -1;
	for (const name of NAMES) {
		const path = pattern(name, from);
		if (path === undefined) continue;
		if (isDirectory(path) && row(name).open !== true) continue;
		if (!matcher(path).test(isDirectory(path) ? directory : tested)) continue;
		const outright = path.replace(/<[^>]+>/g, "").length;
		if (outright > named) {
			found = name;
			named = outright;
		}
	}
	return found;
}

export function placeInModules(
	file: string,
	source: string,
	modules?: readonly string[],
): PlaceName | undefined {
	const holds = (dir: string) => dir === "" || file.startsWith(`${dir}/`);
	const rest = (dir: string) =>
		dir === "" ? file : file.slice(dir.length + 1);
	if (modules === undefined)
		return holds(source) ? placeOfUnder(rest(source), "source") : undefined;
	const module = modules
		.filter(holds)
		.reduce<string | undefined>(
			(longest, dir) =>
				longest === undefined || dir.length > longest.length ? dir : longest,
			undefined,
		);
	return module === undefined
		? undefined
		: placeOfUnder(rest(module), "module");
}

export function placesTree(): string {
	const lines: (readonly [string, string])[] = [];
	const label = (name: PlaceName) => {
		const { path, open } = row(name);
		return `${path === "" ? "<project>/" : path}${open === true ? "*" : ""}`;
	};
	const under = (parent: PlaceName, indent: string) => {
		const children = NAMES.filter((name) => row(name).in === parent);
		children.forEach((name, index) => {
			const last = index === children.length - 1;
			lines.push([
				`${indent}${last ? "└── " : "├── "}${label(name)}`,
				row(name).holds,
			]);
			under(name, `${indent}${last ? "    " : "│   "}`);
		});
	};
	lines.push([label("root"), row("root").holds]);
	under("root", "");
	const column = Math.max(...lines.map(([left]) => left.length)) + 2;
	return lines.map(([left, holds]) => left.padEnd(column) + holds).join("\n");
}

export const SERVICE_DECLARATION = PLACES.declaration.path;

const opening = (name: PlaceName): string =>
	PLACES[name].path.slice(0, PLACES[name].path.indexOf("/"));

export const READ_MODEL_PROJECTIONS = opening("readModel");

export const EVALS_DIR = opening("evalDirectory");

export const TEMPLATES_DIR = opening("template");

export const DECLARATION_FILES: readonly string[] = (
	[
		"moduleDeclaration",
		"entities",
		"surfaces",
		"pageDeclarations",
		"flowDeclarations",
		"readModelDeclarations",
		"evalDeclarations",
	] as const
).map((name) => PLACES[name].path.replace(/^.*\//, ""));

const fromSource = (name: PlaceName): string => placeUnder(name, "source");

export const BACKEND_LAYOUT = {
	composer: fromSource("composer"),
	procedures: fromSource("procedures"),
	pages: fromSource("pageDeclarations"),
	clients: fromSource("webProviders"),
	paths: fromSource("paths"),
	env: fromSource("env"),
	offers: fromSource("offers"),
	server: fromSource("server"),
	serverStart: fromSource("serverStart"),
	serverHooks: fromSource("serverHooks"),
	signIn: fromSource("signIn"),
	hooks: fromSource("hooks"),
	mcp: fromSource("mcp"),
	tools: fromSource("tools"),
	holdings: fromSource("holdings"),
	retentions: fromSource("retentions"),
	limits: fromSource("limits"),
	registrations: fromSource("registrations"),
} as const;

export const SIGN_IN_MOUNT = {
	url: "/api/auth/*",
	methods: ["GET", "POST"],
} as const;

export const CLIENT_LAYOUT = {
	trpc: { file: PLACES.clientTrpc.path, name: "trpc" },
	caller: { file: PLACES.clientCaller.path, name: "callerContext" },
	signIn: { file: PLACES.clientSignIn.path, name: "authClient" },
} as const;

export const VENDOR = place("vendor");
