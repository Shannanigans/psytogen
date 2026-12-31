import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { framedMigration, placeOf } from "@psytogen/mapper";
import { parseSync } from "oxc-parser";

export type WriteResult = { written: string[]; skipped: string[] };

function pathProblem(path: string): string | undefined {
	if (path === "") return "an empty path";
	if (path.includes("\\")) return `path "${path}" holds a backslash`;
	if (path.startsWith("/")) return `path "${path}" is absolute`;
	for (const segment of path.split("/")) {
		if (segment === "" || segment === "." || segment === "..") {
			return `path "${path}" has a "${segment}" segment`;
		}
	}
	return undefined;
}

function compare(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

export const framed = (path: string, text: string): string =>
	placeOf(path) === "migration"
		? framedMigration(path.split("/").at(-2) ?? "", text)
		: text;

export function writeTree(
	root: string,
	files: Readonly<Record<string, string>>,
): WriteResult {
	const paths = Object.keys(files).sort(compare);
	for (const path of paths) {
		const problem = pathProblem(path);
		if (problem !== undefined) throw new Error(`cannot write ${problem}`);
	}
	const written: string[] = [];
	const skipped: string[] = [];
	for (const path of paths) {
		const target = join(root, ...path.split("/"));
		mkdirSync(dirname(target), { recursive: true });
		try {
			writeFileSync(target, framed(path, files[path] ?? ""), { flag: "wx" });
			written.push(path);
		} catch (error) {
			const code = (error as { code?: unknown }).code;
			if (code === "EEXIST" || code === "EISDIR") {
				skipped.push(path);
				continue;
			}
			throw error;
		}
	}
	return { written, skipped };
}

export type InsertOutcome = "inserted" | "present" | "replaced" | "absent";

const TOKEN = /[0-9]+|[^0-9]/g;

const isDigits = (token: string) => token >= "0" && token <= "9";

export function compareModuleNames(a: string, b: string): number {
	const left = a.match(TOKEN) ?? [];
	const right = b.match(TOKEN) ?? [];
	for (let i = 0; i < Math.min(left.length, right.length); i++) {
		const x = left[i] as string;
		const y = right[i] as string;
		if (x === y) continue;
		const xDigits = isDigits(x[0] as string);
		const yDigits = isDigits(y[0] as string);
		if (xDigits && yDigits) {
			if (x.length !== y.length) return x.length - y.length;
			return compare(x, y);
		}
		if (xDigits !== yDigits) return xDigits ? -1 : 1;
		const lower = compare(x.toLowerCase(), y.toLowerCase());
		if (lower !== 0) return lower;
		return x === x.toUpperCase() ? -1 : 1;
	}
	return left.length - right.length;
}

const SOURCE = /\bfrom (["'])([^"']*)\1;?$/;

const SPECIFIER = /^([A-Za-z_$][A-Za-z0-9_$]*),$/;

function compareSources(a: string, b: string): number {
	const rank = (source: string) =>
		source.startsWith(".") ? 2 : /^[a-z]+:/.test(source) ? 0 : 1;
	return rank(a) - rank(b) || compareModuleNames(a, b);
}

function importsAbove(
	lines: readonly string[],
	index: number,
): { start: number; source: string }[] {
	const found: { start: number; source: string }[] = [];
	let at = index - 1;
	while (at >= 0) {
		const line = lines[at] as string;
		const source = SOURCE.exec(line)?.[2];
		if (source === undefined) break;
		if (line.startsWith("import ")) {
			found.unshift({ start: at, source });
			at--;
			continue;
		}
		if (!line.startsWith("}")) break;
		let open = at - 1;
		while (open >= 0 && !(lines[open] as string).startsWith("import ")) {
			open--;
		}
		if (open < 0) break;
		found.unshift({ start: open, source });
		at = open - 1;
	}
	return found;
}

export function sortImports(text: string): string {
	const lines = text.split("\n");
	const first = lines.findIndex((line) => line.startsWith("import "));
	if (first < 0) return text;
	const statements: { lines: string[]; source: string }[] = [];
	let at = first;
	while (at < lines.length) {
		const opening = lines[at] as string;
		if (!opening.startsWith("import ") || /^import "[^"]*";$/.test(opening)) {
			break;
		}
		let end = at;
		while (end < lines.length && !SOURCE.test(lines[end] as string)) end++;
		const source = SOURCE.exec(lines[end] ?? "")?.[2];
		if (source === undefined) break;
		statements.push({ lines: lines.slice(at, end + 1), source });
		at = end + 1;
	}
	const places = statements.flatMap((statement, index) =>
		statement.source.startsWith(".") ? [index] : [],
	);
	const sorted = places
		.map((index) => statements[index] as (typeof statements)[number])
		.sort((a, b) => compareSources(a.source, b.source));
	const order = [...statements];
	places.forEach((index, k) => {
		order[index] = sorted[k] as (typeof statements)[number];
	});
	return [
		...lines.slice(0, first),
		...order.flatMap((statement) => statement.lines),
		...lines.slice(at),
	].join("\n");
}

const unformatted = (line: string): string =>
	line.trim().replace(/[,;]$/, "").replaceAll("'", '"');

function placeAfter(
	lines: readonly string[],
	index: number,
	follows: string,
): number | undefined {
	const wanted = unformatted(follows);
	const at = lines.findIndex((l, i) => i < index && unformatted(l) === wanted);
	if (at < 0) return undefined;
	if (!follows.endsWith("({")) return at + 1;
	const end = lines.findIndex(
		(l, i) => i > at && i < index && /^\}\);?$/.test(l),
	);
	return end < 0 ? undefined : end + 1;
}

