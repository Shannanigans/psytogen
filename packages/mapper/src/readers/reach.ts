import type {
	ArrayExpression,
	CallExpression,
	ObjectExpression,
	TaggedTemplateExpression,
} from "oxc-parser";
import type { TableWrite } from "../reading.js";
import { compareText } from "../tree.js";
import { localBinding } from "./origin.js";
import {
	importCandidates,
	isFunction,
	type ParseFile,
	type Reading,
	TEST_FILE,
} from "./shapes.js";
import {
	type AnyNode,
	asArray,
	asCall,
	asObject,
	exportedConstants,
	identifierName,
	isNode,
	listFiles,
	propertyValue,
	type Source,
	staticMember,
	stringValue,
	unwrap,
	walk,
} from "./syntax.js";
import {
	type FileBindings,
	fileBindings,
	type Name,
	namesOf,
	spanRegion,
} from "./walk.js";

export type Reachable = { file: string; node: AnyNode };

export type CodeIndex = {
	sources: Source[];
	byFile: Map<string, Source>;
	functions: Map<string, Map<string, AnyNode>>;
	objects: Map<string, Map<string, ObjectExpression>>;
	imports: Map<string, Map<string, { file: string; name: string }>>;
};

export function indexCode(
	root: string,
	server: string,
	parseFile: ParseFile,
): CodeIndex {
	const files = listFiles(root, server, ["**/*.ts", "**/*.tsx"]).filter(
		(file) => !TEST_FILE.test(file),
	);
	const known = new Set(files);
	const sources = files.map((file) => parseFile(file));
	const index: CodeIndex = {
		sources,
		byFile: new Map(sources.map((s) => [s.file, s])),
		functions: new Map(),
		objects: new Map(),
		imports: new Map(),
	};
	for (const source of index.sources) {
		const own = new Map<string, AnyNode>();
		const objects = new Map<string, ObjectExpression>();
		const imported = new Map<string, { file: string; name: string }>();
		for (const statement of source.program.body) {
			const declaration =
				statement.type === "ExportNamedDeclaration"
					? statement.declaration
					: statement;
			if (
				declaration?.type === "FunctionDeclaration" &&
				declaration.id !== null &&
				declaration.id !== undefined
			) {
				own.set(declaration.id.name, declaration as unknown as AnyNode);
			}
			if (declaration?.type === "VariableDeclaration") {
				for (const d of declaration.declarations) {
					const name = identifierName(d.id);
					const init = unwrap(d.init);
					if (name === undefined) continue;
					if (isFunction(init)) own.set(name, init);
					else if (isNode(init) && init.type === "ObjectExpression") {
						objects.set(name, init as unknown as ObjectExpression);
					}
				}
			}
			if (statement.type !== "ImportDeclaration") continue;
			if (statement.importKind === "type") continue;
			const specifier = statement.source.value;
			if (!specifier.startsWith(".")) continue;
			const file = importCandidates(source.file, specifier).find((c) =>
				known.has(c),
			);
			if (file === undefined) continue;
			for (const s of statement.specifiers) {
				if (s.type !== "ImportSpecifier" || s.importKind === "type") continue;
				const name = identifierName(s.imported) ?? stringValue(s.imported);
				if (name !== undefined) imported.set(s.local.name, { file, name });
			}
		}
		index.functions.set(source.file, own);
		index.objects.set(source.file, objects);
		index.imports.set(source.file, imported);
	}
	return index;
}

const BINDINGS = new WeakMap<Source, FileBindings>();

function bindingsOf(source: Source): FileBindings {
	let found = BINDINGS.get(source);
	if (found === undefined) {
		found = fileBindings(source);
		BINDINGS.set(source, found);
	}
	return found;
}

export function referenceDefault(
	index: CodeIndex,
	file: string,
	name: string,
): string | undefined {
	const source = index.byFile.get(file);
	const call = asCall(initialiserOf(index, file, name));
	const member = staticMember(unwrap(call?.callee));
	const context = identifierName(member?.object);
	const imported =
		context === undefined || source === undefined
			? undefined
			: bindingsOf(source).imports.get(context);
	if (
		imported?.specifier !== "effect" ||
		imported.name !== "Context" ||
		identifierName(member?.property) !== "Reference"
	) {
		return undefined;
	}
	const options = asObject(call?.arguments[1]);
	const value = unwrap(
		options === undefined ? undefined : propertyValue(options, "defaultValue"),
	);
	return isNode(value) && value.type === "ArrowFunctionExpression"
		? identifierName((value as unknown as { body: unknown }).body)
		: undefined;
}

function initialiserOf(index: CodeIndex, file: string, name: string): unknown {
	const source = index.byFile.get(file);
	const declared =
		source === undefined ? undefined : bindingsOf(source).declared.get(name);
	if (declared === undefined || !declared.declarator) return undefined;
	const d = declared.node as unknown as { id: unknown; init?: unknown };
	return identifierName(d.id) === name && isNode(d.init) ? d.init : undefined;
}

function lookupIn(
	index: CodeIndex,
	file: string,
	name: string,
): Reachable | undefined {
	const fn = index.functions.get(file)?.get(name);
	if (fn !== undefined) return { file, node: fn };
	const object = index.objects.get(file)?.get(name);
	return object === undefined
		? undefined
		: { file, node: object as unknown as AnyNode };
}

