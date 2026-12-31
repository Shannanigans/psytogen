import { approversWords } from "./admits.js";
import type { ClientImport, FileImport } from "./checker.js";
import { coverer } from "./cover.js";
import type { EvalSighting } from "./eval-sighting.js";
import type { SettingsException } from "./extract.js";
import { currentVersion, type FactEvolutionRead } from "./fact-evolution.js";
import { READ_MODEL_PROJECTIONS } from "./layout.js";
import type { Manifest, ManifestModule } from "./manifest.js";
import type { FieldMarks } from "./marks.js";
import type { CommandSighting } from "./readers/command-registry.js";
import type { FactsRead } from "./readers/facts.js";
import type { PageSighting } from "./readers/pages/index.js";
import type { PortReading } from "./readers/port-calls.js";
import type { SchemaColumn } from "./readers/prisma.js";
import { TEST_FILE } from "./readers/shapes.js";
import type { TemplateSighting } from "./readers/templates.js";
import type {
	FlowSighting,
	GatewayOffer,
	HandlerRead,
	HandlerReading,
	HandlerWrite,
	RepositorySighting,
	ServiceOffer,
	ServiceSighting,
	Sighting,
	ToolSighting,
} from "./reading.js";
import { type RetentionsRead, retentionsOf } from "./retentions.js";
import { dependencyName, type ReadDependency, type Step } from "./steps.js";
import { compareText } from "./text.js";
import { isUnder, normalisePath } from "./tree.js";
import type {
	Access,
	Command,
	ConfigValue,
	DatabaseTaker,
	Entity,
	EntryPoint,
	Eval,
	Flow,
	Gateway,
	Page,
	Port,
	ReadModel,
	Repository,
	SchemaTable,
	Service,
	StackEntry,
	Surface,
	Table,
	TableColumn,
	TableException,
	Template,
	WaitRule,
	WrittenCaller,
	WrittenPolicy,
} from "./vocabulary.js";
import { AGENT_TYPE_ACCESS } from "./vocabulary.js";

export type SupplyReading = {
	sightings: readonly Sighting[];
	pages?: readonly PageSighting[] | undefined;
	flows?: readonly FlowSighting[] | undefined;
	handlers?: readonly HandlerReading[] | undefined;
	entryPoints?: readonly EntryPoint[] | undefined;
	config?: readonly ConfigValue[] | undefined;
	limits?: Record<string, number | string> | undefined;
	psytogen?: Record<string, string> | undefined;
	stack?: readonly StackEntry[] | undefined;
	callers?: readonly WrittenCaller[] | undefined;
	databaseTakers?: readonly DatabaseTaker[] | undefined;
	policies?: readonly WrittenPolicy[] | undefined;
	retentions?: RetentionsRead | undefined;
	templates?: readonly TemplateSighting[] | undefined;
	facts?: readonly FactsRead[] | undefined;
	commands?: readonly CommandSighting[] | undefined;
	ports?: readonly PortReading[] | undefined;
	services?: readonly ServiceSighting[] | undefined;
	gate?: string | undefined;
	tools?: readonly ToolSighting[] | undefined;
	repositories?: readonly RepositorySighting[] | undefined;
	gateways?:
		| readonly (GatewayOffer & { config?: readonly string[] })[]
		| undefined;
	bases?: ReadonlyMap<string, string> | undefined;
	tables?: readonly SchemaTable[] | undefined;
	models?: readonly SuppliedModel[] | undefined;
	exceptions?: readonly SettingsException[] | undefined;
	schemaFile?: string | undefined;
};

export type SuppliedModel = {
	readonly model: string;
	readonly table: string;
	readonly columns?: readonly SchemaColumn[];
	readonly marks?: FieldMarks;
	readonly heldBy?: string;
};

export function tableResolver(
	tables: Iterable<string>,
	models: readonly { model: string; table: string }[] = [],
): (name: string) => string {
	const names = new Set(tables);
	const byModel = new Map(models.map((m) => [m.model, m.table]));
	return (name) => (names.has(name) ? name : (byModel.get(name) ?? name));
}

function resolvedNames(
	list: readonly string[],
	resolve: ((name: string) => string) | undefined,
): string[] {
	return resolve === undefined ? [...list] : [...new Set(list.map(resolve))];
}

