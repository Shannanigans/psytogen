import type {
	CallExpression,
	ImportDeclaration,
	ObjectExpression,
} from "oxc-parser";
import { packageParts } from "../checker.js";
import type { ServiceOffer } from "../reading.js";
import { compareText } from "../text.js";
import {
	namesASystem,
	WEBHOOK_SCHEMES,
	type WebhookScheme,
} from "../vocabulary.js";
import { localBinding } from "./origin.js";
import { importCandidates } from "./shapes.js";
import { clientCall } from "./sql.js";
import {
	type AnyNode,
	asCall,
	asObject,
	ENGINE,
	flagOf,
	identifierName,
	keyName,
	literalText,
	propertyValue,
	RUNTIME,
	type Source,
	staticMember,
	stringValue,
	unwrap,
	walk,
} from "./syntax.js";
import { type FileBindings, namesOf, spanRegion } from "./walk.js";

const PURE_PACKAGES: readonly string[] = [
	"effect",
	ENGINE,
	"node:crypto",
	"node:buffer",
	"node:path",
	"node:url",
	"node:util",
];

export type Listed = (file: string) => ReadonlySet<string>;

type FormGiven = { listed: Listed; delegates: ReadonlySet<string> };

export const STAGED: readonly string[] = [
	"stage",
	"stageStart",
	"stageSignal",
	"stageRead",
];

export const ENGINE_READS: readonly string[] = ["rebuildReadModel"];

export const MESSAGE_READS: readonly string[] = [
	"outboxOf",
	"inboxPage",
	"readUpTo",
	"unread",
];

export const PERSON_WRITES: readonly string[] = ["erasePersonStreams"];

export const PERSON_READS: readonly string[] = ["readPersonStreams"];

const JOURNAL_NAMES: readonly string[] = [
	"JournalStore",
	"Writes",
	...STAGED,
	"stageStatement",
	"query",
	"runUnitOfWork",
];

function journalImport(specifier: string, name: string | undefined): boolean {
	return (
		specifier === ENGINE && (name === undefined || JOURNAL_NAMES.includes(name))
	);
}

const OUTSIDE_GLOBALS: readonly string[] = ["fetch", "process", "globalThis"];

export type DefinerKind = "service" | "repository" | "gateway";

export type Definer = {
	kind: DefinerKind;
	file: string;
	name: string;
	call: CallExpression;
};

export const GATEWAY_FORM =
	'a gateway\'s options are written in place, { sends: true or false, reaches: "the system it reaches" }';

export const GATEWAY_FILE_FORM =
	"a gateway is written in a .ts file, gateway(fn, { sends, reaches })";

const GATEWAY_OPTIONS: readonly string[] = ["sends", "reaches"];

export function gatewayOptionsOf(gateway: Definer): {
	sends?: boolean;
	reaches?: string;
} {
	const object = asObject(gateway.call.arguments[1]);
	if (
		object === undefined ||
		object.properties.some(
			(p) =>
				p.type !== "Property" || !GATEWAY_OPTIONS.includes(keyName(p) ?? ""),
		)
	) {
		return {};
	}
	const sends = flagOf(object, "sends");
	const reaches = stringValue(propertyValue(object, "reaches"));
	return {
		...(typeof sends === "boolean" ? { sends } : {}),
		...(reaches !== undefined && namesASystem(reaches) ? { reaches } : {}),
	};
}

export const DELIVERY_FORM =
	'a delivery is written in its gateway\'s file, export const delivery = deliveryFlow("<Module>.<gateway>", <gateway>, { waits })';

export type DeliveryReading = { name: string; retry?: string };

function boundCalls(
	context: StructureContext,
	file: string,
	specifier: string,
	imported: string,
	binding: string,
): { placed: CallExpression[]; others: AnyNode[] } {
	const placed: CallExpression[] = [];
	const others: AnyNode[] = [];
	const source = context.sourceOf(file);
	const imports = context.bindingsOf(file)?.imports;
	if (source === undefined || imports === undefined) return { placed, others };
	const callees = new Set(
		[...imports]
			.filter(
				([, b]) =>
					b.specifier === specifier &&
					b.form === "named" &&
					!b.typeOnly &&
					b.name === imported,
			)
			.map(([local]) => local),
	);
	if (callees.size === 0) return { placed, others };
	const bound = new Set<unknown>();
	for (const statement of source.program.body) {
		const declared =
			statement.type === "ExportNamedDeclaration"
				? statement.declaration
				: undefined;
		if (declared?.type !== "VariableDeclaration" || declared.kind !== "const")
			continue;
		for (const each of declared.declarations) {
			if (identifierName(each.id) === binding) bound.add(unwrap(each.init));
		}
	}
	walk(source.program, (n) => {
		const call = asCall(n);
		const callee = identifierName(unwrap(call?.callee));
		if (
			call === undefined ||
			callee === undefined ||
			!callees.has(callee) ||
			localBinding(source, callee, n) !== undefined
		)
			return;
		if (bound.has(call) && placed.length === 0) placed.push(call);
		else others.push(n);
	});
	return { placed, others };
}

