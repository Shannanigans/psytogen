import type { Binding, Cardinality, PageStatus } from "@psytogen/mapper";

export const DEPTHS = [
	"storage",
	"repositories",
	"services",
	"surfaces",
] as const;

export type Depth = (typeof DEPTHS)[number];

export const GROUP_KINDS = {
	client: "a client, its pages inside",
	callers: "the callers with no client",
	importers:
		"the projects that install a packed package and import its entry points",
	reach: "a module's cards of one way in",
	layer:
		"the modules of one layer that hold no part, the server's composition, in the server's lane",
	platform:
		"the server's own parts of one layer, providers or wiring, one card each, in the lane Platform",
	access: "a way in's cards of one access, as a caller meets it",
	system: "an outside system, named once, and the gateways reaching it",
	unnamed: "the gateways whose reaches is not read",
	unplaced: "the cards the manifest places in no declared module",
} as const;

export type GroupKind = keyof typeof GROUP_KINDS;

export const CARD_KINDS = {
	page: { title: "Page", groups: ["client"] },
	caller: { title: "Outside caller", groups: ["callers"] },
	importer: { title: "Outside importer", groups: ["importers"] },
	gateway: { title: "Gateway", groups: ["system", "unnamed"] },
	surface: { title: "Surface", depth: "surfaces" },
	"agent-tool": { title: "Agent tool", depth: "surfaces" },
	command: { title: "Command", depth: "surfaces" },
	"entry-point": { title: "Entry point", depth: "surfaces" },
	flow: { title: "Flow", depth: "services" },
	service: { title: "Service", depth: "services" },
	port: { title: "Port", depth: "services" },
	template: { title: "Template", depth: "services" },
	composition: {
		title: "Server composition",
		depth: "services",
		groups: ["layer"],
	},
	provider: { title: "Provider", depth: "services", groups: ["platform"] },
	wiring: { title: "Wiring", depth: "services", groups: ["platform"] },
	repository: { title: "Repository function", depth: "repositories" },
	entity: { title: "Entity", depth: "storage" },
	table: { title: "Table", depth: "storage" },
	"read-model": { title: "Read model", depth: "storage" },
} as const satisfies Record<
	string,
	{
		title: string;
		depth?: Depth;
		groups?: readonly GroupKind[];
	}
>;

export type CardKind = keyof typeof CARD_KINDS;

export const MODULE_CARDS: ReadonlySet<CardKind> = new Set([
	"composition",
	"provider",
	"wiring",
]);

export const isPart = (card: {
	readonly kind: CardKind;
	readonly depth?: Depth;
}): boolean => card.depth !== undefined && !MODULE_CARDS.has(card.kind);

export type Reach =
	| Binding
	| "unbound"
	| "agent-tool"
	| "command"
	| "entry-point";

export const REACH_TITLES: Readonly<Record<Reach, string>> = {
	http: "HTTP",
	trpc: "tRPC",
	websocket: "WebSocket",
	mcp: "MCP",
	unbound: "Binding not read",
	"agent-tool": "Agent tools",
	command: "Commands",
	"entry-point": "Entry points",
};

export const CALLERS: Readonly<
	Partial<Record<Reach, { readonly name: string; readonly label: string }>>
> = {
	command: { name: "shell", label: "a shell" },
	mcp: { name: "mcp", label: "agents over MCP" },
	http: { name: "http", label: "anyone over HTTP" },
};

export const IMPORTER = {
	name: "project",
	label: "a project using it",
	description: "a project that installs a package of this project",
	group: "Imported by",
} as const;

export const SELECTION_FOLLOWS = {
	runs: "code runs along it: followed on, down from the selection and up to it",
	reads:
		"a read: followed on, but on from an entity or a read model it reached only to its table",
	feeds:
		"a flow started or sent a message, or a read model kept: followed down from a card no read reached, and up only to the writers of the card it leaves",
	"one step": "an import: followed one step, never on from the card it reaches",
	"from a table":
		"a relation between tables: followed one step, from a selected table alone",
	"to a gateway":
		"a reach of an outside system: followed down to the gateway and never on through it, since what calls in from it is joined to it by name alone; up from a selected gateway alone, then on",
} as const;

export type SelectionFollows = keyof typeof SELECTION_FOLLOWS;