export function supplyTables(
	manifest: Manifest,
	tables: readonly SchemaTable[],
	models: readonly SuppliedModel[] = [],
	exceptions: readonly SettingsException[] = [],
	file?: string,
): Table[] {
	const resolve = tableResolver(
		tables.map((t) => t.name),
		models,
	);
	const derived = new Set(
		manifest.modules.flatMap((m) =>
			(m.readModels ?? []).flatMap((r) => r.tables.map(resolve)),
		),
	);
	const facts = new Set(
		manifest.modules.flatMap((m) =>
			m.entities.flatMap((e) => e.tables.map(resolve)),
		),
	);
	const seen = new Set<string>();
	const out: Table[] = [];
	for (const t of tables) {
		if (seen.has(t.name)) continue;
		seen.add(t.name);
		const isDerived = derived.has(t.name);
		const placed: TableException[] = exceptions
			.filter((e) => resolve(e.table) === t.name)
			.map((e) => ({ op: e.op, file: e.file, why: e.why }));
		const model = models.find((m) => m.table === t.name);
		const columns = model?.columns;
		out.push({
			kind: "table",
			name: t.name,
			store: t.store,
			derived: isDerived,
			...(isDerived || facts.has(t.name) ? {} : { stateful: true as const }),
			relations: t.relations.map((r) => ({
				to: r.to,
				cardinality: r.cardinality,
				...(r.held === undefined ? {} : { held: r.held }),
			})),
			...(columns === undefined
				? {}
				: {
						columns: columns.map(
							(c): TableColumn => ({
								name: c.column,
								type: c.type,
								...(c.optional ? { optional: true as const } : {}),
								...(c.list ? { list: true as const } : {}),
							}),
						),
					}),
			...some("marks", model?.marks),
			...some("heldBy", model?.heldBy),
			...(placed.length === 0 ? {} : { exceptions: placed }),
			...some("file", file),
		});
	}
	return out;
}

export type TreeReading = {
	imports: Readonly<Record<string, readonly string[]>>;
	evals: readonly EvalSighting[];
	files?: readonly FileImport[];
	clientFiles?: readonly ClientImport[];
	paths?: readonly string[];
	evolution?: readonly FactEvolutionRead[];
};

export function projectionOf(
	manifest: Pick<Manifest, "modules">,
	model: Pick<ReadModel, "module" | "name">,
): string {
	const path =
		manifest.modules.find((m) => m.name === model.module)?.path ?? "";
	const dir =
		path === ""
			? READ_MODEL_PROJECTIONS
			: `${normalisePath(path)}/${READ_MODEL_PROJECTIONS}`;
	return `${dir}/${model.name}.ts`;
}

function unlaid(text: string, space: "" | " "): string {
	let out = "";
	let quote: string | undefined;
	let pending = false;
	const put = (ch: string) => {
		if (pending && out !== "" && !out.endsWith("(") && !out.endsWith("["))
			out += space;
		pending = false;
		out += ch;
	};
	for (let i = 0; i < text.length; i++) {
		const ch = text[i] as string;
		if (quote !== undefined) {
			out += ch;
			if (ch === "\\" && i + 1 < text.length) out += text[++i];
			else if (ch === quote) quote = undefined;
			continue;
		}
		if (ch === '"' || ch === "'" || ch === "`") {
			quote = ch;
			put(ch);
			continue;
		}
		if (/\s/.test(ch)) {
			pending = true;
			continue;
		}
		if (ch === ")" || ch === "]" || ch === "}") {
			if (out.endsWith(",")) out = out.slice(0, -1);
			if (ch !== "}") pending = false;
		}
		if (ch === ",") pending = false;
		put(ch);
	}
	return out;
}

export function shapeKey(shape: string): string {
	return unlaid(shape, "");
}

export function oneLine(text: string): string {
	return unlaid(text, " ");
}

function agreed<I, T>(
	items: readonly I[],
	value: (item: I) => T | undefined,
): T | undefined {
	let found: T | undefined;
	for (const item of items) {
		const v = value(item);
		if (v === undefined) return undefined;
		if (found !== undefined && JSON.stringify(found) !== JSON.stringify(v)) {
			return undefined;
		}
		found = v;
	}
	return found;
}

export function matchedSightings(
	s: Pick<Surface, "name">,
	sightings: readonly Sighting[],
): Sighting[] {
	const named = sightings.filter((x) => x.name === s.name);
	return new Set(named.map((x) => x.binding)).size === 1 ? named : [];
}

function some<K extends string, T>(
	key: K,
	value: T | undefined,
): Partial<Record<K, T>> {
	return (value === undefined ? {} : { [key]: value }) as Partial<Record<K, T>>;
}

function readSurfaceWrites(
	matched: readonly Sighting[],
	handlers: readonly HandlerReading[] | undefined,
	appendNames: AppendNames,
	libraryNames: LibraryNames,
): string[] | undefined {
	const entries = handlerEntries(matched, handlers);
	if (entries === undefined) return undefined;
	return writeNames(
		entries.flatMap(({ entry }) => entry.writes),
		appendNames,
		libraryNames,
	);
}

type AppendNames = (
	file: string,
	via: string | undefined,
	message: boolean,
) => readonly string[] | undefined;

type LibraryNames = (file: string) => readonly string[] | undefined;

