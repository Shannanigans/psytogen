import type { FieldMarks } from "./marks.js";
import type { ClientToRead, ReadPage } from "./readers/pages/index.js";
import type {
	SchemaModel,
	TableWrite as SchemaWrite,
	UnreadText,
} from "./readers/prisma.js";
import type { RetentionsRead } from "./retentions.js";
import type { ReadDependency, Step } from "./steps.js";
import type {
	Access,
	AgentTypeMemoryRead,
	Ask,
	Binding,
	FlowInput,
	MigrationWay,
	SchemaTable,
	ServiceGate,
	StackEntry,
	Start,
	WaitRule,
	WebhookScheme,
	WrittenCaller,
} from "./vocabulary.js";

export type Sighting = {
	kind: "surface";
	name: string;
	binding: Binding;
	file: string;
	offers?: ServiceOffer;
	shape?: string;
	access?: Access;
	approval?: boolean;
	receives?: string;
	builder?: string;
};

export type ReadScope = {
	clients: readonly string[];
};

export type TableWrite = SchemaWrite & { inline?: true; staged?: true };

export type TableRead = {
	surface: string;
	binding: "trpc" | "http" | "mcp";
	table: string;
	file: string;
};

export const LIBRARIES = ["better-auth"] as const;

export type Library = (typeof LIBRARIES)[number];

export type HandlerWrite =
	| { table: string; op: TableWrite["op"]; file: string; staged?: true }
	| { append: true; file: string; via?: string; message?: true }
	| { library: Library; file: string };

export type HandlerRead =
	| { table: string; file: string }
	| { journal: true; file: string; via?: string; message?: true }
	| { library: Library; file: string };

export type ServiceOffer = { name: string; file: string };

export type FlowOffer =
	| string
	| { name: string; approval: boolean }
	| (ServiceOffer & { approval?: boolean });

export type GatewayOffer = ServiceOffer & {
	sends?: boolean;
	reaches?: string;
	delivery?: { name: string; retry?: string };
	webhook?: { name: string; scheme: WebhookScheme };
	atStart?: true;
	inHealth?: true;
};

export type ServiceSighting = {
	name: string;
	file: string;
	description?: string;
	input?: string;
	tool?: string;
	services: ServiceOffer[];
	gateways: GatewayOffer[];
	libraries?: string[];
	runs?: string[];
	writes: HandlerWrite[];
	reads: HandlerRead[];
	stops?: HandlerStop[];
	steps?: Step<ReadDependency>[];
	admits?: string;
	flow?: string;
	wait?: string;
	ownRule?: true;
	starts?: Start[];
	gate?: ServiceGate;
	messages?: string[];
};

export type RepositorySighting = {
	name: string;
	file: string;
	writes: HandlerWrite[];
	reads: HandlerRead[];
	stops?: HandlerStop[];
};

export type HandlerStop = { file: string; text: string };

export type HandlerReading = {
	surface: string;
	binding: Binding;
	file: string;
	services?: ServiceOffer[];
	writes: HandlerWrite[];
	reads: HandlerRead[];
	stops?: HandlerStop[];
};

export type SqlRead = { table: string; file: string; handed?: true };

export type ReadRoute = { file: string; name: string };

export type FlowSighting = {
	name: string;
	file: string;
	version?: string;
	input?: FlowInput;
	marks?: FieldMarks;
	migrations?: Record<string, MigrationWay>;
	waits?: Record<string, WaitRule>;
	opens?: string[];
	asks?: Ask[];
	offers?: FlowOffer[];
	starts?: string[];
	on?: string[];
	standing?: true;
	actsFor?: "sender" | "itself";
	memory?: AgentTypeMemoryRead;
	rules?: string[];
	escalation?: Record<string, string[]>;
	models?: string[];
	fallback?: Record<string, string[]>;
	limits?: Record<string, number | string>;
	reads?: string[];
	steps?: Step<ReadDependency>[];
	unlisted?: Unlisted;
};

export type Unlisted = {
	by: string;
	list: "flows" | "facts" | "registrations";
};

export type ToolSighting = {
	name: string;
	file: string;
	approval?: boolean;
};

export type ReadServiceOptions = {
	server?: string;
	clients?: readonly ClientToRead[];
	schema?: string;
	packages?: readonly string[];
	modules?: readonly string[];
};

export type ServiceReading = {
	sightings: Sighting[];
	sessions: boolean;
	tables: SchemaTable[];
	pages: ReadPage[];
	routes?: ReadRoute[];
	unresolved: UnreadText[];
	writes: TableWrite[];
	reads?: TableRead[];
	handlers?: HandlerReading[];
	services?: ServiceSighting[];
	gate?: string;
	holdings?: string;
	retentions?: RetentionsRead;
	repositories?: RepositorySighting[];
	gateways?: GatewayOffer[];
	tableReads?: SqlRead[];
	flows?: FlowSighting[];
	tools?: ToolSighting[];
	schema?: { file: string; models?: SchemaModel[] };
	stack?: StackEntry[];
	callers?: WrittenCaller[];
};
