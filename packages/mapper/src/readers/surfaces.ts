import { posix } from "node:path";
import type { FormName } from "../forms.js";
import {
	BACKEND_LAYOUT,
	type PlaceName,
	placeInModules,
	SIGN_IN_MOUNT,
} from "../layout.js";
import { compareText } from "../tree.js";
import type { Binding } from "../vocabulary.js";
import {
	ANY_TEST_FILE,
	type Guarded,
	isFunction,
	OTHER_FORMS,
	type ParseFile,
	type Reading,
	relativeImport,
	TEST_FILE,
} from "./shapes.js";
import { readStack } from "./stack.js";
import {
	type AnyNode,
	asArray,
	asCall,
	asObject,
	identifierName,
	isFile,
	isNode,
	keyName,
	listFiles,
	propertyValue,
	RUNTIME,
	type Source,
	staticMember,
	stringValue,
	unwrap,
	walk,
} from "./syntax.js";
import { declarationOf, fileBindings } from "./walk.js";

const FORM_OF: Readonly<Record<"trpc" | "http" | "mcp", FormName>> = {
	trpc: "procedure",
	http: "route",
	mcp: "tool",
};
const BUILDERS = new Set(["protectedProcedure", "publicProcedure"]);
const KINDS: Readonly<Record<string, string>> = {
	query: "serve",
	mutation: "serve",
	subscription: "serveStream",
};
const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
const ROUTE_KEYS = new Set(["method", "url", "onRequest", "handler"]);
const TOOL_KEYS = new Set(["name", "service", "approval"]);
const PLUGIN = "@trpc/server/adapters/fastify";
const MCP = "@modelcontextprotocol/server";
const SHORTHAND = /^(?:get|post|put|patch|delete|head|options|all)$/;
const REFUSING = new Set([
	"onRequest",
	"preParsing",
	"preValidation",
	"preHandler",
]);
/** A hook here that asked who the caller is would leave its surface drawn open to anyone. */
const ASKING_NOBODY = new Set([
	"countArrival",
	"countBatch",
	"joinRequest",
	"refuseOtherSites",
	"refuseWhilePaused",
]);

type Node = AnyNode & Record<string, unknown>;

type Gate =
	| { kind: "builder"; file: string; name: string }
	| { kind: "hook"; file: string; hook: unknown }
	| { kind: "open" }
	| { kind: "endpoint" };

type Read = {
	name: string;
	binding: "trpc" | "http" | "mcp";
	file: string;
	handler?: unknown;
	shape?: string;
	gate?: Gate;
	approval?: boolean;
	outside?: true;
	receives?: string;
};

function node(value: unknown): Node | undefined {
	const n = unwrap(value);
	return isNode(n) ? (n as Node) : undefined;
}

function args(call: unknown): Node[] {
	return ((asCall(call)?.arguments ?? []) as unknown[]).flatMap((a) => {
		const n = node(a);
		return n === undefined ? [] : [n];
	});
}

function properties(object: unknown): Map<string, Node> | undefined {
	const literal = asObject(object);
	if (literal === undefined) return undefined;
	const read = new Map<string, Node>();
	for (const p of literal.properties) {
		const key = p.type === "Property" ? keyName(p) : undefined;
		const value = p.type === "Property" ? (p.value as unknown) : undefined;
		if (key === undefined || node(value) === undefined || read.has(key))
			return undefined;
		read.set(key, value as Node);
	}
	return read;
}

function entries(object: unknown): { key?: string; value: Node }[] {
	return (asObject(object)?.properties ?? []).map((p) => {
		if (p.type !== "Property") return { value: p as unknown as Node };
		const key = keyName(p);
		return key === undefined || node(p.value) === undefined
			? { value: p as unknown as Node }
			: { key, value: p.value as unknown as Node };
	});
}

const only = (fields: Map<string, Node>, keys: ReadonlySet<string>) =>
	[...fields.keys()].every((k) => keys.has(k));

function calledMember(
	call: unknown,
	object: string,
	property: string,
): boolean {
	const member = staticMember(unwrap(asCall(call)?.callee));
	return (
		member !== undefined &&
		member.property.name === property &&
		identifierName(member.object) === object
	);
}

function bodyCalls(fn: unknown): Node[] {
	const body = node((fn as Node | undefined)?.body);
	return ((body?.body ?? []) as Node[]).flatMap((s) => {
		const e = s.type === "ExpressionStatement" ? node(s.expression) : undefined;
		return e === undefined ? [] : [e];
	});
}

