import { existsSync } from "node:fs";
import { join, posix } from "node:path";
import { BACKEND_LAYOUT, place, READ_FIELDS } from "@psytogen/mapper";
import { addCommand, commandNameProblem, commandPlan } from "./add-command.js";
import {
	DECLARATION,
	type Formatting,
	MODULES,
	moduleNameProblem,
	modulesOf,
	routerKey,
	UNFORMATTED,
} from "./add-module.js";
import {
	roleRuleOf,
	serviceAlias,
	serviceNameProblem,
	servicePath,
	serviceTestPath,
	serviceTestText,
	serviceText,
} from "./add-service.js";
import { addBackendPackage, backendPackageProblem } from "./backend-package.js";
import { BRIEFING_ANCHOR, briefingNamed, briefingPath } from "./new-project.js";
import { HOOKS, roleConstant, roleNameProblem, roleRule } from "./roles.js";
import {
	fit,
	importLines,
	LINE_WIDTH,
	readTemplates,
	substitute,
	TAB_WIDTH,
	templateDirectory,
} from "./templates.js";
import {
	by,
	checkAnchors,
	type Declaration,
	fieldsDiffer,
	type InsertOutcome,
	insertAtAnchor,
	joinedImport,
	joinedImports,
	type Key,
	type KeyReader,
	type PlannedInsertion,
	readerOf,
	type Served,
	shownOf,
	sortImports,
	type WriteResult,
	wantedOf,
	writeTree,
} from "./write.js";

export const SURFACE_BINDINGS = [
	"trpc",
	"http",
	"mcp",
	"agent",
	"command",
] as const;

export type SurfaceBinding = (typeof SURFACE_BINDINGS)[number];

export const PROCEDURE_KINDS = ["query", "mutation", "subscription"] as const;

export const HTTP_METHODS = ["get", "post", "put", "patch", "delete"] as const;

export const MCP_PACKAGE = "@modelcontextprotocol/server";
export const MCP_CLIENT_PACKAGE = "@modelcontextprotocol/client";
export const MCP_VERSION = "2.3.1";

export const MCP = place("host", { host: "mcp" });
export const MCP_TOOLS = place("tools");
export const MCP_SERVER = place("mcp");
export const MCP_MODULE = `${MCP}/module.ts`;
export const MCP_SURFACES = `${MCP}/surfaces.ts`;

export const MCP_MODULE_NAME = "Mcp";

export const MCP_TEST = `${MCP}/mcp.test.ts`;
export const MCP_INTEGRATED = "backend/test/integrated/mcp.test.ts";

export const KEY_SERVICES = ["issueKey", "listKeys", "revokeKey"] as const;

export const AUTH = "backend/src/modules/Auth/auth.ts";

export const SESSIONS = "backend/src/modules/Auth/sessions.ts";

const UNTRUSTED = "http://evil.example";

export function sessionsProblem(
	command: string,
	root: string,
): string | undefined {
	const at = (path: string) => join(root, ...path.split("/"));
	return existsSync(at(HOOKS)) && !existsSync(at(SESSIONS))
		? `${command} is refused, nothing written: ${SESSIONS} is absent, and what it writes reads it`
		: undefined;
}

export const APP = place("server");

export const SERVER_INDEX = "backend/src/wiring/server/index.ts";

export const ROUTER_TRPC = `../../${BACKEND_LAYOUT.procedures}`;

export const MODULE_ROUTER = "moduleRouter";

const NAME_MAX = 32;

const TRPC_RESERVED = ["then", "call", "apply"];

export type AddSurfaceOptions = Formatting & {
	module: string;
	name: string;
	binding: string;
	kind?: string;
	method?: string;
	path?: string;
	access?: string;
	offers?: string;
	flow?: string;
};

export type SurfaceInsertion = {
	file: string;
	anchor: string;
	lines: string[];
	outcome: InsertOutcome;
};

export type AddSurfaceResult = WriteResult & {
	insertions: SurfaceInsertion[];
	dependencies?: string[];
	byHand?: string[];
};

export function surfaceNameProblem(
	name: string,
	formatting: Formatting = {},
): string | undefined {
	if (!/^[a-z][A-Za-z0-9]*$/.test(name)) {
		return `the surface name "${name}" must start with a lower-case letter and hold only letters and digits`;
	}
	if (formatting.formatted !== true && name.length > NAME_MAX) {
		return `the surface name "${name}" is longer than ${NAME_MAX} characters${UNFORMATTED}`;
	}
	if (TRPC_RESERVED.includes(name)) {
		return `the surface name "${name}" is refused: it is a key tRPC's router() refuses (${TRPC_RESERVED.join(", ")})`;
	}
	return undefined;
}

function oneOf(
	option: string,
	value: string,
	allowed: readonly string[],
): string | undefined {
	return allowed.includes(value)
		? undefined
		: `--${option} must be one of ${allowed.join(", ")}, got "${value}"`;
}

const BINDING_OPTIONS: Record<
	"kind" | "method" | "path" | "flow",
	SurfaceBinding
> = { kind: "trpc", method: "http", path: "http", flow: "agent" };

