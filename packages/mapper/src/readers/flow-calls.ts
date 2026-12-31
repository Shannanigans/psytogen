import type { CallExpression } from "oxc-parser";
import type { ToolSighting } from "../reading.js";
import { compareText } from "../tree.js";
import { type Bound, localBinding } from "./origin.js";
import { type StructureContext, serviceNamed } from "./services.js";
import {
	cachedBy,
	type ParseFile,
	type Reading,
	type Span,
	TEST_FILE,
} from "./shapes.js";
import {
	type AnyNode,
	asCall,
	asObject,
	ENGINE,
	flagOf,
	identifierName,
	isNode,
	listFiles,
	literalText,
	propertyValue,
	type Source,
	soleFlag,
	staticMember,
	unwrap,
	walk,
} from "./syntax.js";
import {
	type Engine,
	type FileBindings,
	fileBindings,
	namesOf,
	spanRegion,
	topLevelCallee,
} from "./walk.js";

type FlowSource = { readonly package: string };

export const FLOW_PACKAGE = { package: ENGINE } satisfies FlowSource;

export function engineOf(from: FlowSource): Engine {
	const name = from.package;
	return {
		locals: (source, imported) =>
			importedLocals(source.program, imported, (s) => s === name),
		owns: (_source, binding) =>
			binding.specifier === name || binding.specifier.startsWith(`${name}/`),
	};
}

function importedLocals(
	program: Source["program"],
	imported: string,
	from: (specifier: string) => boolean,
): Set<string> {
	const locals = new Set<string>();
	for (const statement of program.body) {
		if (
			statement.type !== "ImportDeclaration" ||
			statement.importKind === "type"
		) {
			continue;
		}
		const named: string[] = [];
		for (const sp of statement.specifiers) {
			if (sp.type !== "ImportSpecifier" || sp.importKind === "type") {
				continue;
			}
			const name =
				sp.imported.type === "Identifier"
					? sp.imported.name
					: sp.imported.value;
			if (name === imported) named.push(sp.local.name);
		}
		if (named.length === 0 || !from(statement.source.value)) continue;
		for (const local of named) locals.add(local);
	}
	return locals;
}

function sightCalls<T extends object = object>(
	engine: Engine,
	parseFile: ParseFile,
	files: readonly string[],
	imported: "tool",
	nameOf: (call: CallExpression) => unknown,
	reading: Pick<Reading, "unread">,
	more: (
		call: CallExpression,
		resolve: (node: unknown) => unknown,
		source: Source,
		name: string,
	) => T | undefined,
): ({ name: string; file: string } & Partial<T>)[] {
	const found: ({ name: string; file: string } & Partial<T>)[] = [];
	for (const file of files) {
		const source = parseFile(file);
		const locals = engine.locals(source, imported);
		if (locals.size === 0) continue;
		const resolve = constantResolver(source);
		walk(source.program, (node) => {
			if (node.type !== "CallExpression") return;
			const call = node as unknown as CallExpression;
			const callee = topLevelCallee(source, call);
			if (callee === undefined || !locals.has(callee)) return;
			const name = literalText(resolve(unwrap(nameOf(call))));
			if (name === undefined) {
				reading.unread(source, call);
				return;
			}
			const read = more(call, resolve, source, name);
			if (read === undefined) reading.unread(source, call);
			found.push({ name, file, ...read } as {
				name: string;
				file: string;
			} & Partial<T>);
		});
	}
	return found.sort(
		(a, b) => compareText(a.file, b.file) || compareText(a.name, b.name),
	);
}

function localConstant(bound: Bound | undefined): unknown {
	return bound?.kind === "variable" &&
		bound.keyword === "const" &&
		bound.path?.length === 0 &&
		isNode(bound.init)
		? bound.init
		: undefined;
}

function constantResolver(source: Source): (node: unknown) => unknown {
	const consts = new Map<string, unknown>();
	for (const statement of source.program.body) {
		const declaration =
			statement.type === "ExportNamedDeclaration"
				? statement.declaration
				: statement;
		if (
			declaration?.type === "VariableDeclaration" &&
			declaration.kind === "const"
		) {
			for (const d of declaration.declarations) {
				const name = identifierName(d.id);
				if (name !== undefined) consts.set(name, d.init);
			}
		}
	}
	return (node) => {
		const id = unwrap(node);
		const name = identifierName(id);
		if (name === undefined) return node;
		const local = localBinding(source, name, id as Span);
		if (local !== undefined) return localConstant(local) ?? node;
		return consts.has(name) ? consts.get(name) : node;
	};
}