function placement(
	lines: readonly string[],
	index: number,
	block: readonly string[],
): number {
	const first = (block[0] as string).trim();
	const last = (block[block.length - 1] as string).trim();
	const source = first.startsWith("import ")
		? SOURCE.exec(last)?.[2]
		: undefined;
	if (source !== undefined) {
		let end = index;
		while (end > 0 && (lines[end - 1] as string).trim() === "") end--;
		const run = importsAbove(lines, end);
		const type = first.startsWith("import type ");
		for (const other of run) {
			const order = compareSources(other.source, source);
			if (order > 0 || (type && order === 0)) return other.start;
		}
		return run.length > 0 ? end : index;
	}
	const name = block.length === 1 ? SPECIFIER.exec(first)?.[1] : undefined;
	if (name !== undefined) {
		let start = index;
		while (start > 0 && SPECIFIER.test((lines[start - 1] as string).trim())) {
			start--;
		}
		for (let i = start; i < index; i++) {
			const other = SPECIFIER.exec((lines[i] as string).trim())?.[1] as string;
			if (compareModuleNames(other, name) > 0) return i;
		}
	}
	return index;
}

function holds(lines: readonly string[], block: readonly string[]): boolean {
	const wanted = block.map(unformatted);
	for (let i = 0; i + wanted.length <= lines.length; i++) {
		if (
			wanted.every((line, j) => unformatted(lines[i + j] as string) === line)
		) {
			return true;
		}
	}
	return false;
}

export function leadOf(line: string): string | undefined {
	return /^- [^:]+:/.exec(line.trim())?.[0];
}

const isItem = (line: string) => line.startsWith("- ");

const continues = (line: string) =>
	/^\s/.test(line) && line.trim() !== "" && !line.trim().startsWith("- ");

function bulletsLed(
	lines: readonly string[],
	index: number,
	lead: string,
): { start: number; end: number }[] {
	let top = index;
	while (top > 0) {
		const above = lines[top - 1] as string;
		if (above.trim() !== "" && !/^\s/.test(above) && !isItem(above)) break;
		top--;
	}
	const items: { start: number; end: number }[] = [];
	for (let i = top; i < index; i++) {
		if (leadOf(lines[i] as string) !== lead) continue;
		let end = i + 1;
		while (end < index && continues(lines[end] as string)) end++;
		items.push({ start: i, end });
		i = end - 1;
	}
	return items;
}

export function lineEnding(text: string): "\r\n" | "\n" {
	return /\r?\n/.exec(text)?.[0] === "\r\n" ? "\r\n" : "\n";
}

export function linesOf(text: string): string[] {
	return text.split(/\r?\n/);
}

export const holdsOnce = (text: string | undefined, mark: string): boolean =>
	text !== undefined &&
	text.split(/\r?\n/).filter((line) => line.trim() === mark).length === 1;

export const listed = (root: string, directory: string): string[] =>
	existsSync(join(root, directory))
		? readdirSync(join(root, directory), { withFileTypes: true })
				.filter((entry) => entry.isDirectory())
				.map((entry) => entry.name)
				.sort()
		: [];

export const ENV_EXAMPLE = ".env.example";

export type Variable = {
	readonly name: string;
	readonly lines: readonly string[];
};

function assigns(text: string, name: string): boolean {
	const line = new RegExp(
		`^\\s*#?\\s*${name.replace(/[^A-Za-z0-9_]/g, "\\$&")}=`,
	);
	return linesOf(text).some((each) => line.test(each));
}

export function addVariable(
	file: string,
	variable: Variable,
): "inserted" | "present" | "absent" {
	if (!existsSync(file) || !statSync(file).isFile()) return "absent";
	const text = readFileSync(file, "utf8");
	if (assigns(text, variable.name)) return "present";
	const ending = lineEnding(text);
	const lead = text === "" || /\r?\n$/.test(text) ? "" : ending;
	writeFileSync(
		file,
		`${text}${lead}${variable.lines.map((line) => `${line}${ending}`).join("")}`,
	);
	return "inserted";
}

export function addVariables(
	root: string,
	variables: readonly Variable[],
): { written: boolean; byHand: string[] } {
	const file = join(root, ENV_EXAMPLE);
	const outcomes = variables.map((variable) => addVariable(file, variable));
	const absent = variables.filter((_, i) => outcomes[i] === "absent");
	return {
		written: outcomes.includes("inserted"),
		byHand:
			absent.length === 0
				? []
				: [
						`add by hand to ${ENV_EXAMPLE} (no such file):`,
						...absent.flatMap((variable) =>
							variable.lines.map((line) => `  ${line}`),
						),
					],
	};
}

export function withVariables<
	T extends { written: string[]; byHand?: string[] | undefined },
>(root: string, result: T, variables: readonly Variable[]): T {
	const added = addVariables(root, variables);
	const byHand = [...(result.byHand ?? []), ...added.byHand];
	return {
		...result,
		written:
			added.written && !result.written.includes(ENV_EXAMPLE)
				? [...result.written, ENV_EXAMPLE].sort(compare)
				: result.written,
		...(byHand.length > 0 ? { byHand } : {}),
	};
}

export type Key = {
	readonly kind:
		| "property"
		| "declared"
		| "imported"
		| "element"
		| "called"
		| "model"
		| "settled";
	readonly names: readonly string[];
	readonly from?: string | undefined;
	readonly within?: string | undefined;
};

export const by = {
	property: (name: string, within?: string): Key => ({
		kind: "property",
		names: [name],
		within,
	}),
	declared: (identifier: string): Key => ({
		kind: "declared",
		names: [identifier],
	}),
	imported: (names: readonly string[], from: string): Key => ({
		kind: "imported",
		names,
		from,
	}),
	element: (...names: string[]): Key => ({ kind: "element", names }),
	called: (name: string): Key => ({ kind: "called", names: [name] }),
	model: (...names: string[]): Key => ({ kind: "model", names }),
};

export class Unparsable extends Error {}

type Node = {
	type: string;
	start: number;
	end: number;
	[field: string]: unknown;
};

function isNode(value: unknown): value is Node {
	return (
		typeof value === "object" &&
		value !== null &&
		typeof (value as { type?: unknown }).type === "string"
	);
}

function walk(value: unknown, visit: (node: Node) => void): void {
	if (Array.isArray(value)) {
		for (const item of value) walk(item, visit);
		return;
	}
	if (!isNode(value)) return;
	visit(value);
	for (const [field, child] of Object.entries(value)) {
		if (field !== "parent" && typeof child === "object" && child !== null) {
			walk(child, visit);
		}
	}
}

function unwrap(node: unknown): unknown {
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
		current = current.expression;
	}
	return current;
}