export function deliveriesIn(
	context: StructureContext,
	file: string,
): { read: Map<string, DeliveryReading>; unread: AnyNode[] } {
	const read = new Map<string, DeliveryReading>();
	const { placed, others } = boundCalls(
		context,
		file,
		ENGINE,
		"deliveryFlow",
		"delivery",
	);
	const unread = [...others];
	const gateways = new Set(
		definersIn(context, file, "gateway").map((g) => g.name),
	);
	for (const call of placed) {
		const [named, through, options, ...more] = call.arguments;
		const name = stringValue(named);
		const gateway = identifierName(unwrap(through));
		const object = asObject(options);
		if (
			more.length > 0 ||
			name === undefined ||
			gateway === undefined ||
			!gateways.has(gateway) ||
			object === undefined
		) {
			unread.push(call as unknown as AnyNode);
			continue;
		}
		const within = (o: ObjectExpression | undefined, key: string) =>
			o === undefined ? undefined : asObject(propertyValue(o, key));
		const answered = within(within(object, "waits"), "retry");
		const retry =
			answered === undefined
				? undefined
				: stringValue(propertyValue(answered, "answer"));
		read.set(gateway, { name, ...(retry === undefined ? {} : { retry }) });
	}
	return { read, unread };
}

export const HOOK_FORM = `a webhook is written in its gateway's file, export const hook = webhook("<Module>.<gateway>", { scheme, secret, limits }), its scheme ${WEBHOOK_SCHEMES.map((each) => `"${each}"`).join(", ")}`;

export function hooksIn(
	context: StructureContext,
	file: string,
): {
	read: Map<string, { name: string; scheme: WebhookScheme }>;
	unread: AnyNode[];
} {
	const read = new Map<string, { name: string; scheme: WebhookScheme }>();
	const { placed, others } = boundCalls(
		context,
		file,
		RUNTIME,
		"webhook",
		"hook",
	);
	const unread = [...others];
	const gateways = definersIn(context, file, "gateway");
	for (const call of placed) {
		const [named, options, ...more] = call.arguments;
		const name = stringValue(named);
		const object = asObject(options);
		const written =
			object === undefined ||
			object.properties.some((each) => each.type !== "Property")
				? undefined
				: stringValue(propertyValue(object, "scheme"));
		const scheme = WEBHOOK_SCHEMES.find((each) => each === written);
		const [gateway, ...beside] = gateways;
		if (
			more.length > 0 ||
			name === undefined ||
			scheme === undefined ||
			gateway === undefined ||
			beside.length > 0
		) {
			unread.push(call as unknown as AnyNode);
			continue;
		}
		read.set(gateway.name, { name, scheme });
	}
	return { read, unread };
}

export type Structure = {
	services: Definer[];
	gateways: Definer[];
};

export type StructureContext = {
	sourceOf: (file: string) => Source | undefined;
	bindingsOf: (file: string) => FileBindings | undefined;
};

export function targetOf(
	context: StructureContext,
	file: string,
	specifier: string,
): string | undefined {
	return importCandidates(file, specifier).find(
		(c) => context.sourceOf(c) !== undefined,
	);
}

function purePackage(specifier: string): boolean {
	return PURE_PACKAGES.some(
		(name) => specifier === name || specifier.startsWith(`${name}/`),
	);
}