function writeNames(
	writes: readonly HandlerWrite[],
	appendNames: AppendNames,
	libraryNames: LibraryNames,
): string[] | undefined {
	const names = new Set<string>();
	for (const w of writes) {
		if ("table" in w) {
			names.add(w.table);
			continue;
		}
		if ("library" in w) {
			const named = libraryNames(normalisePath(w.file));
			if (named === undefined) return undefined;
			for (const name of named) names.add(name);
			continue;
		}
		const named = appendNames(
			normalisePath(w.file),
			w.via === undefined ? undefined : normalisePath(w.via),
			w.message === true,
		);
		if (named === undefined) return undefined;
		for (const name of named) names.add(name);
	}
	return [...names].sort(compareText);
}

function readNamesOf(
	reads: readonly HandlerRead[],
	module: string,
	names: ReadNames,
): string[] | undefined {
	const read = new Set<string>();
	for (const r of reads) {
		const named =
			"table" in r
				? names.table(r.table)
				: "library" in r
					? names.library(normalisePath(r.file))
					: names.journal(
							normalisePath(r.file),
							module,
							r.via === undefined ? undefined : normalisePath(r.via),
							r.message === true,
						);
		if (named === undefined) return undefined;
		for (const name of named) read.add(name);
	}
	return [...read].sort(compareText);
}

function handlerEntries(
	matched: readonly Sighting[],
	handlers: readonly HandlerReading[] | undefined,
): { sighting: Sighting; entry: HandlerReading }[] | undefined {
	if (handlers === undefined || matched.length === 0) return undefined;
	const entries: { sighting: Sighting; entry: HandlerReading }[] = [];
	for (const x of matched) {
		const entry = handlers.find(
			(h) =>
				h.surface === x.name &&
				h.binding === x.binding &&
				normalisePath(h.file) === normalisePath(x.file),
		);
		if (entry === undefined || entry.stops !== undefined) return undefined;
		entries.push({ sighting: x, entry });
	}
	return entries;
}

type ReadNames = {
	table: (table: string) => readonly string[];
	journal: (
		file: string,
		module: string,
		via: string | undefined,
		message: boolean,
	) => readonly string[] | undefined;
	moduleOf: (surface: string) => string | undefined;
	library: LibraryNames;
};

function readSurfaceReads(
	s: Surface,
	matched: readonly Sighting[],
	handlers: readonly HandlerReading[] | undefined,
	names: ReadNames,
): string[] | undefined {
	const entries = handlerEntries(matched, handlers);
	if (entries === undefined) return undefined;
	const read = new Set<string>();
	for (const { entry } of entries) {
		const named = readNamesOf(entry.reads, s.module, names);
		if (named === undefined) return undefined;
		for (const name of named) read.add(name);
	}
	return [...read].sort(compareText);
}

function supplySurface(
	s: Surface,
	sightings: readonly Sighting[],
	handlers: readonly HandlerReading[] | undefined,
	appendNames: AppendNames,
	readNames: ReadNames,
	serviceName: (offer: { name: string; file: string }) => string,
	receiving: (file: string | undefined) => string | undefined,
): Surface {
	const matched = matchedSightings(s, sightings);
	const agreedOn = <K extends keyof Sighting>(key: K) =>
		agreed(matched, (x) => x[key]);
	const offer = agreed(matched, (x) =>
		x.offers === undefined ? undefined : serviceName(x.offers),
	);
	return {
		kind: "surface",
		name: s.name,
		module: s.module,
		...some("binding", agreedOn("binding")),
		...some("shape", agreedOn("shape")),
		...some(
			"writes",
			readSurfaceWrites(matched, handlers, appendNames, readNames.library),
		),
		...some("offers", offer),
		...some("access", agreedOn("access")),
		...some("approval", agreedOn("approval")),
		...some("receives", receiving(agreedOn("receives"))),
		...some("reads", readSurfaceReads(s, matched, handlers, readNames)),
		...some("file", agreedOn("file")),
	};
}

function supplyService(
	x: ServiceSighting,
	module: string,
	appendNames: AppendNames,
	readNames: ReadNames,
	mapName: (offer: { name: string; file: string }) => string,
	moduleOf: (file: string) => string | undefined,
): Service {
	const sends = [
		...new Set(x.gateways.filter((g) => g.sends === true).map(mapName)),
	].sort(compareText);
	return {
		kind: "service",
		name: x.name,
		module,
		file: x.file,
		...some("description", x.description),
		...some("input", x.input),
		...some("tool", x.tool),
		...walkNames(x, module, appendNames, readNames),
		services: [...new Set(x.services.map(mapName))].sort(compareText),
		gateways: [...new Set(x.gateways.map(mapName))].sort(compareText),
		...some("sends", sends.length === 0 ? undefined : sends),
		...some("libraries", x.libraries),
		...some(
			"steps",
			x.steps === undefined ? undefined : mapSteps(x.steps, moduleOf),
		),
		...some("admits", x.admits),
		...some("flow", x.flow),
		...some("wait", x.wait),
		...some("ownRule", x.ownRule),
		...some("starts", x.starts),
		...some("messages", x.messages),
		...some("gate", x.gate),
	};
}

