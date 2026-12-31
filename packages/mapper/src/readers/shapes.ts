import { posix } from "node:path";
import type { Sighting, TableRead } from "../reading.js";
import type { Access, StackEntry } from "../vocabulary.js";
import type { AccessReader } from "./access.js";
import type { UnreadText } from "./prisma.js";
import {
	type AnyNode,
	identifierName,
	isNode,
	parse,
	type Source,
	staticMember,
	stringValue,
	unwrap,
} from "./syntax.js";

export type ParseFile = (file: string) => Source;

export class ParseCache {
	private readonly sources = new Map<string, Source>();

	constructor(
		private readonly root: string,
		private readonly server: string,
	) {}

	readonly parse: ParseFile = (file) => {
		if (!file.startsWith(`${this.server}/`)) return parse(this.root, file);
		const cached = this.sources.get(file);
		if (cached !== undefined) return cached;
		const source = parse(this.root, file);
		this.sources.set(file, source);
		return source;
	};
}

export const TEST_FILE = /\.(test|spec)\.tsx?$/;

export const ANY_TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;

export const OTHER_FORMS: readonly string[] = [
	"**/*.js",
	"**/*.jsx",
	"**/*.mjs",
	"**/*.cjs",
	"**/*.mts",
	"**/*.cts",
];

export function isNameChain(node: unknown): boolean {
	if (isNode(node) && node.type === "Identifier") return true;
	const member = staticMember(node);
	return member !== undefined && isNameChain(member.object);
}

export type Guarded = { access?: Access; builder?: string };

export type Handler = {
	surface: string;
	binding: TableRead["binding"];
	file: string;
	node: unknown;
};

export class Reading {
	readonly sightings: Sighting[] = [];
	readonly unresolved: UnreadText[] = [];
	readonly handlers: Handler[] = [];
	readonly stack: StackEntry[] = [];
	readonly mcpServers: {
		file: string;
		tools: { name: string; file: string; service?: unknown }[];
	}[] = [];

	constructor(readonly accesses: AccessReader) {}

	guard(
		names: readonly string[],
		read: readonly (Access | undefined)[],
	): Guarded {
		if (names.length === 0) return {};
		if (read.some((access) => access === undefined)) {
			return { builder: names.join(", ") };
		}
		return { access: read.includes("signed-in") ? "signed-in" : "anyone" };
	}

	procedure(file: string, builder: string | undefined): Guarded {
		if (builder === undefined) return {};
		return this.guard([builder], [this.accesses.procedure(file, builder)]);
	}

	unread(source: Source, node: AnyNode, form?: string): void {
		const text = (
			source.text.slice(node.start, node.end).split(/\r?\n/)[0] ?? ""
		).trimEnd();
		this.unresolved.push({
			file: source.file,
			text: form === undefined ? text : `${form}: ${text}`,
		});
	}
}

export function importCandidates(file: string, specifier: string): string[] {
	const target = posix.normalize(posix.join(posix.dirname(file), specifier));
	return [target, target.replace(/\.js$/, ".ts"), `${target}.ts`];
}

export const FUNCTION_TYPES: readonly string[] = [
	"FunctionDeclaration",
	"FunctionExpression",
	"ArrowFunctionExpression",
];

export function isFunction(node: unknown): node is AnyNode {
	return isNode(node) && FUNCTION_TYPES.includes(node.type);
}

export function isClass(node: unknown): node is AnyNode {
	return (
		isNode(node) &&
		(node.type === "ClassDeclaration" || node.type === "ClassExpression")
	);
}

export type Span = { start: number; end: number };

export function within(inner: Span, outer: Span): boolean {
	return outer.start <= inner.start && inner.end <= outer.end;
}

export function relativeImport(
	source: Source,
	local: string,
	known: (file: string) => boolean,
	types = false,
): { file: string; name: string } | undefined {
	for (const statement of source.program.body) {
		if (statement.type !== "ImportDeclaration") continue;
		for (const s of statement.specifiers) {
			if (s.local.name !== local) continue;
			const specifier = statement.source.value;
			if (
				(!types && statement.importKind === "type") ||
				s.type !== "ImportSpecifier" ||
				(!types && s.importKind === "type") ||
				!specifier.startsWith(".")
			) {
				return undefined;
			}
			const file = importCandidates(source.file, specifier).find(known);
			const name = identifierName(s.imported) ?? stringValue(s.imported);
			return file === undefined || name === undefined
				? undefined
				: { file, name };
		}
	}
	return undefined;
}

export function importedFile(
	source: Source,
	local: string,
	known: (file: string) => boolean,
): string | undefined {
	for (const statement of source.program.body) {
		if (
			statement.type === "ImportDeclaration" &&
			statement.importKind !== "type" &&
			statement.source.value.startsWith(".") &&
			statement.specifiers.some((s) => s.local.name === local)
		)
			return importCandidates(source.file, statement.source.value).find(known);
	}
	return undefined;
}

export type FunctionNode = AnyNode & { params: unknown[] };

export function asFunction(node: unknown): FunctionNode | undefined {
	const n = unwrap(node);
	return isFunction(n) ? (n as FunctionNode) : undefined;
}

export function cachedBy<K, T>(cache: Map<K, T>, key: K, make: () => T): T {
	let value = cache.get(key);
	if (value === undefined) {
		value = make();
		cache.set(key, value);
	}
	return value;
}