function ownDefiner(
	context: StructureContext,
	file: string,
	name: string,
): Definer | undefined {
	const bindings = context.bindingsOf(file);
	const declared = bindings?.declared.get(name);
	if (declared === undefined || !declared.declarator) return undefined;
	const call = asCall(unwrap(declared.read));
	const callee = identifierName(unwrap(call?.callee));
	if (call === undefined || callee === undefined) return undefined;
	const imported = bindings?.imports.get(callee);
	if (
		imported === undefined ||
		imported.typeOnly ||
		imported.form !== "named" ||
		imported.specifier !== ENGINE
	) {
		return undefined;
	}
	const kind = imported.name;
	return kind === "service" || kind === "repository" || kind === "gateway"
		? { kind, file, name, call }
		: undefined;
}

export function definerOf(
	context: StructureContext,
	file: string,
	name: string,
): Definer | undefined {
	const own = ownDefiner(context, file, name);
	if (own !== undefined) return own;
	const imported = context.bindingsOf(file)?.imports.get(name);
	if (
		imported === undefined ||
		imported.typeOnly ||
		imported.form !== "named" ||
		imported.name === undefined ||
		!imported.specifier.startsWith(".")
	) {
		return undefined;
	}
	const target = targetOf(context, file, imported.specifier);
	const local =
		target === undefined
			? undefined
			: context.bindingsOf(target)?.exported.get(imported.name);
	return target === undefined || local === undefined
		? undefined
		: ownDefiner(context, target, local);
}

export type Registry = ReadonlyMap<string, ReadonlyMap<string, Definer>>;

const plainProperties = (value: unknown) => {
	const object = asObject(unwrap(value));
	const plain = object?.properties.flatMap((p) => {
		const key = p.type === "Property" && !p.computed ? keyName(p) : undefined;
		return key === undefined || p.type !== "Property"
			? []
			: [{ key, value: p.value }];
	});
	return plain?.length === object?.properties.length ? plain : undefined;
};

export function registryOf(
	context: StructureContext,
	file: string,
	name: string,
): Registry | undefined {
	const imported = context.bindingsOf(file)?.imports.get(name);
	const within =
		imported === undefined
			? file
			: imported.typeOnly ||
					imported.form !== "named" ||
					!imported.specifier.startsWith(".")
				? undefined
				: targetOf(context, file, imported.specifier);
	if (within === undefined) return undefined;
	const bindings = context.bindingsOf(within);
	const local =
		imported === undefined ? name : bindings?.exported.get(imported.name ?? "");
	const declared =
		local === undefined ? undefined : bindings?.declared.get(local);
	if (declared === undefined || !declared.declarator) return undefined;
	const written = plainProperties(declared.read);
	if (written === undefined || written.length === 0) return undefined;
	const entries = new Map<string, ReadonlyMap<string, Definer>>();
	for (const each of written) {
		const definers = new Map<string, Definer>();
		const under = plainProperties(each.value);
		if (under === undefined || under.length === 0) return undefined;
		for (const { key, value } of under) {
			if (stringValue(unwrap(value)) !== undefined) continue;
			const id = identifierName(unwrap(value));
			const found =
				id === undefined ? undefined : definerOf(context, within, id);
			if (found === undefined || found.kind === "service") return undefined;
			definers.set(key, found);
		}
		entries.set(each.key, definers);
	}
	return entries;
}

function walkedIn(context: StructureContext, file: string): Definer[] {
	const source = context.sourceOf(file);
	const registries = [
		...(context.bindingsOf(file)?.imports.keys() ?? []),
	].flatMap((name) => registryOf(context, file, name) ?? []);
	if (source === undefined || registries.length === 0) return [];
	const called = new Set<string>();
	walk(source.program, (n) => {
		const member = staticMember(unwrap(asCall(n)?.callee));
		const key = member && identifierName(member.property);
		if (key !== undefined) called.add(key);
	});
	return registries.flatMap((registry) =>
		[...registry.values()].flatMap((entry) =>
			[...entry].flatMap(([key, found]) => (called.has(key) ? [found] : [])),
		),
	);
}

function serviceOffered(
	context: StructureContext,
	source: Source,
	node: unknown,
): ServiceOffer | undefined {
	const id = unwrap(node);
	const local = identifierName(id);
	if (
		local === undefined ||
		localBinding(source, local, id as AnyNode) !== undefined
	) {
		return undefined;
	}
	const found = definerOf(context, source.file, local);
	return found?.kind === "service"
		? { name: serviceWords(context, found).name, file: found.file }
		: undefined;
}

export function serviceNamed(
	context: StructureContext,
	source: Source,
	node: unknown,
): string | undefined {
	return serviceOffered(context, source, node)?.name;
}