function walkNames(
	x: Pick<RepositorySighting, "reads" | "writes" | "stops">,
	module: string,
	appendNames: AppendNames,
	readNames: ReadNames,
): { reads?: string[]; writes?: string[] } {
	const walked = x.stops === undefined;
	return {
		...some(
			"reads",
			walked ? readNamesOf(x.reads, module, readNames) : undefined,
		),
		...some(
			"writes",
			walked ? writeNames(x.writes, appendNames, readNames.library) : undefined,
		),
	};
}

const atCommit = (w: HandlerWrite): boolean =>
	"append" in w || ("table" in w && w.staged === true);

function stagedNames(
	x: Pick<RepositorySighting, "writes" | "stops">,
	appendNames: AppendNames,
	library: LibraryNames,
): { staged?: string[] } {
	if (x.stops !== undefined) return {};
	const names = writeNames(x.writes.filter(atCommit), appendNames, library);
	return names === undefined || names.length === 0 ? {} : { staged: names };
}

function mapSteps(
	steps: readonly Step<ReadDependency>[],
	moduleOf: (file: string) => string | undefined,
): Step[] {
	return steps.map((s): Step => {
		switch (s.kind) {
			case "read":
			case "write":
			case "gateway":
			case "rule":
			case "service": {
				const module = moduleOf(s.file);
				return {
					kind: s.kind,
					text: s.text,
					name: s.name,
					...(module === undefined ? {} : { module }),
				};
			}
			case "branch":
				return {
					kind: "branch",
					when: s.when,
					steps: mapSteps(s.steps, moduleOf),
					...(s.else === undefined ? {} : { else: mapSteps(s.else, moduleOf) }),
				};
			case "each":
				return { kind: "each", of: s.of, steps: mapSteps(s.steps, moduleOf) };
			case "call":
				return {
					kind: "call",
					name: s.name,
					...(s.library === undefined ? {} : { library: s.library }),
					steps: mapSteps(s.steps, moduleOf),
				};
			case "step":
				return { ...s, steps: mapSteps(s.steps, moduleOf) };
			default:
				return s;
		}
	});
}

export function readPage(
	p: Pick<Page, "name">,
	dir: string,
	pages: readonly PageSighting[],
): Pick<Page, "path" | "render" | "access" | "calls" | "files"> | undefined {
	const sighted = pages.find(
		(x) => isUnder(normalisePath(x.client), dir) && x.name === p.name,
	);
	if (sighted === undefined) return undefined;
	return {
		...some("path", sighted.path),
		...some("render", sighted.render),
		...some<"access", Access>("access", sighted.access),
		...some(
			"calls",
			sighted.calls === undefined
				? undefined
				: [...new Set(sighted.calls.map((c) => c.surface))].sort(compareText),
		),
		...some(
			"files",
			sighted.files && [...new Set(sighted.files)].sort(compareText),
		),
	};
}

function supplyPage(
	p: Page,
	dir: string,
	pages: readonly PageSighting[] | undefined,
): Page {
	const read = pages === undefined ? undefined : readPage(p, dir, pages);
	return {
		kind: "page",
		name: p.name,
		client: p.client,
		...some("path", read?.path),
		reads: [...p.reads],
		tools: [...p.tools],
		...(p.streams === undefined ? {} : { streams: [...p.streams] }),
		...some("render", read?.render),
		...some("access", read?.access),
		...some("calls", read?.calls),
		...some("files", read?.files),
	};
}

export function readWaits(
	f: Pick<Flow, "name">,
	m: Pick<ManifestModule, "name">,
	flows: readonly FlowSighting[],
	coverOf: ReturnType<typeof coverer>,
): Record<string, WaitRule> | undefined {
	const own = flows.filter((x) => {
		if (x.name !== f.name || x.waits === undefined) return false;
		const cover = coverOf(normalisePath(x.file));
		return cover?.by === "module" && cover.module === m.name;
	});
	if (own.length === 0) return undefined;
	return agreed(own, (x) => x.waits);
}

