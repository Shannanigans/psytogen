import type {
	ArrayExpression,
	CallExpression,
	ObjectExpression,
} from "oxc-parser";
import { coverer } from "../cover.js";
import { localBinding } from "./origin.js";
import {
	cachedBy,
	FUNCTION_TYPES,
	importCandidates,
	type Span,
	within,
} from "./shapes.js";
import {
	type AnyNode,
	asCall,
	ENGINE,
	identifierName,
	isNode,
	parse,
	type Source,
	staticMember,
	stringValue,
	unwrap,
	walk,
} from "./syntax.js";
import type { UnitInput } from "./unit.js";

export type Engine = {
	locals: (source: Source, name: string) => Set<string>;
	owns: (source: Source, binding: ImportBinding) => boolean;
};

export function declarationOf(
	source: Source,
	name: string,
	exported: boolean,
): AnyNode | undefined {
	for (const statement of source.program.body) {
		const isExport = statement.type === "ExportNamedDeclaration";
		if (exported && !isExport) continue;
		const declaration = isExport ? statement.declaration : statement;
		if (
			declaration?.type === "FunctionDeclaration" &&
			declaration.id?.name === name
		) {
			return declaration as unknown as AnyNode;
		}
		if (
			declaration?.type === "VariableDeclaration" &&
			declaration.kind === "const"
		) {
			for (const d of declaration.declarations) {
				if (identifierName(d.id) === name && isNode(d.init)) return d.init;
			}
		}
	}
	return undefined;
}

export function topLevelCallee(
	source: Source,
	call: CallExpression,
): string | undefined {
	const callee = unwrap(call.callee);
	const name = identifierName(callee);
	return name === undefined ||
		localBinding(source, name, callee as Span) !== undefined
		? undefined
		: name;
}

function flowCallsIn(
	engine: Engine,
	source: Source,
	node: unknown,
): CallExpression[] {
	const flows = engine.locals(source, "flow");
	const found: CallExpression[] = [];
	if (flows.size === 0) return found;
	walk(node, (n) => {
		if (n.type !== "CallExpression") return;
		const call = n as unknown as CallExpression;
		const callee = topLevelCallee(source, call);
		if (callee !== undefined && flows.has(callee)) found.push(call);
	});
	return found;
}

export type WalkCode = {
	isKnown: (file: string) => boolean;
	parsed: (file: string) => Source;
	bindingsOf: (source: Source) => FileBindings;
	packages: readonly string[];
	entries: ReadonlyMap<string, string>;
	engine: Engine;
};

export type Region = {
	source: Source;
	holds: (node: Span) => boolean;
	node?: AnyNode;
};

export function spanRegion(source: Source, span: Span): Region {
	return {
		source,
		holds: (node) => within(node, span),
		...(isNode(span) ? { node: span } : {}),
	};
}

export type ImportBinding = {
	specifier: string;
	form: "named" | "default" | "namespace";
	name?: string;
	typeOnly: boolean;
};

export type Declared = {
	node: AnyNode;
	read?: AnyNode;
	declarator: boolean;
	stop?: string;
};

export type FileBindings = {
	imports: Map<string, ImportBinding>;
	declared: Map<string, Declared>;
	exported: Map<string, string>;
	reexported: Map<string, ImportBinding & { name: string }>;
};

function boundNames(pattern: unknown, out: string[] = []): string[] {
	if (!isNode(pattern)) return out;
	const p = pattern as AnyNode & {
		name?: string;
		left?: unknown;
		argument?: unknown;
		properties?: { type: string; value?: unknown; argument?: unknown }[];
		elements?: unknown[];
	};
	if (p.type === "Identifier" && p.name !== undefined) out.push(p.name);
	else if (p.type === "AssignmentPattern") boundNames(p.left, out);
	else if (p.type === "RestElement") boundNames(p.argument, out);
	else if (p.type === "ObjectPattern") {
		for (const property of p.properties ?? []) {
			boundNames(
				property.type === "RestElement" ? property.argument : property.value,
				out,
			);
		}
	} else if (p.type === "ArrayPattern") {
		for (const element of p.elements ?? []) boundNames(element, out);
	}
	return out;
}

function specifierName(node: unknown): string | undefined {
	return identifierName(node) ?? stringValue(node);
}