function firstLine(source: Source, at: AnyNode): string {
	return (
		source.text.slice(at.start, at.end).split(/\r?\n/)[0] ?? ""
	).trimEnd();
}

function routeMethods(value: unknown): string[] | undefined {
	const single = stringValue(value);
	if (single !== undefined) return [single.toUpperCase()];
	const list = asArray(value)?.elements.map((e) => stringValue(e));
	return list?.every((m) => m !== undefined)
		? (list as string[]).map((m) => m.toUpperCase())
		: undefined;
}

function pathText(value: unknown): string | undefined {
	const n = unwrap(value);
	const text =
		stringValue(n) ??
		(isNode(n) && n.type === "TemplateLiteral"
			? (n as unknown as { quasis: { value: { raw: string } }[] }).quasis[0]
					?.value.raw
			: undefined);
	return text !== undefined && (text.startsWith("/") || text.startsWith("*"))
		? text
		: undefined;
}

function routeCall(
	call: unknown,
): { names: string[]; handler: unknown } | undefined {
	const c = asCall(call);
	const callee = node(c?.callee);
	const member = staticMember(callee);
	const given = (c?.arguments ?? []) as unknown[];
	const options =
		member?.property.name === "route" ? properties(given[0]) : undefined;
	if (options?.has("method") === true && options.has("url")) {
		const methods = routeMethods(options.get("method"));
		const url = pathText(options.get("url"));
		return {
			names:
				methods === undefined || url === undefined
					? []
					: methods.map((m) => `${m} ${url}`),
			handler: options.get("handler"),
		};
	}
	const path = pathText(given[0]);
	const last = unwrap(given[given.length - 1]);
	const routed =
		given.length >= 2 &&
		path !== undefined &&
		(isFunction(last) ||
			asCall(last) !== undefined ||
			identifierName(last) !== undefined);
	if (!routed) return undefined;
	const method = member?.property.name;
	if (method !== undefined && SHORTHAND.test(method))
		return { names: [`${method.toUpperCase()} ${path}`], handler: last };
	return callee?.type === "MemberExpression" && member === undefined
		? { names: [], handler: last }
		: undefined;
}

function shapeOf(source: Source, chain: unknown): string | undefined {
	const call = asCall(chain);
	const kind = staticMember(unwrap(call?.callee))?.property.name;
	if (kind === undefined || KINDS[kind] === undefined) return undefined;
	let at = asCall(staticMember(unwrap(call?.callee))?.object);
	while (at !== undefined) {
		const member = staticMember(unwrap(at.callee));
		const given = at.arguments[0] as AnyNode | undefined;
		if (member?.property.name === "input" && given !== undefined)
			return `${kind} · input ${source.text.slice(given.start, given.end).replace(/\s+/g, " ")}`;
		at = asCall(member?.object);
	}
	return kind;
}

