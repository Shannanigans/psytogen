import type { CallExpression, VariableDeclaration } from "oxc-parser";
import { FUNCTION_TYPES, isFunction, type Span } from "./shapes.js";
import {
	type AnyNode,
	ENGINE,
	identifierName,
	isNode,
	type Source,
	stringValue,
	unwrap,
} from "./syntax.js";

const DEPTH = 12;

const STORE_TYPES: readonly string[] = ["Store", "PostgresStore", "StoreReads"];

const HANDING: readonly string[] = ["stageStatement", "query"];

export type StoreValue =
	| "Store"
	| "PostgresStore"
	| "StoreReads"
	| "sql"
	| "stageStatement"
	| "query";

type FunctionNode = AnyNode & {
	params: unknown[];
	body: unknown;
	returnType?: unknown;
};

export type Bound =
	| {
			kind: "import";
			specifier: string;
			form: "named" | "default" | "namespace";
			name: string;
			typeOnly: boolean;
	  }
	| {
			kind: "variable";
			declarator: AnyNode;
			keyword: VariableDeclaration["kind"];
			init: unknown;
			annotation: unknown;
			path: readonly string[] | undefined;
	  }
	| {
			kind: "parameter";
			fn: FunctionNode;
			index: number;
			annotation: unknown;
			path: readonly string[] | undefined;
	  }
	| { kind: "function"; node: FunctionNode }
	| { kind: "class" | "other"; node: AnyNode };

type TypeBound =
	| Extract<Bound, { kind: "import" }>
	| {
			kind: "alias";
			node: AnyNode & { typeAnnotation: unknown; typeParameters?: unknown };
	  }
	| { kind: "other" };

type Scope = Span & {
	values: Map<string, Bound>;
	types: Map<string, TypeBound>;
};

type FileScopes = {
	scopes: Scope[];
	top: Scope;
	passed: Map<AnyNode, { call: CallExpression; argument: number }>;
};