function stringOf(node: unknown): string | undefined {
	const n = unwrap(node);
	return isNode(n) && n.type === "Literal" && typeof n.value === "string"
		? n.value
		: undefined;
}

function nameOf(node: unknown): string | undefined {
	const n = unwrap(node);
	return isNode(n) && n.type === "Identifier" && typeof n.name === "string"
		? n.name
		: undefined;
}

function keyNameOf(node: Node): string | undefined {
	if (node.computed === true) return undefined;
	return nameOf(node.key) ?? stringOf(node.key);
}

type Parsed = {
	body: readonly Node[];
	comments: readonly {
		type: string;
		value: string;
		start: number;
		end: number;
	}[];
};

const parsedFiles = new Map<string, Parsed>();

const isJson = (path: string): boolean => path.endsWith(".json");

const isScript = (path: string): boolean =>
	/\.(tsx|jsx|ts|mts|cts|js|mjs|cjs)$/.test(path);

function parsedOf(path: string, text: string): Parsed {
	const cached = parsedFiles.get(`${path}\0${text}`);
	if (cached !== undefined) return cached;
	const result = parseSync(
		isScript(path) ? path : `${path}.ts`,
		isJson(path) ? `(${text}\n)` : text,
	);
	const first = result.errors[0];
	if (first !== undefined) {
		throw new Unparsable(
			`${path} does not parse, so its keys cannot be read: ${first.message}`,
		);
	}
	const parsed: Parsed = {
		body: result.program.body as unknown as readonly Node[],
		comments: result.comments,
	};
	if (parsedFiles.size >= 64) {
		parsedFiles.delete(parsedFiles.keys().next().value as string);
	}
	parsedFiles.set(`${path}\0${text}`, parsed);
	return parsed;
}

function around(
	parsed: Parsed,
	anchor: string,
	wanted: (node: Node) => boolean,
): { node: Node; mark: Parsed["comments"][number] } | undefined {
	const marks = parsed.comments.filter(
		(comment) => comment.value.trim() === `psytogen:${anchor}`,
	);
	const [mark, ...more] = marks;
	if (mark === undefined || more.length > 0) return undefined;
	let found: Node | undefined;
	walk(parsed.body, (node) => {
		if (
			wanted(node) &&
			node.start < mark.start &&
			mark.end <= node.end &&
			(found === undefined || node.end - node.start < found.end - found.start)
		) {
			found = node;
		}
	});
	return found === undefined ? undefined : { node: found, mark };
}

const containerOf = (parsed: Parsed, anchor: string): Node | undefined =>
	around(parsed, anchor, (node) =>
		[
			"ObjectExpression",
			"ArrayExpression",
			"TSInterfaceBody",
			"TSTypeLiteral",
		].includes(node.type),
	)?.node;

const partedByCommas = (node: Node): readonly unknown[] | undefined =>
	[node.properties, node.elements, node.arguments, node.specifiers].find(
		(items) => Array.isArray(items),
	);

function commaAbove(text: string, path: string, anchor: string): string {
	const parsed = parsedOf(path, text);
	const found = around(
		parsed,
		anchor,
		(node) => partedByCommas(node) !== undefined,
	);
	if (found === undefined) return text;
	const { node, mark } = found;
	const above = (partedByCommas(node) ?? []).findLast(
		(item): item is Node => isNode(item) && item.end <= mark.start,
	);
	if (above === undefined) return text;
	const shift = isJson(path) ? 1 : 0;
	const between = text.slice(above.end - shift, mark.start - shift);
	const parted = [...between.matchAll(/,/g)].some(
		({ index }) =>
			!parsed.comments.some(
				({ start, end }) =>
					start <= above.end + index && above.end + index < end,
			),
	);
	if (parted) return text;
	const at = above.end - shift;
	return `${text.slice(0, at)},${text.slice(at)}`;
}

function sameCode(path: string, a: string, b: string): boolean {
	const code = (text: string) =>
		JSON.stringify(parsedOf(path, text).body, (key, value) =>
			["start", "end", "raw"].includes(key)
				? undefined
				: typeof value === "bigint"
					? `${value}n`
					: value,
		);
	return a === b || code(a) === code(b);
}

function objectNamed(parsed: Parsed, identifier: string): Node | undefined {
	for (const statement of parsed.body) {
		const declaration =
			statement.type === "ExportNamedDeclaration"
				? statement.declaration
				: undefined;
		if (!isNode(declaration)) continue;
		if (
			declaration.type === "TSInterfaceDeclaration" &&
			nameOf(declaration.id) === identifier &&
			isNode(declaration.body)
		) {
			return declaration.body;
		}
		if (declaration.type !== "VariableDeclaration") continue;
		for (const each of Array.isArray(declaration.declarations)
			? declaration.declarations
			: []) {
			if (!isNode(each) || nameOf(each.id) !== identifier) continue;
			let value = unwrap(each.init);
			if (isNode(value) && value.type === "ArrowFunctionExpression") {
				value = unwrap(value.body);
			}
			if (isNode(value) && value.type === "CallExpression") {
				const [first] = Array.isArray(value.arguments) ? value.arguments : [];
				value = unwrap(first);
			}
			if (isNode(value) && value.type === "ObjectExpression") return value;
		}
	}
	return undefined;
}

function memberNames(container: Node): string[] {
	const members =
		container.type === "ObjectExpression"
			? container.properties
			: container.type === "TSInterfaceBody"
				? container.body
				: container.members;
	return (Array.isArray(members) ? members : [])
		.filter(
			(member): member is Node =>
				isNode(member) &&
				["Property", "TSPropertySignature", "TSMethodSignature"].includes(
					member.type,
				),
		)
		.flatMap((member) => keyNameOf(member) ?? []);
}

function objectNames(node: Node): string[] {
	const names: string[] = [];
	for (const property of Array.isArray(node.properties)
		? node.properties
		: []) {
		if (!isNode(property)) continue;
		if (property.type === "SpreadElement") {
			const spread = nameOf(property.argument);
			if (spread !== undefined) names.push(spread);
		} else if (
			property.type === "Property" &&
			["name", "path"].includes(keyNameOf(property) ?? "")
		) {
			const name = stringOf(property.value);
			if (name !== undefined) names.push(name);
		}
	}
	return names;
}

