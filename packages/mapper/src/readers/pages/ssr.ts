import { existsSync, statSync } from "node:fs";
import { join, posix } from "node:path";
import type { CallExpression } from "oxc-parser";
import { PLACES } from "../../layout.js";
import type { Access, PageRender } from "../../vocabulary.js";
import {
	type AnyNode,
	asArray,
	asObject,
	identifierName,
	isNode,
	keyName,
	parse,
	type Source,
	staticMember,
	stringValue,
	unwrap,
} from "../syntax.js";
import { PageCalls } from "./calls.js";
import { Helpers, helperImports, type RoutePath } from "./helper.js";
import type { PageReading, PageRule, ReadPage } from "./rule.js";

const ROUTES_MODULE = "@react-router/dev/routes";

const FORM =
	"an ssr page's route is route(urls.<name>(…), \"<file>\"), its path returned by <name> in the back end's src/paths/<client>.ts";

const PRERENDER =
	"a page rendered at build is listed as prerender: [urls.<name>()], urls imported from the back end's src/paths/<client>.ts";

const RESOURCE =
	"an ssr client's route is a page, its module exporting it as default; a file the site serves is a route of the server, app.route({ method, url, handler }) offering a service";

type Helper = "route" | "layout";

const HELPERS: readonly Helper[] = ["route", "layout"];

function helperNames(source: Source): Map<string, Helper> {
	const byLocal = new Map<string, Helper>();
	for (const statement of source.program.body) {
		if (statement.type !== "ImportDeclaration") continue;
		if (statement.importKind === "type") continue;
		if (statement.source.value !== ROUTES_MODULE) continue;
		for (const s of statement.specifiers) {
			if (s.type !== "ImportSpecifier" || s.importKind === "type") continue;
			const imported = identifierName(s.imported) ?? stringValue(s.imported);
			if ((HELPERS as readonly string[]).includes(imported ?? "")) {
				byLocal.set(s.local.name, imported as Helper);
			}
		}
	}
	return byLocal;
}

function defaultExport(source: Source): AnyNode | undefined {
	for (const statement of source.program.body) {
		if (statement.type === "ExportDefaultDeclaration") {
			return statement.declaration as unknown as AnyNode;
		}
	}
	return undefined;
}

function hasDefault(source: Source): boolean {
	return source.program.body.some(
		(statement) =>
			statement.type === "ExportDefaultDeclaration" ||
			(statement.type === "ExportNamedDeclaration" &&
				statement.specifiers.some(
					(s) =>
						(identifierName(s.exported) ?? stringValue(s.exported)) ===
						"default",
				)),
	);
}

function exportedLocal(source: Source, name: string): string | undefined {
	for (const statement of source.program.body) {
		if (statement.type !== "ExportNamedDeclaration") continue;
		const d = statement.declaration;
		if (d?.type === "FunctionDeclaration") {
			if (d.id?.name === name) return name;
			continue;
		}
		if (d?.type === "VariableDeclaration") {
			if (
				d.declarations.some(
					(v) => v.id.type === "Identifier" && v.id.name === name,
				)
			) {
				return name;
			}
			continue;
		}
		for (const s of statement.specifiers) {
			if ((identifierName(s.exported) ?? stringValue(s.exported)) === name) {
				return identifierName(s.local) ?? name;
			}
		}
	}
	return undefined;
}

function hasExport(source: Source, name: string): boolean {
	return exportedLocal(source, name) !== undefined;
}

function prerenderList(
	root: string,
	client: string,
	urls: Helpers,
	reading: Pick<PageReading, "unread">,
): Set<string> | undefined {
	const config = posix.join(posix.dirname(client), PLACES.prerender.path);
	if (!existsSync(join(root, config))) return new Set();
	const source = parse(root, config);
	const declaration = defaultExport(source);
	if (declaration === undefined) return new Set();
	const object = asObject(declaration);
	if (object === undefined) {
		reading.unread(source, declaration);
		return undefined;
	}
	let list: AnyNode | undefined;
	for (const p of object.properties) {
		if (p.type !== "Property" || keyName(p) === undefined) {
			reading.unread(source, p as unknown as AnyNode);
			return undefined;
		}
		const value = p.value as unknown as AnyNode;
		if (keyName(p) === "presets") {
			reading.unread(source, value);
			return undefined;
		}
		if (keyName(p) === "ssr") {
			const ssr = unwrap(value);
			if (
				!isNode(ssr) ||
				ssr.type !== "Literal" ||
				(ssr as unknown as { value: unknown }).value !== true
			) {
				reading.unread(source, value);
				return undefined;
			}
		}
		if (keyName(p) === "prerender") list = value;
	}
	if (list === undefined) return new Set();
	const off = unwrap(list);
	if (
		isNode(off) &&
		off.type === "Literal" &&
		(off as unknown as { value: unknown }).value === false
	) {
		return new Set();
	}
	const array = asArray(list);
	if (array === undefined) {
		reading.unread(source, list);
		return undefined;
	}
	const imports = helperImports(source);
	const paths = new Set<string>();
	for (const element of array.elements) {
		const call = unwrap(element);
		const bare =
			isNode(call) &&
			call.type === "CallExpression" &&
			(call as unknown as CallExpression).arguments.length === 0;
		const path = bare
			? urls.resolve(source, imports, element)?.path
			: undefined;
		if (path === undefined) {
			reading.unread(
				source,
				(element ?? list) as unknown as AnyNode,
				PRERENDER,
			);
			return undefined;
		}
		paths.add(path);
	}
	return paths;
}

