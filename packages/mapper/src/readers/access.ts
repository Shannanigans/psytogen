import { existsSync, statSync } from "node:fs";
import { join, posix } from "node:path";
import { shapeKey } from "../supply.js";
import type { Access } from "../vocabulary.js";
import {
	type AnyNode,
	asCall,
	identifierName,
	isNode,
	parse,
	type Source,
	staticMember,
	stringValue,
	unwrap,
} from "./syntax.js";

type Binding =
	| { kind: "const"; source: Source; init: unknown }
	| { kind: "function"; source: Source; fn: FunctionNode }
	| { kind: "import"; from: string; imported: string };

type FunctionNode = AnyNode & {
	params: AnyNode[];
	body: (AnyNode & { body?: AnyNode[] }) | null;
	async?: boolean;
};

const DEPTH = 12;

export function formText(text: string): string {
	const uncommented = text
		.replace(/\/\*[\s\S]*?\*\//g, "")
		.replace(/(^|[^:])\/\/[^\n]*/g, "$1")
		.replace(/'/g, '"');
	return shapeKey(uncommented).replace(/;(?=\})/g, "");
}

const SESSION_CHECK =
	/^\(\{ctx,next\}\)=>\{if\(ctx\.session===null\)(?:thrownewTRPCError\(\{code:"UNAUTHORIZED"(?:,message:\w+)?\}\)|\{thrownewTRPCError\(\{code:"UNAUTHORIZED"(?:,message:\w+)?\}\);?\});?returnnext\([^;]*\);?\}$/;
const SESSION_HOOK =
	/^\{const(\w+)=await[\w.]+\.getSession\([^;]*\);?if\(\1===null\)\{await\w+\.code\(401\)\.send\([^;]*\);?\}\}$/;
const SPA_GUARD =
	/^\{const\{data,isPending\}=\w+\.useSession\(\);?(?:useTermsAsked\(data!==null\);?)?if\(isPending\)returnnull;?if\(data===null\)return<Navigate[^;]*\/>;?return<Outlet\/>;?\}$/;
const SSR_GUARD =
	/^exportconstmiddleware(?::MiddlewareFunction\[\])?=\[\(\{(\w+)\}\)=>\{if\(\1\.get\(sessionContext\)===null\)throwredirect\([^;]*\)\}(?:,termsAsked)?\];?exportfunctionloader\(\)\{returnnull\}exportdefaultfunction\w*\(\)\{return<Outlet\/>\}$/;

function isFunction(node: unknown): node is FunctionNode {
	return (
		isNode(node) &&
		(node.type === "ArrowFunctionExpression" ||
			node.type === "FunctionExpression" ||
			node.type === "FunctionDeclaration")
	);
}

function bodyForm(source: Source, fn: FunctionNode): string | undefined {
	const body = fn.body;
	if (body === null || body.type !== "BlockStatement") return undefined;
	return formText(source.text.slice(body.start, body.end));
}

export class AccessReader {
	private readonly sources = new Map<string, Source | null>();
	sessions = false;

	constructor(
		private readonly root: string,
		private readonly parseFile: (file: string) => Source = (file) =>
			parse(root, file),
	) {}

	private source(file: string): Source | null {
		const cached = this.sources.get(file);
		if (cached !== undefined) return cached;
		const at = join(this.root, file);
		let read: Source | null = null;
		if (existsSync(at) && statSync(at).isFile()) {
			try {
				read = this.parseFile(file);
			} catch {
				read = null;
			}
		}
		this.sources.set(file, read);
		return read;
	}

	private target(from: string, specifier: string): string | undefined {
		const base = posix.normalize(posix.join(posix.dirname(from), specifier));
		const stem = base.replace(/\.js$/, "");
		const candidates = [
			base,
			`${stem}.ts`,
			`${stem}.tsx`,
			`${base}.ts`,
			`${base}.tsx`,
			`${base}/index.ts`,
		];
		return candidates.find((c) => {
			const at = join(this.root, c);
			return existsSync(at) && statSync(at).isFile();
		});
	}

	private binding(file: string, name: string, depth = 0): Binding | undefined {
		if (depth > DEPTH) return undefined;
		const source = this.source(file);
		if (source === null) return undefined;
		for (const statement of source.program.body as unknown as AnyNode[]) {
			const s = statement as AnyNode & {
				declaration?: AnyNode | null;
				declarations?: { id: unknown; init: unknown }[];
				kind?: string;
				id?: unknown;
				importKind?: string;
				specifiers?: {
					type: string;
					local: { name: string };
					imported?: unknown;
					importKind?: string;
				}[];
				source?: { value: string };
			};
			const declared =
				s.type === "ExportNamedDeclaration" && isNode(s.declaration)
					? (s.declaration as typeof s)
					: s;
			// Only a `const`: a `let` or `var` may be assigned again before it is read.
			if (
				declared.type === "VariableDeclaration" &&
				declared.kind === "const"
			) {
				for (const d of declared.declarations ?? []) {
					if (identifierName(d.id) === name) {
						return { kind: "const", source, init: unwrap(d.init) };
					}
				}
			}
			if (
				declared.type === "FunctionDeclaration" &&
				identifierName(declared.id) === name
			) {
				return {
					kind: "function",
					source,
					fn: declared as unknown as FunctionNode,
				};
			}
			if (s.type === "ImportDeclaration" && s.importKind !== "type") {
				for (const spec of s.specifiers ?? []) {
					if (spec.type !== "ImportSpecifier" || spec.importKind === "type") {
						continue;
					}
					if (spec.local.name !== name) continue;
					const imported =
						identifierName(spec.imported) ?? stringValue(spec.imported);
					const from = s.source?.value ?? "";
					if (imported === undefined) return undefined;
					if (!from.startsWith(".")) {
						return { kind: "import", from, imported };
					}
					const target = this.target(file, from);
					return target === undefined
						? undefined
						: this.binding(target, imported, depth + 1);
				}
			}
		}
		return undefined;
	}

	private isTrpc(source: Source, init: unknown): boolean {
		const call = asCall(init);
		if (staticMember(call?.callee)?.property.name !== "create") return false;
		let node: unknown = init;
		for (;;) {
			const c = asCall(node);
			if (c !== undefined) {
				node = unwrap(c.callee);
				continue;
			}
			const member = staticMember(node);
			if (member === undefined) break;
			node = unwrap(member.object);
		}
		const head = identifierName(node);
		if (head !== "initTRPC") return false;
		const bound = this.binding(source.file, head);
		return (
			bound?.kind === "import" &&
			bound.from === "@trpc/server" &&
			bound.imported === "initTRPC"
		);
	}

	private builderAccess(
		source: Source,
		node: unknown,
		depth: number,
	): Access | undefined {
		if (depth > DEPTH) return undefined;
		const n = unwrap(node);
		const name = identifierName(n);
		if (name !== undefined) {
			const bound = this.binding(source.file, name);
			return bound?.kind === "const"
				? this.builderAccess(bound.source, bound.init, depth + 1)
				: undefined;
		}
		const member = staticMember(n);
		if (member !== undefined && member.property.name === "procedure") {
			const t = identifierName(unwrap(member.object));
			if (t === undefined) return undefined;
			const bound = this.binding(source.file, t);
			return bound?.kind === "const" && this.isTrpc(bound.source, bound.init)
				? "anyone"
				: undefined;
		}
		const call = asCall(n);
		const callee = staticMember(call?.callee);
		if (call === undefined || callee?.property.name !== "use") return undefined;
		if (call.arguments.length !== 1) return undefined;
		const base = this.builderAccess(source, callee.object, depth + 1);
		const middleware = unwrap(call.arguments[0]);
		if (base === undefined || !isFunction(middleware)) return undefined;
		const text = formText(source.text.slice(middleware.start, middleware.end));
		return SESSION_CHECK.test(text) ? "signed-in" : undefined;
	}

	private noted(access: Access | undefined): Access | undefined {
		if (access !== undefined && access !== "anyone") this.sessions = true;
		return access;
	}

	procedure(file: string, builder: string): Access | undefined {
		const source = this.source(file);
		if (source === null) return undefined;
		const parts = builder.split(".");
		let node: unknown;
		if (parts.length === 1) {
			node = { type: "Identifier", name: builder, start: 0, end: 0 };
		} else if (parts.length === 2 && parts[1] === "procedure") {
			node = {
				type: "MemberExpression",
				computed: false,
				object: { type: "Identifier", name: parts[0], start: 0, end: 0 },
				property: { type: "Identifier", name: "procedure", start: 0, end: 0 },
				start: 0,
				end: 0,
			};
		} else return undefined;
		return this.noted(this.builderAccess(source, node, 0));
	}

	defined(file: string): void {
		const source = this.source(file);
		if (source === null) return;
		for (const statement of source.program.body as unknown as AnyNode[]) {
			const s = statement as AnyNode & { declaration?: AnyNode | null };
			if (s.type !== "ExportNamedDeclaration") continue;
			const d = s.declaration as
				| (AnyNode & { declarations?: { init: unknown }[] })
				| null
				| undefined;
			if (d?.type !== "VariableDeclaration") continue;
			for (const declarator of d.declarations ?? []) {
				this.noted(this.builderAccess(source, declarator.init, 0));
			}
		}
	}

	hook(file: string, element: unknown): Access | undefined {
		const name = identifierName(unwrap(element));
		if (this.source(file) === null || name === undefined) return undefined;
		const bound = this.binding(file, name);
		const fn =
			bound?.kind === "function"
				? { source: bound.source, fn: bound.fn }
				: bound?.kind === "const" && isFunction(bound.init)
					? { source: bound.source, fn: bound.init }
					: undefined;
		if (fn === undefined) return undefined;
		const text = bodyForm(fn.source, fn.fn);
		return this.noted(
			text !== undefined && SESSION_HOOK.test(text) ? "signed-in" : undefined,
		);
	}

	component(file: string, name: string): Access | undefined {
		if (name.includes(".")) return undefined;
		const bound = this.binding(file, name);
		const fn =
			bound?.kind === "function"
				? { source: bound.source, fn: bound.fn }
				: bound?.kind === "const" && isFunction(bound.init)
					? { source: bound.source, fn: bound.init }
					: undefined;
		if (fn === undefined || fn.fn.params.length !== 0) return undefined;
		const text = bodyForm(fn.source, fn.fn);
		return this.noted(
			text !== undefined && SPA_GUARD.test(text) ? "signed-in" : undefined,
		);
	}

	module(file: string): Access | undefined {
		const source = this.source(file);
		if (source === null) return undefined;
		const form = (source.program.body as unknown as AnyNode[])
			.filter((s) => s.type !== "ImportDeclaration")
			.map((s) => formText(source.text.slice(s.start, s.end)))
			.join("");
		return this.noted(SSR_GUARD.test(form) ? "signed-in" : undefined);
	}
}
