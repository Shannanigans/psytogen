import { TEMPLATES_DIR } from "./layout.js";
import type { FieldMarks } from "./marks.js";
import type { Step } from "./steps.js";

export type Layer = {
	kind: "layer";
	name: string;
	mayImport: string[];
};

export type Module = {
	kind: "module";
	name: string;
	path: string;
	layer: string;
	imports?: string[];
	takes?: Record<string, string[]>;
	purpose?: string;
	gate?: string;
	pages: string[];
	tables: string[];
};

export type Entity = {
	kind: "entity";
	name: string;
	module: string;
	history: boolean;
	facts?: EntityFact[];
	tables: string[];
	file?: string;
};

export type FactField = {
	name: string;
	type: string;
	optional?: true;
};

export type EntityFact = {
	name: string;
	version?: number;
	fields?: FactField[];
	marks?: FieldMarks;
};

export function factFieldText(f: FactField): string {
	return `${f.name} ${f.type}${f.optional ? "?" : ""}`;
}

export type Binding = "http" | "trpc" | "websocket" | "mcp";

export type Access = "anyone" | "signed-in" | `role:${string}`;

export const READ_FIELDS = {
	surface: [
		"binding",
		"shape",
		"access",
		"writes",
		"reads",
		"offers",
		"approval",
		"receives",
		"file",
	],
	page: ["render", "access", "path", "calls", "files"],
	flow: [
		"version",
		"input",
		"marks",
		"migrations",
		"waits",
		"asks",
		"offers",
		"approval",
		"starts",
		"on",
		"standing",
		"actsFor",
		"memory",
		"approvers",
		"escalation",
		"models",
		"fallback",
		"limits",
		"reads",
		"file",
	],
	template: ["files", "hash", "slots", "importedBy"],
	module: ["imports", "takes", "gate"],
	entity: ["facts", "file"],
	eval: ["cases", "points", "changes", "pass"],
	port: ["file", "adapters", "members", "variable", "gateways"],
} as const;

export function readFieldMessage(
	kind: keyof typeof READ_FIELDS,
	name: unknown,
	field: string,
): string {
	return `${kind} "${String(name)}": ${field} is read from the code, never declared; remove it`;
}

export type Surface = {
	kind: "surface";
	name: string;
	module: string;
	binding?: Binding;
	shape?: string;
	writes?: string[];
	offers?: string;
	access?: Access;
	approval?: boolean;
	receives?: string;
	reads?: string[];
	file?: string;
};

export type Service = {
	kind: "service";
	name: string;
	module: string;
	file: string;
	description?: string;
	input?: string;
	tool?: string;
	reads?: string[];
	writes?: string[];
	services: string[];
	gateways: string[];
	sends?: string[];
	libraries?: string[];
	steps?: Step[];
	admits?: string;
	flow?: string;
	wait?: string;
	ownRule?: true;
	starts?: Start[];
	messages?: string[];
	gate?: ServiceGate;
};

export type ServiceGate = "gated" | "open";

export type Start = { flow: string; at: StartPlace };

export const START_PLACES = ["agent:<id>", "<flow>:<id>"] as const;

export type StartPlace = (typeof START_PLACES)[number];

export type Repository = {
	kind: "repository";
	name: string;
	module: string;
	file: string;
	reads?: string[];
	writes?: string[];
	staged?: string[];
};

export const WEBHOOK_SCHEMES = ["standard", "stripe", "github"] as const;

export type WebhookScheme = (typeof WEBHOOK_SCHEMES)[number];

export const SCHEME_WORDS: Record<WebhookScheme, string> = {
	standard: "Standard Webhooks",
	stripe: "Stripe",
	github: "GitHub",
};

export type Gateway = {
	kind: "gateway";
	name: string;
	module: string;
	file: string;
	sends?: boolean;
	reaches?: string;
	config?: string[];
	delivery?: { name: string; retry?: string };
	webhook?: { name: string; scheme: WebhookScheme };
	atStart?: true;
	inHealth?: true;
};

export function namesASystem(text: string): boolean {
	return text.trim() !== "" && !/[\n\r]/.test(text);
}

export type Page = {
	kind: "page";
	name: string;
	client: string;
	path?: string;
	reads: string[];
	tools: string[];
	streams?: string[];
	render?: PageRender;
	access?: Access;
	calls?: string[];
	files?: string[];
};

export type PageRender = "server" | "client" | "static";

export type ClientForm = "spa" | "ssr";

export type Client = {
	kind: "client";
	name: string;
	path: string;
	layer: string;
	form: ClientForm;
};

