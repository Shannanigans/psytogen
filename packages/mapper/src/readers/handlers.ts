import type { CallExpression, TaggedTemplateExpression } from "oxc-parser";
import type {
	GatewayOffer,
	HandlerRead,
	HandlerReading,
	HandlerStop,
	HandlerWrite,
	Library,
	RepositorySighting,
	ServiceOffer,
	ServiceSighting,
	TableRead,
} from "../reading.js";
import {
	everyStep,
	isUnread,
	type ReadDependency,
	type Step,
} from "../steps.js";
import { compareText } from "../tree.js";
import { mountedLibrary } from "./better-auth.js";
import { localBinding } from "./origin.js";
import {
	type CodeIndex,
	type Reachable,
	reach,
	referenceDefault,
	resolveCall,
} from "./reach.js";
import { RuleReader } from "./rules.js";
import {
	DELIVERY_FORM,
	type Definer,
	type DeliveryReading,
	definerKey,
	definerOf,
	definersIn,
	deliveriesIn,
	ENGINE_READS,
	GATEWAY_FORM,
	gatewayOptionsOf,
	HOOK_FORM,
	hooksIn,
	type Listed,
	MESSAGE_READS,
	offered,
	PERSON_READS,
	PERSON_WRITES,
	type Registry,
	RUNNERS,
	registryOf,
	repositoryNode,
	STAGED,
	type Structure,
	type StructureContext,
	serviceForm,
	serviceWords,
	structureOf,
} from "./services.js";
import {
	ANY_TEST_FILE,
	cachedBy,
	type Handler,
	importCandidates,
	isClass,
	type Reading,
	type Span,
} from "./shapes.js";
import {
	clientCall,
	readsTable,
	type StatementReader,
	searchTables,
	sqlStatement,
	startsAsWrite,
} from "./sql.js";
import { stepsOf } from "./steps.js";
import {
	type AnyNode,
	asCall,
	ENGINE,
	identifierName,
	isNode,
	RUNTIME,
	type Source,
	staticMember,
	unwrap,
	walk as walkNodes,
} from "./syntax.js";
import {
	type FileBindings,
	fileBindings,
	firstLineOf,
	type Name,
} from "./walk.js";

type StopContext = {
	index: CodeIndex;
	bindingsOf: (file: string) => FileBindings | undefined;
};

function ownName(bindings: FileBindings, name: string): boolean {
	const imported = bindings.imports.get(name);
	return (
		bindings.declared.has(name) || imported?.specifier.startsWith(".") === true
	);
}

function outsideName(
	context: StopContext,
	layer: StructureContext,
	file: string,
	name: string,
	seen: Set<string> = new Set(),
): boolean {
	const key = `${file}\u0000${name}`;
	if (seen.has(key)) return false;
	seen.add(key);
	const bindings = context.bindingsOf(file);
	if (bindings === undefined) return false;
	const declared = bindings.declared.get(name);
	if (declared !== undefined) {
		if (declared.stop !== undefined) return true;
		const read = unwrap(declared.read);
		if (isClass(read)) return true;
		if (isNode(read) && read.type === "NewExpression") {
			const made = identifierName(
				unwrap((read as unknown as { callee: unknown }).callee),
			);
			return made === undefined || ownName(bindings, made);
		}
		const made = identifierName(unwrap(asCall(read)?.callee));
		return (
			made !== undefined && resolveCall(context.index, file, made) !== undefined
		);
	}
	const imported = bindings.imports.get(name);
	if (
		imported === undefined ||
		imported.typeOnly ||
		!imported.specifier.startsWith(".")
	) {
		return false;
	}
	const candidates = importCandidates(file, imported.specifier);
	if (imported.form !== "named") return true;
	const target = candidates.find((c) => context.index.byFile.has(c));
	if (target === undefined) return true;
	const theirs = imported.name ?? "";
	if (context.bindingsOf(target)?.declared.has(theirs) === true) {
		return (
			definerOf(layer, target, theirs) !== undefined ||
			outsideName(context, layer, target, theirs, seen)
		);
	}
	const again = context.bindingsOf(target)?.reexported.get(theirs);
	return (
		again === undefined || again.typeOnly || again.specifier.startsWith(".")
	);
}

