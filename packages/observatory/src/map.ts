import {
	AGENT_MEMORY,
	accessAdmits,
	adapterState,
	admitsByOffer,
	approvalWord,
	BINDINGS,
	type CheckOutput,
	type Command,
	clientPages,
	columnText,
	compareAccess,
	compareSystems,
	compareText,
	coverer,
	DEPENDENCY_KINDS,
	type DependencyKind,
	deliveriesOf,
	dependencyName,
	describeCaller,
	describeDatabaseTaker,
	describePolicyVersion,
	describeStep,
	type Entity,
	type EntryPoint,
	everyStep,
	type FieldMarks,
	type Flow,
	factFieldText,
	fieldMarkWords,
	flowReach,
	flowReachFacts,
	type Gateway,
	holdingNoPart,
	inputWords,
	isAgentType,
	isPlatform,
	isShared,
	isUnread,
	type Manifest,
	type ManifestModule,
	marksWords,
	migrationWords,
	type Page,
	PLATFORM_LAYERS,
	type Port,
	packageParts,
	placeInModules,
	placeUnder,
	type ReadModel,
	type Repository,
	ratesText,
	SCHEME_WORDS,
	type Service,
	type ServiceGate,
	type Step,
	type Surface,
	stepsUnder,
	type Table,
	type Template,
	tableKind,
	type WebhookScheme,
} from "@psytogen/mapper";
import { deviationsOn } from "./deviations.js";
import { startsOf } from "./flow-layout.js";
import {
	CALLERS,
	CARD_KINDS,
	type Card,
	type CardKind,
	type Connector,
	type ConnectorKind,
	type Depth,
	type Fact,
	type Group,
	type GroupKind,
	IMPORTER,
	type Lane,
	laneId,
	type MapModel,
	MODULE_CARDS,
	PERSONAL,
	PLATFORM_LANE,
	REACH_TITLES,
	type Reach,
	type StackLine,
	type StepLine,
	type UndrawnImport,
	type Unjoined,
	type Unplaced,
} from "./kinds.js";

export const REACHES: readonly Reach[] = [
	...BINDINGS,
	"unbound",
	"agent-tool",
	"command",
	"entry-point",
];

const MESSAGE = "message_received";

const DEPENDS = {
	read: { card: "repository", connector: "read" },
	write: { card: "repository", connector: "write" },
	gateway: { card: "gateway", connector: "gateway" },
	service: { card: "service", connector: "calls" },
	rule: undefined,
} as const satisfies Record<
	DependencyKind,
	{ card: CardKind; connector: ConnectorKind } | undefined
>;

type Dependency = Extract<Step, { kind: DependencyKind }>;

const isDependency = (s: Step): s is Dependency =>
	(DEPENDENCY_KINDS as readonly string[]).includes(s.kind);

const ownReach = (steps: readonly Step[] | undefined) =>
	steps === undefined || isUnread(steps)
		? undefined
		: new Set(everyStep(steps).filter(isDependency).map(dependencyName));

const byName = <T>(record: Readonly<Record<string, T>>) =>
	Object.entries(record).sort(([a], [b]) => compareText(a, b));

type Lookup = (name: string) => string | null | undefined;

const names = () => {
	const ids = new Map<string, string | null>();
	return {
		set: (name: string, id: string) => {
			ids.set(name, ids.has(name) ? null : id);
			return id;
		},
		get: (name: string) => ids.get(name),
	};
};

const idOf = (kind: string, scope: string | undefined, name: string) =>
	`${kind}:${scope === undefined ? "" : `${scope}.`}${name}`;

const joined = (list: readonly string[] | undefined) =>
	list === undefined ? undefined : list.length === 0 ? "none" : list.join(", ");

const personalData = (list: readonly string[]) =>
	list.length === 0 ? undefined : list.join("; ");

const marksIn = (before: string, marks: FieldMarks | undefined) =>
	marksWords(marks).map((words) => `${before}${words}`);

const whoseOf = (
	marks: FieldMarks | undefined,
	field: string,
): Pick<Fact, "whose"> => {
	const whose = fieldMarkWords(marks, field);
	return whose === undefined ? {} : { whose };
};

const approvalNeeded = (mark: boolean | undefined) =>
	mark === undefined
		? undefined
		: mark
			? "needed before each call"
			: "not needed";

const storeFacts = (part: {
	readonly reads?: readonly string[] | undefined;
	readonly writes?: readonly string[] | undefined;
}): (readonly [string, string | undefined])[] =>
	part.reads?.length === 0 && part.writes?.length === 0
		? [["store", "none"]]
		: [
				["reads", joined(part.reads)],
				["writes", joined(part.writes)],
			];

const startsFacts = (
	flow: Parameters<typeof startsOf>[0],
): (readonly [string, string | undefined])[] => {
	const { starts, continues } = startsOf(flow);
	return continues
		? [
				["starts", starts.length === 0 ? undefined : joined(starts)],
				["continues", "into its next segment, as itself"],
			]
		: [["starts", joined(flow.starts)]];
};

const factsOf = (
	rows: readonly (readonly [string, string | undefined])[],
): Fact[] =>
	rows.flatMap(([name, value]) =>
		value === undefined ? [] : [{ name, value }],
	);

const stepLines = (steps: readonly Step[], depth = 0): StepLine[] =>
	steps.flatMap((s) => [
		{ depth, text: describeStep(s) },
		...(s.kind === "branch" && s.else !== undefined
			? [
					...stepLines(s.steps, depth + 1),
					{ depth, text: "else" },
					...stepLines(s.else, depth + 1),
				]
			: stepLines(stepsUnder(s), depth + 1)),
	]);

export type Part =
	| Page
	| Table
	| Entity
	| ReadModel
	| Repository
	| Service
	| Flow
	| Port
	| Template
	| Gateway
	| Surface
	| Command
	| EntryPoint;

type Draft = Omit<Card, "id" | "depth"> & {
	readonly scope?: string;
	readonly part?: Part;
};

function flowKept(
	f: Flow,
	keptOf: ReadonlyMap<string, string>,
): string | undefined {
	const kept = keptOf.get(f.name);
	if (kept === undefined || !isAgentType(f)) return kept;
	const memory = f.memory && keptOf.get(AGENT_MEMORY);
	const remembered =
		memory === undefined ? "" : `; what its agents remember of them: ${memory}`;
	return `a person's own conversations, never an always-on agent's: ${kept}${remembered}`;
}

export function memoryWords(memory: Flow["memory"]): string | undefined {
	if (memory === undefined) return undefined;
	const recall =
		memory.recall === false
			? "recall off: the conversation in hand alone"
			: `recall ${memory.recall} day${memory.recall === 1 ? "" : "s"} and today's last ${memory.earlier} message${memory.earlier === 1 ? "" : "s"} of other conversations`;
	const trail =
		memory.trail === false
			? "trail off"
			: `trail ${memory.trail} call${memory.trail === 1 ? "" : "s"}${memory.recall === false ? " of that conversation" : ""}`;
	const notes =
		memory.notes === false ? "notes off" : `notes ${memory.notes} a turn`;
	const searched =
		memory.recall === false
			? ""
			: memory.meaning === true
				? " · by meaning"
				: " · by words";
	return `${recall} · ${trail} · ${notes}${searched}`;
}