export const RUNNERS: readonly string[] = ["agentTool", "inStep", "runService"];

export function runnerOf(
	context: StructureContext,
	source: Source,
	call: CallExpression,
): string | undefined {
	if (call.type !== "CallExpression") return undefined;
	const callee = unwrap(call.callee);
	const name = identifierName(callee);
	if (
		name === undefined ||
		localBinding(source, name, callee as AnyNode) !== undefined
	) {
		return undefined;
	}
	const binding = context.bindingsOf(source.file)?.imports.get(name);
	return binding === undefined ||
		binding.typeOnly ||
		binding.form !== "named" ||
		binding.specifier !== ENGINE ||
		binding.name === undefined ||
		!RUNNERS.includes(binding.name)
		? undefined
		: binding.name;
}

export function serviceRun(
	context: StructureContext,
	source: Source,
	call: CallExpression,
): Definer | undefined {
	if (runnerOf(context, source, call) !== "runService") return undefined;
	const argument = unwrap(call.arguments[0]);
	const name = identifierName(argument);
	if (
		name === undefined ||
		localBinding(source, name, argument as AnyNode) !== undefined
	) {
		return undefined;
	}
	const found = definerOf(context, source.file, name);
	return found?.kind === "service" ? found : undefined;
}

export function definersIn(
	context: StructureContext,
	file: string,
	kind: DefinerKind,
): Definer[] {
	const names = [...(context.bindingsOf(file)?.declared.keys() ?? [])];
	return names.flatMap((name) => {
		const found = ownDefiner(context, file, name);
		return found?.kind === kind ? [found] : [];
	});
}

export function serviceWords(
	context: StructureContext,
	service: Definer,
): { name: string; description?: string; input?: string; tool?: string } {
	const source = context.sourceOf(service.file);
	const object = asObject(service.call.arguments[0]);
	if (source === undefined || object === undefined) {
		return { name: service.name };
	}
	const declared = context.bindingsOf(service.file)?.declared;
	const text = (key: string): string | undefined => {
		const value = unwrap(propertyValue(object, key));
		const name = identifierName(value);
		const constant = name === undefined ? undefined : declared?.get(name)?.read;
		return literalText(unwrap(constant ?? value));
	};
	const input = unwrap(propertyValue(object, "input")) as AnyNode | undefined;
	const description = text("description");
	const tool = literalText(unwrap(declared?.get("TOOL")?.read));
	return {
		name: text("name") ?? service.name,
		...(description === undefined ? {} : { description }),
		...(input === undefined
			? {}
			: { input: source.text.slice(input.start, input.end) }),
		...(tool === undefined ? {} : { tool }),
	};
}

export function offered(
	context: StructureContext,
	file: string,
	handler: unknown,
): Definer | undefined {
	const node = unwrap(handler);
	const candidates =
		identifierName(node) !== undefined
			? [node]
			: (asCall(node)?.arguments ?? []);
	for (const each of candidates) {
		const name = identifierName(unwrap(each));
		if (name === undefined) continue;
		const found = definerOf(context, file, name);
		if (found?.kind === "service") return found;
	}
	return undefined;
}

function pastImports(
	source: Source,
	bindings: FileBindings,
	delegates: ReadonlySet<string>,
): AnyNode[] {
	const found: AnyNode[] = [];
	walk(source.program, (node) => {
		if (clientCall(node, delegates)) found.push(node);
	});
	for (const each of namesOf(
		spanRegion(source, source.program as unknown as AnyNode),
	)) {
		if ("dynamic" in each) {
			found.push(each.dynamic);
			continue;
		}
		const name = each.id.name;
		if (
			OUTSIDE_GLOBALS.includes(name) &&
			!bindings.declared.has(name) &&
			!bindings.imports.has(name) &&
			localBinding(source, name, each.id) === undefined
		) {
			found.push(each.id);
		}
	}
	return found;
}

type Question = FormGiven & { seen: Set<string>; libraries: Set<string> };