function isStore(
	source: Source,
	value: unknown,
	statements: StatementReader,
): boolean {
	return STORES.includes(statements.values.of(source, value) ?? "");
}

const STORES: readonly string[] = ["Store", "PostgresStore", "StoreReads"];

function callsEngine(
	context: StopContext,
	file: string,
	call: CallExpression,
	names: readonly string[],
	from: string = ENGINE,
): boolean {
	if (call.type !== "CallExpression") return false;
	const callee = unwrap(call.callee);
	const name = identifierName(callee);
	if (name === undefined) return false;
	const source = context.index.byFile.get(file);
	if (
		source !== undefined &&
		localBinding(source, name, callee as Span) !== undefined
	) {
		return false;
	}
	const binding = context.bindingsOf(file)?.imports.get(name);
	return (
		binding !== undefined &&
		!binding.typeOnly &&
		binding.form === "named" &&
		binding.specifier === from &&
		binding.name !== undefined &&
		names.includes(binding.name)
	);
}

const unnamedRunner = (runner: string): string =>
	`${runner} runs a service the map cannot name; offer it by the name its service(…) is bound to`;

function ownRepository(
	layer: StructureContext,
	source: Source,
	call: CallExpression,
): Definer | undefined {
	if (call.type !== "CallExpression") return undefined;
	const callee = unwrap(call.callee);
	const name = identifierName(callee);
	if (
		name === undefined ||
		localBinding(source, name, callee as Span) !== undefined
	) {
		return undefined;
	}
	const found = definerOf(layer, source.file, name);
	return found?.kind === "repository" && found.file === source.file
		? found
		: undefined;
}

const JOURNAL_READS: readonly string[] = [
	"load",
	"subscribe",
	"highest",
	"highestOfKind",
	"noLaterThan",
	"instance",
	"instances",
	"waitingFor",
	"waitingCount",
];

function isJournalRead(
	source: Source,
	call: CallExpression,
	statements: StatementReader,
): boolean {
	const member = staticMember(call.callee);
	return (
		member !== undefined &&
		JOURNAL_READS.includes(member.property.name) &&
		isStore(source, member.object, statements)
	);
}

const STORE_WRITES: readonly string[] = ["append", "fork"];

function writesOutside(
	context: StopContext,
	source: Source,
	call: CallExpression,
	delegates: ReadonlySet<string>,
): boolean {
	const member = staticMember(call.callee);
	let root = unwrap(member?.object);
	for (let m = staticMember(root); m !== undefined; m = staticMember(root)) {
		root = unwrap(m.object);
	}
	const name = identifierName(root);
	const imported =
		name === undefined || localBinding(source, name, root as Span) !== undefined
			? undefined
			: context.bindingsOf(source.file)?.imports.get(name);
	return (
		clientCall(call as unknown as AnyNode, delegates) ||
		(member !== undefined &&
			STORE_WRITES.includes(member.property.name) &&
			(imported === undefined || imported.specifier.startsWith(".")))
	);
}

function compareLines(a: HandlerStop, b: HandlerStop): number {
	return compareText(a.file, b.file) || compareText(a.text, b.text);
}

function rankOf(x: HandlerRead | HandlerWrite): number {
	return "table" in x ? 2 : "library" in x ? 1 : 0;
}

function readKey(read: HandlerRead): string {
	if ("library" in read) return `${read.file}\u0001${read.library}`;
	return "journal" in read
		? `${read.file}\u0000\u0000${read.via ?? ""}${read.message === true ? "\u0000message" : ""}`
		: `${read.file}\u0000${read.table}`;
}

function compareHandlerReads(a: HandlerRead, b: HandlerRead): number {
	return (
		compareText(a.file, b.file) ||
		rankOf(a) - rankOf(b) ||
		compareText("table" in a ? a.table : "", "table" in b ? b.table : "") ||
		compareText(
			"via" in a ? (a.via ?? "") : "",
			"via" in b ? (b.via ?? "") : "",
		)
	);
}