export const CONNECTOR_KINDS = {
	"calls-in": {
		title: "calls in",
		by: "called in from",
		from: ["caller", "page", "gateway"],
		to: ["surface", "command"],
		selection: "runs",
	},
	offers: {
		title: "offers",
		by: "offered as",
		from: ["surface", "command", "agent-tool"],
		to: ["service"],
		selection: "runs",
	},
	"offers-tool": {
		title: "offers its agent",
		by: "offered by",
		from: ["flow"],
		to: ["agent-tool"],
		selection: "runs",
	},
	calls: {
		title: "calls",
		by: "called by",
		from: ["service", "flow"],
		to: ["service"],
		selection: "runs",
	},
	gateway: {
		title: "reaches",
		by: "reached by",
		from: ["service", "flow", "port"],
		to: ["gateway"],
		selection: "to a gateway",
	},
	delivers: {
		title: "delivers through",
		by: "delivers for",
		from: ["service", "flow"],
		to: ["gateway"],
		selection: "to a gateway",
	},
	read: {
		title: "reads",
		by: "read by",
		from: ["service", "flow", "repository", "page"],
		to: ["repository", "entity", "read-model", "table"],
		selection: "reads",
	},
	write: {
		title: "writes",
		by: "written by",
		from: ["service", "flow", "repository"],
		to: ["repository", "entity", "read-model", "table"],
		selection: "runs",
	},
	rw: {
		title: "reads and writes",
		by: "read and written by",
		from: ["service", "flow", "repository"],
		to: ["repository", "entity", "read-model", "table"],
		selection: "runs",
	},
	stored: {
		title: "stored in",
		by: "stores",
		from: ["entity", "read-model"],
		to: ["table"],
		selection: "runs",
	},
	kept: {
		title: "keeps a read model",
		by: "kept from",
		from: ["entity", "read-model"],
		to: ["read-model"],
		selection: "feeds",
	},
	relation: {
		title: "relates to",
		by: "related from",
		from: ["table"],
		to: ["table"],
		selection: "from a table",
	},
	starts: {
		title: "starts",
		by: "started by",
		from: ["flow", "entity", "service"],
		to: ["flow"],
		selection: "feeds",
	},
	messages: {
		title: "sends a message to",
		by: "sent messages by",
		from: ["service"],
		to: ["flow"],
		selection: "feeds",
	},
	streams: {
		title: "streams",
		by: "streamed by",
		from: ["page"],
		to: ["flow"],
		selection: "runs",
	},
	imports: {
		title: "imports",
		by: "imported by",
		from: [
			"importer",
			"page",
			"entry-point",
			"service",
			"composition",
			"provider",
			"wiring",
			"surface",
			"command",
			"flow",
			"repository",
			"gateway",
			"port",
			"read-model",
			"template",
		],
		to: [
			"entry-point",
			"composition",
			"provider",
			"wiring",
			"service",
			"surface",
			"command",
			"flow",
			"repository",
			"gateway",
			"port",
			"read-model",
			"template",
		],
		selection: "one step",
		onSelection: {
			atRest: {
				from: ["importer", "entry-point", "service"],
				to: ["entry-point"],
			},
		},
	},
} as const satisfies Record<
	string,
	{
		title: string;
		by: string;
		from: readonly CardKind[];
		to: readonly CardKind[];
		selection: SelectionFollows;
		onSelection?: OnSelection;
	}
>;

type OnSelection = {
	readonly atRest: {
		readonly from: readonly CardKind[];
		readonly to: readonly CardKind[];
	};
};

export type ConnectorKind = keyof typeof CONNECTOR_KINDS;

export function onSelection(
	c: Connector,
	kindOf: (card: string) => CardKind | undefined,
): boolean {
	const rule = (CONNECTOR_KINDS[c.kind] as { onSelection?: OnSelection })
		.onSelection;
	if (rule === undefined) return false;
	const from = kindOf(c.from);
	const to = kindOf(c.to);
	return !(
		from !== undefined &&
		to !== undefined &&
		rule.atRest.from.includes(from) &&
		rule.atRest.to.includes(to)
	);
}

export type Fact = {
	readonly name: string;
	readonly value: string;
	readonly whose?: string;
};

export const PERSONAL = "personal data";

export type StepLine = { readonly depth: number; readonly text: string };

export type EntityFactLine = {
	readonly name: string;
	readonly version?: number;
	readonly fields?: readonly Fact[];
};

export type Exported = {
	readonly module: string;
	readonly files: readonly string[];
};

export type Card = {
	readonly id: string;
	readonly kind: CardKind;
	readonly name: string;
	readonly label: string;
	readonly tag?: string;
	readonly module?: string;
	readonly depth?: Depth;
	readonly group?: string;
	readonly unused?: true;
	readonly facts: readonly Fact[];
	readonly steps?: readonly StepLine[];
	readonly exported?: readonly Exported[];
	readonly columns?: readonly Fact[];
	readonly entityFacts?: readonly EntityFactLine[];
	readonly status?: PageStatus;
};