export const APPROVAL_FORM =
	"an approval is written in place, approval: true or approval: false";

const ACTING: readonly string[] = [
	"runService",
	"inStep",
	"runUnitOfWork",
	"step",
	"startFlow",
	"signal",
	"FlowContext",
];

function actOf(
	layer: StructureContext,
	source: Source,
	run: Span | undefined,
): { what: string; at: AnyNode } | undefined {
	const bindings = layer.bindingsOf(source.file);
	const regions = run === undefined ? [] : [spanRegion(source, run)];
	for (const region of regions) {
		for (const name of namesOf(region)) {
			if ("dynamic" in name || localBinding(source, name.id.name, name.id))
				continue;
			const imported = bindings?.imports.get(name.id.name);
			const member = staticMember(asCall(name.at)?.callee ?? name.at);
			const what =
				imported?.specifier === FLOW_PACKAGE.package
					? ACTING.find((each) => each === imported.name)
					: imported?.specifier === "effect" &&
							imported.name === "Effect" &&
							/^run[A-Z]/.test(member?.property.name ?? "")
						? `Effect.${member?.property.name}`
						: undefined;
			if (what !== undefined) return { what, at: name.at };
			const read = imported ? undefined : bindings?.declared.get(name.id.name);
			if (read?.read && !regions.some((r) => r.node === read.read))
				regions.push(spanRegion(source, read.read));
		}
	}
	return undefined;
}

export function readTools(
	root: string,
	server: string,
	reading: Reading,
	parseFile: ParseFile,
): ToolSighting[] {
	const files = listFiles(root, server, ["**/*.ts"]).filter(
		(file) => !TEST_FILE.test(file),
	);
	const engine = engineOf(FLOW_PACKAGE);
	const layer = structureContext(parseFile, (file) => files.includes(file));
	const tools = sightCalls<{ approval?: boolean }>(
		engine,
		parseFile,
		files,
		"tool",
		(call) => {
			const object = asObject(call.arguments[0]);
			return object === undefined ? undefined : propertyValue(object, "name");
		},
		reading,
		(call, _resolve, source, name) => {
			const object = asObject(call.arguments[0]);
			const flag = object === undefined ? "other" : flagOf(object, "approval");
			if (flag === "other") reading.unread(source, call, APPROVAL_FORM);
			const act = actOf(layer, source, object && propertyValue(object, "run"));
			if (act !== undefined)
				reading.unread(
					source,
					act.at,
					`the tool ${name} acts on its own, through ${act.what}: offer a service as agentTool(<service>, <rule>, { approval }) instead`,
				);
			return typeof flag === "boolean" ? { approval: flag } : {};
		},
	);
	const offered: ToolSighting[] = [];
	for (const file of files) {
		const source = parseFile(file);
		const locals = engine.locals(source, "agentTool");
		if (locals.size === 0) continue;
		walk(source.program, (node) => {
			if (node.type !== "CallExpression") return;
			const call = node as unknown as CallExpression;
			const callee = topLevelCallee(source, call);
			if (callee === undefined || !locals.has(callee)) return;
			const name = serviceNamed(layer, source, call.arguments[0]);
			if (name === undefined) {
				reading.unread(source, call);
				return;
			}
			if (soleFlag(call.arguments[2], "approval") === "other") {
				reading.unread(source, call, APPROVAL_FORM);
			}
			offered.push({ name, file });
		});
	}
	return [...tools, ...offered].sort(
		(a, b) => compareText(a.file, b.file) || compareText(a.name, b.name),
	);
}

function structureContext(
	parseFile: ParseFile,
	known: (file: string) => boolean,
): StructureContext {
	const bindings = new Map<string, FileBindings | undefined>();
	const sourceOf = (file: string) =>
		known(file) ? parseFile(file) : undefined;
	return {
		sourceOf,
		bindingsOf: (file) =>
			cachedBy(bindings, file, () => {
				const source = sourceOf(file);
				return source === undefined ? undefined : fileBindings(source);
			}),
	};
}