function memberCalled(node: unknown): string | undefined {
	const call = unwrap(node);
	if (!isNode(call) || call.type !== "CallExpression") return undefined;
	const callee = unwrap(call.callee);
	if (!isNode(callee) || callee.type !== "MemberExpression") return undefined;
	if (callee.computed === true) return undefined;
	const object = nameOf(callee.object);
	const member = nameOf(callee.property);
	return object === undefined || member === undefined
		? undefined
		: `${object}.${member}`;
}

function elementNames(element: unknown): string[] {
	const node = unwrap(element);
	if (!isNode(node)) return [];
	if (node.type === "SpreadElement") {
		const spread = nameOf(node.argument);
		return spread === undefined ? [] : [spread];
	}
	const named = (...names: (string | undefined)[]) =>
		names.filter((name): name is string => name !== undefined);
	if (node.type === "CallExpression") {
		const [first] = Array.isArray(node.arguments) ? node.arguments : [];
		const argument = unwrap(first);
		return [
			...named(
				nameOf(node.callee),
				stringOf(argument),
				memberCalled(node),
				memberCalled(argument),
			),
			...(isNode(argument) && argument.type === "ObjectExpression"
				? objectNames(argument)
				: []),
		];
	}
	if (node.type === "ObjectExpression") return objectNames(node);
	return named(nameOf(node), stringOf(node));
}

function exportedNames(parsed: Parsed): string[] {
	const names: string[] = [];
	for (const statement of parsed.body) {
		if (statement.type !== "ExportNamedDeclaration") continue;
		const declaration = statement.declaration;
		if (isNode(declaration)) {
			if (declaration.type === "VariableDeclaration") {
				for (const each of Array.isArray(declaration.declarations)
					? declaration.declarations
					: []) {
					const name = isNode(each) ? nameOf(each.id) : undefined;
					if (name !== undefined) names.push(name);
				}
			} else {
				const name = nameOf(declaration.id);
				if (name !== undefined) names.push(name);
			}
		}
		if (statement.source === null || statement.source === undefined) {
			for (const specifier of Array.isArray(statement.specifiers)
				? statement.specifiers
				: []) {
				const name = isNode(specifier)
					? (nameOf(specifier.exported) ?? stringOf(specifier.exported))
					: undefined;
				if (name !== undefined) names.push(name);
			}
		}
	}
	return names;
}

function boundFrom(parsed: Parsed, from: string): string[] {
	return parsed.body
		.filter(
			(statement) =>
				statement.type === "ImportDeclaration" &&
				stringOf(statement.source) === from,
		)
		.flatMap((statement) =>
			(Array.isArray(statement.specifiers) ? statement.specifiers : []).flatMap(
				(specifier) =>
					isNode(specifier) ? (nameOf(specifier.local) ?? []) : [],
			),
		);
}

function sourcesOf(parsed: Parsed, name: string): string[] {
	return parsed.body.flatMap((statement) => {
		if (statement.type !== "ImportDeclaration") return [];
		const source = stringOf(statement.source);
		const binds = (
			Array.isArray(statement.specifiers) ? statement.specifiers : []
		).some(
			(specifier) => isNode(specifier) && nameOf(specifier.local) === name,
		);
		return binds && source !== undefined ? [source] : [];
	});
}

function calledNames(parsed: Parsed): string[] {
	const names: string[] = [];
	walk(parsed.body, (node) => {
		if (node.type !== "ExpressionStatement") return;
		let call = unwrap(node.expression);
		if (
			isNode(call) &&
			(call.type === "AwaitExpression" || call.type === "YieldExpression")
		) {
			call = unwrap(call.argument);
		}
		if (isNode(call) && call.type === "CallExpression") {
			const name = nameOf(call.callee);
			if (name !== undefined) names.push(name);
		}
	});
	return names;
}

export function modelsOf(
	text: string,
): { readonly name: string; readonly table?: string }[] {
	const models: { name: string; table?: string }[] = [];
	let open: { name: string; table?: string } | undefined;
	for (const line of linesOf(text)) {
		const code = line.replace(/\/\/.*$/, "").trim();
		const opening = /^model\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{/.exec(code);
		if (opening !== null) {
			open = { name: opening[1] as string };
			models.push(open);
			continue;
		}
		if (open === undefined) continue;
		const map = /^@@map\(\s*(?:name:\s*)?"([^"]*)"/.exec(code);
		if (map !== null) open.table = map[1] as string;
		if (code.startsWith("}")) open = undefined;
	}
	return models;
}

export function keyFound(
	text: string,
	path: string,
	anchor: string,
	key: Key,
): boolean {
	if (key.kind === "settled") return true;
	if (key.kind === "model") {
		const held = modelsOf(text).map((model) => model.name);
		return key.names.every((name) => held.includes(name));
	}
	const parsed = parsedOf(path, text);
	const found = (() => {
		switch (key.kind) {
			case "property": {
				const container =
					(key.within === undefined
						? undefined
						: objectNamed(parsed, key.within)) ?? containerOf(parsed, anchor);
				return container === undefined || container.type === "ArrayExpression"
					? []
					: memberNames(container);
			}
			case "element": {
				const container = containerOf(parsed, anchor);
				return container?.type === "ArrayExpression" &&
					Array.isArray(container.elements)
					? container.elements.flatMap(elementNames)
					: [];
			}
			case "declared":
				return exportedNames(parsed);
			case "imported":
				return boundFrom(parsed, key.from ?? "");
			case "called":
				return calledNames(parsed);
		}
	})();
	return key.names.every((name) => found.includes(name));
}

export type Value = string | readonly string[] | null;

function valueIn(node: unknown): Value {
	const text = stringOf(node);
	if (text !== undefined) return text;
	const n = unwrap(node);
	if (isNode(n) && n.type === "ArrayExpression" && Array.isArray(n.elements)) {
		const strings = n.elements.map(stringOf);
		return strings.every((each) => each !== undefined)
			? (strings as string[])
			: null;
	}
	return null;
}