const gateWords = (gate: ServiceGate, module: string | undefined): string =>
	gate === "open"
		? `open to whoever the gate of ${module} stops, as themself`
		: `whoever the gate of ${module} stops calls it as a stranger`;

export function mapModel(
	manifest: Manifest,
	check?: Pick<CheckOutput, "coverage"> &
		Partial<Pick<CheckOutput, "report" | "reading">>,
	parts?: Map<string, Part>,
): MapModel {
	const modules = manifest.modules;
	const composing = holdingNoPart(manifest);
	const platformNames = new Set(
		modules
			.filter((m) => isPlatform(m) || (isShared(m) && !composing.has(m.name)))
			.map((m) => m.name),
	);
	const lanes = new Set(modules.map((m) => m.name));
	const admitsOf = admitsByOffer(manifest);
	const reach = flowReach(manifest);
	const gatedBy = modules.find((m) => m.gate !== undefined)?.name;
	const cards = new Map<string, Card>();
	const groups = new Map<string, Group>();
	const connectors = new Map<string, Connector>();
	const keptOf = new Map(manifest.retentions?.map((r) => [r.name, r.kept]));
	const unplaced: Unplaced[] = [];
	const unjoined: Unjoined[] = [];
	const undrawnImports: UndrawnImport[] = [];
	const each = <T>(
		pick: (m: ManifestModule) => readonly T[] | undefined,
		fn: (x: T, m: ManifestModule) => void,
	) => {
		for (const m of modules) for (const x of pick(m) ?? []) fn(x, m);
	};

	const group = (g: Group): string => {
		if (!groups.has(g.id)) groups.set(g.id, g);
		return g.id;
	};
	const add = ({ scope, part, ...draft }: Draft): string => {
		const id = idOf(
			draft.kind,
			MODULE_CARDS.has(draft.kind) ? undefined : (scope ?? draft.module),
			draft.name,
		);
		if (cards.has(id)) {
			unplaced.push({ part: id, why: `a second ${draft.kind} of this id` });
			return id;
		}
		if (part !== undefined) parts?.set(id, part);
		const { depth } = CARD_KINDS[draft.kind] as { depth?: Depth };
		const lost =
			depth !== undefined &&
			(draft.module === undefined || !lanes.has(draft.module));
		if (lost) {
			unplaced.push({
				part: id,
				why:
					draft.module === undefined
						? "the manifest names no module for it"
						: `${draft.module} is no declared module`,
			});
		}
		cards.set(id, {
			id,
			...draft,
			...(depth === undefined ? {} : { depth }),
			...(lost
				? {
						group: group({
							id: "unplaced",
							kind: "unplaced",
							title: "In no module",
							facts: [],
						}),
					}
				: {}),
		});
		return id;
	};
	const reachGroup = (module: string, reach: Reach): string =>
		group({
			id: idOf("reach", module, reach),
			kind: "reach",
			title: platformNames.has(module)
				? `${module} · ${REACH_TITLES[reach]}`
				: REACH_TITLES[reach],
			module,
			within: platformNames.has(module) ? PLATFORM_LANE : laneId(module),
			reach,
			facts: [],
		});
	const accessGroup = (
		module: string,
		reach: Reach,
		order: string | undefined,
		key: string | undefined,
		none: string,
	): string => {
		const within = reachGroup(module, reach);
		return group({
			id: `${idOf("access", module, reach)}/${key ?? none}`,
			kind: "access",
			title: key ?? none,
			module,
			within,
			reach,
			...(order === undefined ? {} : { access: order }),
			facts: [],
		});
	};

	const join = (
		kind: ConnectorKind,
		from: string,
		to: string,
		of: Pick<Connector, "cardinality" | "held"> = {},
	) => {
		if (from === to && kind !== "relation") return;
		const id = `${kind}:${from}>${to}${of.held === undefined ? "" : ` by ${of.held}`}`;
		if (!connectors.has(id)) connectors.set(id, { id, kind, from, to, ...of });
	};
	const unfound = (to: null | undefined, what: string) =>
		to === null
			? `more than one ${what} of this name`
			: `no ${what} of this name`;
	const joinNamed = (
		kind: ConnectorKind,
		from: string,
		names: readonly string[] | undefined,
		lookup: Lookup,
		what: string,
	) => {
		for (const name of names ?? []) {
			const to = lookup(name);
			if (typeof to === "string") join(kind, from, to);
			else unjoined.push({ from, kind, name, why: unfound(to, what) });
		}
	};
	const touched = new Map<string, { read: boolean; write: boolean }>();
	const touch = (
		how: "read" | "write",
		from: string,
		names: readonly string[] | undefined,
		lookup: Lookup,
		what: string,
	) => {
		for (const name of names ?? []) {
			const to = lookup(name);
			if (typeof to !== "string") {
				unjoined.push({ from, kind: how, name, why: unfound(to, what) });
				continue;
			}
			const key = JSON.stringify([from, to]);
			const held = touched.get(key) ?? { read: false, write: false };
			held[how] = true;
			touched.set(key, held);
		}
	};

	const ids = {
		surface: names(),
		service: names(),
		gateway: names(),
		repository: names(),
		flow: names(),
		entity: names(),
		readModel: names(),
		table: names(),
	};
	const delivered = deliveriesOf(modules);
	const schemes = new Map<string, WebhookScheme>(
		modules.flatMap((m) =>
			(m.gateways ?? []).flatMap((g) =>
				g.webhook === undefined
					? []
					: [[`${m.name}.${g.name}`, g.webhook.scheme] as const],
			),
		),
	);
	const signing = (gateway: string): string => {
		const scheme = schemes.get(gateway);
		return scheme === undefined ? "" : `, as ${SCHEME_WORDS[scheme]} signs`;
	};
	const deliveredBy: Lookup = (name) => {
		const gateway = delivered.get(name);
		return typeof gateway === "string" ? ids.gateway.get(gateway) : gateway;
	};
	const deliveringThrough = (steps: readonly Step[] | undefined) =>
		everyStep(steps ?? []).flatMap((s) => {
			const gateway = s.kind === "deliver" ? delivered.get(s.name) : undefined;
			return typeof gateway === "string" ? [`${gateway} (delivers)`] : [];
		});
	const holders = new Map<string, { card: string; name: string }[]>();
	const beyond = (v: {
		steps?: Step[];
		services: string[];
		gateways: string[];
	}) => {
		const own = ownReach(v.steps);
		const rest = [...v.services, ...v.gateways].filter((n) => !own?.has(n));
		return own === undefined || rest.length === 0 ? undefined : rest.join(", ");
	};
	const kept: Lookup = (name) => {
		const entity = ids.entity.get(name);
		return entity === undefined ? ids.readModel.get(name) : entity;
	};
	const stored: Lookup = (name) => {
		const held = kept(name);
		return held === undefined ? ids.table.get(name) : held;
	};
	const dependsOn = (from: string, steps: readonly Step[] | undefined) => {
		for (const s of everyStep(steps ?? [])) {
			if (s.kind === "deliver")
				joinNamed("delivers", from, [s.name], deliveredBy, "delivery");
		}
		for (const s of everyStep(steps ?? []).filter(isDependency)) {
			const depends = DEPENDS[s.kind];
			if (depends === undefined) continue;
			const name = dependencyName(s);
			const lookup = ids[depends.card].get;
			if (depends.connector === "calls" || depends.connector === "gateway")
				joinNamed(depends.connector, from, [name], lookup, depends.card);
			else touch(depends.connector, from, [name], lookup, depends.card);
		}
	};

	const callIn = (reach: Reach, to: string) => {
		const caller = CALLERS[reach];
		if (caller === undefined) return;
		const id = idOf("caller", undefined, caller.name);
		if (!cards.has(id))
			add({
				kind: "caller",
				name: caller.name,
				label: caller.label,
				group: group({
					id: "callers",
					kind: "callers",
					title: "Other callers",
					facts: [{ name: "reaches the project", value: "without a client" }],
				}),
				facts: [{ name: "calls", value: REACH_TITLES[reach] }],
			});
		join("calls-in", id, to);
	};
	const importedOutside = (to: string) => {
		const id = idOf("importer", undefined, IMPORTER.name);
		if (!cards.has(id))
			add({
				kind: "importer",
				name: IMPORTER.name,
				label: IMPORTER.label,
				group: group({
					id: "importers",
					kind: "importers",
					title: IMPORTER.group,
					facts: [],
				}),
				facts: [{ name: "description", value: IMPORTER.description }],
			});
		join("imports", id, to);
	};

	const coverage = check?.coverage;
	const pageLinks: {
		readonly from: string;
		readonly client: string;
		readonly files?: readonly string[] | undefined;
		readonly reads: readonly string[];
		readonly streams?: readonly string[] | undefined;
		readonly calls?: readonly string[] | undefined;
	}[] = [];
	const resolvedFrom = (p: {
		resolved: { expression: string; helper: string };
	}) => `${p.resolved.expression} in ${p.resolved.helper}`;
	const listedBy = new Map<string, string>();
	for (const m of modules)
		for (const name of m.pages)
			if (!listedBy.has(name)) listedBy.set(name, m.name);
	for (const { client, pages } of clientPages(
		manifest.clients,
		check?.reading ?? null,
	).clients) {
		const counted = coverage?.clients.find((c) => c.name === client.name);
		const within = group({
			id: idOf("client", undefined, client.name),
			kind: "client",
			title: client.name,
			facts: factsOf([
				["form", client.form],
				["base", client.base],
				["path", client.path],
				["files", counted === undefined ? undefined : `${counted.managed}`],
				[
					"opted out",
					counted === undefined ? undefined : `${counted.optedOut}`,
				],
			]),
		});
		for (const page of pages) {
			if (page.status === "sighted, not declared") {
				const r = page.read;
				pageLinks.push({
					from: add({
						kind: "page",
						scope: client.name,
						name: r.name,
						label: r.path,
						tag: "sighted",
						group: within,
						status: page.status,
						facts: factsOf([
							["client", client.name],
							["directory", client.path],
							["path", r.path],
							["resolved from", resolvedFrom(r)],
							["who may open", r.access],
							["reads", joined(r.reads)],
							["tools", joined(r.tools)],
							["listed by", listedBy.get(r.name)],
						]),
					}),
					client: client.name,
					files: r.files,
					reads: r.reads,
					calls: r.calls?.map((c) => c.surface),
				});
				continue;
			}
			const p = page.declared;
			pageLinks.push({
				from: add({
					kind: "page",
					part: p,
					scope: client.name,
					name: p.name,
					label: p.path ?? p.name,
					...(p.access === undefined ? {} : { tag: p.access }),
					group: within,
					status: page.status,
					facts: factsOf([
						["client", client.name],
						["directory", client.path],
						["path", p.path],
						[
							"resolved from",
							page.read === undefined ? undefined : resolvedFrom(page.read),
						],
						["who may open", p.access],
						["drawn", p.render],
						["reads", joined(p.reads)],
						["streams", joined(p.streams)],
						["tools", joined(p.tools)],
						["calls", joined(p.calls)],
						["listed by", listedBy.get(p.name)],
					]),
				}),
				client: client.name,
				files: p.files,
				reads: p.reads,
				streams: p.streams,
				calls: p.calls,
			});
		}
	}

	const ownerOf = new Map<string, string>();
	for (const m of modules)
		for (const t of m.tables) if (!ownerOf.has(t)) ownerOf.set(t, m.name);
	const tables = manifest.stores.flatMap((s) => s.tables);
	const tableId = (name: string) => idOf("table", ownerOf.get(name), name);
	for (const t of tables) {
		const module = ownerOf.get(t.name);
		ids.table.set(
			t.name,
			add({
				kind: "table",
				part: t,
				...(module === undefined ? {} : { module }),
				name: t.name,
				label: t.name,
				tag: tableKind(t),
				...(t.columns === undefined
					? {}
					: {
							columns: t.columns.map((c) => ({
								name: c.name,
								value: columnText(c).slice(c.name.length + 1),
								...whoseOf(t.marks, c.name),
							})),
						}),
				facts: factsOf([
					["owned by", module],
					["store", t.store],
					["holds", tableKind(t)],
					["columns", joined(t.columns?.map(columnText))],
					[PERSONAL, personalData(marksIn("", t.marks))],
					["held by", t.heldBy && `${t.heldBy}, an entry of holdings`],
					["personal data kept", t.heldBy && keptOf.get(t.heldBy)],
					[
						"relations",
						joined(
							t.relations.map(
								(r) =>
									`${r.to} (${r.cardinality}${r.held === undefined ? "" : `, by ${r.held}`})`,
							),
						),
					],
					[
						"exceptions",
						t.exceptions
							?.map((e) => `${e.op} in ${e.file}: ${e.why}`)
							.join("; "),
					],
					["file", t.file],
				]),
			}),
		);
	}
	each(
		(m) => m.entities,
		(e, m) => {
			const card = add({
				kind: "entity",
				part: e,
				module: m.name,
				name: e.name,
				label: e.name,
				tag: "entity",
				facts: factsOf([
					["module", m.name],
					["history", e.history ? "every fact kept" : "not kept"],
					["facts", joined(e.facts?.map((f) => f.name))],
					["tables", joined(e.tables)],
					[
						PERSONAL,
						personalData(
							(e.facts ?? []).flatMap((f) => marksIn(`${f.name}.`, f.marks)),
						),
					],
					["personal data kept", keptOf.get(e.name)],
					["file", e.file],
				]),
				...(e.facts === undefined
					? {}
					: {
							entityFacts: e.facts.map((f) => ({
								name: f.name,
								...(f.version === undefined ? {} : { version: f.version }),
								...(f.fields === undefined
									? {}
									: {
											fields: f.fields.map((field) => ({
												name: field.name,
												value: factFieldText(field).slice(
													field.name.length + 1,
												),
												...whoseOf(f.marks, field.name),
											})),
										}),
							})),
						}),
			});
			ids.entity.set(e.name, card);
			for (const kind of e.facts?.map((f) => f.name) ?? [])
				holders.set(kind, [
					...(holders.get(kind) ?? []),
					{ card, name: e.name },
				]);
		},
	);
	each(
		(m) => m.readModels,
		(r, m) =>
			ids.readModel.set(
				r.name,
				add({
					kind: "read-model",
					part: r,
					module: m.name,
					name: r.name,
					label: r.name,
					tag: r.kept.join(", "),
					facts: factsOf([
						["module", m.name],
						["from", joined(r.from)],
						["kept", joined(r.kept)],
						["tables", joined(r.tables)],
						["rebuilt by", r.rebuild],
						["also", r.also],
						["grants", r.grants],
						["after", r.after],
						["file", r.file],
					]),
				}),
			),
	);
	each(
		(m) => m.repositories,
		(r, m) =>
			ids.repository.set(
				`${m.name}.${r.name}`,
				add({
					kind: "repository",
					part: r,
					module: m.name,
					name: r.name,
					label: r.name,
					facts: factsOf([
						["module", m.name],
						["reads", joined(r.reads)],
						["writes", joined(r.writes)],
						["at the commit", joined(r.staged)],
						["file", r.file],
					]),
				}),
			),
	);
	each(
		(m) => m.services,
		(v, m) =>
			ids.service.set(
				`${m.name}.${v.name}`,
				add({
					kind: "service",
					part: v,
					module: m.name,
					name: v.name,
					label: v.name,
					...(v.admits === undefined ? {} : { tag: `admits ${v.admits}` }),
					facts: factsOf([
						["module", m.name],
						["description", v.description],
						["input", v.input],
						["tool", v.tool],
						["admits", v.admits],
						["gate", v.gate && gateWords(v.gate, gatedBy)],
						...storeFacts(v),
						["services", joined(v.services)],
						[
							"gateways",
							joined([...v.gateways, ...new Set(deliveringThrough(v.steps))]),
						],
						["reached beyond its steps", beyond(v)],
						["sends", joined(v.sends)],
						["libraries", joined(v.libraries)],
						[
							"answers the waits of",
							v.wait === undefined ? v.flow : `${v.flow}: ${v.wait}`,
						],
						["file", v.file],
					]),
					...(v.steps === undefined ? {} : { steps: stepLines(v.steps) }),
				}),
			),
	);
	each(
		(m) => m.flows,
		(f, m) =>
			ids.flow.set(
				f.name,
				add({
					kind: "flow",
					part: f,
					module: m.name,
					name: f.name,
					label: f.name,
					...(f.version === undefined ? {} : { tag: `version ${f.version}` }),
					facts: factsOf([
						["module", m.name],
						["version", f.version],
						["input", f.input && inputWords(f.input)],
						[
							PERSONAL,
							personalData([
								...marksIn("input ", f.marks),
								...byName(f.waits ?? {}).flatMap(([name, rule]) =>
									marksIn(`${name} `, rule.marks),
								),
							]),
						],
						["personal data kept", flowKept(f, keptOf)],
						[
							"migrates from",
							f.migrations && joined(migrationWords(f.migrations)),
						],
						[
							"waits",
							f.waits &&
								joined(
									byName(f.waits).map(
										([name, rule]) =>
											`${name} (${rule.answer}${rule.notifies === undefined ? "" : `; notifies whom its agent names, at most ${rule.notifies}`})${rule.payload === undefined ? "" : ` ${rule.payload}`}`,
									),
								),
						],
						[
							"asks",
							joined(
								f.asks?.map((a) =>
									a.turns === undefined
										? a.name
										: `${a.name} (${a.turns} turn${a.turns === 1 ? "" : "s"})`,
								),
							),
						],
						["acts for", f.actsFor],
						["memory", memoryWords(f.memory)],
						...flowReachFacts(f, reach.get(f.name)),
						["offers", joined(f.offers)],
						["begun by", f.standing && "the worker, once, for nobody"],
						...startsFacts(f),
						[
							"starts on",
							joined(
								f.on?.map(
									(kind) =>
										`${kind} (${
											kind === MESSAGE
												? "a party's inbox"
												: (holders
														.get(kind)
														?.map((h) => h.name)
														.join(", ") ?? "no entity")
										})`,
								),
							),
						],
						["models", joined(f.models)],
						[
							"fallback",
							f.fallback &&
								joined(
									Object.entries(f.fallback).map(([model, next]) =>
										[model, ...next].join(" → "),
									),
								),
						],
						[
							"limits",
							f.limits && joined(byName(f.limits).map(([k, v]) => `${k} ${v}`)),
						],
						["reads", joined(f.reads)],
						[
							"evals",
							joined(
								(m.evals ?? [])
									.filter((e) => e.flow === f.name)
									.map((e) => e.name),
							),
						],
						["file", f.file],
					]),
					...(f.steps === undefined ? {} : { steps: stepLines(f.steps) }),
				}),
			),
	);
	each(
		(m) => m.ports,
		(p, m) =>
			add({
				kind: "port",
				part: p,
				module: m.name,
				name: p.name,
				label: p.name,
				...(p.variable === undefined ? {} : { tag: p.variable }),
				facts: factsOf([
					["module", m.name],
					["contract", p.contract],
					["members", joined(p.members)],
					["chosen by", p.variable],
					["gateways", joined(p.gateways)],
					[
						"adapters",
						joined(p.adapters.map((a) => `${a.name} (${adapterState(a)})`)),
					],
					...p.adapters.flatMap((a): [string, string][] =>
						a.rates === undefined
							? []
							: [[`${a.name} rates`, ratesText(a.rates)]],
					),
					["file", p.file],
				]),
			}),
	);
	each(
		(m) => m.templates,
		(t, m) =>
			add({
				kind: "template",
				part: t,
				module: m.name,
				name: t.name,
				label: t.name,
				facts: factsOf([
					["module", m.name],
					["slots", joined(t.slots)],
					["imported by", joined(t.importedBy)],
					["files", t.files && `${Object.keys(t.files).length}`],
				]),
			}),
	);
	const values = new Map((manifest.config ?? []).map((v) => [v.name, v]));
	const configWords = (name: string, module: string): string => {
		const value = values.get(name);
		const others = (value?.readBy ?? []).filter((m) => m !== module);
		const said = [
			...(value?.secret === true ? ["secret"] : []),
			...(others.length === 0 ? [] : [`also read by ${others.join(", ")}`]),
		];
		return said.length === 0 ? name : `${name} (${said.join("; ")})`;
	};
	each(
		(m) => m.gateways,
		(g, m) =>
			ids.gateway.set(
				`${m.name}.${g.name}`,
				add({
					kind: "gateway",
					part: g,
					module: m.name,
					name: g.name,
					label: g.name,
					tag: m.name,
					group: group(systemOf(g.reaches)),
					facts: factsOf([
						["module", m.name],
						["reaches", g.reaches ?? "not named"],
						[
							"personal data kept",
							manifest.retentions?.find(
								(r) => r.gateway === `${m.name}.${g.name}`,
							)?.kept,
						],
						[
							"sends",
							g.sends === undefined ? undefined : g.sends ? "yes" : "no",
						],
						[
							"delivers",
							g.delivery === undefined
								? undefined
								: `each message to outside:${g.delivery.name}/<destination>, in order`,
						],
						["retry answered by", g.delivery?.retry],
						[
							"receives",
							g.webhook === undefined
								? undefined
								: `each call its webhook proves, as a message from outside:${g.webhook.name}/<source>`,
						],
						[
							"signing scheme",
							g.webhook === undefined
								? undefined
								: SCHEME_WORDS[g.webhook.scheme],
						],
						[
							"called",
							g.atStart
								? "at the server's start"
								: g.inHealth
									? "by the server's health"
									: undefined,
						],
						[
							"configuration",
							joined(g.config?.map((name) => configWords(name, m.name))),
						],
						["file", g.file],
					]),
				}),
			),
	);

	each(
		(m) => m.surfaces,
		(s, m) => {
			const reach: Reach = s.binding ?? "unbound";
			const admits = admitsOf(s.offers);
			const meets =
				s.receives !== undefined
					? "whoever signs"
					: s.access === undefined
						? undefined
						: accessAdmits(s.access, admits);
			const approval = approvalWord(s.approval);
			const id = add({
				kind: "surface",
				part: s,
				module: m.name,
				name: s.name,
				label: s.name,
				...(approval === undefined ? {} : { tag: approval }),
				group: accessGroup(m.name, reach, s.access, meets, "access not read"),
				facts: factsOf([
					["module", m.name],
					["binding", s.binding],
					["offers", s.offers],
					[
						"gate",
						s.receives === undefined ? s.access : "a signature, not a session",
					],
					["service admits", admits],
					["who may call", meets],
					["shape", s.shape],
					[
						"proven by",
						s.receives === undefined
							? undefined
							: `the webhook of ${s.receives}${signing(s.receives)}`,
					],
					["approval", approvalNeeded(s.approval)],
					...storeFacts(s),
					["file", s.file],
				]),
			});
			ids.surface.set(s.name, id);
			if (s.receives === undefined) callIn(reach, id);
			else {
				const gateway = ids.gateway.get(s.receives);
				if (typeof gateway === "string") join("calls-in", gateway, id);
				else
					unjoined.push({
						from: id,
						kind: "calls-in",
						name: s.receives,
						why: unfound(gateway, "gateway"),
					});
			}
			if (s.offers !== undefined)
				joinNamed("offers", id, [s.offers], ids.service.get, "service");
		},
	);
	each(
		(m) => m.commands,
		(c, m) => {
			const admits = admitsOf(c.offers);
			const id = add({
				kind: "command",
				part: c,
				module: m.name,
				name: c.name,
				label: c.name,
				group: accessGroup(
					m.name,
					"command",
					admits,
					admits,
					"offers no service",
				),
				facts: factsOf([
					["module", m.name],
					["offers", c.offers],
					["service admits", admits],
					["needs", joined(c.needs)],
					["file", c.file],
				]),
			});
			callIn("command", id);
			if (c.offers !== undefined)
				joinNamed("offers", id, [c.offers], ids.service.get, "service");
		},
	);
	each(
		(m) => m.flows,
		(f, m) => {
			for (const offer of f.offers ?? []) {
				const offering = (m.flows ?? []).filter((x) =>
					x.offers?.includes(offer),
				);
				const service = ids.service.get(offer);
				const admits = admitsOf(offer);
				const marks = offering.map((x) => approvalWord(x.approval?.[offer]));
				const mark = marks.every((x) => x === marks[0]) ? marks[0] : undefined;
				const approvals = offering.flatMap((x) => {
					const needed = approvalNeeded(x.approval?.[offer]);
					return needed === undefined ? [] : [`${needed} (${x.name})`];
				});
				const answering = offering.flatMap((x) => {
					const who = x.approvers?.[offer];
					return who === undefined ? [] : [`${who} (${x.name})`];
				});
				const id = idOf("agent-tool", m.name, offer);
				if (!cards.has(id)) {
					add({
						kind: "agent-tool",
						module: m.name,
						name: offer,
						label: offer,
						...(mark === undefined ? {} : { tag: mark }),
						group: accessGroup(
							m.name,
							"agent-tool",
							admits,
							admits,
							"offers no service",
						),
						facts: factsOf([
							["module", m.name],
							["offered by", joined(offering.map((x) => x.name))],
							["offers", typeof service === "string" ? offer : undefined],
							["service admits", admits],
							[
								"approval",
								approvals.length === 0 ? undefined : approvals.join(", "),
							],
							[
								"who may answer",
								answering.length === 0 ? undefined : answering.join(", "),
							],
						]),
					});
					if (service !== undefined)
						joinNamed("offers", id, [offer], ids.service.get, "service");
				}
				join("offers-tool", idOf("flow", m.name, f.name), id);
			}
		},
	);
	const coverOf = coverer(manifest);
	const moduleOf = (file: string) => {
		const cover = coverOf(file);
		return cover?.by === "module" ? cover.module : undefined;
	};
	const onFile = new Map<string, string[]>();
	const atFile = (file: string, id: string) =>
		onFile.set(file, [...(onFile.get(file) ?? []), id]);
	const filed = <T extends { name: string; file?: string }>(
		kind: CardKind,
		pick: (m: ManifestModule) => readonly T[] | undefined,
	) =>
		each(pick, (x, m) => {
			if (x.file !== undefined) atFile(x.file, idOf(kind, m.name, x.name));
		});
	filed("service", (m) => m.services);
	filed("gateway", (m) => m.gateways);
	filed("repository", (m) => m.repositories);
	filed("port", (m) => m.ports);
	filed("flow", (m) => m.flows);
	filed("command", (m) => m.commands);
	filed("read-model", (m) => m.readModels);
	const cardsOf = (file: string): string[] => {
		const module = modules.find((m) => m.name === moduleOf(file));
		if (module === undefined) return [];
		if (isPlatform(module))
			return [
				idOf(
					module.layer === "providers" ? "provider" : "wiring",
					undefined,
					module.name,
				),
			];
		if (composing.has(module.name))
			return [idOf("composition", undefined, module.name)];
		const own = onFile.get(file);
		if (own !== undefined) return own;
		const name = file.slice(file.lastIndexOf("/") + 1).replace(/\.tsx?$/, "");
		const every = (kind: CardKind, parts: readonly { name: string }[]) =>
			parts.map((x) => idOf(kind, module.name, x.name));
		switch (placeInModules(file, manifest.service.path, [module.path])) {
			case "flowTools":
				return onFile.get(file.replace(/\.tools(?=\.tsx?$)/, "")) ?? [];
			case "template":
				return every(
					"template",
					(module.templates ?? []).filter((x) => x.name === name),
				);
			case "commandRegistry":
				return every("command", module.commands ?? []);
			case "router":
				return every(
					"surface",
					module.surfaces.filter((x) => x.binding === "trpc"),
				);
			case "routes":
				return every(
					"surface",
					module.surfaces.filter((x) => x.binding === "http"),
				);
			default:
				return [];
		}
	};
	const packages = new Map<string, Set<string>>();
	const packageCard = new Map<string, string>();
	for (const e of manifest.entryPoints ?? []) {
		const module = moduleOf(e.file);
		const exported = new Map<string, string[]>();
		for (const file of e.exports ?? []) {
			const by = moduleOf(file);
			if (by !== undefined)
				exported.set(by, [...(exported.get(by) ?? []), file]);
		}
		const files = [...exported.values()].flat().length;
		const id = add({
			kind: "entry-point",
			part: e,
			...(module === undefined ? {} : { module }),
			name: e.name,
			label: e.name,
			...(files === 0 ? {} : { tag: fileCount(files) }),
			...(module === undefined
				? {}
				: { group: reachGroup(module, "entry-point") }),
			facts: factsOf([
				["module", module],
				["file", e.file],
				["packed", e.packed ? "imported outside the project" : undefined],
				["values", joined(e.values)],
				["types", joined(e.types)],
			]),
			...(files === 0
				? {}
				: {
						exported: [...exported].map(([by, list]) => ({
							module: by,
							files: list,
						})),
					}),
		});
		if (module !== undefined) atFile(e.file, id);
		const pkg = packageParts(e.name).name;
		if (pkg === e.name) packageCard.set(pkg, id);
		if (module !== undefined)
			packages.set(module, (packages.get(module) ?? new Set()).add(pkg));
		if (e.packed === true) importedOutside(id);
	}
	const imported = new Set<string>();
	each(
		(m) => m.services,
		(v, m) => {
			for (const library of v.libraries ?? []) {
				const to = packageCard.get(library);
				if (to === undefined || packages.get(m.name)?.has(library)) continue;
				join("imports", idOf("service", m.name, v.name), to);
				imported.add(`${m.name}>${library}`);
			}
		},
	);
	for (const m of modules)
		for (const from of packages.get(m.name) ?? [])
			for (const n of m.imports ?? [])
				for (const to of packages.get(n) ?? []) {
					const fromCard = packageCard.get(from);
					const toCard = packageCard.get(to);
					if (
						from !== to &&
						fromCard !== undefined &&
						toCard !== undefined &&
						!imported.has(`${m.name}>${to}`)
					)
						join("imports", fromCard, toCard);
				}

	each(
		(m) => m.repositories,
		(r, m) => {
			const from = idOf("repository", m.name, r.name);
			const what = "entity, read model or table";
			touch("read", from, r.reads, stored, what);
			touch("write", from, r.writes, stored, what);
		},
	);
	each(
		(m) => m.services,
		(v, m) => {
			const from = idOf("service", m.name, v.name);
			if (ownReach(v.steps) === undefined) {
				joinNamed("calls", from, v.services, ids.service.get, "service");
				joinNamed("gateway", from, v.gateways, ids.gateway.get, "gateway");
			}
			dependsOn(from, v.steps);
		},
	);
	each(
		(m) => m.flows,
		(f, m) => {
			const from = idOf("flow", m.name, f.name);
			joinNamed("starts", from, f.starts, ids.flow.get, "flow");
			const into = reach.get(f.name);
			const fromService = (kind: ConnectorKind, service: string) => {
				const by = ids.service.get(service);
				if (typeof by === "string") join(kind, by, from);
				else
					unjoined.push({
						from,
						kind,
						name: service,
						why: unfound(by, "service"),
					});
			};
			for (const s of into?.started ?? []) fromService("starts", s.service);
			for (const s of into?.messaged ?? []) fromService("messages", s.service);
			for (const kind of f.on ?? []) {
				if (kind === MESSAGE) continue;
				const owners = holders.get(kind) ?? [];
				for (const owner of owners) join("starts", owner.card, from);
				if (owners.length === 0)
					unjoined.push({
						from,
						kind: "starts",
						name: kind,
						why: unfound(undefined, "entity's fact"),
					});
			}
			touch("read", from, f.reads, ids.table.get, "table");
			dependsOn(from, f.steps);
		},
	);
	each(
		(m) => m.ports,
		(p, m) =>
			joinNamed(
				"gateway",
				idOf("port", m.name, p.name),
				p.gateways,
				ids.gateway.get,
				"gateway",
			),
	);
	each(
		(m) => m.entities,
		(e, m) =>
			joinNamed(
				"stored",
				idOf("entity", m.name, e.name),
				e.tables,
				ids.table.get,
				"table",
			),
	);
	each(
		(m) => m.readModels,
		(r, m) => {
			const id = idOf("read-model", m.name, r.name);
			joinNamed("stored", id, r.tables, ids.table.get, "table");
			for (const from of r.from) {
				const source = kept(from);
				if (typeof source === "string") join("kept", source, id);
				else
					unjoined.push({
						from: id,
						kind: "kept",
						name: from,
						why: unfound(source, "entity or read model"),
					});
			}
		},
	);
	for (const t of tables)
		for (const r of t.relations) {
			const from = tableId(t.name);
			const to = ids.table.get(r.to);
			if (typeof to === "string")
				join("relation", from, to, {
					cardinality: r.cardinality,
					...(r.held === undefined ? {} : { held: r.held }),
				});
			else
				unjoined.push({
					from,
					kind: "relation",
					name: r.to,
					why: unfound(to, "table"),
				});
		}
	for (const p of pageLinks) {
		touch("read", p.from, p.reads, kept, "entity or read model");
		joinNamed("streams", p.from, p.streams, ids.flow.get, "flow");
		joinNamed("calls-in", p.from, p.calls, ids.surface.get, "surface");
	}
	for (const [key, how] of touched) {
		const [from, to] = JSON.parse(key) as [string, string];
		join(how.read && how.write ? "rw" : how.read ? "read" : "write", from, to);
	}

	const reached = new Set([
		...modules.flatMap((m) =>
			(m.gateways ?? []).flatMap((g) =>
				g.atStart || g.inHealth
					? (ids.gateway.get(`${m.name}.${g.name}`) ?? [])
					: [],
			),
		),
		...[...connectors.values()]
			.filter((c) => c.kind === "gateway" || c.kind === "delivers")
			.map((c) => c.to),
		...[...connectors.values()]
			.filter((c) => c.kind === "calls-in")
			.map((c) => c.from),
		...modules.flatMap((m) =>
			(m.services ?? []).flatMap((v) =>
				v.gateways.flatMap((n) => ids.gateway.get(n) ?? []),
			),
		),
	]);
	for (const [id, card] of cards)
		if (card.kind === "gateway" && !reached.has(id))
			cards.set(id, { ...card, unused: true });

	const holding = new Set(
		modules
			.filter((m) => !composing.has(m.name) && !platformNames.has(m.name))
			.map((m) => m.name),
	);
	const onNoCard = new Map<
		string,
		{ readonly takenBy: Set<string>; readonly takes: Set<string> }
	>();
	const noCard = (module: string) => {
		const found = onNoCard.get(module) ?? {
			takenBy: new Set<string>(),
			takes: new Set<string>(),
		};
		onNoCard.set(module, found);
		return found;
	};
	const library = (from: string, to: string) =>
		cards.get(from)?.kind === "service" &&
		cards.get(to)?.kind === "entry-point";
	const called = new Set(
		[...connectors.values()]
			.filter((c) => c.kind === "read" || c.kind === "write" || c.kind === "rw")
			.map((c) => `${c.from}>${c.to}`),
	);
	const byCalls = (from: string, to: readonly string[], t: string) =>
		cards.get(t)?.kind === "repository" &&
		to.some((x) => called.has(`${from}>${x}`));
	const calledInto = new Set<string>();
	for (const m of modules)
		for (const [file, targets] of Object.entries(m.takes ?? {})) {
			const from = cardsOf(file);
			for (const target of targets) {
				const to = cardsOf(target);
				const into = moduleOf(target);
				for (const f of from)
					for (const t of to)
						if (library(f, t)) continue;
						else if (byCalls(f, to, t)) calledInto.add(`${m.name}>${into}`);
						else join("imports", f, t);
				if (from.length === 0 && into !== undefined)
					noCard(into).takenBy.add(file);
				if (to.length === 0) noCard(m.name).takes.add(target);
			}
		}
	for (const c of manifest.clients) {
		const takes = c.takes ?? {};
		const made = new Set<string>();
		const drawn = new Set<string | undefined>();
		for (const p of pageLinks)
			if (p.client === c.name)
				for (const file of p.files ?? []) {
					made.add(file);
					for (const target of takes[file] ?? [])
						for (const t of cardsOf(target)) {
							join("imports", p.from, t);
							drawn.add(moduleOf(target));
						}
				}
		const lost = new Map<string, Set<string>>();
		for (const [file, targets] of Object.entries(takes))
			for (const target of targets) {
				const into = moduleOf(target);
				if (into === undefined || drawn.has(into)) continue;
				const none = [
					...(made.has(file) ? [] : [file]),
					...(cardsOf(target).length === 0 ? [target] : []),
				];
				lost.set(into, new Set([...(lost.get(into) ?? []), ...none]));
			}
		for (const [into, files] of lost)
			undrawnImports.push({
				from: c.name,
				to: into,
				why: `on no card: ${[...files].sort(compareText).join(", ")}`,
			});
	}
	const counts = (name: string) => {
		const counted = coverage?.modules.find((c) => c.name === name);
		return counted === undefined
			? undefined
			: { managed: counted.managed, optedOut: counted.optedOut };
	};
	const rest = modules.filter(
		(m) => !holding.has(m.name) && !platformNames.has(m.name),
	);
	const layerAt = (layer: string) => {
		const at = manifest.layers.findIndex((l) => l.name === layer);
		return at === -1 ? manifest.layers.length : at;
	};
	const restLayers = [...new Set(rest.map((m) => m.layer))].sort(
		(a, b) => layerAt(a) - layerAt(b),
	);
	const server = placeUnder("server", "service");
	const serverPath = [
		manifest.service.path,
		server.slice(0, server.lastIndexOf("/")),
	]
		.filter((p) => p !== "")
		.join("/");
	const serverLane = modules.find(
		(m) => m.path === serverPath && holding.has(m.name),
	);
	const sourceRoot = [manifest.service.path, placeUnder("source", "service")]
		.filter((p) => p !== "")
		.join("/");
	const inSource = (file: string) =>
		file.startsWith(`${sourceRoot}/`)
			? file.slice(sourceRoot.length + 1)
			: file;
	for (const layer of restLayers) {
		const within = group({
			id: idOf("layer", undefined, layer),
			kind: "layer",
			title: layer,
			within: serverLane === undefined ? REST : laneId(serverLane.name),
			facts: [],
		});
		for (const m of rest.filter((x) => x.layer === layer)) {
			const files = counts(m.name);
			const none = (side: "takenBy" | "takes") =>
				joined([...(onNoCard.get(m.name)?.[side] ?? [])].sort(compareText));
			add({
				kind: "composition",
				module: m.name,
				group: within,
				name: m.name,
				label: m.name,
				...(files === undefined ? {} : { tag: fileCount(files.managed) }),
				facts: factsOf([
					[
						"description",
						`${m.name} holds no part: it is of the server's composition.`,
					],
					["files", files && `${files.managed}`],
					["opted out", files && `${files.optedOut}`],
					["layer", m.layer],
					["path", m.path],
					["taken by, on no card", m.takes && none("takenBy")],
					["takes, on no card", m.takes && none("takes")],
				]),
			});
		}
	}
	const serverAt = modules.find((m) => m.path === serverPath)?.name;
	const platformFiles = () => {
		const each = [...platformNames].map(counts);
		return each.some((n) => n === undefined)
			? {}
			: {
					files: {
						managed: each.reduce((sum, n) => sum + (n?.managed ?? 0), 0),
						optedOut: each.reduce((sum, n) => sum + (n?.optedOut ?? 0), 0),
					},
				};
	};
	const takenFiles = (name: string) => {
		const files = new Set<string>();
		for (const other of modules)
			if (other.name !== name)
				for (const targets of Object.values(other.takes ?? {}))
					for (const t of targets) if (moduleOf(t) === name) files.add(t);
		return [...files].sort(compareText);
	};
	for (const layer of PLATFORM_LAYERS) {
		const held = modules.filter(
			(m) => platformNames.has(m.name) && m.layer === layer,
		);
		if (held.length === 0) continue;
		const within = group({
			id: idOf("platform", undefined, layer),
			kind: "platform",
			title: layer === "providers" ? "Providers" : "Wiring",
			within: PLATFORM_LANE,
			facts: [],
		});
		for (const m of held) {
			const files = counts(m.name);
			const purpose = m.purpose?.trim() || undefined;
			const taken = takenFiles(m.name);
			const none = (side: "takenBy" | "takes") =>
				joined([...(onNoCard.get(m.name)?.[side] ?? [])].sort(compareText));
			add({
				kind: layer === "providers" ? "provider" : "wiring",
				module: m.name,
				group: within,
				name: m.name,
				label: m.name,
				facts: factsOf([
					["description", purpose],
					[
						"provides",
						m.takes &&
							(taken.length === 0
								? "nothing another module imports"
								: taken.map((f) => f.slice(m.path.length + 1)).join(", ")),
					],
					[
						"imported by",
						m.takes === undefined || taken.length > 0
							? undefined
							: m.name === serverAt
								? `nothing: it is the server's start, at ${[manifest.service.path, server].filter((p) => p !== "").join("/")}`
								: layer === "providers"
									? "nothing: no file of another module imports it"
									: "nothing in the project; what runs it, a package script or another process, is not on the map",
					],
					["files", files && `${files.managed}`],
					["opted out", files && `${files.optedOut}`],
					["layer", m.layer],
					["path", m.path],
					["taken by, on no card", m.takes && none("takenBy")],
					["takes, on no card", m.takes && none("takes")],
				]),
			});
		}
	}
	const moduleOfCard = (id: string) => cards.get(id)?.module;
	const linked = new Set([
		...calledInto,
		...[...connectors.values()]
			.filter((c) => c.kind === "imports")
			.map((c) => `${moduleOfCard(c.from)}>${moduleOfCard(c.to)}`),
	]);
	for (const m of modules)
		for (const n of m.imports ?? []) {
			if (m.takes === undefined || linked.has(`${m.name}>${n}`)) continue;
			const files = Object.entries(m.takes ?? {}).flatMap(([file, targets]) =>
				targets
					.filter((t) => moduleOf(t) === n)
					.flatMap((t) => [file, t].filter((f) => cardsOf(f).length === 0)),
			);
			undrawnImports.push({
				from: m.name,
				to: n,
				why:
					files.length === 0
						? "only its tests import it"
						: `on no card: ${[...new Set(files)].sort(compareText).join(", ")}`,
			});
		}

	const laneAt = new Map(modules.map((m, i) => [m.name, i]));
	const rank = (g: Group) => [
		GROUP_ORDER.indexOf(g.kind === "access" ? "reach" : g.kind),
		laneAt.get(g.module ?? "") ?? 0,
		g.reach === undefined ? 0 : REACHES.indexOf(g.reach),
		g.kind === "access" ? 1 : 0,
		g.kind === "access" && g.access === undefined ? 1 : 0,
	];
	const sorted = [...groups.values()].sort((a, b) => {
		const x = rank(a);
		const y = rank(b);
		const at = x.findIndex((n, i) => n !== y[i]);
		if (at !== -1) return (x[at] as number) - (y[at] as number);
		if (a.kind === "system") return compareSystems(a.title, b.title);
		if (a.kind !== "access") return 0;
		return (
			compareAccess(a.access ?? "", b.access ?? "") ||
			compareText(a.title, b.title)
		);
	});

	const drawn = {
		project: {
			key: manifest.service.name,
			path: manifest.service.path,
			layers: manifest.layers.map((l) => l.name),
			...(coverage === undefined
				? {}
				: {
						coverage: {
							managed: coverage.managed,
							total: coverage.total,
							optedOut: coverage.optedOut,
						},
					}),
			facts: factsOf([
				[
					"stores",
					joined(manifest.stores.map((s) => `${s.name} (${s.engine})`)),
				],
				[
					"opted out",
					manifest.optOuts &&
						joined(Object.keys(manifest.optOuts).sort(compareText)),
				],
				[
					"unmanaged modules",
					joined(manifest.unmanaged.modules.map((u) => u.name)),
				],
				["unmanaged files", joined(manifest.unmanaged.files)],
			]),
			...(manifest.config === undefined
				? {}
				: {
						configuration: manifest.config.map((v) => ({
							name: v.name,
							value: [
								...(v.secret ? ["secret"] : []),
								v.readBy.length === 0
									? "read by no part"
									: `read by ${v.readBy.join(", ")}`,
							].join(" · "),
						})),
					}),
			...(manifest.requestStack === undefined
				? {}
				: {
						stack: {
							...(serverLane !== undefined
								? { lane: laneId(serverLane.name) }
								: serverAt !== undefined && platformNames.has(serverAt)
									? { lane: PLATFORM_LANE }
									: {}),
							entries: manifest.requestStack.map(
								(e): StackLine => ({
									kind: e.kind,
									name: e.name,
									at: `${inSource(e.file)}:${e.line}`,
									...(e.from === undefined ? {} : { from: inSource(e.from) }),
								}),
							),
						},
					}),
			...(manifest.callers === undefined
				? {}
				: {
						callers: manifest.callers.map((c) => ({
							who: describeCaller(c),
							at: `${inSource(c.file)}:${c.line}`,
						})),
					}),
			...(manifest.databaseTakers === undefined
				? {}
				: {
						databaseTakers: manifest.databaseTakers.map((t) => ({
							takes: describeDatabaseTaker(t),
							at: inSource(t.file),
						})),
					}),
			...(manifest.policies === undefined
				? {}
				: {
						policies: manifest.policies.flatMap((p) =>
							p.versions.map((v) => ({
								what: `${p.name}, asks ${p.asks} · version ${v.version} ${describePolicyVersion(v)}`,
								at: inSource(v.text),
							})),
						),
					}),
		},
		lanes: [
			...modules
				.filter((m) => holding.has(m.name))
				.map((m): Lane => {
					const files = counts(m.name);
					return {
						kind: "module",
						id: laneId(m.name),
						title: m.name,
						module: m.name,
						layer: m.layer,
						path: m.path,
						imports: m.imports ?? [],
						...(files === undefined ? {} : { files }),
					};
				}),
			...(rest.length === 0 || serverLane !== undefined
				? []
				: [
						{
							kind: "holding-none",
							id: REST,
							title: restLayers.join(", "),
							layers: restLayers,
						} as const,
					]),
			...(platformNames.size === 0
				? []
				: [
						{
							kind: "platform",
							id: PLATFORM_LANE,
							title: "Platform",
							modules: [...platformNames],
							...platformFiles(),
						} as const,
					]),
		],
		groups: sorted,
		cards: [...cards.values()],
		connectors: [...connectors.values()],
		unplaced,
		unjoined,
		undrawnImports,
	};
	return {
		...drawn,
		deviations: deviationsOn(manifest, drawn, check?.report?.deviations ?? []),
		stores: manifest.stores.map((store) => ({
			id: idOf("store", undefined, store.name),
			name: store.name,
			engine: store.engine,
			tables: store.tables.flatMap((t) => {
				const id = ids.table.get(t.name);
				return typeof id === "string" ? [id] : [];
			}),
		})),
	};
}

const REST = "holding-none";

const fileCount = (n: number) => `${n} file${n === 1 ? "" : "s"}`;

const GROUP_ORDER: readonly GroupKind[] = [
	"client",
	"callers",
	"importers",
	"reach",
	"layer",
	"system",
	"unnamed",
	"unplaced",
];

function systemOf(reaches: string | undefined): Group {
	return reaches === undefined
		? {
				id: "unnamed",
				kind: "unnamed",
				title: "Reaches not named",
				facts: [],
			}
		: { id: `system:${reaches}`, kind: "system", title: reaches, facts: [] };
}