function withApprovers(
	modules: readonly ManifestModule[],
	flows: readonly FlowSighting[],
	coverOf: ReturnType<typeof coverer>,
): ManifestModule[] {
	const services = new Map(
		modules.flatMap((m) =>
			(m.services ?? []).map(
				(v) => [`${v.module}.${v.name}` as string, v] as const,
			),
		),
	);
	return modules.map((m) => {
		const flowsOf = m.flows;
		if (flowsOf === undefined) return m;
		return {
			...m,
			flows: flowsOf.map((f): Flow => {
				const { actsFor, offers } = f;
				if (actsFor === undefined || offers === undefined) return f;
				const own = flows.filter((x) => {
					const cover = coverOf(normalisePath(x.file));
					return (
						x.name === f.name &&
						cover?.by === "module" &&
						cover.module === m.name
					);
				});
				const rules = agreed(own, (x) => x.rules);
				if (rules === undefined) return f;
				const approvers = Object.fromEntries(
					offers
						.filter((o) => o !== AGENT_TYPE_ACCESS)
						.map((o) => {
							const service = services.get(o);
							return [
								o,
								approversWords(
									service?.admits,
									rules.includes(service?.name ?? o),
									actsFor,
								),
							];
						}),
				);
				const paths = agreed(own, (x) => x.escalation ?? {}) ?? {};
				const escalation = Object.fromEntries(
					offers.flatMap((o) => {
						const tool = services.get(o)?.name ?? o;
						const path = Object.hasOwn(paths, tool) ? paths[tool] : undefined;
						return path === undefined ? [] : [[o, path] as const];
					}),
				);
				return {
					...f,
					approvers,
					...(Object.keys(escalation).length === 0 ? {} : { escalation }),
				};
			}),
		};
	});
}

export function readAgent(
	f: Pick<Flow, "name">,
	m: Pick<ManifestModule, "name">,
	flows: readonly FlowSighting[],
	coverOf: ReturnType<typeof coverer>,
	serviceName: (offer: ServiceOffer) => string,
	moduleOf: (file: string) => string | undefined = () => undefined,
	tools: readonly ToolSighting[] | undefined = undefined,
): Pick<
	Flow,
	| "version"
	| "input"
	| "marks"
	| "migrations"
	| "asks"
	| "offers"
	| "approval"
	| "starts"
	| "on"
	| "standing"
	| "actsFor"
	| "memory"
	| "models"
	| "fallback"
	| "limits"
	| "reads"
	| "steps"
	| "file"
> {
	const own = flows.filter((x) => {
		if (x.name !== f.name) return false;
		const cover = coverOf(normalisePath(x.file));
		return cover?.by === "module" && cover.module === m.name;
	});
	const alike = (marks: readonly (boolean | undefined)[]) =>
		marks.every((m) => m === marks[0]) ? marks[0] : undefined;
	const approvalOf = (x: FlowSighting): Record<string, boolean> | undefined => {
		const marks = new Map<string, (boolean | undefined)[]>();
		for (const o of x.offers ?? []) {
			const name =
				typeof o === "string" ? o : "file" in o ? serviceName(o) : o.name;
			const mark =
				typeof o === "string"
					? alike(
							(tools ?? []).filter((t) => t.name === o).map((t) => t.approval),
						)
					: o.approval;
			marks.set(name, [...(marks.get(name) ?? []), mark]);
		}
		const record = Object.fromEntries(
			[...marks]
				.sort(([a], [b]) => compareText(a, b))
				.flatMap(([name, all]) => {
					const mark = alike(all);
					return mark === undefined ? [] : [[name, mark] as const];
				}),
		);
		return Object.keys(record).length === 0 ? undefined : record;
	};
	return {
		...some(
			"version",
			agreed(own, (x) => x.version),
		),
		...some(
			"input",
			agreed(own, (x) => x.input),
		),
		...some(
			"marks",
			agreed(own, (x) => x.marks),
		),
		...some(
			"migrations",
			agreed(own, (x) => x.migrations),
		),
		...some(
			"asks",
			agreed(own, (x) => x.asks),
		),
		...some(
			"offers",
			agreed(own, (x) =>
				x.offers === undefined
					? undefined
					: [
							...new Set(
								x.offers.map((o) =>
									typeof o === "string"
										? o
										: "file" in o
											? serviceName(o)
											: o.name,
								),
							),
						].sort(compareText),
			),
		),
		...some("approval", agreed(own, approvalOf)),
		...some(
			"starts",
			agreed(own, (x) => x.starts),
		),
		...some(
			"on",
			agreed(own, (x) => x.on),
		),
		...some(
			"standing",
			agreed(own, (x) => x.standing),
		),
		...some(
			"actsFor",
			agreed(own, (x) => x.actsFor),
		),
		...some(
			"memory",
			agreed(own, (x) => x.memory),
		),
		...some(
			"models",
			agreed(own, (x) => x.models),
		),
		...some(
			"fallback",
			agreed(own, (x) => x.fallback),
		),
		...some(
			"limits",
			agreed(own, (x) => x.limits),
		),
		...some(
			"reads",
			agreed(own, (x) => x.reads),
		),
		...some(
			"steps",
			agreed(own, (x) =>
				x.steps === undefined ? undefined : mapSteps(x.steps, moduleOf),
			),
		),
		...some(
			"file",
			agreed(own, (x) => x.file),
		),
	};
}