function pure(context: StructureContext, file: string, q: Question): boolean {
	if (q.seen.has(file)) return true;
	q.seen.add(file);
	const bindings = context.bindingsOf(file);
	const source = context.sourceOf(file);
	const own: Question = { ...q, libraries: new Set() };
	const holds =
		bindings !== undefined &&
		source !== undefined &&
		bindings.reexported.size === 0 &&
		!source.program.body.some((s) => s.type === "ExportAllDeclaration") &&
		![...bindings.declared.keys()].some(
			(name) => ownDefiner(context, file, name) !== undefined,
		) &&
		pastImports(source, bindings, q.delegates).length === 0 &&
		source.program.body.every(
			(s) =>
				s.type !== "ImportDeclaration" || inForm(context, file, s, own, false),
		);
	if (holds) for (const name of own.libraries) q.libraries.add(name);
	return holds;
}

function inForm(
	context: StructureContext,
	file: string,
	statement: ImportDeclaration,
	q: Question,
	definers: boolean,
): boolean {
	const specifier = statement.source.value;
	const values = statement.specifiers.filter(
		(s) => !(s.type === "ImportSpecifier" && s.importKind === "type"),
	);
	if (
		statement.importKind === "type" ||
		(statement.specifiers.length > 0 && values.length === 0)
	) {
		return true;
	}
	if (!specifier.startsWith(".")) {
		if (purePackage(specifier)) {
			return values.every(
				(s) =>
					!journalImport(
						specifier,
						s.type === "ImportSpecifier"
							? (identifierName(s.imported) ?? stringValue(s.imported))
							: undefined,
					),
			);
		}
		const { name } = packageParts(specifier);
		const listed = q.listed(file).has(name);
		if (listed) q.libraries.add(name);
		return listed;
	}
	if (
		definers &&
		values.length > 0 &&
		values.every(
			(s) =>
				s.type === "ImportSpecifier" &&
				(definerOf(context, file, s.local.name) ??
					registryOf(context, file, s.local.name)) !== undefined,
		)
	) {
		return true;
	}
	const target = targetOf(context, file, specifier);
	return target !== undefined && pure(context, target, q);
}

export function structureOf(
	context: StructureContext,
	service: Definer,
): Structure {
	const structure: Structure = { services: [], gateways: [] };
	const once = (list: Definer[], found: Definer): void => {
		if (!list.some((d) => d.file === found.file && d.name === found.name)) {
			list.push(found);
		}
	};
	const files = new Set<string>();
	const through = (gateway: Definer): void => {
		once(structure.gateways, gateway);
		if (files.has(gateway.file)) return;
		files.add(gateway.file);
		for (const [local, binding] of context.bindingsOf(gateway.file)?.imports ??
			[]) {
			if (binding.typeOnly || !binding.specifier.startsWith(".")) continue;
			const found = definerOf(context, gateway.file, local);
			if (found?.kind === "gateway") through(found);
		}
	};
	const visit = (svc: Definer): void => {
		once(structure.services, svc);
		if (files.has(svc.file)) return;
		files.add(svc.file);
		for (const [local, binding] of context.bindingsOf(svc.file)?.imports ??
			[]) {
			if (binding.typeOnly || !binding.specifier.startsWith(".")) continue;
			const found = definerOf(context, svc.file, local);
			if (found?.kind === "gateway") through(found);
			if (found?.kind === "service") visit(found);
		}
		for (const found of walkedIn(context, svc.file)) {
			if (found.kind === "gateway") through(found);
		}
	};
	visit(service);
	return structure;
}

export function serviceForm(
	context: StructureContext,
	file: string,
	given: FormGiven,
): { outside?: string; libraries: string[] } {
	const bindings = context.bindingsOf(file);
	const source = context.sourceOf(file);
	if (bindings === undefined || source === undefined) return { libraries: [] };
	const libraries = new Set<string>();
	const found = [
		...pastImports(source, bindings, given.delegates),
		...source.program.body.filter(
			(s) =>
				s.type === "ImportDeclaration" &&
				!inForm(
					context,
					file,
					s,
					{ ...given, seen: new Set(), libraries },
					true,
				),
		),
	];
	const sorted = [...libraries].sort(compareText);
	if (found.length === 0) return { libraries: sorted };
	const first = Math.min(...found.map((n) => n.start));
	const start = source.text.lastIndexOf("\n", first - 1) + 1;
	const line = source.text.slice(start).split(/\r?\n/)[0] ?? "";
	return { outside: line.trim().replace(/;$/, ""), libraries: sorted };
}

export function repositoryNode(definer: Definer): unknown {
	return definer.call.arguments[0];
}

export function definerKey(definer: Pick<Definer, "file" | "name">): string {
	return `${definer.file}\u0000${definer.name}`;
}