export type Store = {
	kind: "store";
	name: string;
	engine: string;
};

export type Cardinality = "1-1" | "1-n" | "n-n";

export type Relation = {
	to: string;
	cardinality: Cardinality;
	held?: RelationHold;
};

export type RelationHold = "column";

export type TableExceptionOp =
	| "create"
	| "update"
	| "upsert"
	| "delete"
	| "cascade";

export type TableException = {
	op: TableExceptionOp;
	file: string;
	why: string;
};

export type Table = {
	kind: "table";
	name: string;
	store: string;
	derived: boolean;
	stateful?: true;
	relations: Relation[];
	columns?: TableColumn[];
	marks?: FieldMarks;
	heldBy?: string;
	exceptions?: TableException[];
	file?: string;
};

export type TableColumn = {
	name: string;
	type: string;
	optional?: true;
	list?: true;
};

export function columnText(c: TableColumn): string {
	return `${c.name} ${c.type}${c.list ? "[]" : c.optional ? "?" : ""}`;
}

export type SchemaTable = Omit<
	Table,
	| "derived"
	| "stateful"
	| "exceptions"
	| "columns"
	| "marks"
	| "heldBy"
	| "file"
>;

export type TableKind = "facts" | "derived" | "stateful";

export function tableKind(t: Pick<Table, "derived" | "stateful">): TableKind {
	if (t.stateful === true) return "stateful";
	return t.derived ? "derived" : "facts";
}

export type ReadModelWay = "inline" | "after" | "on-read" | "snapshot";

export type ReadModel = {
	kind: "readmodel";
	name: string;
	module: string;
	from: string[];
	kept: ReadModelWay[];
	tables: string[];
	rebuild?: string;
	also?: string;
	grants?: Access;
	after?: string;
	file?: string;
};

export type MigrationWay = "no-transform" | "transform" | "unread";

export type Retention = { name: string; kept: string; gateway?: string };

export const MIGRATION_WORDS: Readonly<Record<MigrationWay, string>> = {
	"no-transform": "with no transform (a dry run checks its input)",
	transform: "by a transform",
	unread: "in a form not read",
};

export const migrationWords = (
	migrations: Readonly<Record<string, MigrationWay>> | undefined,
): string[] =>
	Object.entries(migrations ?? {}).map(
		([from, way]) => `${from} ${MIGRATION_WORDS[way]}`,
	);

export type FlowInput = Readonly<Record<string, string>> | string;

export const inputWords = (input: FlowInput): string =>
	typeof input === "string"
		? input
		: Object.keys(input).length === 0
			? "{}"
			: `{ ${Object.entries(input)
					.map(([name, schema]) => `${name}: ${schema}`)
					.join(", ")} }`;

export type AgentTypeMemoryRead = {
	readonly recall: number | false;
	readonly earlier: number;
	readonly trail: number | false;
	readonly notes: number | false;
	readonly meaning?: true;
};

export type Flow = {
	kind: "flow";
	name: string;
	module: string;
	version?: string;
	input?: FlowInput;
	marks?: FieldMarks;
	migrations?: Record<string, MigrationWay>;
	waits?: Record<string, WaitRule>;
	asks?: Ask[];
	offers?: string[];
	approval?: Record<string, boolean>;
	actsFor?: "sender" | "itself";
	memory?: AgentTypeMemoryRead;
	approvers?: Record<string, string>;
	escalation?: Record<string, string[]>;
	starts?: string[];
	on?: string[];
	standing?: true;
	models?: string[];
	fallback?: Record<string, string[]>;
	limits?: Record<string, number | string>;
	reads?: string[];
	steps?: Step[];
	file?: string;
};

export function approvalWord(
	mark: boolean | undefined,
): "approval" | "no approval" | undefined {
	return mark === undefined ? undefined : mark ? "approval" : "no approval";
}

export type WaitAnswer = "starter" | "flow" | Access;

export type WaitRule = {
	answer: WaitAnswer;
	payload?: string;
	marks?: FieldMarks;
	notifies?: number;
};

export type Ask = { name: string; turns?: number };

export type EvalPoint = {
	name: string;
	after?: string;
	until?: string;
	person?: string[];
};

export type EvalPass = { score?: number; differing?: number };

export type Eval = {
	kind: "eval";
	name: string;
	module: string;
	flow: string;
	cases?: string[];
	points?: EvalPoint[];
	changes?: string[];
	pass?: EvalPass;
};

export type ConfigValue = { name: string; secret: boolean; readBy: string[] };