export function readSurfaces(
	root: string,
	server: string,
	reading: Reading,
	parseFile: ParseFile,
	others: readonly string[],
	modules?: readonly string[],
): void {
	const parsed = new Map<string, Source | undefined>();
	const source = (file: string | undefined) => {
		if (file === undefined) return undefined;
		if (!parsed.has(file))
			parsed.set(file, isFile(root, file) ? parseFile(file) : undefined);
		return parsed.get(file);
	};
	const from = (s: Source, local: unknown) => {
		const name = identifierName(unwrap(local));
		return name === undefined
			? undefined
			: relativeImport(s, name, (f) => isFile(root, f));
	};
	const exported = (s: Source | undefined, name: string) =>
		s === undefined ? undefined : node(declarationOf(s, name, true));
	const at = (path: string) => posix.join(server, path);
	const placed = (file: string | undefined, row: PlaceName) =>
		file !== undefined &&
		(placeInModules(file, server) === row ||
			placeInModules(file, server, modules) === row);
	const service = (s: Source, local: unknown) =>
		placed(from(s, local)?.file, "moduleService");
	const imported = (s: Source, local: unknown, path: string, name?: string) => {
		const i = from(s, local);
		return i?.file === at(path) && (name === undefined || i.name === name);
	};
	const read: Read[] = [];
	const seen = new Set<unknown>();
	const outside = (
		s: Source,
		binding: Read["binding"],
		place: AnyNode,
		names: readonly string[],
		handler?: unknown,
	) => {
		seen.add(place);
		const shape = binding === "trpc" ? shapeOf(s, place) : undefined;
		for (const name of names.length > 0 ? names : [firstLine(s, place)])
			read.push({
				name,
				binding,
				file: s.file,
				outside: true,
				...(handler === undefined ? {} : { handler }),
				...(shape === undefined ? {} : { shape }),
			});
	};

	const isRouter = (s: Source, call: unknown) =>
		imported(s, asCall(call)?.callee, BACKEND_LAYOUT.procedures, "router");
	const composer = source(at(BACKEND_LAYOUT.composer));
	const composed = exported(composer, "appRouter");
	if (composer !== undefined && composed !== undefined) {
		if (!isRouter(composer, composed))
			outside(composer, "trpc", composed, ["appRouter"]);
		for (const { key, value } of isRouter(composer, composed)
			? entries(args(composed)[0])
			: []) {
			const i = from(composer, value);
			const router =
				key !== undefined &&
				i?.name === "moduleRouter" &&
				placed(i.file, "router")
					? source(i.file)
					: undefined;
			const own = exported(router, "moduleRouter");
			if (router === undefined || own === undefined || !isRouter(router, own)) {
				outside(
					router ?? composer,
					"trpc",
					own ?? value,
					key === undefined ? [] : [key],
				);
				continue;
			}
			for (const entry of entries(args(own)[0])) {
				const chain = entry.value;
				const call = asCall(chain);
				const last = staticMember(unwrap(call?.callee));
				const kind = last?.property.name ?? "";
				const [offer, ...more] = args(call);
				const wrapper = identifierName(asCall(offer)?.callee);
				const [given, ...rest] = args(offer);
				const input = asCall(last?.object);
				const inputMember = staticMember(unwrap(input?.callee));
				const [inputArg, ...inputMore] = args(input);
				const inputOf = staticMember(inputArg);
				const builder = identifierName(unwrap(inputMember?.object));
				const handler =
					KINDS[kind] === undefined ? undefined : call?.arguments[0];
				const name =
					entry.key === undefined ? undefined : `${key}.${entry.key}`;
				const ok =
					name !== undefined &&
					KINDS[kind] !== undefined &&
					more.length === 0 &&
					rest.length === 0 &&
					wrapper === KINDS[kind] &&
					imported(
						router,
						asCall(offer)?.callee,
						BACKEND_LAYOUT.offers,
						wrapper,
					) &&
					service(router, given) &&
					inputMember?.property.name === "input" &&
					inputMore.length === 0 &&
					inputOf?.property.name === "input" &&
					identifierName(inputOf.object) === identifierName(given) &&
					builder !== undefined &&
					BUILDERS.has(builder) &&
					imported(
						router,
						inputMember?.object,
						BACKEND_LAYOUT.procedures,
						builder,
					);
				if (!ok || name === undefined || builder === undefined) {
					outside(
						router,
						"trpc",
						chain,
						name === undefined ? [] : [name],
						handler,
					);
					continue;
				}
				const shape = shapeOf(router, chain);
				read.push({
					name,
					binding: "trpc",
					file: router.file,
					handler,
					...(shape === undefined ? {} : { shape }),
					gate: { kind: "builder", file: router.file, name: builder },
				});
			}
		}
	}

	const gated = (s: Source, fields: Map<string, Node>): Gate | undefined => {
		const hooks = fields.get("onRequest");
		if (hooks === undefined) return { kind: "open" };
		const [hook, ...more] = asArray(unwrap(hooks))?.elements ?? [];
		return more.length === 0 &&
			imported(s, hook, BACKEND_LAYOUT.hooks, "requireSession")
			? { kind: "hook", file: s.file, hook }
			: undefined;
	};
	const routeOf = (s: Source, call: Node): boolean => {
		if (!calledMember(call, "app", "route")) return false;
		const [options, ...extra] = args(call);
		const fields = properties(options);
		const method = stringValue(fields?.get("method"));
		const url = stringValue(fields?.get("url"));
		const handler = fields?.get("handler");
		const offer = asCall(handler);
		const [offered, type, ...beyond] = args(offer);
		const gate = fields === undefined ? undefined : gated(s, fields);
		const ok =
			fields !== undefined &&
			extra.length === 0 &&
			only(fields, ROUTE_KEYS) &&
			method !== undefined &&
			METHODS.has(method) &&
			url?.startsWith("/") === true &&
			gate !== undefined &&
			identifierName(offer?.callee) === "handle" &&
			imported(s, offer?.callee, BACKEND_LAYOUT.offers, "handle") &&
			service(s, offered) &&
			(type === undefined || identifierName(type) !== undefined) &&
			beyond.length === 0;
		if (!ok) return false;
		seen.add(call);
		read.push({
			name: `${method} ${url}`,
			binding: "http",
			file: s.file,
			handler,
			gate,
		});
		return true;
	};
	const receiveCall = (s: Source, call: Node) => {
		const plugin = asCall(args(call)[0]);
		if (
			!calledMember(call, "app", "register") ||
			plugin === undefined ||
			!imported(s, plugin.callee, BACKEND_LAYOUT.offers, "receive")
		)
			return undefined;
		seen.add(plugin);
		const path = pathText(args(plugin)[0]);
		return {
			names: path === undefined ? [] : [`POST ${path}`],
			handler: plugin,
		};
	};
	const receiveOf = (s: Source, call: Node): boolean => {
		if (!calledMember(call, "app", "register")) return false;
		const [plugin, ...extra] = args(call);
		const offer = asCall(plugin);
		const [url, hook, offered, ...beyond] = args(offer);
		const path = stringValue(url);
		const proven = from(s, hook);
		const ok =
			extra.length === 0 &&
			identifierName(offer?.callee) === "receive" &&
			imported(s, offer?.callee, BACKEND_LAYOUT.offers, "receive") &&
			path?.startsWith("/") === true &&
			proven?.name === "hook" &&
			placed(proven.file, "gateway") &&
			service(s, offered) &&
			beyond.length === 0;
		if (!ok || proven === undefined) return false;
		seen.add(call);
		seen.add(plugin);
		read.push({
			name: `POST ${path}`,
			binding: "http",
			file: s.file,
			handler: plugin,
			gate: { kind: "open" },
			receives: proven.file,
		});
		return true;
	};
	let endpoint: Gate | undefined;
	const mountOf = (
		s: Source,
		name: string,
		url: string,
		methods: readonly string[],
	): Gate | undefined => {
		const [call, ...more] = bodyCalls(exported(s, name)).filter((c) =>
			calledMember(c, "app", "route"),
		);
		const fields = properties(args(call)[0]);
		if (call === undefined || fields === undefined || more.length > 0)
			return undefined;
		const handler = fields.get("handler");
		const written = routeMethods(fields.get("method")) ?? [];
		const gate = gated(s, fields);
		const ok =
			stringValue(fields.get("url")) === url &&
			only(fields, ROUTE_KEYS) &&
			gate !== undefined &&
			isFunction(unwrap(handler)) &&
			written.length === methods.length &&
			written.every((m, i) => m === methods[i]);
		if (!ok) return undefined;
		seen.add(call);
		for (const m of methods)
			read.push({
				name: `${m} ${url}`,
				binding: "http",
				file: s.file,
				handler,
				gate,
			});
		return gate;
	};
	const app = source(at(BACKEND_LAYOUT.server));
	for (const call of app === undefined
		? []
		: bodyCalls(exported(app, "buildApp"))) {
		if (app === undefined || routeOf(app, call)) continue;
		const i = from(app, asCall(call)?.callee);
		const target = source(i?.file);
		if (target === undefined) continue;
		if (i?.name === "registerRoutes" && placed(target.file, "routes"))
			for (const c of bodyCalls(exported(target, "registerRoutes")))
				if (!routeOf(target, c) && !receiveOf(target, c)) {
					const route = routeCall(c) ?? receiveCall(target, c);
					outside(target, "http", c, route?.names ?? [], route?.handler);
				}
		if (i?.name === "mountAuth" && target.file === at(BACKEND_LAYOUT.signIn))
			mountOf(target, "mountAuth", SIGN_IN_MOUNT.url, SIGN_IN_MOUNT.methods);
		if (i?.name === "mountMcp" && target.file === at(BACKEND_LAYOUT.mcp))
			endpoint = mountOf(target, "mountMcp", "/mcp", ["POST"]);
	}

	const tools = source(at(BACKEND_LAYOUT.tools));
	const served: Reading["mcpServers"][number] = {
		file: at(BACKEND_LAYOUT.mcp),
		tools: [],
	};
	if (tools !== undefined) reading.mcpServers.push(served);
	for (const element of tools === undefined
		? []
		: (asArray(exported(tools, "tools"))?.elements ?? [])) {
		const e = node(element);
		if (e === undefined || tools === undefined) continue;
		const [definition, ...rest] = args(e);
		const fields = properties(definition);
		const object = asObject(definition);
		const name =
			object === undefined
				? undefined
				: stringValue(propertyValue(object, "name"));
		const approval = node(fields?.get("approval"));
		const handler = fields?.get("service");
		served.tools.push({
			name: name ?? "",
			file: tools.file,
			...(identifierName(unwrap(handler)) === undefined
				? {}
				: { service: handler }),
		});
		const ok =
			identifierName(asCall(e)?.callee) === "tool" &&
			fields !== undefined &&
			rest.length === 0 &&
			name !== undefined &&
			only(fields, TOOL_KEYS) &&
			service(tools, handler) &&
			(approval === undefined ||
				(approval.type === "Literal" && typeof approval.value === "boolean"));
		if (!ok || name === undefined) {
			outside(tools, "mcp", e, name === undefined ? [] : [name], handler);
			continue;
		}
		seen.add(e);
		read.push({
			name,
			binding: "mcp",
			file: tools.file,
			handler,
			gate: { kind: "endpoint" },
			...(approval === undefined
				? {}
				: { approval: approval.value as boolean }),
		});
	}

	let scoped = false;
	let trpcServed = false;
	let trpcElsewhere = false;
	let mcpElsewhere = false;
	const listsTools = (s: Source) => {
		const i = relativeImport(s, "tools", (f) => isFile(root, f));
		return i?.file === at(BACKEND_LAYOUT.tools) && i.name === "tools";
	};
	const scripts = listFiles(root, server, ["**/*.ts", "**/*.tsx"]).filter(
		(file) => !TEST_FILE.test(file),
	);
	const sources = scripts.map(parseFile);
	for (const file of others) {
		try {
			sources.push(parseFile(file));
		} catch {}
	}
	const offers = source(at(BACKEND_LAYOUT.offers));
	const receiving = exported(offers, "receive");
	if (receiving !== undefined)
		walk(receiving, (n) => {
			if (n.type === "CallExpression" && calledMember(n, "scope", "route"))
				seen.add(n as Node);
		});
	for (const s of sources) {
		const file = s.file;
		const imports =
			s.text.includes("fastify") || s.text.includes(MCP)
				? fileBindings(s).imports
				: undefined;
		const bound = [...(imports?.values() ?? [])];
		const fastify = bound.some((b) => b.specifier === "fastify");
		if (
			bound.some(
				(b) =>
					!b.typeOnly &&
					(b.specifier === MCP || b.specifier.startsWith(`${MCP}/`)),
			) &&
			!(file === at(BACKEND_LAYOUT.mcp) && listsTools(s))
		) {
			mcpElsewhere = true;
			reading.unresolved.push({ file, text: "an MCP server", form: "tool" });
		}
		walk(s.program, (n) => {
			if (n.type !== "CallExpression" || seen.has(n)) return;
			const call = n as Node;
			const callee = node(call.callee);
			const member = staticMember(callee);
			const given = (call.arguments ?? []) as unknown[];
			const method = member?.property.name;
			if (method === "addHook") {
				const hook = stringValue(given[0]);
				const by = imports?.get(identifierName(asCall(given[1])?.callee) ?? "");
				const asksNobody =
					by?.specifier === RUNTIME && ASKING_NOBODY.has(by.name ?? "");
				if (hook === undefined || (REFUSING.has(hook) && !asksNobody))
					scoped = true;
				return;
			}
			const plugin = imports?.get(identifierName(given[0]) ?? "");
			if (
				method === "register" &&
				plugin?.specifier === PLUGIN &&
				plugin.name === "fastifyTRPCPlugin"
			) {
				const options = properties(given[1]);
				const prefix = stringValue(options?.get("prefix"));
				const router = properties(options?.get("trpcOptions"))?.get("router");
				const composed = imported(
					s,
					router,
					BACKEND_LAYOUT.composer,
					"appRouter",
				);
				if (!composed) trpcElsewhere = true;
				const one =
					!trpcServed &&
					composed &&
					file === at(BACKEND_LAYOUT.server) &&
					identifierName(member?.object) === "app" &&
					prefix === "/trpc";
				if (one) trpcServed = true;
				else
					reading.unresolved.push({
						file,
						text:
							prefix === undefined
								? "a tRPC endpoint"
								: `a tRPC endpoint at ${prefix}`,
						form: "endpoint",
					});
				return;
			}
			if (
				identifierName(callee) === "receive" &&
				imported(s, callee, BACKEND_LAYOUT.offers, "receive")
			) {
				const path = pathText(given[0]);
				outside(s, "http", call, path === undefined ? [] : [`POST ${path}`]);
				return;
			}
			const route = routeCall(call);
			if (route !== undefined)
				outside(s, "http", call, route.names, route.handler);
			else if (
				fastify &&
				callee?.type === "MemberExpression" &&
				(method === "route" ||
					((method === undefined || SHORTHAND.test(method)) &&
						given.length >= 2))
			)
				outside(s, "http", call, []);
		});
	}

	if (app !== undefined)
		readStack(
			{
				app,
				from,
				source,
				exported,
				routes: (call) => routeCall(call)?.names,
				hooks: at(BACKEND_LAYOUT.serverHooks),
				placed: (statement) => {
					let met = false;
					walk(statement, (n) => {
						if (seen.has(n)) met = true;
					});
					return met;
				},
			},
			reading,
		);

	const accessOf = (gate: Gate | undefined): Guarded => {
		if (gate === undefined) return {};
		if (gate.kind === "builder")
			return trpcElsewhere ? {} : reading.procedure(gate.file, gate.name);
		if (gate.kind === "hook")
			return reading.guard(
				["requireSession"],
				[reading.accesses.hook(gate.file, gate.hook)],
			);
		if (gate.kind === "open") return scoped ? {} : { access: "anyone" };
		const through =
			endpoint === undefined || mcpElsewhere
				? undefined
				: accessOf(endpoint).access;
		return through === undefined ? {} : { access: through };
	};
	for (const r of read) {
		const guarded = accessOf(r.gate);
		reading.sightings.push({
			kind: "surface",
			name: r.name,
			binding: r.binding as Binding,
			file: r.file,
			...(r.shape === undefined ? {} : { shape: r.shape }),
			...(r.approval === undefined ? {} : { approval: r.approval }),
			...(r.receives === undefined ? {} : { receives: r.receives }),
			...(guarded.access === undefined ? {} : { access: guarded.access }),
			...(guarded.builder === undefined ? {} : { builder: guarded.builder }),
		});
		if (r.handler !== undefined)
			reading.handlers.push({
				surface: r.name,
				binding: r.binding,
				file: r.file,
				node: r.handler,
			});
		if (r.outside === true)
			reading.unresolved.push({
				file: r.file,
				text: r.name,
				form: FORM_OF[r.binding],
			});
	}
}