function fieldsOf(node: Node): ReadonlyMap<string, Value> {
	const fields = new Map<string, Value>();
	for (const property of Array.isArray(node.properties)
		? node.properties
		: []) {
		if (!isNode(property) || property.type !== "Property") continue;
		const name = keyNameOf(property);
		if (name !== undefined) fields.set(name, valueIn(property.value));
	}
	return fields;
}

export type Declaration = {
	readonly identifier: string;
	readonly callee: string | undefined;
	readonly fields: ReadonlyMap<string, Value>;
};

export function declarationsOf(text: string, path: string): Declaration[] {
	const parsed = parsedOf(path, text);
	const exported = new Set(exportedNames(parsed));
	const found: Declaration[] = [];
	for (const statement of parsed.body) {
		const declaration =
			statement.type === "ExportNamedDeclaration"
				? statement.declaration
				: statement;
		if (!isNode(declaration) || declaration.type !== "VariableDeclaration") {
			continue;
		}
		for (const each of Array.isArray(declaration.declarations)
			? declaration.declarations
			: []) {
			if (!isNode(each)) continue;
			const identifier = nameOf(each.id);
			if (identifier === undefined || !exported.has(identifier)) continue;
			const init = unwrap(each.init);
			if (!isNode(init)) continue;
			if (init.type === "ObjectExpression") {
				found.push({ identifier, callee: undefined, fields: fieldsOf(init) });
			} else if (init.type === "CallExpression") {
				const callee = unwrap(init.callee);
				const name =
					nameOf(callee) ??
					(isNode(callee) && callee.type === "MemberExpression"
						? nameOf(callee.property)
						: undefined);
				const [first] = Array.isArray(init.arguments) ? init.arguments : [];
				const argument = unwrap(first);
				found.push({
					identifier,
					callee: name,
					fields:
						isNode(argument) && argument.type === "ObjectExpression"
							? fieldsOf(argument)
							: new Map(),
				});
			}
		}
	}
	return found;
}

export function servicePathOf(text: string, path: string): string | undefined {
	let declarations: Declaration[];
	try {
		declarations = declarationsOf(text, path);
	} catch (error) {
		if (error instanceof Unparsable) return undefined;
		throw error;
	}
	const service = declarations.find(
		(each) => each.identifier === "service" && each.callee === undefined,
	);
	const value = service?.fields.get("path");
	return typeof value === "string" ? value : undefined;
}

function shownValue(value: Value | undefined): string {
	if (value === undefined) return "none";
	if (value === null) return "a value in another form";
	if (typeof value === "string") return `"${value}"`;
	return `[${value.map((each) => `"${each}"`).join(", ")}]`;
}

export function fieldsDiffer(
	file: string,
	found: Declaration,
	wanted: Readonly<Record<string, string | readonly string[]>>,
): string | undefined {
	for (const [field, value] of Object.entries(wanted)) {
		const held = found.fields.get(field);
		const same =
			typeof value === "string"
				? held === value
				: Array.isArray(held) &&
					held.length === value.length &&
					held.every((each, i) => each === value[i]);
		if (!same) {
			return `${file} declares ${found.identifier} with the ${field} ${shownValue(held)}, not ${shownValue(value)}`;
		}
	}
	return undefined;
}

export function propertyOf(
	text: string,
	path: string,
	anchor: string,
	name: string,
	within?: string,
): Value | undefined {
	const parsed = parsedOf(path, text);
	const container =
		(within === undefined ? undefined : objectNamed(parsed, within)) ??
		containerOf(parsed, anchor);
	if (container?.type !== "ObjectExpression") return undefined;
	return fieldsOf(container).get(name);
}

export function propertyLeadOf(
	text: string,
	path: string,
	anchor: string,
	name: string,
	within?: string,
): string | undefined {
	const parsed = parsedOf(path, text);
	const container =
		(within === undefined ? undefined : objectNamed(parsed, within)) ??
		containerOf(parsed, anchor);
	if (container?.type !== "ObjectExpression") return undefined;
	const property = (
		Array.isArray(container.properties) ? container.properties : []
	).find(
		(each): each is Node =>
			isNode(each) && each.type === "Property" && keyNameOf(each) === name,
	);
	let value = unwrap(property?.value);
	while (isNode(value)) {
		if (value.type === "CallExpression") value = unwrap(value.callee);
		else if (value.type === "MemberExpression") value = unwrap(value.object);
		else return nameOf(value);
	}
	return undefined;
}

export function stringsCalled(
	text: string,
	path: string,
	callee: string,
): string[] {
	const found: string[] = [];
	walk(parsedOf(path, text).body, (node) => {
		if (node.type !== "CallExpression") return;
		const called = unwrap(node.callee);
		const name =
			nameOf(called) ??
			(isNode(called) && called.type === "MemberExpression"
				? nameOf(called.property)
				: undefined);
		const [first] = Array.isArray(node.arguments) ? node.arguments : [];
		const value = stringOf(first);
		if (name === callee && value !== undefined) found.push(value);
	});
	return found;
}

export function literalsOf(
	text: string,
	path: string,
	name: string,
	field: string,
): string[] | undefined {
	const aliases = new Map<string, unknown>();
	for (const statement of parsedOf(path, text).body) {
		const declared =
			statement.type === "ExportNamedDeclaration" &&
			isNode(statement.declaration)
				? statement.declaration
				: statement;
		const alias = nameOf(declared.id);
		if (
			declared.type === "TSTypeAliasDeclaration" &&
			alias !== undefined &&
			!isNode(declared.typeParameters)
		) {
			aliases.set(alias, declared.typeAnnotation);
		}
	}
	const read = (
		type: unknown,
		seen: readonly string[],
	): string[] | undefined => {
		if (!isNode(type)) return undefined;
		if (type.type === "TSUnionType") {
			const found: string[] = [];
			for (const member of Array.isArray(type.types) ? type.types : []) {
				const each = read(member, seen);
				if (each === undefined) return undefined;
				found.push(...each);
			}
			return found;
		}
		if (type.type === "TSTypeReference") {
			const named = nameOf(type.typeName);
			if (
				named === undefined ||
				isNode(type.typeArguments) ||
				seen.includes(named) ||
				!aliases.has(named)
			) {
				return undefined;
			}
			return read(aliases.get(named), [...seen, named]);
		}
		if (type.type !== "TSTypeLiteral") return undefined;
		const signature = (Array.isArray(type.members) ? type.members : []).find(
			(each): each is Node =>
				isNode(each) &&
				each.type === "TSPropertySignature" &&
				keyNameOf(each) === field,
		);
		const annotation = signature?.typeAnnotation;
		const stated = isNode(annotation) ? annotation.typeAnnotation : undefined;
		const value =
			isNode(stated) && stated.type === "TSLiteralType"
				? stringOf(stated.literal)
				: undefined;
		return value === undefined ? undefined : [value];
	};
	return aliases.has(name) ? read(aliases.get(name), [name]) : undefined;
}