export function fileBindings(source: Source): FileBindings {
	const bindings: FileBindings = {
		imports: new Map(),
		declared: new Map(),
		exported: new Map(),
		reexported: new Map(),
	};
	for (const statement of source.program.body as unknown as AnyNode[]) {
		const s = statement as AnyNode & {
			importKind?: string;
			exportKind?: string;
			source?: { value: string } | null;
			specifiers?: {
				type: string;
				local: unknown;
				imported?: unknown;
				exported?: unknown;
				importKind?: string;
				exportKind?: string;
			}[];
			declaration?: AnyNode | null;
		};
		if (s.type === "ImportDeclaration") {
			for (const sp of s.specifiers ?? []) {
				const local = identifierName(sp.local);
				if (local === undefined) continue;
				const name =
					sp.type === "ImportSpecifier"
						? specifierName(sp.imported)
						: undefined;
				bindings.imports.set(local, {
					specifier: s.source?.value ?? "",
					form:
						sp.type === "ImportSpecifier"
							? "named"
							: sp.type === "ImportDefaultSpecifier"
								? "default"
								: "namespace",
					...(name === undefined ? {} : { name }),
					typeOnly: s.importKind === "type" || sp.importKind === "type",
				});
			}
			continue;
		}
		if (s.type === "ExportNamedDeclaration") {
			for (const sp of s.specifiers ?? []) {
				const alias = specifierName(sp.exported);
				const local = specifierName(sp.local);
				if (alias === undefined || local === undefined) continue;
				if (s.source !== null && s.source !== undefined) {
					bindings.reexported.set(alias, {
						specifier: s.source.value,
						form: "named",
						name: local,
						typeOnly: s.exportKind === "type" || sp.exportKind === "type",
					});
				} else bindings.exported.set(alias, local);
			}
		}
		const exported = s.type === "ExportNamedDeclaration";
		const d = (
			exported || s.type === "ExportDefaultDeclaration" ? s.declaration : s
		) as
			| (AnyNode & {
					id?: unknown;
					kind?: unknown;
					declarations?: { id: unknown; init?: unknown }[];
			  })
			| null
			| undefined;
		if (d === null || d === undefined) continue;
		if (d.type === "TSEnumDeclaration") {
			const name = identifierName(d.id);
			if (name === undefined) continue;
			bindings.declared.set(name, { node: d, declarator: false });
			if (exported) bindings.exported.set(name, name);
		}
		if (d.type === "TSModuleDeclaration" && d.kind !== "global") {
			let id = d.id;
			while (isNode(id) && id.type === "TSQualifiedName") {
				id = (id as AnyNode & { left?: unknown }).left;
			}
			const name = identifierName(id);
			if (name === undefined) continue;
			bindings.declared.set(name, {
				node: d,
				declarator: false,
				stop: "a namespace declaration",
			});
			if (exported) bindings.exported.set(name, name);
		}
		if (d.type === "FunctionDeclaration" || d.type === "ClassDeclaration") {
			const name = identifierName(d.id);
			if (name === undefined) continue;
			bindings.declared.set(name, { node: d, read: d, declarator: false });
			if (exported) bindings.exported.set(name, name);
			else if (s.type === "ExportDefaultDeclaration") {
				bindings.exported.set("default", name);
			}
		}
		if (d.type === "VariableDeclaration") {
			for (const declarator of d.declarations ?? []) {
				const read = isNode(declarator.init) ? declarator.init : undefined;
				for (const name of boundNames(declarator.id)) {
					bindings.declared.set(name, {
						node: declarator as unknown as AnyNode,
						...(read === undefined ? {} : { read }),
						declarator: true,
					});
					if (exported) bindings.exported.set(name, name);
				}
			}
		}
	}
	return bindings;
}

function isData(node: unknown): boolean {
	const n = unwrap(node);
	if (!isNode(n)) return false;
	if (n.type === "Literal") return true;
	if (n.type === "TemplateLiteral") {
		return (
			(n as unknown as { expressions: unknown[] }).expressions.length === 0
		);
	}
	if (n.type === "ArrayExpression") {
		return (n as unknown as ArrayExpression).elements.every(
			(e) => e === null || isData(e),
		);
	}
	if (n.type === "ObjectExpression") {
		return (n as unknown as ObjectExpression).properties.every(
			(p) =>
				p.type === "Property" &&
				!p.computed &&
				!p.method &&
				p.kind === "init" &&
				isData(p.value),
		);
	}
	return false;
}