export const STACK_KINDS = [
	"server",
	"hook",
	"plugin",
	"errors",
	"decoration",
	"route",
	"mount",
] as const;

export type StackKind = (typeof STACK_KINDS)[number];

export type StackEntry = {
	kind: StackKind;
	name: string;
	file: string;
	line: number;
	from?: string;
};

export const CALLER_SOURCES = [
	"trpc",
	"http",
	"mcp",
	"page",
	"agent",
	"step",
	"command",
] as const;

export type CallerSource = (typeof CALLER_SOURCES)[number];

export type WrittenCaller = { file: string; line: number } & (
	| { source: CallerSource; as: string; unread?: undefined }
	| { unread: string }
);

export type DatabaseTaker = { file: string; takes: string[] };

export const POLICY_ASKS = ["nothing", "acceptance", "consent"] as const;

export type PolicyAsks = (typeof POLICY_ASKS)[number];

export type PolicyVersion = {
	version: number;
	from: string;
	askAgain: boolean;
	text: string;
	hash: string;
};

export type WrittenPolicy = {
	name: string;
	module: string;
	asks: PolicyAsks;
	file: string;
	versions: PolicyVersion[];
};

export type EntryPoint = {
	kind: "entrypoint";
	name: string;
	file: string;
	values: string[];
	types: string[];
	exports?: string[];
	packed?: true;
};

export type Template = {
	kind: "template";
	name: string;
	module: string;
	files?: Record<string, string>;
	hash?: string;
	slots?: string[];
	importedBy?: string[];
};

export type Command = {
	kind: "command";
	name: string;
	module: string;
	needs?: string[];
	offers?: string;
	file?: string;
};

export type AdapterRate = { model: string; price: string };

export type Adapter = {
	name: string;
	module: string;
	file: string;
	runs: string[];
	packages?: string[];
	rates?: AdapterRate[] | "in code";
};

export const ratesText = (rates: NonNullable<Adapter["rates"]>): string =>
	rates === "in code"
		? "priced in code"
		: rates.length === 0
			? "none"
			: rates.map(({ model, price }) => `${model} ${price}`).join("; ");

export type Port = {
	kind: "port";
	name: string;
	module: string;
	contract: string;
	file: string;
	adapters: Adapter[];
	members: string[];
	variable?: string;
	gateways?: string[];
};

export type AdapterState = "contracted" | "uncontracted";

export function adapterState(adapter: Adapter): AdapterState {
	return adapter.runs.length > 0 ? "contracted" : "uncontracted";
}

export type Noun =
	| Layer
	| Module
	| Entity
	| Surface
	| Page
	| Client
	| Store
	| Table
	| ReadModel
	| Flow
	| Eval
	| EntryPoint
	| Template
	| Command
	| Port;

export const BINDINGS: readonly Binding[] = [
	"http",
	"trpc",
	"websocket",
	"mcp",
];

export function templateRootOf(m: Pick<Module, "path">): string {
	let path = m.path.split("\\").join("/");
	while (path.startsWith("./")) path = path.slice(2);
	while (path.endsWith("/")) path = path.slice(0, -1);
	return path === "" || path === "."
		? TEMPLATES_DIR
		: `${path}/${TEMPLATES_DIR}`;
}

export const CLIENT_FORMS: readonly ClientForm[] = ["spa", "ssr"];

export const PAGE_RENDERS: readonly PageRender[] = [
	"server",
	"client",
	"static",
];

export const FORM_RENDERS: Readonly<Record<ClientForm, readonly PageRender[]>> =
	{ spa: [], ssr: PAGE_RENDERS };

export const READ_MODEL_WAYS: readonly ReadModelWay[] = [
	"inline",
	"after",
	"on-read",
	"snapshot",
];

export const TABLE_EXCEPTION_OPS: readonly TableExceptionOp[] = [
	"create",
	"update",
	"upsert",
	"delete",
	"cascade",
];

export function isWaitAnswer(value: unknown): value is WaitAnswer {
	return value === "starter" || value === "flow" || isAccess(value);
}

export const MESSAGE_WAIT = "message";

export const REQUEST_WAIT = "request";

export const RENEW_WAIT = "renew";

export const AGENT_TYPE_ACCESS = "access";

export const MOST_REQUEST_PEOPLE = 50;

export function isAccess(value: unknown): value is Access {
	return (
		value === "anyone" ||
		value === "signed-in" ||
		(typeof value === "string" &&
			value.startsWith("role:") &&
			value.length > "role:".length)
	);
}