export function propertiesOf(
	text: string,
	path: string,
	name: string,
): { name: string; optional: boolean }[] | undefined {
	const found: unknown[] = [];
	let schema: Map<string, unknown> | undefined;
	for (const statement of parsedOf(path, text).body) {
		const declared =
			statement.type === "ExportNamedDeclaration" &&
			isNode(statement.declaration)
				? statement.declaration
				: statement;
		if (declared.type === "VariableDeclaration") {
			for (const each of declared.declarations as unknown[]) {
				if (!isNode(each) || nameOf(each.id) !== name) continue;
				if (schema !== undefined) return undefined;
				schema = structOf(each.init);
				if (schema === undefined) return undefined;
			}
			continue;
		}
		if (nameOf(declared.id) !== name) continue;
		const heritage = declared.extends;
		const type = declared.typeAnnotation;
		found.push(
			isNode(declared.typeParameters)
				? undefined
				: declared.type === "TSInterfaceDeclaration"
					? Array.isArray(heritage) && heritage.length > 0
						? undefined
						: isNode(declared.body)
							? declared.body.body
							: undefined
					: declared.type === "TSTypeAliasDeclaration" &&
							isNode(type) &&
							type.type === "TSTypeLiteral"
						? type.members
						: undefined,
		);
	}
	if (schema !== undefined) {
		return [...schema].map(([key, value]) => ({
			name: key,
			optional: /^optional(Key)?$/.test(schemaCallOf(value)?.name ?? ""),
		}));
	}
	const [members] = found;
	if (found.length !== 1 || !Array.isArray(members)) return undefined;
	const properties: { name: string; optional: boolean }[] = [];
	for (const member of members) {
		if (!isNode(member) || member.type !== "TSPropertySignature") {
			return undefined;
		}
		const key = keyNameOf(member);
		if (key === undefined) return undefined;
		properties.push({ name: key, optional: member.optional === true });
	}
	return properties;
}

function schemaCallOf(
	value: unknown,
): { name: string; argument: unknown } | undefined {
	const call = unwrap(value);
	if (!isNode(call) || call.type !== "CallExpression") return undefined;
	const { callee } = call;
	if (!isNode(callee) || callee.type !== "MemberExpression") return undefined;
	const called = nameOf(callee.property);
	return nameOf(callee.object) === "Schema" && called !== undefined
		? { name: called, argument: (call.arguments as unknown[])[0] }
		: undefined;
}

const structOf = (value: unknown): Map<string, unknown> | undefined => {
	const call = schemaCallOf(value);
	return call?.name === "Struct" ? writtenOut(call.argument) : undefined;
};

function writtenOut(value: unknown): Map<string, unknown> | undefined {
	const object = unwrap(value);
	if (!isNode(object) || object.type !== "ObjectExpression") return undefined;
	const properties = new Map<string, unknown>();
	for (const each of Array.isArray(object.properties)
		? object.properties
		: []) {
		if (!isNode(each) || each.type !== "Property") return undefined;
		const key = keyNameOf(each);
		if (key === undefined) return undefined;
		properties.set(key, each.value);
	}
	return properties;
}

function flowOptionsOf(
	text: string,
	path: string,
): Map<string, unknown> | undefined {
	const calls: Node[] = [];
	walk(parsedOf(path, text).body, (node) => {
		if (node.type === "CallExpression" && nameOf(node.callee) === "flow") {
			calls.push(node);
		}
	});
	const [call, ...more] = calls;
	if (call === undefined || more.length > 0) return undefined;
	return writtenOut(
		Array.isArray(call.arguments) ? call.arguments[2] : undefined,
	);
}

export function versionOf(text: string, path: string): string | undefined {
	return stringOf(flowOptionsOf(text, path)?.get("version"));
}

export function reactsTo(text: string, path: string): string[] | undefined {
	const options = flowOptionsOf(text, path);
	if (options?.has("on") !== true) {
		return importedFrom(text, path, "ReactionInput").length === 0
			? []
			: undefined;
	}
	const on = unwrap(options.get("on"));
	if (!isNode(on) || !Array.isArray(on.elements) || on.elements.length === 0) {
		return undefined;
	}
	const kinds = on.elements.map(stringOf);
	return kinds.every((kind) => kind !== undefined) ? kinds : undefined;
}

export function waitsOf(
	text: string,
	path: string,
): { name: string; answer: string }[] | undefined {
	const options = flowOptionsOf(text, path);
	if (options === undefined) return undefined;
	if (!options.has("waits")) return [];
	const waits = writtenOut(options.get("waits"));
	if (waits === undefined) return undefined;
	const listed: { name: string; answer: string }[] = [];
	for (const [name, value] of waits) {
		const answer = stringOf(writtenOut(value)?.get("answer"));
		if (answer === undefined) return undefined;
		listed.push({ name, answer });
	}
	return listed;
}

export function exportsOf(text: string, path: string): string[] {
	return exportedNames(parsedOf(path, text));
}

export function exportsUnread(text: string, path: string): boolean {
	return parsedOf(path, text).body.some((statement) => {
		if (statement.type === "ExportAllDeclaration") return true;
		if (statement.type !== "ExportNamedDeclaration") return false;
		if (statement.source !== null && statement.source !== undefined) {
			return true;
		}
		const declaration = statement.declaration;
		return (
			isNode(declaration) &&
			declaration.type === "VariableDeclaration" &&
			Array.isArray(declaration.declarations) &&
			declaration.declarations.some(
				(each) => !isNode(each) || nameOf(each.id) === undefined,
			)
		);
	});
}