function writeKey(write: HandlerWrite): string {
	if ("library" in write) return `${write.file}\u0001${write.library}`;
	return "append" in write
		? `${write.file}\u0000\u0000\u0000${write.via ?? ""}${write.message === true ? "\u0000message" : ""}`
		: `${write.file}\u0000${write.table}\u0000${write.op}${write.staged === true ? "\u0000staged" : ""}`;
}

function compareHandlerWrites(a: HandlerWrite, b: HandlerWrite): number {
	return (
		compareText(a.file, b.file) ||
		rankOf(a) - rankOf(b) ||
		compareText("table" in a ? a.table : "", "table" in b ? b.table : "") ||
		compareText("op" in a ? a.op : "", "op" in b ? b.op : "") ||
		compareText(
			"via" in a ? (a.via ?? "") : "",
			"via" in b ? (b.via ?? "") : "",
		)
	);
}

type WalkedEntry = Pick<HandlerReading, "writes" | "reads" | "stops">;

function unionOf(entries: readonly WalkedEntry[]): WalkedEntry {
	const writes = new Map<string, HandlerWrite>();
	const reads = new Map<string, HandlerRead>();
	const stops = new Map<string, HandlerStop>();
	for (const e of entries) {
		for (const w of e.writes) writes.set(writeKey(w), w);
		for (const r of e.reads) reads.set(readKey(r), r);
		for (const s of e.stops ?? []) stops.set(`${s.file}\u0000${s.text}`, s);
	}
	return {
		writes: [...writes.values()].sort(compareHandlerWrites),
		reads: [...reads.values()].sort(compareHandlerReads),
		...(stops.size === 0
			? {}
			: { stops: [...stops.values()].sort(compareLines) }),
	};
}