function declarePattern(
	pattern: unknown,
	path: readonly string[] | undefined,
	add: (name: string, path: readonly string[] | undefined) => void,
): void {
	if (!isNode(pattern)) return;
	const p = pattern as AnyNode & {
		name?: string;
		left?: unknown;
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
	if (p.type === "Identifier" && p.name !== undefined) add(p.name, path);
	else if (p.type === "AssignmentPattern")
		declarePattern(p.left, undefined, add);
	else if (p.type === "RestElement") declarePattern(p.argument, undefined, add);
	else if (p.type === "TSParameterProperty")
		declarePattern(p.parameter, path, add);
	else if (p.type === "ArrayPattern") {
		for (const element of p.elements ?? []) {
			declarePattern(element, undefined, add);
		}
	} else if (p.type === "ObjectPattern") {
		for (const property of p.properties ?? []) {
			if (property.type === "RestElement") {
				declarePattern(property.argument, undefined, add);
				continue;
			}
			const key =
				property.computed === true
					? undefined
					: (identifierName(property.key) ?? stringValue(property.key));
			declarePattern(
				property.value,
				key === undefined || path === undefined ? undefined : [...path, key],
				add,
			);
		}
	}
}

function annotationOf(node: unknown): unknown {
	const wrapper = isNode(node)
		? (node as AnyNode & { typeAnnotation?: unknown }).typeAnnotation
		: undefined;
	return isNode(wrapper)
		? (wrapper as AnyNode & { typeAnnotation?: unknown }).typeAnnotation
		: undefined;
}

function idName(node: unknown): string | undefined {
	return isNode(node)
		? identifierName((node as AnyNode & { id?: unknown }).id)
		: undefined;
}

const SCOPE_BLOCKS: readonly string[] = ["BlockStatement", "StaticBlock"];
const LOOPS: readonly string[] = [
	"ForStatement",
	"ForInStatement",
	"ForOfStatement",
];

function scopesOf(program: AnyNode & { body: unknown[] }): FileScopes {
	const make = (node: AnyNode): Scope => ({
		start: node.start,
		end: node.end,
		values: new Map(),
		types: new Map(),
	});
	const top = make(program);
	const scopes: Scope[] = [top];
	const passed = new Map<AnyNode, { call: CallExpression; argument: number }>();
	const variable = (
		scope: Scope,
		declarator: unknown,
		keyword: VariableDeclaration["kind"],
	): void => {
		const d = declarator as AnyNode & { id: unknown; init?: unknown };
		declarePattern(d.id, [], (name, path) =>
			scope.values.set(name, {
				kind: "variable",
				declarator: d,
				keyword,
				init: d.init,
				annotation: annotationOf(d.id),
				path,
			}),
		);
	};
	const declare = (scope: Scope, statement: unknown, atTop: boolean): void => {
		if (!isNode(statement)) return;
		let s = statement as AnyNode & {
			declaration?: unknown;
			kind?: VariableDeclaration["kind"];
			declarations?: unknown[];
			importKind?: string;
			source?: { value: string };
			specifiers?: {
				type: string;
				local: unknown;
				imported?: unknown;
				importKind?: string;
			}[];
		};
		if (atTop && s.type === "ImportDeclaration") {
			for (const sp of s.specifiers ?? []) {
				const local = identifierName(sp.local);
				if (local === undefined) continue;
				const bound: Bound = {
					kind: "import",
					specifier: s.source?.value ?? "",
					form:
						sp.type === "ImportSpecifier"
							? "named"
							: sp.type === "ImportDefaultSpecifier"
								? "default"
								: "namespace",
					name:
						sp.type === "ImportSpecifier"
							? (identifierName(sp.imported) ??
								stringValue(sp.imported) ??
								local)
							: sp.type === "ImportDefaultSpecifier"
								? "default"
								: "*",
					typeOnly: s.importKind === "type" || sp.importKind === "type",
				};
				scope.values.set(local, bound);
				scope.types.set(local, bound);
			}
			return;
		}
		if (
			atTop &&
			(s.type === "ExportNamedDeclaration" ||
				s.type === "ExportDefaultDeclaration")
		) {
			if (!isNode(s.declaration)) return;
			s = s.declaration as typeof s;
		}
		const name = idName(s);
		if (
			s.type === "VariableDeclaration" &&
			s.kind !== undefined &&
			s.kind !== "var"
		) {
			for (const d of s.declarations ?? []) variable(scope, d, s.kind);
		} else if (s.type === "FunctionDeclaration" && name !== undefined) {
			scope.values.set(name, { kind: "function", node: s as FunctionNode });
		} else if (s.type === "ClassDeclaration" && name !== undefined) {
			scope.values.set(name, { kind: "class", node: s });
			scope.types.set(name, { kind: "other" });
		} else if (s.type === "TSTypeAliasDeclaration" && name !== undefined) {
			scope.types.set(name, {
				kind: "alias",
				node: s as AnyNode & { typeAnnotation: unknown },
			});
		} else if (
			(s.type === "TSInterfaceDeclaration" ||
				s.type === "TSEnumDeclaration" ||
				s.type === "TSModuleDeclaration") &&
			name !== undefined
		) {
			scope.types.set(name, { kind: "other" });
			if (s.type !== "TSInterfaceDeclaration") {
				scope.values.set(name, { kind: "other", node: s });
			}
		}
	};
	const typeParameters = (scope: Scope, node: unknown): void => {
		const list = isNode(node)
			? (node as AnyNode & { typeParameters?: { params?: unknown[] } | null })
					.typeParameters?.params
			: undefined;
		for (const p of list ?? []) {
			const name = identifierName((p as { name?: unknown }).name);
			if (name !== undefined) scope.types.set(name, { kind: "other" });
		}
	};
	const visit = (value: unknown, block: Scope, fn: Scope): void => {
		if (Array.isArray(value)) {
			for (const item of value) visit(item, block, fn);
			return;
		}
		if (!isNode(value)) return;
		const n = value as AnyNode & Record<string, unknown>;
		if (n.type === "TSModuleDeclaration") return;
		let inner = block;
		let innerFn = fn;
		if (FUNCTION_TYPES.includes(n.type)) {
			const f = n as unknown as FunctionNode & { id?: unknown };
			inner = make(n);
			innerFn = inner;
			scopes.push(inner);
			const self = identifierName(f.id);
			if (n.type === "FunctionExpression" && self !== undefined) {
				inner.values.set(self, { kind: "function", node: f });
			}
			typeParameters(inner, n);
			f.params.forEach((param, index) => {
				let p = param as AnyNode & { parameter?: unknown; left?: unknown };
				if (p.type === "TSParameterProperty") p = p.parameter as typeof p;
				const annotation = annotationOf(p) ?? annotationOf(p.left);
				const pattern = p.type === "AssignmentPattern" ? p.left : p;
				const path =
					p.type === "AssignmentPattern" && annotation === undefined
						? undefined
						: p.type === "RestElement"
							? undefined
							: [];
				declarePattern(pattern, path, (name, at) =>
					inner.values.set(name, {
						kind: "parameter",
						fn: f,
						index,
						annotation,
						path: at,
					}),
				);
			});
		} else if (SCOPE_BLOCKS.includes(n.type) || n.type === "SwitchStatement") {
			inner = make(n);
			scopes.push(inner);
			const statements =
				n.type === "SwitchStatement"
					? ((n.cases as { consequent: unknown[] }[]) ?? []).flatMap(
							(c) => c.consequent,
						)
					: ((n.body as unknown[]) ?? []);
			for (const statement of statements) declare(inner, statement, false);
		} else if (LOOPS.includes(n.type)) {
			inner = make(n);
			scopes.push(inner);
			declare(inner, n.type === "ForStatement" ? n.init : n.left, false);
		} else if (n.type === "CatchClause") {
			inner = make(n);
			scopes.push(inner);
			declarePattern(n.param, undefined, (name) =>
				inner.values.set(name, { kind: "other", node: n }),
			);
		} else if (n.type === "ClassExpression" && idName(n) !== undefined) {
			inner = make(n);
			scopes.push(inner);
			inner.values.set(idName(n) as string, { kind: "class", node: n });
		} else if (n.type === "VariableDeclaration" && n.kind === "var") {
			for (const d of (n.declarations as unknown[]) ?? []) {
				variable(fn, d, "var");
			}
		} else if (n.type === "CallExpression") {
			const call = n as unknown as CallExpression;
			call.arguments.forEach((argument, index) => {
				const f = unwrap(argument);
				if (isFunction(f)) passed.set(f, { call, argument: index });
			});
		}
		for (const [key, child] of Object.entries(n)) {
			if (key === "parent" || typeof child !== "object" || child === null) {
				continue;
			}
			visit(child, inner, innerFn);
		}
	};
	for (const statement of program.body) declare(top, statement, true);
	visit(program.body, top, top);
	return { scopes, top, passed };
}

const LOCAL_SCOPES = new WeakMap<object, Map<string, Scope[]>>();

export function localBinding(
	source: Source,
	name: string,
	at: Span,
): Bound | undefined {
	let locals = LOCAL_SCOPES.get(source.program);
	if (locals === undefined) {
		locals = new Map();
		const { scopes, top } = scopesOf(
			source.program as unknown as AnyNode & { body: unknown[] },
		);
		for (const scope of scopes) {
			if (scope === top) continue;
			for (const declared of scope.values.keys()) {
				const holding = locals.get(declared);
				if (holding === undefined) locals.set(declared, [scope]);
				else holding.push(scope);
			}
		}
		LOCAL_SCOPES.set(source.program, locals);
	}
	let best: Scope | undefined;
	for (const scope of locals.get(name) ?? []) {
		if (scope.start > at.start || at.end > scope.end) continue;
		if (
			best === undefined ||
			scope.end - scope.start <= best.end - best.start
		) {
			best = scope;
		}
	}
	return best?.values.get(name);
}

export class StoreValues {
	private readonly files = new WeakMap<object, FileScopes>();

	constructor(
		private readonly functionOf: (
			file: string,
			name: string,
		) => { source: Source; node: AnyNode } | undefined = () => undefined,
	) {}

	of(source: Source, node: unknown, hops = 0): StoreValue | undefined {
		if (hops > DEPTH) return undefined;
		const n = unwrap(node);
		if (!isNode(n)) return undefined;
		const e = n as AnyNode & {
			name?: string;
			object?: unknown;
			property?: unknown;
			computed?: boolean;
		};
		if (e.type === "Identifier" && e.name !== undefined) {
			return this.bound(source, this.find(source, e.name, e, "values"), hops);
		}
		if (e.type === "YieldExpression") {
			const tag = unwrap((e as AnyNode & { argument?: unknown }).argument);
			const b = isNode(tag)
				? this.find(source, identifierName(tag) ?? "", tag, "values")
				: undefined;
			return b?.kind === "import" &&
				!b.typeOnly &&
				b.form === "named" &&
				b.specifier === ENGINE &&
				b.name === "JournalStore"
				? "Store"
				: undefined;
		}
		if (e.type === "CallExpression") {
			const callee = unwrap((e as unknown as CallExpression).callee);
			const name = identifierName(callee);
			const fn =
				name === undefined ||
				localBinding(source, name, callee as Span) !== undefined
					? undefined
					: this.functionOf(source.file, name);
			return fn === undefined
				? undefined
				: this.typed(fn.source, (fn.node as FunctionNode).returnType, hops + 1);
		}
		if (e.type !== "MemberExpression") return undefined;
		const key =
			e.computed === true
				? stringValue(e.property)
				: identifierName(e.property);
		return this.member(this.of(source, e.object, hops + 1), key);
	}

	private member(
		value: StoreValue | undefined,
		key: string | undefined,
	): StoreValue | undefined {
		return key === "sql" && value === "PostgresStore" ? "sql" : undefined;
	}

	private scopes(source: Source): FileScopes {
		let read = this.files.get(source.program);
		if (read === undefined) {
			read = scopesOf(
				source.program as unknown as AnyNode & { body: unknown[] },
			);
			this.files.set(source.program, read);
		}
		return read;
	}

	private find<K extends "values" | "types">(
		source: Source,
		name: string,
		at: Span,
		space: K,
	): (K extends "values" ? Bound : TypeBound) | undefined {
		let best: Scope | undefined;
		for (const scope of this.scopes(source).scopes) {
			if (scope.start > at.start || at.end > scope.end) continue;
			if (!scope[space].has(name)) continue;
			if (
				best === undefined ||
				scope.end - scope.start <= best.end - best.start
			) {
				best = scope;
			}
		}
		return best?.[space].get(name) as
			| (K extends "values" ? Bound : TypeBound)
			| undefined;
	}

	private bound(
		source: Source,
		b: Bound | undefined,
		hops: number,
	): StoreValue | undefined {
		if (b?.kind !== "variable" && b?.kind !== "parameter") return undefined;
		if (b.path === undefined) return undefined;
		let found =
			b.annotation === undefined
				? undefined
				: this.typed(source, b.annotation, hops + 1);
		if (found === undefined && b.kind === "variable") {
			found = this.of(source, b.init, hops + 1);
		} else if (b.annotation === undefined && b.kind === "parameter") {
			found = this.handed(source, b.fn, b.index);
		}
		return b.path.reduce<StoreValue | undefined>(
			(value, key) => this.member(value, key),
			found,
		);
	}

	private handed(
		source: Source,
		fn: AnyNode,
		parameter: number,
	): StoreValue | undefined {
		const at = this.scopes(source).passed.get(fn);
		if (at === undefined || at.argument !== 0 || parameter !== 0) {
			return undefined;
		}
		const callee = unwrap(at.call.callee);
		const name = identifierName(callee);
		const b =
			name === undefined
				? undefined
				: this.find(source, name, callee as Span, "values");
		return b?.kind === "import" &&
			!b.typeOnly &&
			b.form === "named" &&
			b.specifier === ENGINE &&
			HANDING.includes(b.name)
			? (b.name as StoreValue)
			: undefined;
	}

	private typed(
		source: Source,
		type: unknown,
		hops: number,
	): StoreValue | undefined {
		if (hops > DEPTH || !isNode(type)) return undefined;
		const t = type as AnyNode & {
			typeAnnotation?: unknown;
			typeName?: unknown;
			typeArguments?: unknown;
			objectType?: unknown;
			indexType?: { type: string; literal?: unknown };
		};
		if (t.type === "TSTypeAnnotation") {
			return this.typed(source, t.typeAnnotation, hops);
		}
		const name =
			t.type === "TSTypeReference" && !isNode(t.typeArguments)
				? identifierName(t.typeName)
				: undefined;
		const b =
			name === undefined ? undefined : this.find(source, name, t, "types");
		if (b?.kind === "import" && this.isStoreType(b)) {
			return b.name as StoreValue;
		}
		if (b?.kind === "alias" && !isNode(b.node.typeParameters)) {
			return this.typed(source, b.node.typeAnnotation, hops + 1);
		}
		if (
			t.type === "TSIndexedAccessType" &&
			t.indexType?.type === "TSLiteralType" &&
			stringValue(t.indexType.literal) === "sql" &&
			this.typed(source, t.objectType, hops + 1) === "PostgresStore"
		) {
			return "sql";
		}
		return undefined;
	}

	private isStoreType(b: Extract<Bound, { kind: "import" }>): boolean {
		return (
			b.specifier === ENGINE &&
			b.form === "named" &&
			STORE_TYPES.includes(b.name)
		);
	}
}