function setsHydrate(source: Source, local: string): boolean {
	return source.program.body.some((statement) => {
		if (statement.type !== "ExpressionStatement") return false;
		const e = statement.expression;
		if (e.type !== "AssignmentExpression") return false;
		const target = staticMember(e.left);
		return (
			target !== undefined &&
			identifierName(target.object) === local &&
			target.property.name === "hydrate"
		);
	});
}

function renderOf(
	module: Source,
	path: string,
	prerendered: ReadonlySet<string>,
	reading: Pick<PageReading, "outside">,
): PageRender | undefined {
	const clientLoader = exportedLocal(module, "clientLoader");
	if (clientLoader !== undefined && setsHydrate(module, clientLoader)) {
		reading.outside(
			module.file,
			`the page ${path}'s clientLoader sets hydrate`,
			"render",
		);
		return undefined;
	}
	if (prerendered.has(path)) return "static";
	if (clientLoader === undefined) return "server";
	return hasExport(module, "loader") ? "server" : "client";
}

type Entry = {
	node: AnyNode;
	path: RoutePath | undefined;
	file: string;
	children: Entry[];
};

export const readSsrPages: PageRule = (root, client, paths, reading) => {
	const config = posix.join(client, PLACES.clientRoutes.path);
	if (!existsSync(join(root, config))) return [];
	const source = parse(root, config);
	const helpers = helperNames(source);
	const urls = new Helpers(root, paths, reading);
	const imports = helperImports(source);
	const declaration = defaultExport(source);
	if (declaration === undefined) return [];
	const unread = (node: AnyNode) => reading.unread(source, node, FORM);

	const entriesOf = (value: unknown): Entry[] => {
		const array = asArray(value);
		if (array === undefined) {
			if (isNode(value)) unread(value);
			return [];
		}
		const out: Entry[] = [];
		for (const element of array.elements) {
			if (!isNode(element)) continue;
			const entry = entryOf(element);
			if (entry !== undefined) out.push(entry);
		}
		return out;
	};

	const entryOf = (value: AnyNode): Entry | undefined => {
		const n = unwrap(value);
		const call =
			isNode(n) && n.type === "CallExpression"
				? (n as unknown as CallExpression)
				: undefined;
		const helper =
			call?.callee.type === "Identifier"
				? helpers.get(call.callee.name)
				: undefined;
		if (call === undefined || helper === undefined) {
			unread(value);
			return undefined;
		}
		const args = [...call.arguments];
		const path =
			helper === "route"
				? urls.resolve(source, imports, args.shift())
				: undefined;
		const file = stringValue(args.shift());
		if (args[0] !== undefined && asObject(args[0]) !== undefined) args.shift();
		const [children, ...rest] = args;
		if (
			(helper === "route" && path === undefined) ||
			file === undefined ||
			rest.length > 0 ||
			(children !== undefined && asArray(children) === undefined)
		) {
			unread(value);
			return undefined;
		}
		return {
			node: value,
			path,
			file,
			children: children === undefined ? [] : entriesOf(children),
		};
	};

	const top = entriesOf(declaration);
	const prerendered = prerenderList(root, client, urls, reading);

	const fileOf = (entry: Entry): string =>
		posix.normalize(posix.join(client, entry.file));

	const moduleOf = (entry: Entry): Source | null => {
		const file = fileOf(entry);
		const at = join(root, file);
		if (!existsSync(at) || !statSync(at).isFile()) {
			reading.unread(source, entry.node);
			return null;
		}
		try {
			return parse(root, file);
		} catch {
			reading.unread(source, entry.node);
			return null;
		}
	};

	const guardOf = (entry: Entry): Access | undefined =>
		reading.accesses.module(fileOf(entry));

	const found: ({
		start: number;
		module: string;
		access?: Access;
		render?: PageRender;
	} & RoutePath)[] = [];
	const visit = (
		entries: readonly Entry[],
		guards: readonly (Access | "unknown")[],
	): void => {
		for (const entry of entries) {
			const own = guardOf(entry);
			const nearest = own ?? guards[guards.length - 1] ?? "anyone";
			const access = nearest === "unknown" ? undefined : nearest;
			if (entry.path !== undefined) {
				const module = moduleOf(entry);
				if (module !== null && !hasDefault(module)) {
					reading.unread(source, entry.node, RESOURCE);
				} else if (module !== null) {
					reading.route(source.file, entry.path.path);
					const render =
						prerendered === undefined
							? undefined
							: renderOf(module, entry.path.path, prerendered, reading);
					found.push({
						start: entry.node.start,
						module: module.file,
						...entry.path,
						...(access === undefined ? {} : { access }),
						...(render === undefined ? {} : { render }),
					});
				}
			}
			visit(entry.children, [...guards, own ?? "unknown"]);
		}
	};
	visit(top, []);

	found.sort((a, b) => a.start - b.start);
	const calls = new PageCalls(root, client, reading);
	return found.map(
		({ name, path, resolved, access, render, module }): ReadPage => {
			const called = calls.of(module);
			return {
				kind: "page",
				name,
				client,
				path,
				reads: [],
				tools: [],
				resolved,
				...(render === undefined ? {} : { render }),
				...(access === undefined ? {} : { access }),
				...(called === undefined ? {} : { calls: called }),
				files: calls.filesOf(module),
			};
		},
	);
};