export function otherScripts(
	root: string,
	server: string,
	parseFile: ParseFile,
): string[] {
	const scripts = listFiles(root, server, ["**/*.ts", "**/*.tsx"]).filter(
		(file) => !TEST_FILE.test(file),
	);
	const forms = listFiles(root, server, OTHER_FORMS).filter(
		(file) => !ANY_TEST_FILE.test(file),
	);
	const tests = new Set<string>();
	const queue = [...scripts, ...forms];
	for (let i = 0; i < queue.length; i += 1) {
		const file = queue[i] as string;
		let source: Source;
		try {
			source = parseFile(file);
		} catch {
			continue;
		}
		for (const statement of source.program.body as unknown as AnyNode[]) {
			const s = statement as AnyNode & {
				importKind?: string;
				exportKind?: string;
				source?: { value: string } | null;
			};
			const specifier = s.source?.value;
			if (
				specifier === undefined ||
				!specifier.startsWith(".") ||
				s.importKind === "type" ||
				s.exportKind === "type"
			) {
				continue;
			}
			const target = posix.normalize(
				posix.join(posix.dirname(file), specifier),
			);
			const candidates = [
				target,
				target.replace(/\.js$/, ".ts"),
				target.replace(/\.jsx$/, ".tsx"),
				target.replace(/\.mjs$/, ".mts"),
				target.replace(/\.cjs$/, ".cts"),
				`${target}.ts`,
				`${target}.tsx`,
				`${target}.js`,
			];
			for (const c of candidates) {
				if (ANY_TEST_FILE.test(c) && !tests.has(c) && isFile(root, c)) {
					tests.add(c);
					queue.push(c);
				}
			}
		}
	}
	return [...forms, ...[...tests].sort(compareText)];
}
