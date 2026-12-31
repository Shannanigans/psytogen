import { posix } from "node:path";
import { BACKEND_LAYOUT, EVALS_DIR, placeUnder } from "../layout.js";
import { compareText } from "../tree.js";
import {
	CALLER_SOURCES,
	type CallerSource,
	type WrittenCaller,
} from "../vocabulary.js";
import { engineOf, FLOW_PACKAGE } from "./flow-calls.js";
import {
	ANY_TEST_FILE,
	isFunction,
	type ParseFile,
	type Span,
	within,
} from "./shapes.js";
import {
	type AnyNode,
	asObject,
	ENGINE,
	identifierName,
	isNode,
	keyName,
	listFiles,
	type Source,
	stringValue,
	unwrap,
	walk,
} from "./syntax.js";
import { declarationOf, fileBindings, lineOf } from "./walk.js";

const KEYS = new Set(["source", "user", "address", "agent", "flow", "outside"]);

const WIDEST = 160;

const SESSION_CALLER =
	"{ source, user: session === null ? undefined : { id: session.user.id, role: session.user.role ?? null }, address }";

type Child = Record<string, unknown>;

const child = (node: unknown, key: string): unknown =>
	isNode(node) ? (node as unknown as Child)[key] : undefined;

function literalsOf(node: unknown): AnyNode[] {
	const value = unwrap(node);
	if (!isNode(value)) return [];
	if (value.type === "ObjectExpression") return [value];
	if (value.type === "ConditionalExpression") {
		return [
			...literalsOf(child(value, "consequent")),
			...literalsOf(child(value, "alternate")),
		];
	}
	return [];
}

function answersOf(fn: AnyNode): AnyNode[] {
	const body = child(fn, "body");
	if (!isNode(body) || body.type !== "BlockStatement") return literalsOf(body);
	const nested: Span[] = [];
	const returned: AnyNode[] = [];
	walk(body, (node) => {
		if (isFunction(node)) nested.push(node);
		if (node.type === "ReturnStatement") returned.push(node);
	});
	return returned
		.filter((r) => !nested.some((f) => within(r, f)))
		.flatMap((r) => literalsOf(child(r, "argument")));
}

function placedIn(source: Source): Set<AnyNode> {
	const engine = engineOf(FLOW_PACKAGE);
	const runs = engine.locals(source, "runService");
	const provides = engine.locals(source, "provideCaller");
	const types = new Set(
		[...fileBindings(source).imports]
			.filter(([, b]) => b.specifier === ENGINE && b.name === "Calling")
			.map(([local]) => local),
	);
	const isCalling = (annotated: unknown): boolean => {
		const type = child(annotated, "typeAnnotation") ?? annotated;
		return types.has(identifierName(child(type, "typeName")) ?? "");
	};
	const placed = new Set<AnyNode>();
	const place = (nodes: readonly AnyNode[]) => {
		for (const node of nodes) placed.add(node);
	};
	walk(source.program, (node) => {
		if (node.type === "CallExpression") {
			const name = identifierName(unwrap(child(node, "callee"))) ?? "";
			const given = child(node, "arguments") as readonly unknown[];
			if (runs.has(name)) place(literalsOf(given[2]));
			if (provides.has(name)) place(literalsOf(given[0]));
		} else if (node.type === "VariableDeclarator") {
			if (isCalling(child(child(node, "id"), "typeAnnotation")))
				place(literalsOf(child(node, "init")));
		} else if (
			node.type === "TSAsExpression" ||
			node.type === "TSSatisfiesExpression"
		) {
			if (isCalling(child(node, "typeAnnotation")))
				place(literalsOf(child(node, "expression")));
		} else if (isFunction(node) && isCalling(child(node, "returnType"))) {
			place(answersOf(node));
		}
	});
	return placed;
}

function inForm(
	source: Source,
	literal: AnyNode,
): { source: CallerSource; as: string | undefined } | false {
	const values = new Map<string, AnyNode>();
	for (const p of asObject(literal)?.properties ?? []) {
		const key = p.type === "Property" ? keyName(p) : undefined;
		if (key === undefined || !KEYS.has(key)) return false;
		values.set(key, (p as unknown as { value: AnyNode }).value);
	}
	const said = stringValue(unwrap(values.get("source")));
	const from = CALLER_SOURCES.find((s) => s === said);
	if (from === undefined || !values.has("user")) return false;
	const names = (["user", "agent", "outside"] as const).flatMap((key) => {
		const value = values.get(key);
		if (value === undefined || identifierName(unwrap(value)) === "undefined")
			return [];
		return [`${key} ${onOneLine(source, value)}`];
	});
	return {
		source: from,
		as: names.length === 0 ? undefined : cut(names.join(", ")),
	};
}

const onOneLine = (source: Source, node: AnyNode): string =>
	source.text
		.slice(node.start, node.end)
		.replace(/\s+/g, " ")
		.replace(/, \}/g, " }");

function sessionCallerOf(source: Source): AnyNode | undefined {
	const declared = declarationOf(source, "callingOf", true);
	const fn = unwrap(child(declared, "init") ?? declared);
	const params = child(fn, "params") as readonly unknown[] | undefined;
	const names = params?.map(identifierName).join();
	const body = unwrap(child(fn, "body"));
	return names === "source,session,address" &&
		isNode(body) &&
		onOneLine(source, body) === SESSION_CALLER
		? body
		: undefined;
}

const cut = (text: string): string =>
	text.length > WIDEST ? `${text.slice(0, WIDEST - 1)}…` : text;

export function readCallers(
	root: string,
	server: string,
	parseFile: ParseFile,
	others: readonly string[],
): WrittenCaller[] {
	const modules = `${posix.join(server, placeUnder("modules", "source"))}/`;
	const offers = posix.join(server, BACKEND_LAYOUT.offers);
	const files = [
		...listFiles(root, server, ["**/*.ts", "**/*.tsx"]).filter(
			(file) => !ANY_TEST_FILE.test(file),
		),
		...others,
	].filter(
		(file) =>
			!file.startsWith(modules) ||
			file.slice(modules.length).split("/")[1] !== EVALS_DIR,
	);
	const found: WrittenCaller[] = [];
	for (const file of new Set(files)) {
		let source: Source;
		try {
			source = parseFile(file);
		} catch (error) {
			if (!others.includes(file)) throw error;
			continue;
		}
		const session = file === offers ? sessionCallerOf(source) : undefined;
		const placed = placedIn(source);
		walk(source.program, (node) => {
			if (node.type !== "ObjectExpression" || node === session) return;
			const at = { file, line: lineOf(source, node.start) };
			const read = inForm(source, node);
			if (read !== false) {
				if (read.as !== undefined)
					found.push({ ...at, source: read.source, as: read.as });
			} else if (placed.has(node)) {
				found.push({ ...at, unread: cut(onOneLine(source, node)) });
			}
		});
	}
	return found.sort((a, b) => compareText(a.file, b.file) || a.line - b.line);
}