export function importedFrom(
	text: string,
	path: string,
	name: string,
): string[] {
	return sourcesOf(parsedOf(path, text), name);
}

function calledFrom(
	text: string,
	path: string,
): { name: string; from: string }[] {
	const parsed = parsedOf(path, text);
	const bound = new Map<string, { name: string; from: string }>();
	const called: { name: string; from: string }[] = [];
	for (const statement of parsed.body) {
		const from = stringOf(statement.source);
		if (
			from === undefined ||
			!from.startsWith(".") ||
			statement.importKind === "type" ||
			statement.exportKind === "type"
		)
			continue;
		if (statement.type === "ExportAllDeclaration") {
			called.push({ name: "*", from });
			continue;
		}
		for (const specifier of Array.isArray(statement.specifiers)
			? statement.specifiers
			: []) {
			if (
				!isNode(specifier) ||
				specifier.importKind === "type" ||
				specifier.exportKind === "type"
			)
				continue;
			const local = nameOf(specifier.local) ?? stringOf(specifier.local);
			if (local === undefined) continue;
			if (statement.type === "ExportNamedDeclaration") {
				called.push({ name: local, from });
			} else if (statement.type === "ImportDeclaration") {
				const name =
					specifier.type === "ImportSpecifier"
						? (nameOf(specifier.imported) ?? stringOf(specifier.imported))
						: "*";
				if (name !== undefined) bound.set(local, { name, from });
			}
		}
	}
	const rootOf = (value: unknown): unknown => {
		let at = unwrap(value);
		while (isNode(at) && at.type === "MemberExpression") at = unwrap(at.object);
		return at;
	};
	walk(parsed.body, (node) => {
		if (node.type !== "CallExpression") return;
		const values = Array.isArray(node.arguments) ? node.arguments : [];
		for (const value of [node.callee, ...values]) {
			const local = nameOf(rootOf(value));
			const found = local === undefined ? undefined : bound.get(local);
			if (found !== undefined && !called.includes(found)) called.push(found);
		}
	});
	return called;
}

export function insertLine(
	text: string,
	anchor: string,
	line: string | readonly string[],
	key?: Key,
	path?: string,
	follows?: string,
):
	| { outcome: "inserted" | "replaced"; text: string }
	| { outcome: "present" | "absent" } {
	const ending = lineEnding(text);
	const marks = [
		`// psytogen:${anchor}`,
		`<!-- psytogen:${anchor} -->`,
		`{/* psytogen:${anchor} */}`,
		`# psytogen:${anchor}`,
	];
	const at = linesOf(text).flatMap((l, i) =>
		marks.includes(l.trim()) ? [i] : [],
	);
	const [index, ...more] = at;
	if (index === undefined || more.length > 0) return { outcome: "absent" };
	if (key !== undefined && keyFound(text, path ?? "file.ts", anchor, key)) {
		return { outcome: "present" };
	}
	const code =
		path !== undefined && (isScript(path) || isJson(path)) ? path : undefined;
	const lines = linesOf(
		code === undefined ? text : commaAbove(text, code, anchor),
	);
	const block = typeof line === "string" ? [line.trim()] : [...line];
	if (block.length === 0) throw new Error("an empty block");
	const indent = /^\s*/.exec(lines[index] as string)?.[0] ?? "";
	const lead = leadOf(block[0] as string);
	if ((lines[index] as string).trim() === marks[1] && lead !== undefined) {
		const items = bulletsLed(lines, index, lead);
		const [first] = items;
		if (first !== undefined) {
			const wanted = block.map((l) => l.trim());
			const same =
				items.length === 1 &&
				first.end - first.start === wanted.length &&
				wanted.every((l, j) => (lines[first.start + j] as string).trim() === l);
			if (same) return { outcome: "present" };
			for (const item of [...items].reverse()) {
				lines.splice(item.start, item.end - item.start);
			}
			lines.splice(first.start, 0, ...block.map((l) => `${indent}${l}`));
			return { outcome: "replaced", text: lines.join(ending) };
		}
	}
	if (key === undefined && holds(lines, block)) return { outcome: "present" };
	const position =
		(follows === undefined ? undefined : placeAfter(lines, index, follows)) ??
		placement(lines, index, block);
	lines.splice(position, 0, ...block.map((l) => `${indent}${l}`));
	const inserted = lines.join(ending);
	if (code !== undefined) {
		try {
			parsedOf(code, inserted);
		} catch (error) {
			if (!(error instanceof Unparsable)) throw error;
			throw new Unparsable(
				`${code} holds no place at its psytogen:${anchor} for the lines to insert there: the file would not parse with them`,
			);
		}
	}
	return { outcome: "inserted", text: inserted };
}

export function insertAtAnchor(
	file: string,
	anchor: string,
	line: string | readonly string[],
	key?: Key,
	follows?: string,
): InsertOutcome {
	if (!existsSync(file) || !statSync(file).isFile()) return "absent";
	const result = insertLine(
		readFileSync(file, "utf8"),
		anchor,
		line,
		key,
		file,
		follows,
	);
	if (result.outcome === "inserted" || result.outcome === "replaced") {
		writeFileSync(file, result.text);
	}
	return result.outcome;
}

export type Served = { readonly anchor: string; readonly key: Key };

export type PlannedInsertion = {
	readonly file: string;
	readonly anchor: string;
	readonly lines: string | readonly string[];
	readonly mark?: string | undefined;
	readonly key?: Key | undefined;
	readonly usedBy?: readonly Served[] | undefined;
	readonly follows?: string | undefined;
};

export function joinedImport(
	held: string | undefined,
	anchor: string,
	names: string | readonly string[],
	source: string,
): { anchor: string; lines: string[]; key: Key } {
	const each = typeof names === "string" ? [names] : [...names];
	const key = by.imported(each, source);
	return held !== undefined &&
		linesOf(held).some((line) => line.trim() === `// psytogen:${anchor}`)
		? { anchor, lines: each.map((name) => `${name},`), key }
		: {
				anchor: "imports",
				lines: [
					"import {",
					...[...each].sort(compareModuleNames).map((name) => `\t${name},`),
					`\t// psytogen:${anchor}`,
					`} from "${source}";`,
				],
				key,
			};
}