export function moduleFiles({ root, tree, manifest }: UnitInput) {
	const coverOf = coverer(manifest);
	const moduleOf = (file: string) => {
		const cover = coverOf(file);
		return cover?.by === "module" ? cover.module : undefined;
	};
	const sources = new Map<string, Source>();
	const bindings = new Map<string, FileBindings>();
	const sourceOf = (file: string) =>
		cachedBy(sources, file, () => parse(root, file));
	const bindingsOf = (file: string) =>
		cachedBy(bindings, file, () => fileBindings(sourceOf(file)));
	const files = tree.files.map((f) => f.path);
	return {
		files: files.filter((f) => f.endsWith(".ts") && moduleOf(f) !== undefined),
		moduleOf,
		sourceOf,
		bindingsOf,
	};
}

export const exportOf = (
	b: FileBindings,
	local: string | undefined,
	from: string,
) => {
	const i = local === undefined ? undefined : b.imports.get(local);
	return i?.specifier === from && i.form === "named" && !i.typeOnly
		? i.name
		: undefined;
};

export const flowExport = (b: FileBindings, local: string | undefined) =>
	exportOf(b, local, ENGINE);

export function eachExportCall(
	source: Source,
	b: FileBindings,
	from: string,
	visit: (call: Call, name: string, bound: string | undefined) => void,
): void {
	const boundBy = new Map<unknown, string>();
	for (const [name, d] of b.declared) {
		if (d.declarator) boundBy.set(asCall(d.read), name);
	}
	walk(source.program, (node) => {
		const name = exportOf(b, identifierName((node as Call).callee), from);
		if (node.type !== "CallExpression" || name === undefined) return;
		visit(node as Call, name, boundBy.get(node));
	});
}

type Call = AnyNode & Record<string, unknown>;

export function namespaceCalls(
	program: unknown,
	b: FileBindings,
	from: string,
	name: string,
): AnyNode[] {
	const found: AnyNode[] = [];
	walk(program, (node) => {
		if (node.type !== "CallExpression") return;
		const member = staticMember((node as Call).callee);
		const imported = b.imports.get(identifierName(member?.object) ?? "");
		if (
			imported?.form === "namespace" &&
			imported.specifier === from &&
			identifierName(member?.property) === name
		) {
			found.push(node);
		}
	});
	return found;
}

type Followed = { source: Source; node: AnyNode; label: string };

export type Resolution = { follow: Followed } | { stop: string } | undefined;

export type IsRead = (source: Source, node: Span) => boolean;

/** It reads the file's top level alone: ask `localBinding` first, or a local is missed. */
export function nameResolution(
	code: WalkCode,
	source: Source,
	name: string,
	isRead: IsRead,
): Resolution {
	const bindings = code.bindingsOf(source);
	const imported = bindings.imports.get(name);
	if (imported !== undefined) {
		return importedResolution(code, source, imported, isRead, new Set());
	}
	const declared = bindings.declared.get(name);
	return declared === undefined
		? undefined
		: declaredResolution(code, source, name, declared, isRead);
}

function importedResolution(
	code: WalkCode,
	source: Source,
	binding: ImportBinding,
	isRead: IsRead,
	seen: Set<string>,
): Resolution {
	const { specifier } = binding;
	if (code.engine.owns(source, binding)) return undefined;
	if (!specifier.startsWith(".")) {
		if (
			!code.packages.some(
				(p) => specifier === p || specifier.startsWith(`${p}/`),
			)
		) {
			return undefined;
		}
		const entry =
			binding.form === "named" && !binding.typeOnly
				? code.entries.get(specifier)
				: undefined;
		if (entry === undefined || !code.isKnown(entry)) {
			return { stop: `the workspace package ${specifier}` };
		}
		return exportedResolution(
			code,
			code.parsed(entry),
			binding.name ?? "",
			isRead,
			seen,
		);
	}
	if (binding.typeOnly) return { stop: "a type-only import used as a value" };
	if (binding.form === "default") {
		return { stop: `a default import of ${specifier}` };
	}
	if (binding.form === "namespace") {
		return { stop: `a namespace import of ${specifier}` };
	}
	const file = importCandidates(source.file, specifier).find(code.isKnown);
	if (file === undefined) {
		return { stop: `a file the reader does not read: ${specifier}` };
	}
	return exportedResolution(
		code,
		code.parsed(file),
		binding.name ?? "",
		isRead,
		seen,
	);
}