function templatesRead(
	module: string,
	templates: readonly TemplateSighting[] | undefined,
): Template[] {
	return (templates ?? []).flatMap((x) =>
		x.module === module
			? [
					{
						kind: "template",
						name: x.name,
						module: x.module,
						files: { ...x.files },
						hash: x.hash,
						...(x.slots === undefined ? {} : { slots: [...x.slots] }),
						...(x.importedBy === undefined
							? {}
							: { importedBy: [...x.importedBy] }),
					},
				]
			: [],
	);
}

function supplyPorts(
	module: string,
	ports: readonly PortReading[] | undefined,
	mapName: (gateway: { name: string; file: string }) => string,
): Port[] | undefined {
	const read = (ports ?? []).filter((x) => x.module === module);
	if (read.length === 0) return undefined;
	return read.map((x) => ({
		kind: "port",
		name: x.name,
		module: x.module,
		contract: x.contract,
		file: x.file,
		adapters: x.adapters.map((a) => ({
			name: a.name,
			module: a.module,
			file: a.file,
			runs: [...a.runs],
			...(a.packages === undefined ? {} : { packages: [...a.packages] }),
			...(a.rates === undefined ? {} : { rates: a.rates }),
		})),
		members: [...x.members],
		...(x.variable === undefined ? {} : { variable: x.variable }),
		...(x.gateways === undefined
			? {}
			: { gateways: [...new Set(x.gateways.map(mapName))].sort(compareText) }),
	}));
}

function supplyCommands(
	module: string,
	commands: readonly CommandSighting[] | undefined,
	coverOf: ReturnType<typeof coverer>,
	serviceName: (offer: ServiceOffer) => string,
): Command[] | undefined {
	const own = (commands ?? []).filter((y) => {
		const cover = coverOf(normalisePath(y.file));
		return cover?.by === "module" && cover.module === module;
	});
	const names = [...new Set(own.map((y) => y.name))];
	if (names.length === 0) return undefined;
	return names.map((name) => {
		const same = own.filter((y) => y.name === name);
		const needs = agreed(same, (y) => y.needs);
		const offers = agreed(same, (y) =>
			y.offers === undefined ? undefined : serviceName(y.offers),
		);
		return {
			kind: "command",
			name,
			module,
			...(needs === undefined ? {} : { needs: [...needs] }),
			...some("offers", offers),
			...some(
				"file",
				agreed(same, (y) => y.file),
			),
		};
	});
}

function supplyEntity(
	e: Entity,
	module: string,
	facts: readonly FactsRead[] | undefined,
	evolution: readonly FactEvolutionRead[] | undefined,
	resolve: ((name: string) => string) | undefined,
): Entity {
	const read = facts?.find((x) => x.module === module && x.entity === e.name);
	const versions = evolution?.find((x) => x.module === module);
	return {
		kind: "entity",
		name: e.name,
		module: e.module,
		history: e.history,
		...(read === undefined
			? {}
			: {
					facts: read.facts.map((f) => ({
						name: f.name,
						...(versions === undefined
							? {}
							: { version: currentVersion(versions, f.name) }),
						...(f.fields === undefined
							? {}
							: { fields: f.fields.map((field) => ({ ...field })) }),
						...some("marks", f.marks),
					})),
					file: read.file,
				}),
		tables: resolvedNames(e.tables, resolve),
	};
}

function supplyEval(e: Eval, evals: readonly EvalSighting[]): Eval {
	const read = evals.find((x) => x.module === e.module && x.name === e.name);
	return {
		kind: "eval",
		name: e.name,
		module: e.module,
		flow: e.flow,
		...(read === undefined ? {} : { cases: [...read.cases] }),
		...(read?.points === undefined
			? {}
			: { points: read.points.map((p) => ({ ...p })) }),
		...(read?.changes === undefined ? {} : { changes: [...read.changes] }),
		...(read?.pass === undefined ? {} : { pass: { ...read.pass } }),
	};
}