export const descriptionOf = (card: Card): string | undefined =>
	card.facts.find((f) => f.name === "description")?.value;

export const partName = (card: Card): string =>
	card.kind === "caller" || card.kind === "importer"
		? card.label
		: MODULE_CARDS.has(card.kind) ||
				card.module === undefined ||
				card.depth === "surfaces" ||
				card.name.startsWith(`${card.module}.`)
			? card.name
			: `${card.module}.${card.name}`;

export const SELECTABLE_GROUPS: ReadonlySet<GroupKind> = new Set([
	"system",
	"client",
]);

export type Group = {
	readonly id: string;
	readonly kind: GroupKind;
	readonly title: string;
	readonly module?: string;
	readonly within?: string;
	readonly reach?: Reach;
	readonly access?: string;
	readonly facts: readonly Fact[];
};

export const LANE_KINDS = {
	module: "a module that holds a part, its cards at their depths",
	"holding-none":
		"the modules that hold no part, each one card, by layer, where no module holding a part is at the server's place",
	platform:
		"the server's own parts, never a module: each provider and wiring part one card, the parts a wiring part holds, and the paths and the router's type it shares with its clients",
} as const;

export type LaneKind = keyof typeof LANE_KINDS;

export const laneId = (module: string) => `lane:${module}`;

export const PLATFORM_LANE = "platform";

export const laneOfModule = (
	lanes: readonly Lane[],
): ((module: string) => string) => {
	const within = new Map<string, string>();
	for (const l of lanes)
		if (l.kind === "platform") for (const m of l.modules) within.set(m, l.id);
	return (module) => within.get(module) ?? laneId(module);
};

export type Lane =
	| {
			readonly kind: Extract<LaneKind, "module">;
			readonly id: string;
			readonly title: string;
			readonly module: string;
			readonly layer: string;
			readonly path: string;
			readonly imports: readonly string[];
			readonly files?: { readonly managed: number; readonly optedOut: number };
	  }
	| {
			readonly kind: Extract<LaneKind, "holding-none">;
			readonly id: string;
			readonly title: string;
			readonly layers: readonly string[];
	  }
	| {
			readonly kind: Extract<LaneKind, "platform">;
			readonly id: string;
			readonly title: string;
			readonly modules: readonly string[];
			readonly files?: { readonly managed: number; readonly optedOut: number };
	  };

export type Connector = {
	readonly id: string;
	readonly kind: ConnectorKind;
	readonly from: string;
	readonly to: string;
	readonly cardinality?: Cardinality;
	readonly held?: "column";
};

export type StoreModel = {
	readonly id: string;
	readonly name: string;
	readonly engine: string;
	readonly tables: readonly string[];
};

export type Unplaced = { readonly part: string; readonly why: string };

export type Unjoined = {
	readonly from: string;
	readonly kind: ConnectorKind;
	readonly name: string;
	readonly why: string;
};

export type UndrawnImport = {
	readonly from: string;
	readonly to: string;
	readonly why: string;
};

export type StackLine = {
	readonly kind: string;
	readonly name: string;
	readonly at: string;
	readonly from?: string;
};

export type Place =
	| { readonly kind: "card" | "lane" | "group"; readonly id: string }
	| { readonly kind: "none"; readonly why: string };

export type Deviated = { readonly line: string; readonly at: Place };

export type MapModel = {
	readonly project: {
		readonly key: string;
		readonly path: string;
		readonly layers: readonly string[];
		readonly coverage?: {
			readonly managed: number;
			readonly total: number;
			readonly optedOut: number;
		};
		readonly facts: readonly Fact[];
		readonly configuration?: readonly Fact[];
		readonly stack?: {
			readonly lane?: string;
			readonly entries: readonly StackLine[];
		};
		readonly callers?: readonly { readonly who: string; readonly at: string }[];
		readonly databaseTakers?: readonly {
			readonly takes: string;
			readonly at: string;
		}[];
		readonly policies?: readonly {
			readonly what: string;
			readonly at: string;
		}[];
	};
	readonly lanes: readonly Lane[];
	readonly groups: readonly Group[];
	readonly cards: readonly Card[];
	readonly connectors: readonly Connector[];
	readonly unplaced: readonly Unplaced[];
	readonly unjoined: readonly Unjoined[];
	readonly undrawnImports: readonly UndrawnImport[];
	readonly deviations: readonly Deviated[];
	readonly stores: readonly StoreModel[];
};