function exportedResolution(
	code: WalkCode,
	target: Source,
	name: string,
	isRead: IsRead,
	seen: Set<string>,
): Resolution {
	const missing = { stop: `${name} is not declared in ${target.file}` };
	const key = `${target.file}\u0000${name}`;
	if (seen.has(key)) return missing;
	seen.add(key);
	const bindings = code.bindingsOf(target);
	const again = bindings.reexported.get(name);
	if (again !== undefined) {
		return importedResolution(code, target, again, isRead, seen);
	}
	const local = bindings.exported.get(name);
	if (local === undefined) {
		const starred = starGiving(code, target, name);
		return starred === undefined
			? missing
			: exportedResolution(code, code.parsed(starred), name, isRead, seen);
	}
	const declared = bindings.declared.get(local);
	if (declared !== undefined) {
		return declaredResolution(code, target, local, declared, isRead);
	}
	const imported = bindings.imports.get(local);
	return imported === undefined
		? missing
		: importedResolution(code, target, imported, isRead, seen);
}

function starGiving(
	code: WalkCode,
	target: Source,
	name: string,
): string | undefined {
	if (name === "default") return undefined;
	const starred = (source: Source): string[] => {
		const files: string[] = [];
		for (const s of source.program.body) {
			if (s.type !== "ExportAllDeclaration") continue;
			if (s.exported !== null || s.exportKind === "type") continue;
			if (!s.source.value.startsWith(".")) continue;
			const file = importCandidates(source.file, s.source.value).find(
				code.isKnown,
			);
			if (file !== undefined) files.push(file);
		}
		return files;
	};
	const gives = (file: string, read: Set<string>): boolean => {
		if (read.has(file)) return false;
		read.add(file);
		const source = code.parsed(file);
		const { exported, reexported } = code.bindingsOf(source);
		if (exported.has(name) || reexported.has(name)) return true;
		return starred(source).some((f) => gives(f, read));
	};
	const giving = starred(target).filter((f) =>
		gives(f, new Set([target.file])),
	);
	return giving.length === 1 ? giving[0] : undefined;
}

function declaredResolution(
	code: WalkCode,
	source: Source,
	name: string,
	declared: Declared,
	isRead: IsRead,
): Resolution {
	if (declared.stop !== undefined) return { stop: declared.stop };
	const { read } = declared;
	if (read === undefined || isRead(source, declared.node)) return undefined;
	if (flowCallsIn(code.engine, source, read).length > 0) return undefined;
	if (declared.declarator && isData(read)) return undefined;
	return { follow: { source, node: read, label: `${source.file}:${name}` } };
}

const TYPE_KEYS: ReadonlySet<string> = new Set([
	"typeAnnotation",
	"typeArguments",
	"typeParameters",
	"returnType",
	"superTypeArguments",
	"implements",
]);

function holdsNoName(type: string): boolean {
	return (
		/^TS\w*Declaration$/.test(type) ||
		type === "TSDeclareFunction" ||
		type === "TSIndexSignature" ||
		type === "ImportDeclaration" ||
		type === "ExportAllDeclaration" ||
		type === "MetaProperty"
	);
}

const KEYED: readonly string[] = [
	"Property",
	"MethodDefinition",
	"PropertyDefinition",
	"AccessorProperty",
	"TSAbstractMethodDefinition",
	"TSAbstractPropertyDefinition",
	"TSAbstractAccessorProperty",
];

function skipsKey(node: AnyNode, key: string): boolean {
	const computed =
		(node as unknown as { computed?: boolean }).computed === true;
	if (node.type === "MemberExpression") return key === "property" && !computed;
	if (KEYED.includes(node.type)) return key === "key" && !computed;
	if (
		FUNCTION_TYPES.includes(node.type) ||
		node.type === "ClassDeclaration" ||
		node.type === "ClassExpression"
	) {
		return key === "id";
	}
	if (
		node.type === "LabeledStatement" ||
		node.type === "BreakStatement" ||
		node.type === "ContinueStatement"
	) {
		return key === "label";
	}
	return node.type === "ExportNamedDeclaration" && key === "specifiers";
}