function resolveName(
	index: CodeIndex,
	file: string,
	name: string,
): Reachable | undefined {
	const own = lookupIn(index, file, name);
	if (own !== undefined) return own;
	const imported = index.imports.get(file)?.get(name);
	return imported === undefined
		? undefined
		: lookupIn(index, imported.file, imported.name);
}

export function resolveCall(
	index: CodeIndex,
	file: string,
	name: string,
): Reachable | undefined {
	const own = index.functions.get(file)?.get(name);
	if (own !== undefined) return { file, node: own };
	const imported = index.imports.get(file)?.get(name);
	if (imported === undefined) return undefined;
	const node = index.functions.get(imported.file)?.get(imported.name);
	return node === undefined ? undefined : { file: imported.file, node };
}

export function reach(
	index: CodeIndex,
	file: string,
	node: unknown,
	visit: (file: string, call: CallExpression) => void,
	seen: Set<AnyNode> = new Set(),
	tagged?: (file: string, node: TaggedTemplateExpression) => void,
	named?: (file: string, name: Name) => void,
): void {
	const parsed = index.byFile.get(file);
	const local = (id: AnyNode & { name: string }): boolean =>
		parsed !== undefined && localBinding(parsed, id.name, id) !== undefined;
	const follow = (name: string): void => {
		const target =
			named === undefined
				? resolveCall(index, file, name)
				: resolveName(index, file, name);
		if (target === undefined || seen.has(target.node)) return;
		seen.add(target.node);
		reach(index, target.file, target.node, visit, seen, tagged, named);
	};
	const source = named !== undefined && isNode(node) ? parsed : undefined;
	walk(node, (n) => {
		if (n.type === "TaggedTemplateExpression") {
			tagged?.(file, n as unknown as TaggedTemplateExpression);
			return;
		}
		if (n.type !== "CallExpression") return;
		const call = n as unknown as CallExpression;
		visit(file, call);
		if (source !== undefined) return;
		const callee = unwrap(call.callee);
		const name = identifierName(callee);
		if (name !== undefined && !local(callee as Name["id"])) follow(name);
	});
	if (source === undefined || named === undefined) return;
	for (const name of namesOf(spanRegion(source, node as AnyNode))) {
		if ("dynamic" in name || local(name.id)) continue;
		named(file, name);
		follow(name.id.name);
	}
}

export function siteKey(file: string, call: { start: number }): string {
	return `${file}\u0000${call.start}`;
}

function passedNames(value: unknown, out: Name["id"][] = []): Name["id"][] {
	const node = unwrap(value);
	if (identifierName(node) !== undefined) {
		out.push(node as Name["id"]);
		return out;
	}
	if (!isNode(node)) return out;
	if (node.type === "SpreadElement") {
		passedNames((node as unknown as { argument: unknown }).argument, out);
	} else if (node.type === "ArrayExpression") {
		for (const element of (node as unknown as ArrayExpression).elements) {
			passedNames(element, out);
		}
	} else if (node.type === "ObjectExpression") {
		for (const property of (node as unknown as ObjectExpression).properties) {
			passedNames(
				property.type === "SpreadElement" ? property : property.value,
				out,
			);
		}
	}
	return out;
}

function registrationInline(source: Source): Name["id"][] {
	const object = asObject(
		exportedConstants(source.program).find(
			(each) => each.name === "registration",
		)?.init,
	);
	if (object === undefined) return [];
	const list = asArray(propertyValue(object, "inline"));
	return list === undefined ? [] : passedNames(list);
}

const OWN_INLINE =
	"an inline projection is listed in its module's registration, inline: [projectX], never in an append's call";

function ownInline(node: AnyNode): boolean {
	if (node.type !== "CallExpression") return false;
	const call = node as unknown as CallExpression;
	if (staticMember(call.callee)?.property.name !== "append") return false;
	return call.arguments.some((argument) => {
		const object = asObject(argument);
		const list =
			object === undefined
				? undefined
				: asArray(propertyValue(object, "inline"));
		return (
			list?.elements.some((element) => element?.type !== "SpreadElement") ===
			true
		);
	});
}

export function inlineSites(index: CodeIndex, reading: Reading): Set<string> {
	const tagged = new Set<string>();
	const collect = (file: string, node: TaggedTemplateExpression) => {
		tagged.add(siteKey(file, node));
	};
	const reached = new Set<AnyNode>();
	for (const source of index.sources) {
		for (const id of registrationInline(source)) {
			const target = resolveCall(index, source.file, id.name);
			if (target === undefined || reached.has(target.node)) continue;
			reached.add(target.node);
			reach(index, target.file, target.node, () => {}, reached, collect);
		}
		walk(source.program, (node) => {
			if (ownInline(node)) reading.unread(source, node, OWN_INLINE);
		});
	}
	return tagged;
}

export function sortWrites(writes: readonly TableWrite[]): TableWrite[] {
	const seen = new Set<string>();
	return [...writes]
		.sort(
			(a, b) =>
				compareText(a.file, b.file) ||
				compareText(a.table, b.table) ||
				compareText(a.op, b.op) ||
				Number(a.inline === true) - Number(b.inline === true) ||
				Number(a.staged === true) - Number(b.staged === true),
		)
		.filter((w) => {
			const key = `${w.file}\u0000${w.table}\u0000${w.op}\u0000${w.inline === true}\u0000${w.staged === true}`;
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		});
}
