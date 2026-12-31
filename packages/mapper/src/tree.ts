import { existsSync, globSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { parseSync } from "oxc-parser";
import {
	type AnyNode,
	identifierName,
	isFile,
	isNode,
	literalText,
	stringValue,
	unwrap,
	walk,
} from "./readers/syntax.js";
import { compareText } from "./text.js";

export type TreeFile = {
	path: string;
	imports: string[];
	unread?: string[];
};

export type TreePackage = {
	name: string;
	dir: string;
	exports: Record<string, string>;
	patterns: { key: string; target: string }[];
	source?: { outDir: string; rootDir: string };
};

export type Tree = {
	root: string;
	files: TreeFile[];
	external: string[];
	packages?: TreePackage[];
	aliased?: string[];
};

export type ReadTreeOptions = {
	include?: readonly string[];
	external?: readonly string[];
	packages?: Readonly<Record<string, string>>;
};

const DEFAULT_INCLUDE: readonly string[] = ["**/*.ts", "**/*.tsx"];
const EXCLUDED_DIRECTORIES: readonly string[] = ["node_modules", "dist"];

export function normalisePath(path: string): string {
	let p = path.split("\\").join("/");
	while (p.startsWith("./")) p = p.slice(2);
	while (p.endsWith("/")) p = p.slice(0, -1);
	return p === "." ? "" : p;
}

export function isUnder(file: string, dir: string): boolean {
	return dir === "" || file === dir || file.startsWith(`${dir}/`);
}

export { compareText } from "./text.js";

export function readImports(path: string, source: string): string[] {
	return importsOf(parseFile(path, source));
}

export function readFileImports(
	path: string,
	source: string,
): { imports: string[]; unread: string[] } {
	const parsed = parseFile(path, source);
	return { imports: importsOf(parsed), unread: unreadLoads(parsed, source) };
}

function parseFile(path: string, source: string): ReturnType<typeof parseSync> {
	const result = parseSync(path, source);
	const first = result.errors[0];
	if (first !== undefined) {
		throw new Error(`${path}: does not parse: ${first.message}`);
	}
	return result;
}

function importsOf(result: ReturnType<typeof parseSync>): string[] {
	const found = new Set<string>();
	for (const i of result.module.staticImports) found.add(i.moduleRequest.value);
	for (const e of result.module.staticExports) {
		for (const entry of e.entries) {
			if (entry.moduleRequest !== null) found.add(entry.moduleRequest.value);
		}
	}
	walk(result.program, (node) => {
		if (node.type !== "ImportExpression" && node.type !== "TSImportType")
			return;
		const specifier = literalText((node as { source?: unknown }).source);
		if (specifier !== undefined) found.add(specifier);
	});
	return [...found].sort(compareText);
}

const NODE_MODULE: readonly string[] = ["module", "node:module"];

const LOADERS: ReadonlySet<string> = new Set([
	"createRequire",
	"Module",
	"default",
]);

function unreadReason(
	node: AnyNode,
	keys: ReadonlySet<unknown>,
): string | undefined {
	const n = node as AnyNode & {
		source?: unknown;
		importKind?: string;
		exportKind?: string;
		specifiers?: {
			type: string;
			importKind?: string;
			imported?: unknown;
			local?: unknown;
		}[];
	};
	const fromNodeModule = NODE_MODULE.includes(literalText(n.source) ?? "");
	switch (n.type) {
		case "ImportExpression":
			if (literalText(n.source) === undefined) return "a computed specifier";
			return fromNodeModule ? "Node's module loader" : undefined;
		case "Identifier":
			return identifierName(n) === "require" && !keys.has(n)
				? "a require"
				: undefined;
		case "TSExternalModuleReference":
			return "a require";
		case "ImportDeclaration":
		case "ExportNamedDeclaration":
		case "ExportAllDeclaration":
			if (!fromNodeModule || n.importKind === "type" || n.exportKind === "type")
				return undefined;
			return n.type === "ExportAllDeclaration" ||
				(n.specifiers ?? []).some(
					(s) =>
						s.importKind !== "type" &&
						(s.type === "ImportDefaultSpecifier" ||
							s.type === "ImportNamespaceSpecifier" ||
							LOADERS.has(
								identifierName(s.imported ?? s.local) ??
									stringValue(s.imported ?? s.local) ??
									"",
							)),
				)
				? "Node's module loader"
				: undefined;
		default:
			return undefined;
	}
}

function lineAt(source: string, at: number): string {
	const start = source.lastIndexOf("\n", at - 1) + 1;
	const end = source.indexOf("\n", at);
	return source.slice(start, end < 0 ? undefined : end).trim();
}

function unreadLoads(
	result: ReturnType<typeof parseSync>,
	source: string,
): string[] {
	const found = new Map<number, string>();
	const keys = new Set<unknown>();
	walk(result.program, (node) => {
		const n = node as AnyNode & {
			computed?: boolean;
			property?: unknown;
			key?: unknown;
		};
		if (n.computed !== true)
			keys.add(n.type === "MemberExpression" ? n.property : n.key);
		const reason = unreadReason(node, keys);
		if (reason === undefined) return;
		const line = source.lastIndexOf("\n", node.start - 1) + 1;
		if (!found.has(line)) found.set(line, reason);
	});
	return [...found]
		.sort(([a], [b]) => a - b)
		.map(
			([at, reason]) =>
				`the layer rule cannot read ${reason}: ${lineAt(source, at)}`,
		);
}

const CONDITIONS: readonly string[] = ["types", "import", "default"];

export function exportTarget(entry: unknown): string | undefined {
	if (typeof entry === "string") return entry;
	if (Array.isArray(entry)) {
		return entry.find((x): x is string => typeof x === "string");
	}
	if (typeof entry !== "object" || entry === null) return undefined;
	for (const condition of CONDITIONS) {
		const value = exportTarget((entry as Record<string, unknown>)[condition]);
		if (value !== undefined) return value;
	}
	return undefined;
}

function stars(text: string): number {
	return text.split("*").length - 1;
}

function exportsOf(
	dir: string,
	exports: unknown,
): Pick<TreePackage, "exports" | "patterns"> {
	const entries: [string, unknown][] =
		typeof exports === "object" &&
		exports !== null &&
		!Array.isArray(exports) &&
		Object.keys(exports).some((k) => k.startsWith("."))
			? Object.entries(exports as Record<string, unknown>)
			: [[".", exports]];
	const out: Record<string, string> = {};
	const patterns: TreePackage["patterns"] = [];
	for (const [key, entry] of entries.sort(([a], [b]) => compareText(a, b))) {
		if (!key.startsWith(".")) continue;
		const target = exportTarget(entry);
		if (target === undefined) continue;
		const resolved = normalisePath(posix.normalize(posix.join(dir, target)));
		const n = stars(key);
		if (n === 0) out[key] = resolved;
		else if (n === 1 && stars(resolved) === 1) {
			patterns.push({ key, target: resolved });
		}
	}
	return { exports: out, patterns };
}

function readPackages(
	root: string,
	packages: Readonly<Record<string, string>>,
): TreePackage[] {
	return Object.entries(packages)
		.sort(([a], [b]) => compareText(a, b))
		.map(([name, directory]) => {
			const dir = normalisePath(directory);
			const file = join(root, dir, "package.json");
			const json: unknown = existsSync(file)
				? JSON.parse(readFileSync(file, "utf8"))
				: {};
			const { exports, patterns } =
				typeof json === "object" && json !== null && "exports" in json
					? exportsOf(dir, (json as { exports: unknown }).exports)
					: { exports: {}, patterns: [] };
			const { outDir, rootDir } = tsconfigOf(root, dir);
			const source =
				outDir === undefined || rootDir === undefined
					? undefined
					: {
							outDir: normalisePath(posix.normalize(posix.join(dir, outDir))),
							rootDir: normalisePath(posix.normalize(posix.join(dir, rootDir))),
						};
			return {
				name,
				dir,
				exports,
				patterns,
				...(source === undefined ? {} : { source }),
			};
		});
}

export function dependenciesOf(
	root: string,
): (file: string) => ReadonlySet<string> {
	const read = new Map<string, ReadonlySet<string>>();
	const at = (dir: string): ReadonlySet<string> => {
		const known = read.get(dir);
		if (known !== undefined) return known;
		const file = join(root, dir, "package.json");
		let found: ReadonlySet<string>;
		if (existsSync(file)) {
			const json = JSON.parse(readFileSync(file, "utf8")) as {
				dependencies?: unknown;
			} | null;
			const listed = json?.dependencies;
			found = new Set(
				typeof listed === "object" && listed !== null
					? Object.keys(listed)
					: [],
			);
		} else {
			found = dir === "" ? new Set() : at(normalisePath(posix.dirname(dir)));
		}
		read.set(dir, found);
		return found;
	};
	return (file) => at(normalisePath(posix.dirname(normalisePath(file))));
}

function property(object: unknown, key: string): unknown {
	const o = unwrap(object);
	if (!isNode(o) || o.type !== "ObjectExpression") return undefined;
	for (const p of (o as unknown as { properties: unknown[] }).properties) {
		if (!isNode(p) || p.type !== "Property") continue;
		const prop = p as unknown as { key: unknown; value: unknown };
		if ((stringValue(prop.key) ?? identifierName(prop.key)) === key) {
			return prop.value;
		}
	}
	return undefined;
}

export function tsconfigOf(
	root: string,
	dir: string,
): { outDir?: string; rootDir?: string } {
	const config = tsconfigObject(join(root, dir, "tsconfig.json"));
	if (config === undefined) return {};
	const options = property(config, "compilerOptions");
	const outDir = stringValue(property(options, "outDir"));
	const rootDir = stringValue(property(options, "rootDir"));
	return {
		...(outDir === undefined ? {} : { outDir }),
		...(rootDir === undefined ? {} : { rootDir }),
	};
}

function tsconfigObject(file: string): unknown {
	if (!existsSync(file)) return undefined;
	const text = readFileSync(file, "utf8").replace(/^\uFEFF/, "");
	const result = parseSync("tsconfig.json.ts", `(${text}\n)`);
	if (result.errors.length > 0) return undefined;
	const [statement] = result.program.body;
	return statement?.type === "ExpressionStatement"
		? statement.expression
		: undefined;
}

function within(...parts: string[]): string | undefined {
	const joined = normalisePath(posix.normalize(posix.join(...parts)));
	return joined === ".." || joined.startsWith("../") || posix.isAbsolute(joined)
		? undefined
		: joined;
}

function statesPaths(
	root: string,
	file: string,
	seen: Set<string> = new Set(),
): boolean {
	if (seen.has(file)) return false;
	seen.add(file);
	const config = tsconfigObject(join(root, file));
	if (config === undefined) return false;
	if (property(property(config, "compilerOptions"), "paths") !== undefined) {
		return true;
	}
	const extended = unwrap(property(config, "extends"));
	const names =
		isNode(extended) && extended.type === "ArrayExpression"
			? (extended as unknown as { elements: unknown[] }).elements.map(
					stringValue,
				)
			: [stringValue(extended)];
	return names.some((name) => {
		if (name === undefined || !/^\.\.?\//.test(name)) return false;
		const named = within(posix.dirname(file), name);
		if (named === undefined) return false;
		const next =
			!existsSync(join(root, named)) && !named.endsWith(".json")
				? `${named}.json`
				: named;
		return statesPaths(root, next, seen);
	});
}

function readAliased(root: string, files: readonly string[]): string[] {
	const dirs = new Set<string>();
	for (const file of files) {
		let dir = posix.dirname(file);
		while (true) {
			const at = dir === "." ? "" : dir;
			if (dirs.has(at)) break;
			dirs.add(at);
			if (at === "") break;
			dir = posix.dirname(at);
		}
	}
	return [...dirs]
		.map((dir) => (dir === "" ? "tsconfig.json" : `${dir}/tsconfig.json`))
		.filter((file) => statesPaths(root, file))
		.sort(compareText);
}

export function readTree(root: string, options: ReadTreeOptions = {}): Tree {
	const include = options.include ?? DEFAULT_INCLUDE;
	const external = [
		...new Set((options.external ?? []).map(normalisePath)),
	].sort(compareText);
	const paths = globSync(include, {
		cwd: root,
		exclude: (name: string) =>
			name
				.split(/[\\/]/)
				.some((segment) => EXCLUDED_DIRECTORIES.includes(segment)),
	});
	const files = [...new Set(paths.map((p) => p.split("\\").join("/")))]
		.filter((path) => !external.some((dir) => isUnder(path, dir)))
		.filter((path) => isFile(root, path))
		.sort(compareText)
		.map((path): TreeFile => {
			const { imports, unread } = readFileImports(
				path,
				readFileSync(join(root, path), "utf8"),
			);
			return unread.length === 0
				? { path, imports }
				: { path, imports, unread };
		});
	const configs = readAliased(
		root,
		files.map((f) => f.path),
	);
	const aliased = configs.length > 0 ? { aliased: configs } : {};
	if (options.packages === undefined)
		return { root, files, external, ...aliased };
	return {
		root,
		files,
		external,
		packages: readPackages(root, options.packages),
		...aliased,
	};
}
