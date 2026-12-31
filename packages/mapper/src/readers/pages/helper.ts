import type { CallExpression } from "oxc-parser";
import {
	type AnyNode,
	asObject,
	exportedConstants,
	identifierName,
	isNode,
	parse,
	propertyValue,
	type Source,
	staticMember,
	stringValue,
	unwrap,
} from "../syntax.js";
import type { PageReading } from "./rule.js";

export type RoutePath = {
	name: string;
	path: string;
	resolved: { expression: string; helper: string };
};

type HelperImport = { specifier: string; imported: string; node: AnyNode };

export function helperImports(source: Source): Map<string, HelperImport> {
	const byLocal = new Map<string, HelperImport>();
	for (const statement of source.program.body) {
		if (statement.type !== "ImportDeclaration") continue;
		if (statement.importKind === "type") continue;
		const specifier = statement.source.value;
		for (const s of statement.specifiers) {
			if (s.type !== "ImportSpecifier" || s.importKind === "type") continue;
			const imported = identifierName(s.imported) ?? stringValue(s.imported);
			if (imported !== undefined) {
				const node = statement as unknown as AnyNode;
				byLocal.set(s.local.name, { specifier, imported, node });
			}
		}
	}
	return byLocal;
}

function returned(fn: {
	body: unknown;
	expression?: boolean;
}): unknown | undefined {
	if (fn.expression === true) return fn.body;
	const block = fn.body as { type?: string; body?: unknown[] } | null;
	if (block?.type !== "BlockStatement" || block.body?.length !== 1) {
		return undefined;
	}
	const only = block.body[0] as { type?: string; argument?: unknown };
	return only.type === "ReturnStatement" ? only.argument : undefined;
}

function helperText(
	value: unknown,
	args: readonly string[],
): string | undefined {
	const fn = unwrap(value);
	if (
		!isNode(fn) ||
		(fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression")
	) {
		return undefined;
	}
	const f = fn as unknown as {
		params: unknown[];
		body: unknown;
		expression?: boolean;
	};
	const params: string[] = [];
	for (const param of f.params) {
		if (!isNode(param) || param.type !== "Identifier") return undefined;
		params.push((param as unknown as { name: string }).name);
	}
	if (params.length !== args.length) return undefined;
	const body = returned(f);
	const literal = stringValue(body);
	if (literal !== undefined) return literal;
	const template = unwrap(body);
	if (!isNode(template) || template.type !== "TemplateLiteral")
		return undefined;
	const t = template as unknown as {
		quasis: { value: { cooked: string | null } }[];
		expressions: unknown[];
	};
	let text = "";
	for (const [i, quasi] of t.quasis.entries()) {
		if (quasi.value.cooked === null) return undefined;
		text += quasi.value.cooked;
		if (i >= t.expressions.length) continue;
		const hole = t.expressions[i];
		if (!isNode(hole) || hole.type !== "Identifier") return undefined;
		const at = params.indexOf((hole as unknown as { name: string }).name);
		const arg = args[at];
		if (arg === undefined) return undefined;
		text += arg;
	}
	return text;
}

export function urlPaths(root: string, file: string, name: string): string[] {
	const init = exportedConstants(parse(root, file).program).find(
		(c) => c.name === name,
	)?.init;
	return (asObject(init)?.properties ?? []).flatMap((p) => {
		if (p.type !== "Property") return [];
		const params = (unwrap(p.value) as { params?: { name?: string }[] }).params;
		const path = helperText(
			p.value,
			(params ?? []).map((x) => `:${x.name}`),
		);
		return path === undefined ? [] : [path];
	});
}

export class Helpers {
	private readonly parsed = new Map<string, Source>();
	private readonly elsewhere = new Set<string>();

	constructor(
		private readonly root: string,
		private readonly paths: string,
		private readonly reading: Pick<PageReading, "resolve" | "unread">,
	) {}

	private source(file: string): Source {
		let found = this.parsed.get(file);
		if (found === undefined) {
			found = parse(this.root, file);
			this.parsed.set(file, found);
		}
		return found;
	}

	resolve(
		source: Source,
		imports: ReadonlyMap<string, HelperImport>,
		expression: unknown,
	): RoutePath | undefined {
		const n = unwrap(expression);
		if (!isNode(n) || n.type !== "CallExpression") return undefined;
		const call = n as unknown as CallExpression;
		const member = staticMember(call.callee);
		if (member === undefined || member.object.type !== "Identifier") {
			return undefined;
		}
		const args: string[] = [];
		for (const argument of call.arguments) {
			const value = stringValue(argument);
			if (value === undefined) return undefined;
			args.push(value);
		}
		const helper = imports.get(member.object.name);
		if (helper === undefined) return undefined;
		const file = this.reading.resolve(source.file, helper.specifier);
		if (file === undefined) return undefined;
		const constant = exportedConstants(this.source(file).program).find(
			(c) => c.name === helper.imported,
		);
		const object = constant === undefined ? undefined : asObject(constant.init);
		if (object === undefined) return undefined;
		const path = helperText(propertyValue(object, member.property.name), args);
		if (path === undefined) return undefined;
		if (file !== this.paths && !this.elsewhere.has(file)) {
			this.elsewhere.add(file);
			this.reading.unread(
				source,
				helper.node,
				`the paths of a client's pages are the urls of ${this.paths}, which its routes import from the back end's package`,
			);
		}
		return {
			name: member.property.name,
			path,
			resolved: {
				expression: source.text.slice(n.start, n.end),
				helper: file,
			},
		};
	}
}
