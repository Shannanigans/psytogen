import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import type { ImportDeclaration } from "oxc-parser";
import { resolveImport } from "./checker.js";
import { coverer } from "./cover.js";
import { placeUnder } from "./layout.js";
import type { Manifest } from "./manifest.js";
import type { UnreadText } from "./readers/prisma.js";
import { TEST_FILE } from "./readers/shapes.js";
import {
	type AnyNode,
	asCall,
	asObject,
	identifierName,
	isFile,
	parse,
	propertyValue,
	staticMember,
	stringValue,
	walk,
} from "./readers/syntax.js";
import { firstLineOf } from "./readers/walk.js";
import { compareText, isUnder, normalisePath, type Tree } from "./tree.js";
import type { ConfigValue } from "./vocabulary.js";

const EXPORT_FORM =
	'a config value is exported as export const <NAME> = Config.<Kind>("<NAME>")';
const READ_FORM =
	"config is read with readConfig(<export>), an export of the Env provider's env.ts";

const EXPORTED =
	/^export const (\w+) =\s+(?=(?:(?:Config\.option\(\s*)?Config\.(\w+)\(\s*(["'])(\w+)\3,?\s*\))?)/gm;

function readsEnv(node: AnyNode): boolean {
	const member = staticMember(node);
	const object = member?.object as AnyNode | undefined;
	return (
		identifierName(member?.property) === "env" &&
		(identifierName(object) === "process" || object?.type === "MetaProperty")
	);
}

function keylessUses(program: unknown, s: ImportDeclaration): AnyNode[] {
	const factories = new Set<string>();
	for (const x of s.specifiers) {
		if (x.type === "ImportSpecifier" && x.importKind === "type") continue;
		const made =
			x.type === "ImportSpecifier" &&
			/^create[A-Z]/.test(identifierName(x.imported) ?? "");
		if (!made) return [s];
		factories.add(x.local.name);
	}
	if (s.specifiers.length === 0) return [s];
	const called = new Set<unknown>();
	const keyless: AnyNode[] = [];
	const isFactory = (node: unknown) =>
		factories.has(identifierName(node) ?? "");
	walk(program, (node) => {
		const call = node.type === "CallExpression" ? asCall(node) : undefined;
		if (call !== undefined && isFactory(call.callee)) {
			called.add(call.callee);
			const given = asObject(call.arguments[0]);
			const keyed =
				given !== undefined && propertyValue(given, "apiKey") !== undefined;
			if (!keyed) keyless.push(node);
		} else if (
			isFactory(node) &&
			!called.has(node) &&
			(node.start < s.start || node.start > s.end)
		) {
			keyless.push(node);
		}
	});
	return keyless;
}

export function configExports(
	root: string,
	service: string,
):
	| { env: string; secrets: Map<string, boolean>; unread: UnreadText[] }
	| undefined {
	const env = normalisePath(posix.join(service, placeUnder("env", "service")));
	if (!isFile(root, env)) return undefined;
	const provider = readFileSync(join(root, env), "utf8");
	const unread: UnreadText[] = [];
	const secrets = new Map<string, boolean>();
	for (const [line, name = "", kind, , named] of provider.matchAll(EXPORTED)) {
		if (kind !== undefined && named === name) {
			secrets.set(name, kind === "Redacted");
			continue;
		}
		const at = provider.indexOf(line);
		const text = `${EXPORT_FORM}: ${provider.slice(at).split("\n", 1)[0]}`;
		unread.push({ file: env, text });
	}
	return { env, secrets, unread };
}

export function readConfigValues(
	root: string,
	service: string,
	tree: Tree,
	manifest: Manifest,
): { values: ConfigValue[]; unread: UnreadText[] } {
	const found = configExports(root, service);
	if (found === undefined) return { values: [], unread: [] };
	const { env, secrets, unread } = found;
	const readers = new Map<string, Set<string>>(
		[...secrets.keys()].map((name) => [name, new Set<string>()]),
	);
	const cover = coverer(manifest);
	for (const { path, imports } of tree.files) {
		const by = cover(path);
		if (TEST_FILE.test(path) || isUnder(path, posix.dirname(env))) continue;
		if (by?.by === "client") continue;
		const text = readFileSync(join(root, path), "utf8");
		const toEnv = (from: string) => resolveImport(tree, path, from) === env;
		if (!imports.some(toEnv) && !/\.env\b|\bConfig\b|@ai-sdk\//.test(text)) {
			continue;
		}
		const source = parse(root, path);
		const other: AnyNode[] = [];
		for (const s of source.program.body) {
			if (s.type !== "ImportDeclaration" || s.importKind === "type") continue;
			const from = s.source.value;
			if (from.startsWith("@ai-sdk/")) {
				other.push(...keylessUses(source.program, s));
			}
			for (const x of s.specifiers) {
				if (x.type === "ImportSpecifier" && x.importKind === "type") continue;
				const name =
					x.type === "ImportSpecifier"
						? (identifierName(x.imported) ?? stringValue(x.imported))
						: undefined;
				const reader = by?.by === "module" ? by.module : path;
				if (toEnv(from) && name !== undefined) readers.get(name)?.add(reader);
				else if (toEnv(from) || (from === "effect" && name === "Config")) {
					other.push(s);
				}
			}
		}
		walk(source.program, (node) => {
			if (readsEnv(node)) other.push(node);
		});
		const first = other.sort((a, b) => a.start - b.start)[0];
		if (first !== undefined) {
			unread.push({
				file: path,
				text: `${READ_FORM}: ${firstLineOf(source, first)}`,
			});
		}
	}
	const values = [...readers].map(([name, by]) => ({
		name,
		secret: secrets.get(name) === true,
		readBy: [...by].sort(compareText),
	}));
	return { values, unread };
}

type ValueImport = { target: string | undefined; names: string[] };

function valueImports(root: string, tree: Tree, file: string): ValueImport[] {
	return parse(root, file).program.body.flatMap((s) => {
		if (s.type !== "ImportDeclaration" || s.importKind === "type") return [];
		const imported = s.specifiers.filter(
			(x) => !(x.type === "ImportSpecifier" && x.importKind === "type"),
		);
		if (s.specifiers.length > 0 && imported.length === 0) return [];
		const names = imported.flatMap((x) => {
			const name =
				x.type === "ImportSpecifier"
					? (identifierName(x.imported) ?? stringValue(x.imported))
					: undefined;
			return name === undefined ? [] : [name];
		});
		return [{ target: resolveImport(tree, file, s.source.value), names }];
	});
}

export function gatewayConfig(
	root: string,
	service: string,
	tree: Tree,
	manifest: Manifest,
	values: readonly ConfigValue[],
	file: string,
): string[] {
	if (values.length === 0) return [];
	const env = normalisePath(posix.join(service, placeUnder("env", "service")));
	const cover = coverer(manifest);
	const files = new Set(tree.files.map((f) => f.path));
	const named = new Set(values.map((v) => v.name));
	const fromEnv = (imports: readonly ValueImport[]): string[] =>
		imports.flatMap((i) =>
			i.target === env ? i.names.filter((name) => named.has(name)) : [],
		);
	const imports = valueImports(root, tree, file);
	const found = fromEnv(imports);
	for (const { target } of imports) {
		if (target === undefined || target === env || !files.has(target)) continue;
		if (cover(target)?.by !== "module") continue;
		found.push(...fromEnv(valueImports(root, tree, target)));
	}
	return [...new Set(found)].sort(compareText);
}