export function joinedImports(
	file: string,
	held: string | undefined,
	anchor: string,
	names: readonly (readonly [name: string, usedBy: readonly Served[]])[],
	source: string,
): {
	file: string;
	anchor: string;
	lines: string[];
	key: Key;
	usedBy: Served[];
}[] {
	if (names.length === 0) return [];
	const block = joinedImport(
		held,
		anchor,
		names.map(([name]) => name),
		source,
	);
	return block.anchor === anchor
		? names.map(([name, usedBy]) => ({
				file,
				...joinedImport(held, anchor, name, source),
				usedBy: [...usedBy],
			}))
		: [{ file, ...block, usedBy: names.flatMap(([, usedBy]) => usedBy) }];
}

export function shownOf<T extends PlannedInsertion>(
	insertion: T,
): Omit<T, "key" | "usedBy" | "follows"> {
	const { key: _key, usedBy: _usedBy, follows: _follows, ...shown } = insertion;
	return shown;
}

export type KeyReader = {
	text(file: string): string | undefined;
	has(file: string, anchor: string, key: Key): boolean;
	holds(file: string, written: string): boolean;
	declaration(file: string, identifier: string): Declaration | undefined;
	declarations(file: string): Declaration[];
	property(
		file: string,
		anchor: string,
		name: string,
		within?: string,
	): Value | undefined;
	lead(
		file: string,
		anchor: string,
		name: string,
		within?: string,
	): string | undefined;
	called(file: string, callee: string): string[];
	importsOf(file: string, name: string): string[];
	calledFrom(file: string): { name: string; from: string }[];
	models(file: string): { readonly name: string; readonly table?: string }[];
};

export function readerOf(
	command: string,
	root: string,
	pending: Readonly<Record<string, string>> = {},
): KeyReader {
	const text = (file: string): string | undefined => {
		const target = join(root, ...file.split("/"));
		if (existsSync(target) && statSync(target).isFile()) {
			return readFileSync(target, "utf8");
		}
		return Object.hasOwn(pending, file) ? pending[file] : undefined;
	};
	const read = <T>(file: string, none: T, reading: (held: string) => T): T => {
		const held = text(file);
		if (held === undefined) return none;
		try {
			return reading(held);
		} catch (error) {
			if (error instanceof Unparsable) {
				throw new Error(
					`${command} is refused, nothing written: ${error.message}`,
				);
			}
			throw error;
		}
	};
	return {
		text,
		has: (file, anchor, key) =>
			read(file, false, (held) => keyFound(held, file, anchor, key)),
		holds: (file, written) =>
			read(file, false, (held) => sameCode(file, held, written)),
		declaration: (file, identifier) =>
			read(file, undefined, (held) =>
				declarationsOf(held, file).find(
					(each) => each.identifier === identifier,
				),
			),
		declarations: (file) =>
			read(file, [], (held) => declarationsOf(held, file)),
		property: (file, anchor, name, within) =>
			read(file, undefined, (held) =>
				propertyOf(held, file, anchor, name, within),
			),
		lead: (file, anchor, name, within) =>
			read(file, undefined, (held) =>
				propertyLeadOf(held, file, anchor, name, within),
			),
		called: (file, callee) =>
			read(file, [], (held) => stringsCalled(held, file, callee)),
		importsOf: (file, name) =>
			read(file, [], (held) => importedFrom(held, file, name)),
		calledFrom: (file) => read(file, [], (held) => calledFrom(held, file)),
		models: (file) => read(file, [], (held) => modelsOf(held)),
	};
}

export const SETTLED: Key = { kind: "settled", names: [] };

export function wantedOf<T extends PlannedInsertion>(
	reader: KeyReader,
	planned: readonly T[],
): T[] {
	return planned.map((insertion) =>
		insertion.usedBy === undefined ||
		insertion.usedBy.length === 0 ||
		insertion.usedBy.some(
			(block) => !reader.has(insertion.file, block.anchor, block.key),
		)
			? insertion
			: { ...insertion, key: SETTLED },
	);
}

export function markOf(
	insertion: Pick<PlannedInsertion, "file" | "anchor" | "mark">,
): string {
	if (insertion.mark !== undefined) return insertion.mark;
	if (insertion.file.endsWith(".md")) {
		return `<!-- psytogen:${insertion.anchor} -->`;
	}
	return /\.ya?ml$/.test(insertion.file)
		? `# psytogen:${insertion.anchor}`
		: `// psytogen:${insertion.anchor}`;
}

export function checkAnchors(
	command: string,
	root: string,
	files: Readonly<Record<string, string>>,
	planned: readonly PlannedInsertion[],
): void {
	const texts = new Map<string, string | undefined>();
	const textOf = (file: string): string | undefined => {
		if (texts.has(file)) return texts.get(file);
		const target = join(root, ...file.split("/"));
		const text =
			existsSync(target) && statSync(target).isFile()
				? readFileSync(target, "utf8")
				: files[file];
		texts.set(file, text);
		return text;
	};
	const problems: string[] = [];
	for (const insertion of planned) {
		const text = textOf(insertion.file);
		let result: ReturnType<typeof insertLine>;
		try {
			result =
				text === undefined
					? ({ outcome: "absent" } as const)
					: insertLine(
							text,
							insertion.anchor,
							insertion.lines,
							insertion.key,
							insertion.file,
						);
		} catch (error) {
			if (error instanceof Unparsable) {
				throw new Error(
					`${command} is refused, nothing written: ${error.message}`,
				);
			}
			throw error;
		}
		if (result.outcome === "absent") {
			const problem = `${insertion.file} holds no single ${markOf(insertion)}`;
			if (!problems.includes(problem)) problems.push(problem);
		} else if (result.outcome === "inserted" || result.outcome === "replaced") {
			texts.set(insertion.file, result.text);
		}
	}
	if (problems.length > 0) {
		throw new Error(
			`${command} is refused, nothing written: ${problems.join("; ")}`,
		);
	}
}