function bindsKey(node: AnyNode, key: string): boolean {
	return (
		(node.type === "VariableDeclarator" && key === "id") ||
		(FUNCTION_TYPES.includes(node.type) && key === "params") ||
		(node.type === "CatchClause" && key === "param")
	);
}

export type Name = { id: AnyNode & { name: string }; at: AnyNode };

function stopNode(id: AnyNode, ancestors: readonly AnyNode[]): AnyNode {
	let at = id;
	for (let i = ancestors.length - 1; i >= 0; i -= 1) {
		const parent = ancestors[i] as AnyNode & {
			object?: unknown;
			callee?: unknown;
		};
		if (parent.type === "MemberExpression" && parent.object === at) {
			at = parent;
			continue;
		}
		if (parent.type === "CallExpression" && parent.callee === at) at = parent;
		break;
	}
	return at;
}

export function namesOf(region: Region): (Name | { dynamic: AnyNode })[] {
	const found: (Name | { dynamic: AnyNode })[] = [];
	const ancestors: AnyNode[] = [];
	const visit = (value: unknown): void => {
		if (Array.isArray(value)) {
			for (const item of value) visit(item);
			return;
		}
		if (!isNode(value) || holdsNoName(value.type)) return;
		if (value.type === "Identifier") {
			if (region.holds(value)) {
				found.push({
					id: value as AnyNode & { name: string },
					at: stopNode(value, ancestors),
				});
			}
			return;
		}
		if (value.type === "ImportExpression" && region.holds(value)) {
			found.push({ dynamic: value });
		}
		ancestors.push(value);
		for (const [key, child] of Object.entries(value)) {
			if (key === "parent" || typeof child !== "object" || child === null) {
				continue;
			}
			if (TYPE_KEYS.has(key) || skipsKey(value, key)) continue;
			if (bindsKey(value, key)) defaults(child);
			else visit(child);
		}
		ancestors.pop();
	};
	const defaults = (pattern: unknown): void => {
		if (Array.isArray(pattern)) {
			for (const item of pattern) defaults(item);
			return;
		}
		if (!isNode(pattern)) return;
		const p = pattern as AnyNode & {
			left?: unknown;
			right?: unknown;
			argument?: unknown;
			parameter?: unknown;
			properties?: {
				type: string;
				computed?: boolean;
				key?: unknown;
				value?: unknown;
				argument?: unknown;
			}[];
			elements?: unknown[];
		};
		ancestors.push(p);
		if (p.type === "AssignmentPattern") {
			defaults(p.left);
			visit(p.right);
		} else if (p.type === "ObjectPattern") {
			for (const property of p.properties ?? []) {
				if (property.type === "RestElement") defaults(property.argument);
				else {
					if (property.computed === true) visit(property.key);
					defaults(property.value);
				}
			}
		} else if (p.type === "ArrayPattern") defaults(p.elements);
		else if (p.type === "RestElement") defaults(p.argument);
		else if (p.type === "TSParameterProperty") defaults(p.parameter);
		else if (p.type !== "Identifier") visit(p);
		ancestors.pop();
	};
	visit(region.node ?? region.source.program);
	const startOf = (item: Name | { dynamic: AnyNode }) =>
		"dynamic" in item ? item.dynamic.start : item.id.start;
	return found.sort((a, b) => startOf(a) - startOf(b));
}

export type WalkNode = { region: Region; label: string; key: string };

export function walkNode(followed: Followed): WalkNode {
	return {
		region: spanRegion(followed.source, followed.node),
		label: followed.label,
		key: `${followed.source.file}\u0000${followed.node.start}`,
	};
}

export function lineOf(source: Source, offset: number): number {
	let line = 1;
	let at = source.text.indexOf("\n");
	while (at >= 0 && at < offset) {
		line += 1;
		at = source.text.indexOf("\n", at + 1);
	}
	return line;
}

export function firstLineOf(source: Source, node: AnyNode): string {
	return (
		source.text.slice(node.start, node.end).split(/\r?\n/)[0] ?? ""
	).trimEnd();
}
