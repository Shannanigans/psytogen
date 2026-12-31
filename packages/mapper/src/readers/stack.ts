import { posix } from "node:path";
import type { StackKind } from "../vocabulary.js";
import type { Reading } from "./shapes.js";
import {
	type AnyNode,
	asCall,
	asObject,
	identifierName,
	isNode,
	keyName,
	type Source,
	staticMember,
	stringValue,
	unwrap,
	walk,
} from "./syntax.js";
import { fileBindings, firstLineOf, lineOf } from "./walk.js";

type Node = AnyNode & Record<string, unknown>;

export type StackInput = {
	app: Source;
	from: (
		s: Source,
		local: unknown,
	) => { file: string; name: string } | undefined;
	source: (file: string) => Source | undefined;
	exported: (s: Source | undefined, name: string) => AnyNode | undefined;
	routes: (call: unknown) => readonly string[] | undefined;
	placed: (statement: AnyNode) => boolean;
	hooks: string;
};

function statements(fn: unknown): Node[] {
	const body = unwrap((fn as Node | undefined)?.body);
	return isNode(body) ? (((body as Node).body ?? []) as Node[]) : [];
}

function keysOf(object: unknown): string[] | undefined {
	const literal = asObject(object);
	if (literal === undefined) return undefined;
	const keys: string[] = [];
	for (const p of literal.properties) {
		const key = p.type === "Property" ? keyName(p) : undefined;
		if (key === undefined) return undefined;
		keys.push(key);
	}
	return keys;
}

const textOf = (s: Source, at: AnyNode) => s.text.slice(at.start, at.end);

function packageOf(s: Source, local: unknown): string | undefined {
	const name = identifierName(unwrap(local));
	const bound =
		name === undefined ? undefined : fileBindings(s).imports.get(name);
	return bound === undefined ||
		bound.typeOnly ||
		bound.specifier.startsWith(".")
		? undefined
		: bound.specifier;
}

export function readStack(input: StackInput, reading: Reading): void {
	const { app } = input;
	const build = input.exported(app, "buildApp");
	if (build === undefined) return;
	const here = posix.dirname(app.file);
	const entry = (
		s: Source,
		at: AnyNode,
		kind: StackKind,
		name: string,
		from?: string,
	) =>
		reading.stack.push({
			kind,
			name,
			file: s.file,
			line: lineOf(s, at.start),
			...(from === undefined ? {} : { from }),
		});
	const touches = (s: Source, at: AnyNode) => {
		let met = false;
		walk(at, (n) => {
			const call = asCall(n);
			const callee = unwrap(call?.callee);
			if (
				call !== undefined &&
				(identifierName(staticMember(callee)?.object) === "app" ||
					packageOf(s, callee) === "fastify" ||
					call.arguments.some((a) => identifierName(a) === "app"))
			)
				met = true;
		});
		return met;
	};
	const unread = (s: Source, at: AnyNode) => {
		if (input.placed(at) || !touches(s, at)) return;
		reading.unresolved.push({
			file: s.file,
			text: firstLineOf(s, at).replace(/;$/, ""),
			form: "stack",
		});
	};
	const server = (s: Source, statement: Node): boolean => {
		const [made, ...more] = (statement.declarations ?? []) as Node[];
		const call = asCall(unwrap(made?.init));
		const given = (call?.arguments ?? []) as unknown[];
		const keys = given.length === 0 ? [] : keysOf(given[0]);
		if (
			statement.type !== "VariableDeclaration" ||
			statement.kind !== "const" ||
			made === undefined ||
			more.length > 0 ||
			identifierName(made.id) !== "app" ||
			call === undefined ||
			packageOf(s, call.callee) !== "fastify" ||
			given.length > 1 ||
			keys === undefined
		)
			return false;
		entry(
			s,
			statement,
			"server",
			keys.length === 0 ? "Fastify" : `Fastify: ${keys.join(", ")}`,
		);
		return true;
	};
	const registration = (
		s: Source,
		statement: Node,
		mounts: boolean,
	): boolean => {
		const call =
			statement.type === "ExpressionStatement"
				? asCall(unwrap(statement.expression))
				: undefined;
		if (call === undefined) return false;
		const given = (call.arguments ?? []) as unknown[];
		const member = staticMember(unwrap(call.callee));
		if (member !== undefined && identifierName(member.object) === "app") {
			const method = member.property.name;
			if (method === "addHook") {
				const hook = stringValue(given[0]);
				if (hook === undefined || given.length !== 2) return false;
				entry(s, statement, "hook", hook);
				return true;
			}
			if (method === "setErrorHandler") {
				if (given.length !== 1) return false;
				entry(s, statement, "errors", "error handler");
				return true;
			}
			if (method === "decorate") {
				const name = stringValue(given[0]);
				const value = unwrap(given[1]);
				const made = asCall(value);
				const written =
					identifierName(value) !== undefined ||
					(made !== undefined &&
						identifierName(unwrap(made.callee)) !== undefined);
				const text = isNode(value) ? textOf(s, value) : "";
				if (
					name === undefined ||
					given.length !== 2 ||
					!written ||
					text.includes("\n")
				)
					return false;
				entry(s, statement, "decoration", `${name}: ${text}`);
				return true;
			}
			if (method === "register") {
				const plugin = packageOf(s, given[0]);
				const options = given.length > 1 ? keysOf(given[1]) : [];
				if (plugin === undefined || given.length > 2 || options === undefined)
					return false;
				const object = asObject(given[1]);
				const prefix = object?.properties.find(
					(p) => p.type === "Property" && keyName(p) === "prefix",
				);
				const at =
					prefix?.type === "Property" ? stringValue(prefix.value) : undefined;
				entry(
					s,
					statement,
					"plugin",
					at === undefined ? plugin : `${plugin} at ${at}`,
				);
				return true;
			}
			const routes = input.routes(call);
			if (routes === undefined || routes.length === 0) return false;
			entry(s, statement, "route", routes.join(", "));
			return true;
		}
		const name = identifierName(unwrap(call.callee));
		const target = mounts ? input.from(s, call.callee) : undefined;
		if (
			name === undefined ||
			target === undefined ||
			identifierName(unwrap(given[0])) !== "app"
		)
			return false;
		entry(s, statement, "mount", name, target.file);
		const into =
			posix.dirname(target.file) === here && target.file !== input.hooks
				? input.source(target.file)
				: undefined;
		if (into !== undefined)
			for (const inner of statements(input.exported(into, target.name)))
				if (!registration(into, inner, false)) unread(into, inner);
		return true;
	};
	for (const statement of statements(build)) {
		if (
			statement.type === "ReturnStatement" &&
			identifierName(unwrap(statement.argument)) === "app"
		)
			continue;
		if (!server(app, statement) && !registration(app, statement, true))
			unread(app, statement);
	}
}