export function readHandlers(
	index: CodeIndex,
	statements: StatementReader,
	handlers: readonly Handler[],
	reading: Reading,
	given: {
		tables?: ReadonlySet<string>;
		delegates?: ReadonlySet<string>;
		listed?: Listed;
		start?: string;
	} = {},
): {
	reads: TableRead[];
	handlers: HandlerReading[];
	offers: Map<string, ServiceOffer>;
	services: ServiceSighting[];
	repositories: RepositorySighting[];
	gateways: GatewayOffer[];
	registry: (file: string, name: string) => Registry | undefined;
} {
	const tables = given.tables ?? new Set<string>();
	const delegates = given.delegates ?? new Set<string>();
	const listed = given.listed ?? (() => new Set<string>());
	const reads = new Map<string, TableRead>();
	const walked: HandlerReading[] = [];
	const sources = new Map(index.sources.map((s) => [s.file, s]));
	const bindings = new Map<string, FileBindings | undefined>();
	const context: StopContext = {
		index,
		bindingsOf: (file) =>
			cachedBy(bindings, file, () => {
				const source = sources.get(file);
				return source === undefined ? undefined : fileBindings(source);
			}),
	};
	const layer: StructureContext = {
		sourceOf: (file) => sources.get(file),
		bindingsOf: context.bindingsOf,
	};
	const namedOf = (list: readonly Definer[]): GatewayOffer[] =>
		list
			.map((d) => ({
				name: d.kind === "service" ? serviceWords(layer, d).name : d.name,
				file: d.file,
				...(d.kind === "gateway" ? gatewayOptionsOf(d) : {}),
			}))
			.sort(
				(a, b) => compareText(a.file, b.file) || compareText(a.name, b.name),
			);
	const sent = new Set<string>();
	const spanOf = (source: Source, at: AnyNode): string =>
		JSON.stringify([source.file, at.start, at.end]);
	const walk = (
		starts: readonly (Reachable & { via: string })[],
	): WalkedEntry => {
		const handlerReads = new Map<string, HandlerRead>();
		let via: string | undefined;
		let reached = new Set<AnyNode>();
		const viaOf = (file: string): { via?: string } =>
			via === undefined || via === file ? {} : { via };
		const readOf = (r: HandlerRead): void => {
			handlerReads.set(readKey(r), r);
		};
		const writes = new Map<string, HandlerWrite>();
		const write = (w: HandlerWrite): void => {
			writes.set(writeKey(w), w);
		};
		const stops = new Map<string, HandlerStop>();
		const stop = (source: Source, at: AnyNode): void => {
			const text = firstLineOf(source, at);
			stops.set(`${source.file}\u0000${text}`, { file: source.file, text });
		};
		const follow = (repository: Definer): void => {
			const node = repositoryNode(repository) as AnyNode;
			if (reached.has(node)) return;
			reached.add(node);
			reach(index, repository.file, node, visit, reached, tagged, named);
		};
		const visit = (file: string, call: CallExpression): void => {
			const source = sources.get(file);
			if (source === undefined) return;
			if (callsEngine(context, file, call, MESSAGE_READS)) {
				readOf({ journal: true, file, ...viaOf(file), message: true });
			} else if (
				isJournalRead(source, call, statements) ||
				callsEngine(context, file, call, ENGINE_READS) ||
				callsEngine(context, file, call, PERSON_READS, RUNTIME)
			) {
				readOf({ journal: true, file, ...viaOf(file) });
			}
			if (callsEngine(context, file, call, STAGED)) {
				write({ append: true, file, ...viaOf(file) });
			}
			if (callsEngine(context, file, call, PERSON_WRITES, RUNTIME)) {
				write({ append: true, file, ...viaOf(file), message: true });
			}
			const searched = searchTables(source, context.bindingsOf(file), call);
			if (typeof searched === "object") {
				for (const table of searched) {
					if (tables.has(table)) readOf({ table, file });
				}
			}
			if (writesOutside(context, source, call, delegates)) {
				stop(source, call as unknown as AnyNode);
			}
			const repository = ownRepository(layer, source, call);
			if (repository !== undefined) follow(repository);
		};
		const tagged = (file: string, node: TaggedTemplateExpression): void => {
			const source = sources.get(file);
			if (source === undefined) return;
			if (clientCall(node as unknown as AnyNode, delegates)) {
				stop(source, node as unknown as AnyNode);
				return;
			}
			if (!statements.tag(source, node)) {
				if (startsAsWrite(node) || readsTable(node, tables)) stop(source, node);
				return;
			}
			const statement = sqlStatement(node, tables);
			if (typeof statement !== "object") return;
			if ("reads" in statement) {
				for (const table of statement.reads) readOf({ table, file });
			} else {
				write({
					table: statement.table,
					op: statement.op,
					file,
					...(statements.stagedTag(source, unwrap(node.tag))
						? { staged: true as const }
						: {}),
				});
			}
		};
		const named = (file: string, name: Name): void => {
			const source = sources.get(file);
			if (source === undefined) return;
			const given = referenceDefault(index, file, name.id.name);
			const fallback =
				given === undefined ? undefined : definerOf(layer, file, given);
			if (fallback?.kind === "repository") {
				follow(fallback);
				return;
			}
			if (outsideName(context, layer, file, name.id.name)) {
				stop(source, name.at);
			}
		};
		const byVia = new Map<string, typeof starts>();
		for (const each of starts) {
			byVia.set(each.via, [...(byVia.get(each.via) ?? []), each]);
		}
		for (const [given, group] of byVia) {
			via = given;
			reached = new Set(group.map((s) => s.node));
			for (const each of group) {
				reach(index, each.file, each.node, visit, reached, tagged, named);
			}
		}
		via = undefined;
		return {
			writes: [...writes.values()].sort(compareHandlerWrites),
			reads: [...handlerReads.values()].sort(compareHandlerReads),
			...(stops.size === 0
				? {}
				: { stops: [...stops.values()].sort(compareLines) }),
		};
	};
	const structures = new Map<string, Structure>();
	const structureFor = (service: Definer): Structure =>
		cachedBy(structures, definerKey(service), () =>
			structureOf(layer, service),
		);
	const ownEntries = new Map<string, WalkedEntry>();
	const ownEntry = (repository: Definer): WalkedEntry =>
		cachedBy(ownEntries, definerKey(repository), () =>
			walk([
				{
					file: repository.file,
					node: repositoryNode(repository) as AnyNode,
					via: repository.file,
				},
			]),
		);
	const body = {
		layer,
		writes: (repository: Definer) => ownEntry(repository).writes.length > 0,
	};
	const forms = new Map<string, ReturnType<typeof serviceForm>>();
	const formFor = (file: string) =>
		cachedBy(forms, file, () =>
			serviceForm(layer, file, { listed, delegates }),
		);
	const stepsRead = new Map<string, Step<ReadDependency>[]>();
	const stepsFor = (service: Definer): Step<ReadDependency>[] =>
		cachedBy(stepsRead, definerKey(service), () => {
			const at = formFor(service.file).outside;
			return at === undefined
				? stepsOf(body, service)
				: [{ kind: "unread", text: at }];
		});
	const calledBy = (
		service: Definer,
		seen: Set<string>,
		sending: Definer[],
	): Definer[] | HandlerStop => {
		if (seen.has(definerKey(service))) return [];
		seen.add(definerKey(service));
		const steps = stepsFor(service);
		if (isUnread(steps)) return { file: service.file, text: steps[0].text };
		if (
			everyStep(steps).some((s) => s.kind === "deliver" || s.kind === "message")
		) {
			sending.push(service);
		}
		const called: Definer[] = [];
		for (const step of everyStep(steps)) {
			if (
				step.kind !== "read" &&
				step.kind !== "write" &&
				step.kind !== "service"
			)
				continue;
			const found = definerOf(layer, step.file, step.name);
			if (found?.kind === "repository") called.push(found);
			if (found?.kind !== "service") continue;
			const more = calledBy(found, seen, sending);
			if (!Array.isArray(more)) return more;
			called.push(...more);
		}
		return called;
	};
	const entries = new Map<string, WalkedEntry>();
	const entryOf = (service: Definer): WalkedEntry =>
		cachedBy(entries, definerKey(service), () => {
			const sending: Definer[] = [];
			const called = calledBy(service, new Set(), sending);
			if (!Array.isArray(called)) {
				return { writes: [], reads: [], stops: [called] };
			}
			const walked = walk(
				[...new Map(called.map((r) => [definerKey(r), r])).values()].map(
					(r) => ({
						file: r.file,
						node: repositoryNode(r) as AnyNode,
						via: r.file,
					}),
				),
			);
			return sending.length === 0
				? walked
				: unionOf([
						walked,
						{
							writes: sending.map((s) => ({
								append: true,
								file: s.file,
								message: true,
							})),
							reads: [],
						},
					]);
		});
	const offering = (h: Handler, given: readonly Definer[]): void => {
		const services = [
			...new Map(given.map((s) => [definerKey(s), s])).values(),
		];
		const serviceEntries = services.map(entryOf);
		const entry = unionOf(serviceEntries);
		for (const r of entry.reads) {
			if (!("table" in r)) continue;
			const read: TableRead = {
				surface: h.surface,
				binding: h.binding,
				table: r.table,
				file: r.file,
			};
			reads.set(
				`${read.surface}\u0000${read.binding}\u0000${read.table}\u0000${read.file}`,
				read,
			);
		}
		walked.push({
			surface: h.surface,
			binding: h.binding,
			file: h.file,
			services: namedOf(services),
			...entry,
		});
	};
	const offers = new Map<string, ServiceOffer>();
	for (const h of handlers) {
		const offer = offered(layer, h.file, h.node);
		if (offer !== undefined) {
			offers.set(`${h.surface}\u0000${h.binding}\u0000${h.file}`, {
				name: serviceWords(layer, offer).name,
				file: offer.file,
			});
			offering(h, [offer]);
			continue;
		}
		const server =
			h.binding === "http"
				? reading.mcpServers.find((s) => s.file === h.file)
				: undefined;
		const tools = (server?.tools ?? []).map((t) =>
			t.service === undefined ? undefined : offered(layer, t.file, t.service),
		);
		if (tools.length > 0 && tools.every((t): t is Definer => t !== undefined)) {
			offering(h, tools as Definer[]);
			continue;
		}
		const source = sources.get(h.file);
		const libraries = new Set<Library>();
		walkNodes(unwrap(h.node), (node) => {
			const library =
				source === undefined
					? undefined
					: mountedLibrary(layer, source, node as unknown as CallExpression);
			if (library !== undefined) libraries.add(library);
		});
		if (libraries.size === 0) continue;
		const library = [...libraries].map((l) => ({ library: l, file: h.file }));
		walked.push({
			surface: h.surface,
			binding: h.binding,
			file: h.file,
			writes: library,
			reads: library,
		});
	}
	const runs = runnersOf(layer, sources, (source, call, runner) => {
		const at = call as unknown as AnyNode;
		const key = spanOf(source, at);
		if (sent.has(key)) return;
		sent.add(key);
		reading.unresolved.push({
			file: source.file,
			text: `the reach stops, ${unnamedRunner(runner)}: ${firstLineOf(source, at)}`,
		});
	});
	const rules = new RuleReader({
		layer,
		steps: stepsFor,
		outside: (file, name) =>
			reading.unresolved.push({
				file,
				text: `${name} is not written in the rule vocabulary`,
				form: "rule",
			}),
		unread: (file, text) =>
			reading.unresolved.push({ file, text, form: "service" }),
	});
	const services: ServiceSighting[] = [];
	const gateways: Definer[] = [];
	const deliveries = new Map<string, DeliveryReading>();
	const started = new Set(
		[...(layer.bindingsOf(given.start ?? "")?.imports ?? [])].flatMap(
			([local, binding]) => {
				if (binding.typeOnly) return [];
				const found = definerOf(layer, given.start ?? "", local);
				return found?.kind === "gateway"
					? [`${found.file}\u0000${found.name}`]
					: [];
			},
		),
	);
	const hooks = new Map<string, NonNullable<GatewayOffer["webhook"]>>();
	const serviceFiles = new Set<string>();
	for (const source of index.sources) {
		if (ANY_TEST_FILE.test(source.file)) continue;
		for (const gateway of definersIn(layer, source.file, "gateway")) {
			gateways.push(gateway);
			const options = gatewayOptionsOf(gateway);
			if ("sends" in options && "reaches" in options) continue;
			reading.unread(source, gateway.call, GATEWAY_FORM);
		}
		const delivered = deliveriesIn(layer, source.file);
		for (const [gateway, delivery] of delivered.read) {
			deliveries.set(`${source.file}\u0000${gateway}`, delivery);
		}
		for (const at of delivered.unread) {
			reading.unread(source, at, DELIVERY_FORM);
		}
		const hooked = hooksIn(layer, source.file);
		for (const [gateway, hook] of hooked.read) {
			hooks.set(`${source.file}\u0000${gateway}`, hook);
		}
		for (const at of hooked.unread) {
			reading.unread(source, at, HOOK_FORM);
		}
		for (const service of definersIn(layer, source.file, "service")) {
			const words = serviceWords(layer, service);
			const structure = structureFor(service);
			const ran = runs.get(definerKey(service));
			const entry = entryOf(service);
			const steps = stepsFor(service);
			const admits = rules.admits(service);
			const signal = rules.signalOf(service);
			const flow = rules.flowOf(service) ?? signal?.flow;
			const starts = rules.startsOf(service);
			const messages = rules.messagesOf(service);
			const libraries = [
				...new Set(
					structure.services.flatMap((s) => formFor(s.file).libraries),
				),
			].sort(compareText);
			if (isUnread(steps) && !serviceFiles.has(service.file)) {
				serviceFiles.add(service.file);
				reading.unresolved.push({
					file: service.file,
					text: `the service ${words.name} reaches ${steps[0].text}`,
					form: "service",
				});
			}
			services.push({
				name: words.name,
				file: service.file,
				...(words.description === undefined
					? {}
					: { description: words.description }),
				...(words.input === undefined ? {} : { input: words.input }),
				...(words.tool === undefined || structure.gateways.length === 0
					? {}
					: { tool: words.tool }),
				services: namedOf(structure.services.slice(1)),
				gateways: namedOf(structure.gateways),
				...(libraries.length === 0 ? {} : { libraries }),
				...(ran === undefined ? {} : { runs: [...ran].sort(compareText) }),
				...entry,
				steps,
				...(admits === undefined ? {} : { admits }),
				...(flow === undefined ? {} : { flow }),
				...(signal === undefined ? {} : { wait: signal.wait }),
				...(signal?.ownRule === undefined ? {} : { ownRule: true }),
				...(starts.length === 0 ? {} : { starts }),
				...(messages.length === 0 ? {} : { messages }),
			});
		}
	}
	const repositories = index.sources
		.filter((source) => !ANY_TEST_FILE.test(source.file))
		.flatMap((source) => definersIn(layer, source.file, "repository"))
		.map((r) => ({ name: r.name, file: r.file, ...ownEntry(r) }))
		.sort((a, b) => compareText(a.file, b.file) || compareText(a.name, b.name));
	const outsideFiles = new Set<string>();
	for (const r of repositories) {
		const [first] = r.stops ?? [];
		if (first === undefined || outsideFiles.has(r.file)) continue;
		outsideFiles.add(r.file);
		reading.unresolved.push({
			file: r.file,
			text: `the repository function ${r.name} reaches ${first.text}`,
			form: "repository",
		});
	}
	return {
		reads: [...reads.values()].sort(
			(a, b) =>
				compareText(a.surface, b.surface) ||
				compareText(a.binding, b.binding) ||
				compareText(a.table, b.table) ||
				compareText(a.file, b.file),
		),
		handlers: walked,
		offers,
		registry: (file, name) => registryOf(layer, file, name),
		services: services.sort(
			(a, b) => compareText(a.file, b.file) || compareText(a.name, b.name),
		),
		repositories,
		gateways: namedOf(gateways).map((g) => {
			const delivery = deliveries.get(`${g.file}\u0000${g.name}`);
			const webhook = hooks.get(`${g.file}\u0000${g.name}`);
			return {
				...g,
				...(delivery === undefined ? {} : { delivery }),
				...(webhook === undefined ? {} : { webhook }),
				...(started.has(`${g.file}\u0000${g.name}`)
					? { atStart: true as const }
					: {}),
			};
		}),
	};
}

