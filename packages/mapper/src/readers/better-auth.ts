import type { CallExpression } from "oxc-parser";
import type { Library } from "../reading.js";
import { localBinding } from "./origin.js";
import { type StructureContext, targetOf } from "./services.js";
import { FUNCTION_TYPES } from "./shapes.js";
import {
	type AnyNode,
	identifierName,
	isNode,
	type Source,
	staticMember,
	unwrap,
} from "./syntax.js";

const BETTER_AUTH: Library = "better-auth";

const SAME_DIRECTORY = /^\.\/[^/]+$/;

function typeAlias(
	source: Source,
	name: string,
):
	| (AnyNode & { typeAnnotation?: unknown; typeParameters?: unknown })
	| undefined {
	for (const statement of source.program.body as unknown as AnyNode[]) {
		const s = statement as AnyNode & { declaration?: unknown };
		const d = (
			s.type === "ExportNamedDeclaration" ? s.declaration : s
		) as AnyNode & { id?: unknown };
		if (!isNode(d) || d.type !== "TSTypeAliasDeclaration") continue;
		if (identifierName(d.id) === name) return d;
	}
	return undefined;
}

function bindsType(source: Source, name: string): boolean {
	for (const statement of source.program.body as unknown as AnyNode[]) {
		const s = statement as AnyNode & {
			declaration?: unknown;
			specifiers?: { local: unknown }[];
		};
		if (s.type === "ImportDeclaration") {
			if ((s.specifiers ?? []).some((sp) => identifierName(sp.local) === name))
				return true;
			continue;
		}
		const d = (
			s.type === "ExportNamedDeclaration" ? s.declaration : s
		) as AnyNode & { id?: unknown };
		if (
			isNode(d) &&
			(d.type === "TSTypeAliasDeclaration" ||
				d.type === "TSInterfaceDeclaration" ||
				d.type === "ClassDeclaration") &&
			identifierName(d.id) === name
		)
			return true;
	}
	return false;
}

function returnsOf(fn: AnyNode): AnyNode[] {
	const out: AnyNode[] = [];
	const visit = (value: unknown): void => {
		if (Array.isArray(value)) {
			for (const item of value) visit(item);
			return;
		}
		if (!isNode(value) || FUNCTION_TYPES.includes(value.type)) return;
		if (value.type === "ReturnStatement") {
			out.push(value);
			return;
		}
		for (const [key, child] of Object.entries(value)) {
			if (key !== "parent" && typeof child === "object" && child !== null) {
				visit(child);
			}
		}
	};
	visit((fn as AnyNode & { body?: unknown }).body);
	return out;
}

function makesBetterAuth(
	context: StructureContext,
	source: Source,
	name: string,
): boolean {
	const bindings = context.bindingsOf(source.file);
	const declared = bindings?.declared.get(name);
	if (declared === undefined || declared.node.type !== "FunctionDeclaration")
		return false;
	const returns = returnsOf(declared.node);
	if (returns.length === 0) return false;
	return returns.every((r) => {
		const argument = unwrap((r as AnyNode & { argument?: unknown }).argument);
		if (!isNode(argument) || argument.type !== "CallExpression") return false;
		const callee = unwrap((argument as unknown as CallExpression).callee);
		const local = identifierName(callee);
		if (local === undefined || !isNode(callee)) return false;
		if (localBinding(source, local, callee) !== undefined) return false;
		const imported = bindings?.imports.get(local);
		return (
			imported !== undefined &&
			imported.specifier === BETTER_AUTH &&
			imported.form === "named" &&
			imported.name === "betterAuth" &&
			!imported.typeOnly
		);
	});
}

function aliasesBetterAuth(
	context: StructureContext,
	source: Source,
	alias: AnyNode & { typeAnnotation?: unknown; typeParameters?: unknown },
): boolean {
	if (isNode(alias.typeParameters)) return false;
	if (bindsType(source, "ReturnType")) return false;
	const t = alias.typeAnnotation as AnyNode & {
		typeName?: unknown;
		typeArguments?: { params?: unknown[] } | null;
	};
	if (!isNode(t) || t.type !== "TSTypeReference") return false;
	if (identifierName(t.typeName) !== "ReturnType") return false;
	const params = t.typeArguments?.params ?? [];
	const [query] = params;
	if (params.length !== 1 || !isNode(query)) return false;
	const q = query as AnyNode & { exprName?: unknown; typeArguments?: unknown };
	if (q.type !== "TSTypeQuery" || isNode(q.typeArguments)) return false;
	const name = identifierName(q.exprName);
	return name !== undefined && makesBetterAuth(context, source, name);
}

function typeIsBetterAuth(
	context: StructureContext,
	source: Source,
	name: string,
): boolean {
	const own = typeAlias(source, name);
	if (own !== undefined) return aliasesBetterAuth(context, source, own);
	const imported = context.bindingsOf(source.file)?.imports.get(name);
	if (
		imported === undefined ||
		imported.form !== "named" ||
		imported.name === undefined ||
		!SAME_DIRECTORY.test(imported.specifier)
	)
		return false;
	const file = targetOf(context, source.file, imported.specifier);
	const target = file === undefined ? undefined : context.sourceOf(file);
	const alias =
		target === undefined ? undefined : typeAlias(target, imported.name);
	return (
		target !== undefined &&
		alias !== undefined &&
		aliasesBetterAuth(context, target, alias)
	);
}

export function mountedLibrary(
	context: StructureContext,
	source: Source,
	call: CallExpression,
): Library | undefined {
	if ((call as unknown as AnyNode).type !== "CallExpression") return undefined;
	const member = staticMember(unwrap(call.callee));
	if (member === undefined || member.property.name !== "handler")
		return undefined;
	const object = unwrap(member.object);
	const name = identifierName(object);
	if (name === undefined || !isNode(object)) return undefined;
	const bound = localBinding(source, name, object);
	if (
		bound === undefined ||
		bound.kind !== "parameter" ||
		bound.path === undefined ||
		bound.path.length !== 0
	)
		return undefined;
	const annotation = bound.annotation as AnyNode & {
		typeAnnotation?: unknown;
	};
	const type = (
		isNode(annotation) && annotation.type === "TSTypeAnnotation"
			? annotation.typeAnnotation
			: annotation
	) as AnyNode & { typeName?: unknown; typeArguments?: unknown };
	if (
		!isNode(type) ||
		type.type !== "TSTypeReference" ||
		isNode(type.typeArguments)
	)
		return undefined;
	const typeName = identifierName(type.typeName);
	if (typeName === undefined) return undefined;
	return typeIsBetterAuth(context, source, typeName) ? BETTER_AUTH : undefined;
}
