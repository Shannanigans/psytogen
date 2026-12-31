import { existsSync, globSync, readFileSync, statSync } from "node:fs";
import { join, posix } from "node:path";
import type {
	ArrayExpression,
	CallExpression,
	Expression,
	ObjectExpression,
	ObjectProperty,
	Program,
	StaticMemberExpression,
} from "oxc-parser";
import { parseSync } from "oxc-parser";
import { compareText } from "../text.js";

export const EXCLUDED_DIRECTORIES: readonly string[] = ["node_modules", "dist"];

export const ENGINE = "@psytogen/flow";

export const RUNTIME = "@psytogen/runtime";

export type AnyNode = { type: string; start: number; end: number };

export function isNode(value: unknown): value is AnyNode {
	return (
		typeof value === "object" &&
		value !== null &&
		typeof (value as { type?: unknown }).type === "string"
	);
}

export function walk(value: unknown, visit: (node: AnyNode) => void): void {
	if (Array.isArray(value)) {
		for (const item of value) walk(item, visit);
		return;
	}
	if (!isNode(value)) return;
	visit(value);
	for (const [key, child] of Object.entries(value)) {
		if (key !== "parent" && typeof child === "object" && child !== null) {
			walk(child, visit);
		}
	}
}

export function unwrap(node: unknown): unknown {
	let current = node;
	while (
		isNode(current) &&
		[
			"ParenthesizedExpression",
			"TSAsExpression",
			"TSSatisfiesExpression",
			"TSNonNullExpression",
		].includes(current.type)
	) {
		current = (current as unknown as { expression: unknown }).expression;
	}
	return current;
}

export function stringValue(node: unknown): string | undefined {
	const n = unwrap(node);
	if (isNode(n) && n.type === "Literal") {
		const value = (n as unknown as { value: unknown }).value;
		if (typeof value === "string") return value;
	}
	return undefined;
}

export function literalText(node: unknown): string | undefined {
	const n = unwrap(node);
	const text = stringValue(n);
	if (text !== undefined) return text;
	if (!isNode(n) || n.type !== "TemplateLiteral") return undefined;
	const t = n as unknown as {
		expressions: unknown[];
		quasis: { value: { cooked: string | null } }[];
	};
	if (t.expressions.length !== 0) return undefined;
	return t.quasis[0]?.value.cooked ?? undefined;
}

export function asCall(node: unknown): CallExpression | undefined {
	const n = unwrap(node);
	return isNode(n) && n.type === "CallExpression"
		? (n as unknown as CallExpression)
		: undefined;
}

export function asObject(node: unknown): ObjectExpression | undefined {
	const n = unwrap(node);
	return isNode(n) && n.type === "ObjectExpression"
		? (n as unknown as ObjectExpression)
		: undefined;
}

export function asArray(node: unknown): ArrayExpression | undefined {
	const n = unwrap(node);
	return isNode(n) && n.type === "ArrayExpression"
		? (n as unknown as ArrayExpression)
		: undefined;
}

export function identifierName(node: unknown): string | undefined {
	const n = unwrap(node);
	return isNode(n) && n.type === "Identifier"
		? (n as unknown as { name: string }).name
		: undefined;
}

export function staticMember(
	node: unknown,
): StaticMemberExpression | undefined {
	return isNode(node) &&
		node.type === "MemberExpression" &&
		!(node as unknown as { computed: boolean }).computed
		? (node as unknown as StaticMemberExpression)
		: undefined;
}

export function keyName(property: ObjectProperty): string | undefined {
	if (property.computed) return undefined;
	return identifierName(property.key) ?? stringValue(property.key);
}

export function propertyValue(
	object: ObjectExpression,
	name: string,
): Expression | undefined {
	for (const p of object.properties) {
		if (p.type === "Property" && keyName(p) === name) return p.value;
	}
	return undefined;
}

export function flagOf(
	object: ObjectExpression,
	key: string,
): boolean | "other" | undefined {
	const value = propertyValue(object, key);
	if (value === undefined) return undefined;
	const read = unwrap(value);
	if (!isNode(read) || read.type !== "Literal") return "other";
	const literal = (read as unknown as { value: unknown }).value;
	return typeof literal === "boolean" ? literal : "other";
}

export function soleFlag(
	node: unknown,
	key: string,
): boolean | "other" | undefined {
	if (node === undefined) return undefined;
	const object = asObject(node);
	const flag =
		object?.properties.length === 1 ? flagOf(object, key) : undefined;
	return flag ?? "other";
}

export type Source = {
	file: string;
	text: string;
	program: Program;
	comments?: readonly { start: number; end: number }[];
};

export function parse(root: string, file: string): Source {
	return parseText(file, readFileSync(join(root, file), "utf8"));
}

export function parseText(file: string, text: string): Source {
	const result = parseSync(file, text);
	const first = result.errors[0];
	if (first !== undefined) {
		throw new Error(`${file}: does not parse: ${first.message}`);
	}
	return {
		file,
		text,
		program: result.program,
		comments: result.comments.map(({ start, end }) => ({ start, end })),
	};
}

export function isFile(root: string, path: string): boolean {
	return (
		statSync(join(root, path), { throwIfNoEntry: false })?.isFile() === true
	);
}

export function listFiles(
	root: string,
	dir: string,
	patterns: readonly string[],
): string[] {
	const base = join(root, dir);
	if (!existsSync(base)) return [];
	const found = globSync(patterns, {
		cwd: base,
		exclude: (name: string) =>
			name
				.split(/[\\/]/)
				.some((segment) => EXCLUDED_DIRECTORIES.includes(segment)),
	});
	return [
		...new Set(found.map((p) => posix.join(dir, p.split("\\").join("/")))),
	]
		.filter((path) => isFile(root, path))
		.sort(compareText);
}

export function exportedConstants(
	program: Program,
): { name: string; init: unknown }[] {
	const found: { name: string; init: unknown }[] = [];
	for (const statement of program.body) {
		if (statement.type !== "ExportNamedDeclaration") continue;
		const declaration = statement.declaration;
		if (declaration?.type !== "VariableDeclaration") continue;
		for (const d of declaration.declarations) {
			const name = identifierName(d.id);
			if (name !== undefined) found.push({ name, init: d.init });
		}
	}
	return found;
}

export function constsOf(source: Source): Map<string, unknown> {
	const consts = new Map<string, unknown>();
	for (const statement of source.program.body) {
		const d =
			statement.type === "ExportNamedDeclaration"
				? statement.declaration
				: statement;
		if (d?.type !== "VariableDeclaration" || d.kind !== "const") continue;
		for (const each of d.declarations) {
			const name = identifierName(each.id);
			if (name !== undefined) consts.set(name, each.init);
		}
	}
	return consts;
}