function runnersOf(
	layer: StructureContext,
	sources: ReadonlyMap<string, Source>,
	unnamed: (source: Source, call: CallExpression, runner: string) => void,
): Map<string, Set<string>> {
	const runs = new Map<string, Set<string>>();
	for (const source of sources.values()) {
		if (ANY_TEST_FILE.test(source.file)) continue;
		const imports = layer.bindingsOf(source.file)?.imports;
		const locals = new Map<string, string>();
		for (const [local, binding] of imports ?? []) {
			if (
				!binding.typeOnly &&
				binding.form === "named" &&
				binding.specifier === ENGINE &&
				binding.name !== undefined &&
				RUNNERS.includes(binding.name)
			) {
				locals.set(local, binding.name);
			}
		}
		if (locals.size === 0) continue;
		walkNodes(source.program, (node) => {
			if (node.type !== "CallExpression") return;
			const call = node as unknown as CallExpression;
			const callee = identifierName(unwrap(call.callee));
			const runner = callee === undefined ? undefined : locals.get(callee);
			if (runner === undefined) return;
			if (localBinding(source, callee ?? "", unwrap(call.callee) as Span)) {
				return;
			}
			const argument = unwrap(call.arguments[0]);
			const given = identifierName(argument);
			const local =
				given === undefined
					? undefined
					: localBinding(source, given, argument as Span);
			if (local?.kind === "parameter") return;
			if (local !== undefined) {
				unnamed(source, call, runner);
				return;
			}
			const found =
				given === undefined ? undefined : definerOf(layer, source.file, given);
			if (found?.kind !== "service") {
				unnamed(source, call, runner);
				return;
			}
			const key = definerKey(found);
			runs.set(key, (runs.get(key) ?? new Set()).add(runner));
		});
	}
	return runs;
}
