import { posix } from "node:path";
import { CLIENT_LAYOUT, SIGN_IN_MOUNT } from "../../layout.js";
import { compareText } from "../../text.js";
import {
	type AnyNode,
	isNode,
	parse,
	type Source,
	staticMember,
} from "../syntax.js";
import { helperImports } from "./helper.js";
import type { PageCall, PageReading } from "./rule.js";

type Role = keyof typeof CLIENT_LAYOUT;

const ROLES: ReadonlyMap<string, Role> = new Map(
	Object.entries(CLIENT_LAYOUT).map(([role, place]) => [
		place.name,
		role as Role,
	]),
);

const SPELLED = {
	CallExpression: ["fetch"],
	NewExpression: ["EventSource", "WebSocket", "XMLHttpRequest"],
} as const;

const GLOBALS = new Set(["window", "globalThis", "self"]);

const EXPRESSIONS = new Set([
	"TSAsExpression",
	"TSSatisfiesExpression",
	"TSNonNullExpression",
	"TSInstantiationExpression",
]);

type Node = AnyNode & Record<string, unknown>;

type FileCalls = {
	calls: PageCall[];
	outside: boolean;
	imports: string[];
	places: string[];
};

function literal(node: unknown): string | undefined {
	const n = node as Node | undefined;
	return n?.type === "Literal" && typeof n.value === "string"
		? n.value
		: undefined;
}

function fetched(call: Node): string | undefined {
	const [url, init, ...more] = (call.arguments as Node[] | undefined) ?? [];
	const path = literal(url);
	if (more.length > 0 || path?.startsWith("/") !== true) return undefined;
	if (init?.type !== "ObjectExpression") return undefined;
	const named = (init.properties as Node[]).filter(
		(f) =>
			f.type !== "Property" ||
			f.computed === true ||
			[(f.key as Node).name, literal(f.key)].includes("method"),
	);
	const [field, ...others] = named;
	const method =
		others.length === 0 && field?.type === "Property" && field.computed !== true
			? literal(field.value)
			: undefined;
	return method === undefined ? undefined : `${method} ${path}`;
}

function standing(
	id: AnyNode,
	parent: Node | undefined,
): "read" | "bound" | "named" {
	if (parent === undefined) return "read";
	switch (parent.type) {
		case "MemberExpression":
			return parent.computed === true || parent.property !== id
				? "read"
				: "named";
		case "Property":
		case "PropertyDefinition":
		case "MethodDefinition":
		case "AccessorProperty":
			return parent.computed === true ||
				parent.key !== id ||
				(parent.shorthand === true && parent.value === id)
				? "read"
				: "named";
		case "VariableDeclarator":
			return parent.id === id ? "bound" : "read";
		case "FunctionDeclaration":
		case "FunctionExpression":
		case "ArrowFunctionExpression":
		case "ClassDeclaration":
		case "ClassExpression":
			return parent.id === id ||
				((parent.params as unknown[] | undefined) ?? []).includes(id)
				? "bound"
				: "read";
		case "LabeledStatement":
		case "BreakStatement":
		case "ContinueStatement":
			return "named";
		default:
			return "read";
	}
}

function visit(
	value: unknown,
	ancestors: Node[],
	at: (node: Node, ancestors: readonly Node[]) => void,
): void {
	if (Array.isArray(value)) {
		for (const item of value) visit(item, ancestors, at);
		return;
	}
	if (!isNode(value)) return;
	const node = value as Node;
	if (node.type === "ImportDeclaration") return;
	if (node.type === "ExportAllDeclaration") return;
	if (node.type === "ExportNamedDeclaration" && node.source !== null) return;
	if (node.type.startsWith("TS") && !EXPRESSIONS.has(node.type)) return;
	at(node, ancestors);
	ancestors.push(node);
	for (const [key, child] of Object.entries(node)) {
		if (key !== "parent" && typeof child === "object" && child !== null) {
			visit(child, ancestors, at);
		}
	}
	ancestors.pop();
}