export function surfaceOptionsProblem(
	options: AddSurfaceOptions,
): string | undefined {
	const { binding, access } = options;
	const problem =
		moduleNameProblem(options.module, options) ??
		surfaceNameProblem(options.name, options) ??
		oneOf("binding", binding, SURFACE_BINDINGS) ??
		(binding === "command" ? commandNameProblem(options.name) : undefined);
	if (problem !== undefined) return problem;
	for (const [option, owner] of Object.entries(BINDING_OPTIONS)) {
		const given = options[option as keyof typeof BINDING_OPTIONS];
		if (given !== undefined && owner !== binding) {
			return `--${option} applies to --binding ${owner} only`;
		}
	}
	if (options.kind !== undefined) {
		const bad = oneOf("kind", options.kind, PROCEDURE_KINDS);
		if (bad !== undefined) return bad;
	}
	if (binding === "http") {
		if (options.method === undefined) {
			return `--binding http needs --method: one of ${HTTP_METHODS.join(", ")}`;
		}
		if (
			!(HTTP_METHODS as readonly string[]).includes(
				options.method.toLowerCase(),
			)
		) {
			return `--method must be one of ${HTTP_METHODS.join(", ")}, got "${options.method}"`;
		}
		const { path } = options;
		if (path !== undefined && !/^\/(?!.*\$\{)[^"`\\\s]*$/.test(path)) {
			return `--path must start with "/" and hold no quote, backtick, backslash, whitespace or "\${", got "${path}"`;
		}
	}
	const offered = serviceNameProblem(options.offers ?? options.name, options);
	if (offered !== undefined) return offered;
	if (binding === "agent" && options.flow === undefined) {
		return "--binding agent needs --flow <Module>.<agent type>: the agent type, of any module, whose agents the service is offered to";
	}
	if (options.flow !== undefined) {
		const named = flowAgentType(options.flow);
		if (named === undefined) {
			return `--flow takes the agent type as <Module>.<agent type>, got "${options.flow}": the module add agent-type wrote it in, a dot, then its name`;
		}
		const bad =
			moduleNameProblem(named.module, options) ??
			surfaceNameProblem(named.agentType, options)?.replace(
				"surface name",
				"agent type name",
			);
		if (bad !== undefined) return bad;
	}
	if (binding === "agent" && access !== undefined) {
		return "--access does not apply to --binding agent: an agent's tool runs for the person who started the conversation; a role the service needs is the service's own (psytogen add service --access role:<name>)";
	}
	if (binding === "command" && access !== undefined) {
		return "--access does not apply to --binding command: a command runs as the user --as names; a role the service needs is the service's own (psytogen add service --access role:<name>)";
	}
	if (
		binding === "mcp" &&
		access !== undefined &&
		!access.startsWith("role:")
	) {
		return `--access on --binding mcp takes role:<name> alone, got "${access}": a tool with no role has its endpoint's access, a session with auth`;
	}
	if (
		binding === "agent" &&
		options.offers !== undefined &&
		options.offers !== options.name
	) {
		return `--binding agent offers the service by its own name: give the surface the service's name, ${options.module}.${options.offers}`;
	}
	if (access !== undefined && access !== "anyone" && access !== "signed-in") {
		if (!access.startsWith("role:")) {
			return `--access must be anyone, signed-in or role:<name>, got "${access}"`;
		}
		const problem = roleNameProblem(access.slice("role:".length));
		if (problem !== undefined) return problem;
		if (options.offers !== undefined) {
			return `--access ${access} with --offers is refused: a role is asked in the service's rule, never at a surface's gate; give the service ${options.offers} the role in its module's rule.ts (as psytogen add service ${options.module}.<name> --access ${access} writes one), then offer it${binding === "mcp" ? "" : " with --access signed-in"}`;
		}
	}
	return undefined;
}

export function identifierOf(name: string, binding: string): string {
	return `${name}${binding === "mcp" ? "Tool" : "Surface"}`;
}

export function toolIdentifier(key: string, name: string): string {
	return identifierOf(`${key}_${name}`, "mcp");
}

export function declaration(
	name: string,
	fields: {
		surface: string;
		module: string;
		binding: string;
		identifier?: string;
	},
): string[] {
	return [
		`export const ${fields.identifier ?? identifierOf(name, fields.binding)} = defineSurface({`,
		`\tname: "${fields.surface}",`,
		`\tmodule: "${fields.module}",`,
		"});",
	];
}

export function declaredSurface(
	reader: KeyReader,
	file: string,
	identifier: string,
):
	| { binding: SurfaceBinding | null; stated: string[]; found: Declaration }
	| undefined {
	const found = reader.declaration(file, identifier);
	if (found === undefined) return undefined;
	const stated = READ_FIELDS.surface.filter((field) => found.fields.has(field));
	const name = found.fields.get("name");
	const binding: SurfaceBinding | null = identifier.endsWith("Tool")
		? "mcp"
		: !identifier.endsWith("Surface") || typeof name !== "string"
			? null
			: /^[A-Z]+ \//.test(name)
				? "http"
				: "trpc";
	return { binding, stated, found };
}

export function olderFormProblem(
	file: string,
	identifier: string,
	stated: readonly string[],
): string | undefined {
	return stated.length === 0
		? undefined
		: `${file} declares ${identifier} stating ${stated.join(", ")}, which the map reads from the code and no declaration states: remove ${stated.length === 1 ? "that line" : "those lines"} from the declaration by hand`;
}

function expectation(call: string, outcome: string, kind: string): string[] {
	if (kind === "subscription" && outcome === "resolves") {
		return [
			"\tawait expect(",
			`\t\t${call}.then((answer) =>`,
			"\t\t\t(answer as AsyncIterable<unknown>)[Symbol.asyncIterator]().next(),",
			"\t\t),",
			'\t).resolves.toEqual({ done: false, value: { id: "one" } });',
		];
	}
	const [settles, match, field] =
		outcome === "resolves"
			? ["resolves", "toEqual", 'id: "one"']
			: ["rejects", "toMatchObject", `code: "${outcome}"`];
	return [
		`\tawait expect(${call}).${settles}.${match}({`,
		`\t\t${field},`,
		"\t});",
	];
}

function testBlock(
	name: string,
	access: string,
	auth: boolean,
	kind: string,
	answers: boolean,
): string[] {
	const every: [string, string][] = !auth
		? [["call()", "resolves"]]
		: access === "anyone"
			? [
					["call(null)", "resolves"],
					["call(sessionWith(null))", "resolves"],
				]
			: access === "signed-in"
				? [
						["call(null)", "UNAUTHORIZED"],
						["call(sessionWith(null))", "resolves"],
					]
				: [
						["call(null)", "UNAUTHORIZED"],
						["call(sessionWith(null))", "FORBIDDEN"],
						[`call(sessionWith("${access.slice(5)}"))`, "resolves"],
					];
	const calls = answers
		? every
		: every.filter(([, outcome]) => outcome !== "resolves");
	if (calls.length === 0) return [];
	return [
		`test("${name} answers by its access", async () => {`,
		"\tconst call = callerFor({",
		`\t\tpath: "${name}",`,
		"\t});",
		...calls.flatMap(([call, outcome]) => expectation(call, outcome, kind)),
		"});",
	];
}

function routeTestBlock(
	name: string,
	method: string,
	path: string,
	access: string,
	auth: boolean,
	crossOrigin: boolean,
	answers: boolean,
): string[] {
	const passing =
		access === "signed-in"
			? "sessionWith(null)"
			: `sessionWith("${access.slice(5)}")`;
	const every: [string, number][] = !auth
		? [["call()", 200]]
		: access === "anyone"
			? [
					["call(null)", 200],
					["call(sessionWith(null))", 200],
				]
			: [
					["call(null)", 401],
					...(access === "signed-in"
						? []
						: [["call(sessionWith(null))", 403] as [string, number]]),
					[`call(${passing})`, 200],
					...(crossOrigin
						? [[`call(${passing}, "${UNTRUSTED}")`, 401] as [string, number]]
						: []),
				];
	const calls = answers ? every : every.filter(([, status]) => status !== 200);
	if (calls.length === 0) return [];
	return [
		`test("${name} answers by its access", async () => {`,
		"\tconst call = statusFor({",
		`\t\tmethod: "${method}",`,
		`\t\turl: "${path}",`,
		"\t});",
		...calls.flatMap(([call, status]) => {
			const line = `\texpect(await ${call}).toBe(${status});`;
			return TAB_WIDTH + line.length - 1 > LINE_WIDTH
				? ["\texpect(", `\t\tawait ${call},`, `\t).toBe(${status});`]
				: [line];
		}),
		"});",
	];
}

export function builderOf(access: string): string {
	return access === "anyone" ? "publicProcedure" : "protectedProcedure";
}

function hookOf(access: string): { name: string; call: string } | undefined {
	return access === "anyone"
		? undefined
		: { name: "requireSession", call: "requireSession" };
}

function samePath(a: string, b: string): boolean {
	const left = a.split("/");
	const right = b.split("/");
	return (
		left.length === right.length &&
		left.every(
			(segment, i) =>
				segment === right[i] ||
				(segment.startsWith(":") && right[i]?.startsWith(":") === true),
		)
	);
}

function declaredRoute(
	root: string,
	reader: KeyReader,
	method: string,
	path: string,
	under = false,
): string | undefined {
	for (const module of modulesOf(root)) {
		const file = `${MODULES}/${module}/surfaces.ts`;
		for (const each of reader.declarations(file)) {
			const name = each.fields.get("name");
			if (typeof name !== "string" || !/^[A-Z]+ \//.test(name)) continue;
			const space = name.indexOf(" ");
			const declared = name.slice(space + 1);
			if (name.slice(0, space) !== method) continue;
			const beneath =
				under &&
				declared.endsWith("/*") &&
				path.startsWith(declared.slice(0, -1));
			if (samePath(declared, path) || beneath) {
				return `${module} already declares it in ${file}`;
			}
		}
	}
	return undefined;
}

export function routeProblem(
	root: string,
	reader: KeyReader,
	method: string,
	path: string,
): string | undefined {
	const declared = declaredRoute(root, reader, method, path, true);
	if (declared !== undefined) return declared;
	const own =
		method === "GET" && path === "/health"
			? { route: "GET /health", file: APP }
			: path === "/trpc" || path.startsWith("/trpc/")
				? { route: "/trpc", file: APP }
				: path === "/mcp" && existsSync(join(root, ...MCP_SERVER.split("/")))
					? { route: "/mcp", file: MCP_SERVER }
					: undefined;
	return own === undefined
		? undefined
		: `the server's own ${own.route} is in ${own.file}`;
}

export function mcpBullet(auth = false): string[] {
	return [
		`- MCP: the module \`Mcp\` in \`${MCP}/\` serves every tool in its \`tools.ts\` on`,
		...(auth
			? [
					"  `POST /mcp`; each tool runs the service it offers for the request's caller. The endpoint needs a",
					"  session: a client that is not a browser sends `Authorization: Bearer <key>`, a key from",
					'  `pnpm command auth.issueKey --as <user id> \'{"user":"<user id>","name":"<key name>"}\'`.',
				]
			: [
					"  `POST /mcp`; each tool runs the service it offers for the request's caller. The endpoint is",
					"  open to every caller.",
				]),
		"  Detail: `pnpm psytogen project-mcp --help`.",
	];
}

const OFFERS_FROM = "../../providers/offers/offers.ts";
export const OFFERS = place("offers");

export const ROLE_OF = "backend/src/modules/Auth/repository.ts";

export function offerImports(
	file: string,
	held: string | undefined,
	names: readonly (readonly [name: string, usedBy: readonly Served[]])[],
): {
	file: string;
	anchor: string;
	lines: string[];
	key: Key;
	usedBy: Served[];
}[] {
	return joinedImports(file, held, "offer-imports", names, OFFERS_FROM);
}

export function procedureLines(
	name: string,
	builder: string,
	alias: string,
	kind: string,
): string[] {
	const offer =
		kind === "subscription" ? `serveStream(${alias})` : `serve(${alias})`;
	const line = `${name}: ${builder}.input(${alias}.input).${kind}(${offer}),`;
	const last = `\t.${kind}(${offer}),`;
	return TAB_WIDTH + line.length <= LINE_WIDTH
		? [line]
		: [
				`${name}: ${builder}`,
				`\t.input(${alias}.input)`,
				...(2 * TAB_WIDTH + last.length - 1 <= LINE_WIDTH
					? [last]
					: [`\t.${kind}(`, `\t\t${offer},`, "\t),"]),
			];
}

function elementLines(
	head: string,
	parts: readonly string[],
	open: string,
	close: string,
): string[] {
	const line = `${head}${open}${parts.join(", ")}${close},`;
	return TAB_WIDTH + line.length <= LINE_WIDTH
		? [line]
		: [
				`${head}${open.trimEnd()}`,
				...parts.map((part) => `\t${part},`),
				`${close.trim()},`,
			];
}

export const agentToolLines = (
	alias: string,
	marked = true,
): readonly string[] => {
	const lines = elementLines(
		"agentTool",
		[alias, "roleOf", ...(marked ? ["{ approval: true }"] : [])],
		"(",
		")",
	);
	const opening = `agentTool(${alias}, roleOf, {`;
	return !marked ||
		lines.length === 1 ||
		TAB_WIDTH + opening.length > LINE_WIDTH
		? lines
		: [opening, "\tapproval: true,", "}),"];
};

function askedRole(
	reader: KeyReader,
	name: string,
	file: string,
): string | undefined {
	const held = /\bholds([A-Z]\w*)\(/.exec(reader.text(file) ?? "");
	if (held === null) return undefined;
	const role = `${(held[1] as string).charAt(0).toLowerCase()}${(held[1] as string).slice(1)}`;
	return reader.holds(file, serviceText(name, { role })) ? role : undefined;
}

const asksRead = (
	reader: KeyReader,
	service: string,
	module: string,
): boolean => {
	const asks = rulesAsked(reader, service);
	return (
		typeof asks !== "string" &&
		asks.some((each) => each.module === module && each.rule === "mayRead")
	);
};

function rulesAsked(
	reader: KeyReader,
	service: string,
): { module: string; rule: string }[] | string {
	const services = reader
		.declarations(service)
		.filter((each) => each.callee === "service");
	if (services.length > 1) return `${service} defines more than one service`;
	const asked = new Map<string, { module: string; rule: string }>();
	const seen = new Set<string>();
	let whole: string | undefined;
	const visit = (file: string): void => {
		seen.add(file);
		for (const { name, from } of reader.calledFrom(file)) {
			const target = posix.join(posix.dirname(file), from);
			const module = posix.basename(posix.dirname(target));
			if (target !== `${MODULES}/${module}/rule.ts`) {
				if (
					target.endsWith(".ts") &&
					!seen.has(target) &&
					reader.declaration(target, name)?.callee !== "service"
				) {
					visit(target);
				}
				continue;
			}
			const declared = reader.declaration(target, name);
			if (name === "*") whole ??= target;
			else if (declared === undefined || declared.callee !== undefined) {
				asked.set(`${module}.${name}`, { module, rule: name });
			}
		}
	};
	visit(service);
	return whole === undefined
		? [...asked.values()]
		: `its service reaches ${whole} whole, not a rule of it by name`;
}

function toolTaken(
	reader: KeyReader,
	file: string,
	name: string,
): string | undefined {
	const service = new RegExp(`from ["']([^"']*/services/${name}\\.ts)["']`);
	return (
		service.exec(reader.text(file) ?? "")?.[1] ??
		reader.importsOf(file, name)[0] ??
		(reader.declaration(file, name) === undefined ? undefined : file)
	);
}

const moduleGet = (module: string): string =>
	sortImports(
		substitute(
			readTemplates(templateDirectory("flow"))[
				"module/services/get.ts"
			] as string,
			{ Module: module },
		),
	);

export function flowAgentType(
	flow: string,
): { module: string; agentType: string } | undefined {
	const dot = flow.indexOf(".");
	return dot < 0
		? undefined
		: { module: flow.slice(0, dot), agentType: flow.slice(dot + 1) };
}

export function agentToolTestText(options: {
	agentType: string;
	service: string;
	role: string;
	from: string;
}): string {
	const { agentType, service, role, from } = options;
	return sortImports(
		[
			"import {",
			"\ttype Calling,",
			"\tmemoryStore,",
			"\trequestAt,",
			"\trunFlow,",
			"\trunService,",
			"\tscriptedModel,",
			"\tUNANSWERABLE,",
			"\tuserParty,",
			'} from "@psytogen/flow";',
			'import { useSignalBytes } from "@psytogen/runtime";',
			'import { Effect } from "effect";',
			'import { afterEach, expect, test } from "vitest";',
			'import { TEST_ADDRESS } from "../../../../test/callers.ts";',
			'import { memoryUsers } from "../../../../test/users.ts";',
			'import { TEST_MODEL, withTestModel } from "../../../providers/models/models.ts";',
			'import { useFlowStore, useFlows } from "../../../providers/offers/offers.ts";',
			`import { ${roleConstant(role)} as ROLE } from "../../../providers/procedures/roles.ts";`,
			"import {",
			"\tentityId as agentId,",
			"\tversions as agentVersions,",
			'} from "../../Agent/facts.ts";',
			'import { answer } from "../../Auth/services/answer.ts";',
			'import { NONE } from "../../Journal/limits.ts";',
			'import { testDeps } from "../deps.ts";',
			`import { ${agentType}Send as send } from "../services/${agentType}Send.ts";`,
			`import { ${service} as offered } from "${from}";`,
			...importLines(["definition", "NAME"], `./${agentType}.ts`),
			"",
			"type Limits = NonNullable<Parameters<typeof definition>[1]>;",
			"",
			"const UNCAPPED: Limits = {",
			"\tBUDGET: NONE,",
			"\tSUMMARY_BUDGET: NONE,",
			"\tSEGMENTS: NONE,",
			"\tTURNS: NONE,",
			"\tRECENT: NONE,",
			"\tMESSAGE_WITHIN: NONE,",
			"\tREPLY_WITHIN: NONE,",
			"\tDELEGATIONS: NONE,",
			"\tOUTPUT_TOKENS: NONE,",
			"\tMAX_ASK_FILE_BYTES: NONE,",
			"};",
			"const TOOL = offered.name;",
			'const ID = "c-1";',
			`const FLOW_ID = \`\${NAME}:\${ID}\`;`,
			'const ASKED = requestAt(FLOW_ID, "turn-1-1/access");',
			"const ROLES: Record<string, string | null> = { ada: null, bob: ROLE };",
			"",
			"const person = (id: string): Calling => ({",
			'\tsource: "trpc",',
			"\taddress: TEST_ADDRESS,",
			"\tuser: { id, role: ROLES[id] ?? null },",
			"});",
			"",
			"afterEach(() => {",
			"\tuseFlowStore(undefined);",
			"\tuseFlows(undefined);",
			"\tuseSignalBytes(undefined);",
			"});",
			"",
			"const asked = async () => {",
			"\tuseSignalBytes({ maxBytes: 1024 });",
			"\tconst store = memoryStore();",
			"\tuseFlowStore(store);",
			"\tconst users = memoryUsers(ROLES);",
			"\tawait Effect.runPromise(",
			"\t\tstore.append([",
			"\t\t\t{",
			'\t\t\t\tentityId: agentId("support"),',
			"\t\t\t\tfacts: [",
			"\t\t\t\t\t{",
			'\t\t\t\t\t\ttype: "AgentConfigured",',
			'\t\t\t\t\t\tid: "support",',
			'\t\t\t\t\t\tpersona: "You help.",',
			"\t\t\t\t\t\tmodel: TEST_MODEL,",
			"\t\t\t\t\t\ttools: [TOOL],",
			'\t\t\t\t\t\tcallers: ["signed-in"],',
			'\t\t\t\t\t\tby: "admin",',
			"\t\t\t\t\t},",
			"\t\t\t\t],",
			"\t\t\t\tversions: agentVersions,",
			"\t\t\t},",
			"\t\t]),",
			"\t);",
			"\tconst model = scriptedModel([",
			"\t\t{",
			"\t\t\ttool: {",
			'\t\t\t\tname: "access",',
			'\t\t\t\tinput: { name: TOOL, input: { id: "one" }, why: "Asked." },',
			"\t\t\t},",
			"\t\t},",
			'\t\t{ text: "Done." },',
			"\t]);",
			"\tconst agentType = definition(",
			"\t\ttestDeps({ models: withTestModel(model), pages: new Map() }),",
			"\t\tUNCAPPED,",
			"\t);",
			"\tuseFlows([agentType]);",
			"\tconst run = () =>",
			"\t\tEffect.runPromise(",
			"\t\t\tEffect.result(",
			"\t\t\t\trunFlow(agentType, {",
			"\t\t\t\t\tstore,",
			"\t\t\t\t\tid: FLOW_ID,",
			'\t\t\t\t\tinput: { id: ID, agent: "support" },',
			'\t\t\t\t\tworker: "test",',
			'\t\t\t\t\tby: userParty("ada"),',
			"\t\t\t\t}).pipe(users),",
			"\t\t\t),",
			"\t\t);",
			"\tconst answered = (who: string, request = ASKED) =>",
			"\t\tEffect.runPromise(",
			"\t\t\tEffect.result(",
			"\t\t\t\trunService(answer, { request, granted: true }, person(who), store).pipe(",
			"\t\t\t\t\tusers,",
			"\t\t\t\t),",
			"\t\t\t),",
			"\t\t);",
			"\tawait run();",
			"\tawait Effect.runPromise(",
			"\t\trunService(",
			"\t\t\tsend,",
			'\t\t\t{ id: ID, payload: { text: "Go on." } },',
			'\t\t\tperson("ada"),',
			"\t\t\tstore,",
			"\t\t).pipe(users),",
			"\t);",
			"\tawait run();",
			"\tconst facts = (id: string) => Effect.runPromise(store.load(id));",
			"\treturn { run, answered, facts };",
			"};",
			"",
			`test("${service}, offered to the agent, is asked of those holding its role: one holding it grants through Auth's answer and the call runs once under them", async () => {`,
			"\tconst { run, answered, facts } = await asked();",
			"\texpect((await facts(ASKED))[0]?.payload).toMatchObject({",
			`\t\topened: { may: [\`role:\${ROLE}\`] },`,
			"\t});",
			'\texpect(await answered("bob")).toMatchObject({ _tag: "Success" });',
			"\tawait run();",
			"\tawait run();",
			"\tconst moves = await facts(ASKED);",
			"\texpect(moves.map((fact) => fact.kind)).toEqual([",
			'\t\t"request_opened",',
			'\t\t"request_granted",',
			'\t\t"request_ran",',
			"\t]);",
			"\texpect(moves.at(-1)?.payload).toMatchObject({ role: ROLE });",
			"\tconst results = (await facts(FLOW_ID)).flatMap((fact) =>",
			'\t\tfact.kind === "step_completed" ? [fact.payload.result] : [],',
			"\t);",
			"\texpect(results).toContainEqual(",
			'\t\texpect.objectContaining({ type: "tool_called", name: TOOL }),',
			"\t);",
			"});",
			"",
			`test("${service}, offered to the agent, refuses one holding no role, the person it acts for among them, as a request that is not there, nothing written", async () => {`,
			"\tconst { answered, facts } = await asked();",
			"\tconst before = await facts(ASKED);",
			'\tconst refused = await answered("ada");',
			"\texpect(refused).toStrictEqual(",
			'\t\tawait answered("ada", requestAt(FLOW_ID, "turn-9-1/access")),',
			"\t);",
			'\texpect(refused._tag === "Failure" && refused.failure).toStrictEqual(',
			"\t\tUNANSWERABLE,",
			"\t);",
			"\texpect(await facts(ASKED)).toEqual(before);",
			"});",
			"",
		].join("\n"),
	);
}

export function addSurface(
	root: string,
	options: AddSurfaceOptions,
): AddSurfaceResult {
	const problem = surfaceOptionsProblem(options);
	if (problem !== undefined) throw new Error(problem);
	const { module, name, binding } = options;
	if (binding === "command") {
		const { byHand, ...done } = addCommand(root, {
			module,
			name,
			offers: options.offers,
			...(options.formatted === undefined
				? {}
				: { formatted: options.formatted }),
		});
		return { ...done, ...(byHand.length > 0 ? { byHand } : {}) };
	}
	const at = (path: string) => join(root, ...path.split("/"));
	const reader = readerOf("add surface", root);
	if (!existsSync(at(DECLARATION))) {
		throw new Error(
			`add surface needs ${DECLARATION} under the root, as psytogen new writes it`,
		);
	}
	const directory = `${MODULES}/${module}`;
	if (!existsSync(at(`${directory}/module.ts`))) {
		throw new Error(
			`the module "${module}" is not in this project: no ${directory}/module.ts (add it with psytogen add module ${module})`,
		);
	}
	const auth = existsSync(at(HOOKS));
	const access =
		binding === "agent"
			? undefined
			: binding === "mcp"
				? options.access
				: (options.access ?? (auth ? "signed-in" : "anyone"));
	if (access !== undefined && !auth && access !== "anyone") {
		throw new Error(
			binding === "mcp"
				? `--access ${access} needs auth: this project was written with --no-auth (no ${HOOKS}), so an MCP tool names no role`
				: `--access ${access} needs auth: this project was written with --no-auth (no ${HOOKS}), so only anyone is allowed`,
		);
	}
	const offered = options.offers ?? name;
	const service = servicePath(module, offered);
	const onlyReads = reader.holds(service, moduleGet(module));
	const alias = serviceAlias(module, offered);
	if (options.offers !== undefined && !existsSync(at(service))) {
		throw new Error(
			`--offers ${offered} names no service of ${module}: no ${service} (add it with psytogen add service ${module}.${offered})`,
		);
	}
	if (
		(binding === "trpc" || binding === "http" || binding === "mcp") &&
		!existsSync(at(OFFERS))
	) {
		throw new Error(
			`add surface is refused, nothing written: ${OFFERS} is absent, the offers every surface runs its service through, as psytogen new writes it`,
		);
	}
	const key = routerKey(module);
	const surfaces = `${directory}/surfaces.ts`;
	const router = `${directory}/router.ts`;
	const tests = `${directory}/router.test.ts`;
	const routes = `${directory}/routes.ts`;
	const routeTests = `${directory}/routes.test.ts`;
	const named =
		options.flow === undefined ? undefined : flowAgentType(options.flow);
	const agentTypeFlows = `${MODULES}/${named?.module}/flows`;
	const agentTypeTools = `${agentTypeFlows}/${named?.agentType}.tools.ts`;
	if (binding === "agent") {
		if (!existsSync(at(agentTypeTools))) {
			throw new Error(
				`--flow ${options.flow} names no agent type: no ${agentTypeTools} (add it with psytogen add agent-type ${options.flow})`,
			);
		}
		if (!existsSync(at(ROLE_OF))) {
			throw new Error(
				`add surface --binding agent needs Auth's role read, ${ROLE_OF}, as psytogen new writes it with auth`,
			);
		}
	}
	const declaredIn = binding === "mcp" ? MCP_SURFACES : surfaces;
	const declaringModule = binding === "mcp" ? MCP_MODULE_NAME : module;
	const bindingOf = (
		identifier: string,
		file: string,
	): SurfaceBinding | null | undefined => {
		const found = declaredSurface(reader, file, identifier);
		if (found === undefined) return undefined;
		const older = olderFormProblem(file, identifier, found.stated);
		if (older !== undefined) throw new Error(older);
		return found.binding;
	};
	const refused = (other: string, owner = module) =>
		new Error(
			`the surface name "${name}" is refused: ${owner} declares it with binding ${other}`,
		);
	const ownIdentifier =
		binding === "mcp" ? toolIdentifier(key, name) : identifierOf(name, binding);
	const method = options.method?.toUpperCase();
	const surface =
		binding === "trpc"
			? `${key}.${name}`
			: binding === "mcp"
				? `${key}_${name}`
				: binding === "agent"
					? name
					: `${method} ${options.path ?? `/${key}/${name}`}`;
	const fromAgentType = posix.relative(agentTypeFlows, service);
	const present =
		binding === "agent"
			? reader.has(
					agentTypeTools,
					"imports",
					by.imported([alias], fromAgentType),
				)
			: (() => {
					const own = bindingOf(ownIdentifier, declaredIn);
					if (own !== undefined && own !== null && own !== binding) {
						throw refused(own, declaringModule);
					}
					return own !== undefined;
				})();
	if (!present && binding === "agent") {
		const taken = toolTaken(reader, agentTypeTools, offered);
		if (taken !== undefined) {
			throw new Error(
				`the tool ${offered} is refused: the agent type ${options.flow} already offers a tool of that name (${taken}), and an agent type refuses two tools of one name when it loads; offer a service of another name`,
			);
		}
	}
	if (present && binding !== "agent") {
		const found = reader.declaration(declaredIn, ownIdentifier) as Declaration;
		const differs = fieldsDiffer(declaredIn, found, {
			name: surface,
			module: declaringModule,
		});
		if (differs !== undefined) {
			throw new Error(`the surface name "${name}" is refused: ${differs}`);
		}
	}
	if (
		!present &&
		binding === "trpc" &&
		options.kind === undefined &&
		existsSync(at(service))
	) {
		throw new Error(
			`--binding trpc offering ${module}.${offered}, a service already there (${service}), needs --kind: mutation where it writes, query or subscription where it only reads; a GET reaches a query and a subscription, and a link on another site sends the session's cookie with a GET`,
		);
	}
	if (!present && (binding === "trpc" || binding === "http")) {
		const other = bindingOf(toolIdentifier(key, name), MCP_SURFACES);
		if (other !== undefined && other !== null) {
			throw refused(other, MCP_MODULE_NAME);
		}
	}
	if (
		!present &&
		binding === "trpc" &&
		reader.has(router, "procedures", by.property(name, MODULE_ROUTER))
	) {
		throw new Error(
			`the surface name "${name}" is refused: its key "${name}" is already in ${router} without a declaration in ${surfaces}`,
		);
	}
	if (
		!present &&
		binding === "mcp" &&
		reader.has(MCP_TOOLS, "tools", by.element(`${key}_${name}`))
	) {
		throw new Error(
			`the surface name "${name}" is refused: the tool "${key}_${name}" is already in ${MCP_TOOLS} without a declaration in ${MCP_SURFACES}`,
		);
	}
	if (!present && binding === "http") {
		const taken = routeProblem(
			root,
			reader,
			method as string,
			options.path ?? `/${key}/${name}`,
		);
		if (taken !== undefined) {
			throw new Error(`the route ${surface} is refused: ${taken}`);
		}
	}
	if (
		!present &&
		binding === "mcp" &&
		!existsSync(join(root, ...MCP_SERVER.split("/")))
	) {
		const taken = declaredRoute(root, reader, "POST", "/mcp");
		if (taken !== undefined) {
			throw new Error(
				`the tool ${surface} is refused: it writes the MCP provider, whose route is POST /mcp, and ${taken}; move that route, then add the tool`,
			);
		}
	}
	if (
		!present &&
		(binding === "mcp" || (binding === "http" && !existsSync(at(routeTests))))
	) {
		const lacking = sessionsProblem("add surface", root);
		if (lacking !== undefined) throw new Error(lacking);
	}

	const skeletons = readTemplates(templateDirectory("surface"));
	const files: Record<string, string> =
		binding === "trpc" || binding === "http"
			? { [surfaces]: skeletons["surfaces.ts"] as string }
			: {};
	const role = access?.startsWith("role:")
		? access.slice("role:".length)
		: undefined;
	const ownService = options.offers === undefined;
	if (
		role !== undefined &&
		ownService &&
		existsSync(at(service)) &&
		!new RegExp(`\\b${roleRule(role)}\\(`).test(reader.text(service) ?? "")
	) {
		throw new Error(
			`--access role:${role} on ${module}.${offered}, a service already there that asks no ${roleRule(role)} (${service}), is refused: a role is asked in the service's rule, never at a surface's gate; give the service the role in its module's rule.ts (as psytogen add service ${module}.<name> --access role:${role} writes one), then offer it${binding === "mcp" ? "" : " with --access signed-in"}`,
		);
	}
	const placeholder = serviceText(offered, {
		input: binding === "http" ? "none" : "id",
		stream: options.kind === "subscription",
		role,
	});
	if (ownService && !existsSync(at(service))) files[service] = placeholder;
	const answers =
		ownService &&
		(files[service] !== undefined || reader.holds(service, placeholder));
	const briefing = briefingPath(root);
	const insertions: (Omit<SurfaceInsertion, "outcome"> & PlannedInsertion)[] =
		[];
	const insert = (
		file: string,
		anchor: string,
		lines: string[],
		key?: Key,
		usedBy?: readonly Served[],
	) => insertions.push({ file, anchor, lines, key, usedBy });
	const unnamed: string[] = [];
	if (
		!present &&
		(binding === "agent" || binding === "mcp") &&
		offered === "get" &&
		!onlyReads &&
		reader.text(service) !== undefined &&
		asksRead(reader, service, module)
	) {
		unnamed.push(
			`${module}.get is offered marked approval: true, each call a request: ${service} asks ${module}'s mayRead but is not the get add flow writes, so it is not taken for a read; where it only reads, remove the mark from its line in ${binding === "agent" ? agentTypeTools : MCP_TOOLS}`,
		);
	}
	if (role !== undefined) {
		insertions.push(...roleRuleOf(module, role, (file) => reader.text(file)));
		if (files[service] !== undefined) {
			files[serviceTestPath(module, offered)] = serviceTestText(
				offered,
				role,
				binding === "http" ? "none" : "id",
			);
		}
	}
	let routeTest: string[] | undefined;
	let procedureTest: string[] | undefined;
	if (binding === "trpc") {
		const kind = options.kind ?? "query";
		const builder = builderOf(access as string);
		const procedure: Served = {
			anchor: "procedures",
			key: by.property(name, MODULE_ROUTER),
		};
		const offer = kind === "subscription" ? "serveStream" : "serve";
		insert(
			router,
			"builder-imports",
			[`${builder},`],
			by.imported([builder], ROUTER_TRPC),
			[procedure],
		);
		insertions.push(
			...offerImports(router, reader.text(router), [[offer, [procedure]]]),
		);
		insert(
			router,
			"imports",
			[`import { ${offered} as ${alias} } from "./services/${offered}.ts";`],
			by.imported([alias], `./services/${offered}.ts`),
			[procedure],
		);
		insert(
			router,
			"procedures",
			procedureLines(name, builder, alias, kind),
			procedure.key,
		);
		procedureTest = testBlock(name, access as string, auth, kind, answers);
		if (procedureTest.length > 0) {
			files[tests] = skeletons[
				auth ? "auth/router.test.ts" : "router.test.ts"
			] as string;
		}
	} else if (binding === "mcp") {
		const templates = readTemplates(templateDirectory("mcp"));
		const mounted: Served = { anchor: "routes", key: by.called("mountMcp") };
		const tool: Served = {
			anchor: "tools",
			key: by.element(surface),
		};
		files[MCP_MODULE] = templates["module.ts"] as string;
		files[MCP_SURFACES] = templates["surfaces.ts"] as string;
		files[MCP_TOOLS] = templates["tools.ts"] as string;
		files[MCP_SERVER] = templates["mcp.ts"] as string;
		files[MCP_TEST] = templates["mcp.test.ts"] as string;
		if (auth) {
			insert(
				MCP_SERVER,
				"hook-imports",
				['import { requireSession } from "../../modules/Auth/hooks.ts";'],
				by.imported(["requireSession"], "../../modules/Auth/hooks.ts"),
			);
			insert(
				MCP_SERVER,
				"hooks",
				["onRequest: [requireSession],"],
				by.property("onRequest"),
			);
			files[MCP_INTEGRATED] = templates[
				"auth/integrated/mcp.test.ts"
			] as string;
			for (const name of KEY_SERVICES) {
				files[servicePath("Auth", name)] = templates[
					`auth/keys/${name}.ts`
				] as string;
			}
		}
		insert(DECLARATION, "modulePaths", [`"${MCP}",`], by.element(MCP));
		insert(
			APP,
			"route-imports",
			['import { mountMcp } from "../mcp/mcp.ts";'],
			by.imported(["mountMcp"], "../mcp/mcp.ts"),
			[mounted],
		);
		insert(APP, "routes", ["mountMcp(app);"], mounted.key);
		const from = `../../modules/${module}/services/${offered}.ts`;
		insert(
			MCP_TOOLS,
			"imports",
			[`import { ${offered} as ${alias} } from "${from}";`],
			by.imported([alias], from),
			[tool],
		);
		insert(
			MCP_TOOLS,
			"tools",
			elementLines(
				"tool",
				[
					`name: "${surface}"`,
					`service: ${alias}`,
					...(onlyReads ? [] : ["approval: true"]),
				],
				"({ ",
				" })",
			),
			tool.key,
		);
		insert(briefing ?? briefingNamed(root), BRIEFING_ANCHOR, mcpBullet(auth));
	} else if (binding === "agent") {
		const tool: Served = { anchor: "tools", key: by.element(alias) };
		const asks = rulesAsked(reader, service);
		const rule =
			typeof asks === "string" || asks.length !== 1 ? undefined : asks[0];
		if (rule !== undefined) {
			const rules = `${rule.module}Rules`;
			const fromRules = posix.relative(
				agentTypeFlows,
				`${MODULES}/${rule.module}/rule.ts`,
			);
			const answered: Served = { anchor: "rules", key: by.property(offered) };
			insert(
				agentTypeTools,
				"imports",
				[`import * as ${rules} from "${fromRules}";`],
				by.imported([rules], fromRules),
				[answered],
			);
			insert(
				agentTypeTools,
				"rules",
				fit(`\t${offered}: ${rules}.${rule.rule},`, [
					`\t${offered}:`,
					`\t\t${rules}.${rule.rule},`,
				]).map((line) => line.slice(1)),
				answered.key,
			);
		} else if (
			(typeof asks === "string" || asks.length > 1) &&
			!reader.has(agentTypeTools, "rules", by.property(offered))
		) {
			const why =
				typeof asks === "string"
					? asks
					: `its service asks ${asks.map((a) => `${a.module}Rules.${a.rule}`).join(" and ")}`;
			unnamed.push(
				`RULES in ${agentTypeTools} names no rule for ${offered}: ${why}; write ${offered}: <the one rule a request for it is answered by>, at its // psytogen:rules`,
			);
		}
		const asked = askedRole(reader, offered, service);
		insert(
			agentTypeTools,
			"imports",
			[`import { ${offered} as ${alias} } from "${fromAgentType}";`],
			by.imported([alias], fromAgentType),
			[tool],
		);
		for (const [name, from] of [
			["agentTool", "@psytogen/flow"],
			["roleOf", "../../Auth/repository.ts"],
		] as const) {
			insert(
				agentTypeTools,
				"imports",
				[`import { ${name} } from "${from}";`],
				by.imported([name], from),
				[tool],
			);
		}
		insert(
			agentTypeTools,
			"tools",
			[...agentToolLines(alias, !onlyReads)],
			tool.key,
		);
		if (asked !== undefined) {
			files[`${agentTypeFlows}/${named?.agentType}.${alias}.test.ts`] =
				agentToolTestText({
					agentType: named?.agentType as string,
					service: offered,
					role: asked,
					from: fromAgentType,
				});
		}
		if (onlyReads) {
			const agentType = named?.agentType as string;
			const offers = readTemplates(templateDirectory("agent-type"));
			const values = {
				Module: named?.module as string,
				flow: agentType,
				Records: module,
				records: posix.relative(agentTypeFlows, `${MODULES}/${module}`),
			};
			for (const [template, path] of [
				[
					"offer/get.test.ts",
					`${agentTypeFlows}/${agentType}.${alias}.test.ts`,
				],
				[
					"offer/reads.test.ts",
					`backend/test/integrated/${named?.module}.${agentType}.${alias}.test.ts`,
				],
			] as const) {
				files[path] = sortImports(
					substitute(offers[template] as string, values),
				);
			}
		}
	} else {
		const path = options.path ?? `/${key}/${name}`;
		const register = `register${module}Routes`;
		const hook = hookOf(access as string);
		const registered: Served = { anchor: "routes", key: by.called(register) };
		files[routes] = skeletons["routes.ts"] as string;
		routeTest = routeTestBlock(
			name,
			method as string,
			path,
			access as string,
			auth,
			hook !== undefined && method !== "GET" && existsSync(at(SESSIONS)),
			answers,
		);
		if (routeTest.length > 0) {
			files[routeTests] = skeletons[
				auth ? "auth/routes.test.ts" : "routes.test.ts"
			] as string;
		}
		insert(
			APP,
			"route-imports",
			[
				`import { registerRoutes as ${register} } from "../../modules/${module}/routes.ts";`,
			],
			by.imported([register], `../../modules/${module}/routes.ts`),
			[registered],
		);
		insert(APP, "routes", [`${register}(app);`], registered.key);
		const held = reader.text(routes);
		if (hook !== undefined) {
			const hooks = "../Auth/hooks.ts";
			const hooked = joinedImport(held, "hook-imports", hook.name, hooks);
			insert(routes, hooked.anchor, hooked.lines, hooked.key);
		}
		const handled = joinedImport(held, "offer-imports", "handle", OFFERS_FROM);
		insert(routes, handled.anchor, handled.lines, handled.key);
		insert(
			routes,
			"imports",
			[`import { ${offered} as ${alias} } from "./services/${offered}.ts";`],
			by.imported([alias], `./services/${offered}.ts`),
		);
		insert(routes, "routes", [
			"app.route({",
			`\tmethod: "${method}",`,
			`\turl: "${path}",`,
			...(hook === undefined ? [] : [`\tonRequest: [${hook.call}],`]),
			`\thandler: handle(${alias}),`,
			"});",
		]);
	}
	if (binding !== "agent") {
		insert(
			declaredIn,
			"surfaces",
			declaration(name, {
				surface,
				module: declaringModule,
				binding,
				identifier: ownIdentifier,
			}),
			by.declared(ownIdentifier),
		);
	}
	if (procedureTest !== undefined && procedureTest.length > 0) {
		insert(tests, "tests", procedureTest);
	}
	if (routeTest !== undefined && routeTest.length > 0) {
		insert(routeTests, "tests", routeTest);
	}

	const paths = Object.keys(files).sort();
	if (present) {
		return {
			written: [],
			skipped: paths,
			...(unnamed.length > 0 ? { byHand: unnamed } : {}),
			insertions: insertions.map((i) => ({
				...shownOf(i),
				outcome: "present",
			})),
		};
	}
	if (binding === "mcp") {
		const packageProblem = backendPackageProblem("add surface", root);
		if (packageProblem !== undefined) throw new Error(packageProblem);
	}
	const keyCommands =
		binding === "mcp" && auth
			? KEY_SERVICES.map((name) => ({
					module: "Auth",
					name,
					offers: name,
					...(options.formatted === undefined
						? {}
						: { formatted: options.formatted }),
				}))
			: [];
	const planned = wantedOf(reader, insertions);
	checkAnchors(
		"add surface",
		root,
		files,
		planned.filter(
			(i) => !(i.anchor === BRIEFING_ANCHOR && briefing === undefined),
		),
	);
	for (const keyCommand of keyCommands) {
		commandPlan(root, keyCommand, files);
	}
	const result = writeTree(root, files);
	const dependencies =
		binding === "mcp"
			? addBackendPackage(root, {
					dependencies: { [MCP_PACKAGE]: MCP_VERSION },
					devDependencies: {},
					scripts: {},
				})
			: [];
	const commands = keyCommands.map((each) => addCommand(root, each));
	const unique = (paths: Iterable<string>) =>
		[...new Set(paths)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
	const written = unique([
		...result.written,
		...commands.flatMap((each) => each.written),
	]);
	const skipped = unique(
		[...result.skipped, ...commands.flatMap((each) => each.skipped)].filter(
			(path) => !written.includes(path),
		),
	);
	const byHand = [
		...unique(commands.flatMap((each) => each.byHand)),
		...unnamed,
	];
	return {
		written,
		skipped,
		...(byHand.length > 0 ? { byHand } : {}),
		insertions: planned.map((i) => ({
			...shownOf(i),
			outcome:
				i.anchor === BRIEFING_ANCHOR && briefing === undefined
					? "absent"
					: insertAtAnchor(at(i.file), i.anchor, i.lines, i.key),
		})),
		...(dependencies.length > 0 ? { dependencies } : {}),
	};
}