export function supply(
	manifest: Manifest,
	reading: SupplyReading | undefined,
	read?: TreeReading,
): Manifest {
	if (reading === undefined && read === undefined) return manifest;
	const coverOf = coverer(manifest);
	const resolve =
		reading?.tables === undefined
			? undefined
			: tableResolver(
					reading.tables.map((t) => t.name),
					reading.models,
				);
	const tables =
		reading?.tables === undefined
			? undefined
			: supplyTables(
					manifest,
					reading.tables,
					reading.models,
					reading.exceptions,
					reading.schemaFile,
				);
	const entityNames = (
		module: string | undefined,
	): readonly string[] | undefined => {
		const entities =
			manifest.modules.find((m) => m.name === module)?.entities ?? [];
		const [only, ...more] = entities;
		if (only !== undefined && more.length === 0) return [only.name];
		if (only !== undefined) {
			return entities.flatMap((e) => resolvedNames(e.tables, resolve));
		}
		return undefined;
	};
	const coveringModule = (file: string): string | undefined => {
		const cover = coverOf(file);
		return cover?.by === "module" ? cover.module : undefined;
	};
	const factsTables = (tables ?? [])
		.filter((t) => !t.derived && t.stateful !== true)
		.map((t) => t.name);
	const anyFacts = factsTables.length === 0 ? undefined : factsTables;
	const appendNames: AppendNames = (file, via, message) =>
		message
			? anyFacts
			: (entityNames(coveringModule(file)) ??
				(via === undefined ? undefined : entityNames(coveringModule(via))) ??
				anyFacts);
	const keptBy = new Map<string, string[]>();
	for (const m of manifest.modules) {
		for (const r of m.readModels ?? []) {
			for (const t of resolvedNames(r.tables, resolve)) {
				keptBy.set(t, [...(keptBy.get(t) ?? []), r.name]);
			}
		}
	}
	const declaredIn = new Map(
		manifest.modules.flatMap((m) =>
			m.surfaces.map((s) => [s.name, m.name] as const),
		),
	);
	const readNames: ReadNames = {
		table: (table) => keptBy.get(table) ?? [table],
		journal: (file, module, via, message) =>
			message
				? anyFacts
				: (entityNames(coveringModule(file)) ??
					(via === undefined ? undefined : entityNames(coveringModule(via))) ??
					entityNames(module) ??
					anyFacts),
		moduleOf: (surface) => declaredIn.get(surface),
		library: (file) => {
			const tables = manifest.modules.find(
				(m) => m.name === coveringModule(file),
			)?.tables;
			return tables === undefined || tables.length === 0
				? undefined
				: resolvedNames(tables, resolve);
		},
	};
	const mapName = (offer: { name: string; file: string }): string =>
		dependencyName({
			name: offer.name,
			module: coveringModule(normalisePath(offer.file)),
		});
	const servicesOf = (module: string): Service[] =>
		(reading?.services ?? [])
			.filter((x) => coveringModule(normalisePath(x.file)) === module)
			.map((x) =>
				supplyService(x, module, appendNames, readNames, mapName, (file) =>
					coveringModule(normalisePath(file)),
				),
			);
	const repositoriesOf = (module: string): Repository[] =>
		(reading?.repositories ?? [])
			.filter((x) => coveringModule(normalisePath(x.file)) === module)
			.map(
				(x): Repository => ({
					kind: "repository",
					name: x.name,
					module,
					file: x.file,
					...walkNames(x, module, appendNames, readNames),
					...stagedNames(x, appendNames, readNames.library),
				}),
			);
	const gatewaysOf = (module: string): Gateway[] =>
		(reading?.gateways ?? [])
			.filter((x) => coveringModule(normalisePath(x.file)) === module)
			.map(
				(x): Gateway => ({
					kind: "gateway",
					name: x.name,
					module,
					file: x.file,
					...some("sends", x.sends),
					...some("reaches", x.reaches),
					...some("config", x.config?.length ? [...x.config] : undefined),
					...some(
						"delivery",
						x.delivery === undefined ? undefined : { ...x.delivery },
					),
					...some(
						"webhook",
						x.webhook === undefined ? undefined : { ...x.webhook },
					),
					...some("atStart", x.atStart),
					...some("inHealth", x.inHealth),
				}),
			);
	const receiving = (file: string | undefined): string | undefined => {
		if (file === undefined) return undefined;
		const [gateway, ...more] = (reading?.gateways ?? []).filter(
			(x) =>
				x.webhook !== undefined &&
				normalisePath(x.file) === normalisePath(file),
		);
		return gateway === undefined || more.length > 0
			? undefined
			: mapName(gateway);
	};
	const present = new Set(read?.paths);
	const projected = (r: ReadModel): string | undefined => {
		const file = projectionOf(manifest, r);
		return present.has(file) ? file : undefined;
	};
	const modules = manifest.modules.map((m): ManifestModule => {
		const services = servicesOf(m.name);
		const repositories = repositoriesOf(m.name);
		const gateways = gatewaysOf(m.name);
		const fromTree: Partial<ManifestModule> =
			read === undefined
				? {}
				: {
						imports: [...(read.imports[m.name] ?? [])],
						...(m.evals === undefined
							? {}
							: { evals: m.evals.map((e) => supplyEval(e, read.evals)) }),
					};
		if (reading === undefined) return { ...m, ...fromTree };
		const ownTemplates = templatesRead(m.name, reading.templates);
		return {
			...m,
			...fromTree,
			...some(
				"gate",
				reading.gate !== undefined &&
					coveringModule(normalisePath(reading.gate)) === m.name
					? reading.gate
					: undefined,
			),
			tables: resolvedNames(m.tables, resolve),
			entities: m.entities.map((e) =>
				supplyEntity(e, m.name, reading.facts, read?.evolution, resolve),
			),
			...(m.readModels === undefined
				? {}
				: {
						readModels: m.readModels.map((r) => ({
							...r,
							tables: resolvedNames(r.tables, resolve),
							...some("file", projected(r)),
						})),
					}),
			surfaces: m.surfaces.map((s) =>
				supplySurface(
					s,
					reading.sightings,
					reading.handlers,
					appendNames,
					readNames,
					mapName,
					receiving,
				),
			),
			...(services.length === 0 ? {} : { services }),
			...(repositories.length === 0 ? {} : { repositories }),
			...(gateways.length === 0 ? {} : { gateways }),
			...(m.flows === undefined
				? {}
				: {
						flows: m.flows.map(
							(f): Flow => ({
								kind: "flow",
								name: f.name,
								module: f.module,
								...some(
									"waits",
									reading.flows === undefined
										? undefined
										: readWaits(f, m, reading.flows, coverOf),
								),
								...(reading.flows === undefined
									? {}
									: readAgent(
											f,
											m,
											reading.flows,
											coverOf,
											mapName,
											(file) => coveringModule(normalisePath(file)),
											reading.tools,
										)),
							}),
						),
					}),
			...(ownTemplates.length === 0 ? {} : { templates: ownTemplates }),
			...some(
				"commands",
				supplyCommands(m.name, reading.commands, coverOf, mapName),
			),
			...some("ports", supplyPorts(m.name, reading.ports, mapName)),
		};
	});
	if (reading === undefined) return taking({ ...manifest, modules }, read);
	const approved =
		reading.flows === undefined
			? modules
			: withApprovers(modules, reading.flows, coverOf);
	return taking(
		{
			...manifest,
			...(tables === undefined
				? {}
				: {
						stores: manifest.stores.map((s) => ({
							...s,
							tables: tables.filter((t) => t.store === s.name),
						})),
					}),
			clients: manifest.clients.map((c) => {
				const base = reading.bases?.get(c.name);
				return {
					...c,
					...(base === undefined ? {} : { base }),
					pages: c.pages.map((p) =>
						supplyPage(p, normalisePath(c.path), reading.pages),
					),
				};
			}),
			modules: approved,
			...(reading.entryPoints === undefined || reading.entryPoints.length === 0
				? {}
				: { entryPoints: [...reading.entryPoints] }),
			...some(
				"config",
				reading.config?.length ? [...reading.config] : undefined,
			),
			...some("limits", reading.limits),
			...some("psytogen", reading.psytogen),
			...some("requestStack", reading.stack && [...reading.stack]),
			...some("callers", reading.callers && [...reading.callers]),
			...some(
				"databaseTakers",
				reading.databaseTakers && [...reading.databaseTakers],
			),
			...some("policies", reading.policies && [...reading.policies]),
			...some(
				"retentions",
				reading.retentions &&
					retentionsOf({ modules: approved }, reading.retentions, mapName),
			),
		},
		read,
	);
}