function memberOf(node: Node | undefined, object: AnyNode) {
	const member = staticMember(node);
	return member !== undefined &&
		(member.object as unknown as AnyNode) === object
		? member
		: undefined;
}

function bringsValues(statement: {
	importKind?: unknown;
	exportKind?: unknown;
	specifiers?: readonly unknown[];
}): boolean {
	if (statement.importKind === "type" || statement.exportKind === "type")
		return false;
	const specifiers = (statement.specifiers ?? []) as readonly {
		importKind?: unknown;
		exportKind?: unknown;
	}[];
	return (
		specifiers.length === 0 ||
		specifiers.some((s) => s.importKind !== "type" && s.exportKind !== "type")
	);
}

export class PageCalls {
	private readonly files = new Map<string, FileCalls | null>();
	private readonly places: ReadonlyMap<string, Role>;

	constructor(
		private readonly root: string,
		private readonly client: string,
		private readonly reading: Pick<
			PageReading,
			"resolve" | "outside" | "serves"
		>,
	) {
		this.places = new Map(
			Object.entries(CLIENT_LAYOUT).map(([role, place]) => [
				posix.join(client, place.file),
				role as Role,
			]),
		);
	}

	of(module: string): PageCall[] | undefined {
		const calls: PageCall[] = [];
		const seen = new Set<string>();
		const queue = [module];
		let whole = true;
		for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
			if (seen.has(file)) continue;
			seen.add(file);
			const read = this.file(file);
			if (read === null || read.outside) whole = false;
			if (read === null) continue;
			calls.push(...read.calls);
			queue.push(...read.imports);
		}
		return whole ? calls : undefined;
	}

	filesOf(module: string): string[] {
		const seen = new Set<string>();
		const found = new Set<string>();
		const queue = [module];
		for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
			if (seen.has(file)) continue;
			seen.add(file);
			found.add(file);
			const read = this.file(file);
			if (read === null) continue;
			for (const place of read.places) found.add(place);
			queue.push(...read.imports);
		}
		return [...found].sort(compareText);
	}

	private followed(file: string): boolean {
		return (
			file.startsWith(`${this.client}/`) &&
			/\.tsx?$/.test(file) &&
			!this.places.has(file)
		);
	}

	private file(file: string): FileCalls | null {
		const known = this.files.get(file);
		if (known !== undefined) return known;
		let source: Source;
		try {
			source = parse(this.root, file);
		} catch {
			this.files.set(file, null);
			return null;
		}
		const read = this.read(source);
		this.files.set(file, read);
		return read;
	}

	private read(source: Source): FileCalls {
		const calls: PageCall[] = [];
		const imports: string[] = [];
		const places: string[] = [];
		let outside = false;
		const reported = new Set<number>();
		const call = (surface: string) => {
			if (!calls.some((c) => c.surface === surface)) {
				calls.push({ surface, file: source.file });
			}
		};
		const away = (node: Node | AnyNode | undefined) => {
			outside = true;
			const at = node ?? source.program;
			if (reported.has(at.start)) return;
			reported.add(at.start);
			const text = (
				source.text.slice(at.start, at.end).split(/\r?\n/)[0] ?? ""
			).trimEnd();
			this.reading.outside(source.file, text, "call");
		};

		for (const statement of source.program.body) {
			if (
				statement.type !== "ImportDeclaration" &&
				statement.type !== "ExportAllDeclaration" &&
				(statement.type !== "ExportNamedDeclaration" ||
					statement.source === null)
			) {
				continue;
			}
			if (!bringsValues(statement) || statement.source === null) continue;
			const specifier = statement.source.value;
			const target = this.reading.resolve(source.file, specifier);
			if (target !== undefined && this.places.has(target)) {
				places.push(target);
				if (
					statement.type !== "ImportDeclaration" ||
					statement.specifiers.some((s) => s.type !== "ImportSpecifier")
				) {
					away(statement);
				}
			} else if (
				specifier.startsWith(".") &&
				target !== undefined &&
				this.followed(target)
			) {
				imports.push(target);
			}
		}

		const roles = new Map<string, Role>();
		for (const [local, imported] of helperImports(source)) {
			const role = ROLES.get(imported.imported);
			if (role === undefined) continue;
			const target = this.reading.resolve(source.file, imported.specifier);
			if (target === posix.join(this.client, CLIENT_LAYOUT[role].file)) {
				roles.set(local, role);
			} else {
				away(imported.node);
			}
		}

		const aliases = new Map<string, string>();
		const declared = new Set<AnyNode>();
		for (const statement of source.program.body) {
			if (
				statement.type !== "VariableDeclaration" ||
				statement.kind !== "const"
			)
				continue;
			for (const d of statement.declarations) {
				const init = staticMember(d.init);
				if (d.id.type !== "Identifier" || init === undefined) continue;
				const object = init.object as unknown as Node;
				if (
					object.type === "Identifier" &&
					roles.get(object.name as string) === "trpc"
				) {
					aliases.set(d.id.name, init.property.name);
					declared.add(init as unknown as AnyNode);
					declared.add(d.id as unknown as AnyNode);
				}
			}
		}

		visit(source.program, [], (node, ancestors) => {
			if (node.type === "ImportExpression") {
				away(node);
				return;
			}
			if (node.type !== "Identifier") return;
			const name = node.name as string;
			const [p1, p2, p3, p4] = [1, 2, 3, 4].map((i) => ancestors.at(-i));
			const stands = standing(node, p1);
			if (stands === "bound") {
				if ((roles.has(name) || aliases.has(name)) && !declared.has(node))
					away(p1);
				return;
			}
			if (stands === "named") return;
			if (
				name === "fetch" &&
				p1?.type === "CallExpression" &&
				p1.callee === node
			) {
				const route = fetched(p1);
				if (route !== undefined && this.reading.serves(route)) {
					call(route);
					return;
				}
			}
			for (const [type, names] of Object.entries(SPELLED)) {
				const spelled = names as readonly string[];
				if (p1?.type === type && p1.callee === node && spelled.includes(name))
					away(p1);
				const member = GLOBALS.has(name) ? memberOf(p1, node) : undefined;
				if (
					member !== undefined &&
					spelled.includes(member.property.name) &&
					p2?.type === type &&
					p2.callee === p1
				)
					away(p2);
			}
			const alias = aliases.get(name);
			const role = alias === undefined ? roles.get(name) : undefined;
			if (alias !== undefined) {
				const procedure = memberOf(p1, node);
				if (procedure === undefined) away(p1);
				else call(`${alias}.${procedure.property.name}`);
			} else if (role === "trpc") {
				const key = memberOf(p1, node);
				if (key === undefined) away(p1);
				else if (declared.has(p1 as AnyNode)) return;
				else {
					const procedure = memberOf(p2, p1 as AnyNode);
					if (procedure === undefined) away(p2);
					else call(`${key.property.name}.${procedure.property.name}`);
				}
			} else if (role === "caller") {
				const args = (p1?.arguments as unknown[] | undefined) ?? [];
				const key = memberOf(p2, p1 as AnyNode);
				const procedure = memberOf(p3, p2 as AnyNode);
				if (
					p1?.type !== "CallExpression" ||
					args.length !== 1 ||
					args[0] !== node ||
					staticMember(p1.callee)?.property.name !== "get"
				) {
					away(p1);
				} else if (key === undefined) away(p2);
				else if (procedure === undefined) away(p3);
				else if (p4?.type !== "CallExpression" || p4.callee !== p3) away(p4);
				else call(`${key.property.name}.${procedure.property.name}`);
			} else if (role === "signIn") {
				if (memberOf(p1, node) === undefined) away(p1);
				else
					for (const method of SIGN_IN_MOUNT.methods)
						call(`${method} ${SIGN_IN_MOUNT.url}`);
			}
		});
		return { calls, outside, imports, places };
	}
}