function taking(manifest: Manifest, read: TreeReading | undefined): Manifest {
	if (read?.files === undefined) return manifest;
	const takes = (
		imports: readonly { file: string; target: string }[] | undefined,
	) => {
		const found = new Map<string, Set<string>>();
		for (const i of imports ?? [])
			if (!TEST_FILE.test(i.file) && !TEST_FILE.test(i.target))
				found.set(i.file, (found.get(i.file) ?? new Set()).add(i.target));
		return Object.fromEntries(
			[...found.keys()]
				.sort(compareText)
				.map((f) => [f, [...(found.get(f) ?? [])].sort(compareText)]),
		);
	};
	const files = read.files;
	const clientFiles = read.clientFiles;
	return {
		...manifest,
		modules: manifest.modules.map((m) => ({
			...m,
			takes: takes(files.filter((i) => i.module === m.name)),
		})),
		...(clientFiles === undefined
			? {}
			: {
					clients: manifest.clients.map((c) => ({
						...c,
						takes: takes(clientFiles.filter((i) => i.client === c.name)),
					})),
				}),
	};
}

export function ownSightings(
	declared: readonly { name: string; file: string }[],
	supplied: Manifest,
): Sighting[] {
	const bindingOf = new Map(
		supplied.modules.flatMap((m) =>
			m.surfaces.flatMap((s) =>
				s.binding === undefined ? [] : [[s.name, s.binding] as const],
			),
		),
	);
	return declared.flatMap((s): Sighting[] => {
		const binding = bindingOf.get(s.name);
		return binding === undefined
			? []
			: [{ kind: "surface", name: s.name, binding, file: s.file }];
	});
}
