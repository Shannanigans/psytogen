import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { place } from "@psytogen/mapper";
import { AGENT_MODULE } from "./add-agent.js";
import { hasEntity, takesCreate } from "./add-entity.js";
import { withFilesTaken } from "./add-files.js";
import {
	type AddFlowResult,
	addFlowOf,
	type FlowShape,
	flowFiles,
	flowNameProblem,
	importKey,
} from "./add-flow.js";
import {
	MEMORY_BY_HAND,
	MODULE_PATH as MEMORY_DIRECTORY,
	MEMORY_MODULE,
	memoryFiles,
	memoryInsertions,
	memoryModelHeld,
	memoryProblem,
	withMemoryMeaning,
} from "./add-memory.js";
import {
	DECLARATION,
	type Formatting,
	MODULES,
	moduleNameProblem,
	routerKey,
} from "./add-module.js";
import { checkRebuildCommand, withRebuildCommand } from "./add-read-model.js";
import { serviceAlias } from "./add-service.js";
import {
	builderOf,
	declaration,
	MODULE_ROUTER,
	procedureLines,
	SERVER_INDEX,
} from "./add-surface.js";
import { ENV_FILE } from "./new-project.js";
import { ROLES_FROM_MODULE } from "./roles.js";
import {
	fit,
	readTemplates,
	substitute,
	templateDirectory,
} from "./templates.js";
import { type Variable, withVariables } from "./variables.js";
import {
	by,
	joinedImport,
	joinedImports,
	type Key,
	readerOf,
	type Served,
	sortImports,
} from "./write.js";

export const MODEL_PACKAGE = "@psytogen/model";

export const MODEL_KEYS: readonly Variable[] = [
	{
		name: "GOOGLE_GENERATIVE_AI_API_KEY",
		lines: [
			"# Google's key, asked for while a model or the embedder is bound to Google's.",
			"# Unset, the development model and embedder answer under NODE_ENV=development,",
			"# as pnpm dev sets it, saying so; anywhere else a process refuses without it.",
			"# GOOGLE_GENERATIVE_AI_API_KEY=",
		],
	},
	{
		name: "XAI_API_KEY",
		lines: [
			"# xAI's key, asked for in the same way while a model is bound to xAI's.",
			"# XAI_API_KEY=",
		],
	},
];

export function modelKeyConfig(variable: string): string[] {
	return [
		...fit(
			`export const ${variable} = Config.option(Config.Redacted("${variable}"));`,
			[
				`export const ${variable} = Config.option(`,
				`\tConfig.Redacted("${variable}"),`,
				");",
			],
		),
	];
}

export const DEFAULT_MODEL_NAME = "default";

export const MODELS_PROVIDER = place("provider", { provider: "models" });

export const MODELS_FILE = place("models");

export const NAMES_FILE = place("modelNames");

const ANNOUNCED: Served = {
	anchor: "start",
	key: by.called("announceModels"),
};

export const LIVE = place("live");

const ASK_FILE_LIMIT = [
	"/**",
	" * The most bytes of files one model call of an agent type sends, counted by",
	" * the sizes its messages name: the newest message's files first, then each",
	" * earlier message's, until the next would pass it; that file and every one",
	" * before it is never read, and the model is told its kind and size instead.",
	" * A file within it is sent again with each call while it fits, its tokens",
	" * paid each time. Where add files ran, the worker refuses to start while",
	" * its MAX_FILE_BYTES is more than this, so the newest message's first file",
	" * is always sent. At 0 no file's bytes are sent. `NONE`: every file of the",
	" * conversation's segment is sent with every call, each call growing with",
	" * them.",
	" */",
	"export const MAX_ASK_FILE_BYTES = 10 * 1024 * 1024;",
	"",
];

const ASK_FILES = {
	file: place("limits"),
	anchor: "limits",
	lines: ASK_FILE_LIMIT,
	key: by.declared("MAX_ASK_FILE_BYTES"),
};

export const LIVE_CONFIG = "vitest.live.config.ts";

export const LIVE_SCRIPTS = {
	"test:live": `vitest run --config ../${LIVE_CONFIG}`,
} as const;

export function modelsFiles(): Record<string, string> {
	return Object.fromEntries(
		Object.entries(readTemplates(templateDirectory("models"))).map(
			([path, text]) => [
				path === LIVE_CONFIG
					? path
					: path.startsWith("live/")
						? `${LIVE}/${path.slice("live/".length)}`
						: `${MODELS_PROVIDER}/${path}`,
				text,
			],
		),
	);
}

export function modelsBullet(): string[] {
	return [
		"- Models: each name's model in `backend/src/providers/models/models.ts` (no key: `pnpm dev`'s",
		"  development model). Their contracts, on the provider, only when asked:",
		"  `pnpm --filter ./backend test:live`.",
	];
}

export function modelsInsertions(name?: string): {
	file: string;
	anchor: string;
	lines: string[];
	key: Key;
	usedBy?: readonly Served[];
}[] {
	return [
		...MODEL_KEYS.map(({ name: variable }) => ({
			file: ENV_FILE,
			anchor: "config",
			lines: modelKeyConfig(variable),
			key: by.declared(variable),
		})),
		{
			file: DECLARATION,
			anchor: "modulePaths",
			lines: [`"${MODELS_PROVIDER}",`],
			key: by.element(MODELS_PROVIDER),
		},
		{
			file: SERVER_INDEX,
			anchor: "start-imports",
			lines: [
				'import { announceModels } from "../../providers/models/models.ts";',
			],
			key: by.imported(["announceModels"], "../../providers/models/models.ts"),
			usedBy: [ANNOUNCED],
		},
		{
			file: SERVER_INDEX,
			anchor: ANNOUNCED.anchor,
			lines: ["announceModels();"],
			key: ANNOUNCED.key,
		},
		...(name === undefined
			? []
			: [
					{
						file: NAMES_FILE,
						anchor: "model-names",
						lines: [`"${name}",`],
						key: by.element(name),
					},
					{
						file: MODELS_FILE,
						anchor: "model-adapters",
						lines: [`${name}: on(google, DEFAULT_MODEL),`],
						key: by.property(name, "MODELS"),
					},
				]),
	];
}

export const AGENT_CONFIGURE = `${MODULES}/${AGENT_MODULE}/services/configure.ts`;

const CHECKED: Served = {
	anchor: "configure-models",
	key: by.property("models", "PROJECT"),
};

const CONFIGURE_MODELS = [
	{
		file: AGENT_CONFIGURE,
		anchor: "configure-imports",
		lines: [
			'import { MODEL_NAMES } from "../../../providers/models/names.ts";',
		],
		key: by.imported(["MODEL_NAMES"], "../../../providers/models/names.ts"),
		usedBy: [CHECKED],
	},
	{
		file: AGENT_CONFIGURE,
		anchor: CHECKED.anchor,
		lines: ["models: MODEL_NAMES,"],
		key: CHECKED.key,
	},
] as const;

const MODEL_NAME_MAX = 32;

export type AddAgentTypeOptions = Formatting & {
	module: string;
	name: string;
	flow: string;
	runtime: string;
	model: string;
	modelName?: string | undefined;
	now?: Date | undefined;
};

export function modelNameProblem(name: string): string | undefined {
	if (!/^[a-z][A-Za-z0-9]*$/.test(name) || name.length > MODEL_NAME_MAX) {
		return `the model name "${name}" must start with a lower-case letter and hold only letters and digits, at most ${MODEL_NAME_MAX}`;
	}
	return undefined;
}

const FIELD: Served = { anchor: "deps", key: by.property("models", "Deps") };
const VALUE: Served = {
	anchor: "deps-values",
	key: by.property("models", "deps"),
};
const TEST_VALUE: Served = {
	anchor: "test-deps",
	key: by.property("models", "testDeps"),
};

export const AGENT_TYPE_DEPS = [
	{
		anchor: "deps-imports",
		lines: ['import { type Model, scriptedModel } from "@psytogen/flow";'],
		key: by.imported(["Model", "scriptedModel"], "@psytogen/flow"),
		usedBy: [FIELD, TEST_VALUE],
	},
	{
		anchor: "deps-imports",
		lines: [
			"import {",
			"\tMODELS,",
			"\ttype ModelName,",
			"\twithTestModel,",
			'} from "../../providers/models/models.ts";',
		],
		key: by.imported(
			["MODELS", "ModelName", "withTestModel"],
			"../../providers/models/models.ts",
		),
		usedBy: [FIELD, VALUE, TEST_VALUE],
	},
	{
		anchor: "deps",
		lines: ["readonly models: Readonly<Record<ModelName, Model<Error>>>;"],
		key: FIELD.key,
	},
	{ anchor: "deps-values", lines: ["models: MODELS,"], key: VALUE.key },
	{
		anchor: "test-deps",
		lines: ["models: withTestModel(scriptedModel([])),"],
		key: TEST_VALUE.key,
	},
] as const;

const PAGES_FIELD: Served = {
	anchor: "deps",
	key: by.property("pages", "Deps"),
};
const PAGES_VALUE: Served = {
	anchor: "deps-values",
	key: by.property("pages", "deps"),
};
const PAGES_TEST_VALUE: Served = {
	anchor: "test-deps",
	key: by.property("pages", "testDeps"),
};

export const PAGES_DEPS = [
	{
		anchor: "deps-imports",
		lines: [
			'import { declaredPages } from "../../providers/pages/declared.ts";',
		],
		key: by.imported(["declaredPages"], "../../providers/pages/declared.ts"),
		usedBy: [PAGES_FIELD, PAGES_VALUE],
	},
	{
		anchor: "deps",
		lines: ["readonly pages: typeof declaredPages;"],
		key: PAGES_FIELD.key,
	},
	{
		anchor: "deps-values",
		lines: ["pages: declaredPages,"],
		key: PAGES_VALUE.key,
	},
	{
		anchor: "test-deps",
		lines: ["pages: new Map(),"],
		key: PAGES_TEST_VALUE.key,
	},
] as const;

export function agentTypeBullet(): string[] {
	return [
		"- Agent types: an agent's behaviour is code, written by `psytogen add agent-type <Module>.<name>`",
		"  into `backend/src/modules/<Module>/flows/<name>.ts`: a conversation that asks a model for the",
		"  agent it was started for. Its tools are in `<name>.tools.ts`, its caps in `Journal/limits.ts`.",
		"  Detail: `pnpm psytogen project-agent-types --help`.",
	];
}

export function agentTypeLimits(module: string, name: string): string[] {
	return [
		`"${module}.${name}": {`,
		"\t/**",
		"\t * The conversations one user starts in a day; at 0 no user starts one.",
		"\t * `NONE`: a user's starts of a day are not counted, and neither is what",
		"\t * they can spend.",
		"\t */",
		"\tMOST_A_DAY: 20,",
		"\t/**",
		"\t * The credits a segment's asks may spend, one credit one US dollar; at",
		"\t * 0 every ask is refused, and a conversation ends at its first message.",
		"\t * `NONE`: no ask is refused for its cost, and a segment spends whatever",
		"\t * its `TURNS` messages cost.",
		"\t */",
		"\tBUDGET: 0.25,",
		"\t/**",
		"\t * The credits a conversation's summaries may spend, over all its",
		"\t * segments, apart from `BUDGET`: a close asks the model for a summary",
		"\t * while they have spent less, so a segment that has spent its budget",
		"\t * still closes with one; once they have spent it, and at 0, none is",
		"\t * asked and the conversation ends. `NONE`: a summary is asked at every",
		"\t * close, whatever the summaries have spent.",
		"\t */",
		"\tSUMMARY_BUDGET: 0.1,",
		"\t/**",
		"\t * The segments a conversation runs before it ends. `NONE`: a",
		"\t * conversation never ends for its length, so one start spends a budget",
		"\t * a segment for as long as its messages come.",
		"\t */",
		"\tSEGMENTS: 4,",
		"\t/**",
		"\t * The messages a segment answers before it closes into the next, at",
		"\t * least 1: any other number is refused as the server starts. `NONE`: no",
		"\t * segment closes for its length, so `SEGMENTS` ends nothing; the one",
		"\t * journal grows four facts a message or more, is read whole at every",
		"\t * message, and every message is sent to the model each time.",
		"\t */",
		"\tTURNS: 20,",
		"\t/**",
		"\t * The messages a close hands the next segment, the last few; at 0 none.",
		"\t * `NONE`: every message is handed on, so each segment's journal and",
		"\t * each ask's input grow with the whole conversation.",
		"\t */",
		"\tRECENT: 6,",
		"\t/**",
		"\t * How long the conversation waits for its next message before it ends.",
		"\t * `NONE`: a conversation left open stays open until it is sent `end`;",
		"\t * it spends nothing while it waits.",
		"\t */",
		'\tMESSAGE_WITHIN: "1 day",',
		"\t/**",
		"\t * How long a delegation waits for its delegate's report. `NONE`: a",
		"\t * delegate that never reports leaves the conversation waiting, taking",
		"\t * no message, until an operator ends it.",
		"\t */",
		'\tREPLY_WITHIN: "10 minutes",',
		"\t/**",
		"\t * The delegates a conversation starts, over all its segments; at 0 it",
		"\t * starts none. `NONE`: a conversation starts a delegate, each with a",
		"\t * budget of its own, for every delegation its starter approves.",
		"\t */",
		"\tDELEGATIONS: 4,",
		"\t/**",
		"\t * The most tokens one reply of the model may hold, a whole number of at",
		"\t * least 1: a reply of no tokens is no reply, and any other number is",
		"\t * refused as the server starts. `NONE`: a reply is as long as",
		"\t * the provider lets it be, and so is its price.",
		"\t */",
		"\tOUTPUT_TOKENS: 2048,",
		"},",
	];
}

function targetOf(
	path: string,
	module: string,
	name: string,
): string | undefined {
	const directory = `${MODULES}/${module}`;
	switch (path) {
		case "flows/agent-type.ts":
			return `${directory}/flows/${name}.ts`;
		case "flows/agent-type.tools.ts":
			return `${directory}/flows/${name}.tools.ts`;
		case "flows/agent-type.test.ts":
			return `${directory}/flows/${name}.test.ts`;
		case "start/agent-type.start.test.ts":
			return `${directory}/${name}.start.test.ts`;
		case "test/starts.test.ts":
			return `backend/test/integrated/${module}.${name}.starts.test.ts`;
		case "module/services/start.ts":
			return `${directory}/services/${name}Start.ts`;
		case "module/services/send.ts":
			return `${directory}/services/${name}Send.ts`;
		case "module/services/run.ts":
			return `${directory}/services/${name}Run.ts`;
		case "module/services/stop.ts":
			return `${directory}/services/${name}Stop.ts`;
		case "module/services/resume.ts":
			return `${directory}/services/${name}Resume.ts`;
		case "agent/services/talk.ts":
			return `${MODULES}/Agent/services/talk.ts`;
		case "agent/services/send.ts":
			return `${MODULES}/Agent/services/send.ts`;
		case "agent/gateways/unanswered.ts":
			return `${MODULES}/Agent/gateways/unanswered.ts`;
		case "agent/services/available.ts":
			return `${MODULES}/Agent/services/available.ts`;
		case "agent/available.test.ts":
			return "backend/test/integrated/Agent.available.test.ts";
		case "auth/services/inbox.ts":
			return `${MODULES}/Auth/services/inbox.ts`;
		case "auth/services/markRead.ts":
			return `${MODULES}/Auth/services/markRead.ts`;
		case "auth/services/answer.ts":
			return `${MODULES}/Auth/services/answer.ts`;
		case "auth/services/waiting.ts":
			return `${MODULES}/Auth/services/waiting.ts`;
		case "journal/inbox.ts":
			return `${MODULES}/Journal/inbox.ts`;
		case "agent/talk.test.ts":
			return `${MODULES}/Agent/talk.test.ts`;
		case "agent/delegate.ts":
			return `${MODULES}/Agent/delegate.ts`;
		case "eval/eval.ts":
		case "offer/get.test.ts":
		case "offer/reads.test.ts":
		case "pages/declared.ts":
		case "pages/navigate.ts":
		case "pages/navigate.test.ts":
			return undefined;
		default:
			throw new Error(`template agent-type/${path} has no place to be written`);
	}
}

const START_ID = "\t\t\tconst id = randomUUID();\n";

const START_LAST_IMPORT =
	'import { begin } from "../../Journal/registry.ts";\n';

function withAbout(text: string): string {
	for (const line of [START_ID, START_LAST_IMPORT]) {
		if (!text.includes(line)) {
			throw new Error(
				`template agent-type/module/services/start.ts no longer holds the line "${line.trim()}" add agent-type writes the start of a module with an entity from`,
			);
		}
	}
	return text
		.replace(
			START_LAST_IMPORT,
			`${START_LAST_IMPORT}import { ownerOf } from "../repository.ts";\nimport { mayRead, REFUSED } from "../rule.ts";\n`,
		)
		.replace(
			START_ID,
			[
				"\t\t\tconst about = from?.entity;",
				"\t\t\tif (about !== undefined) {",
				"\t\t\t\tif (!mayRead(caller, { owner: yield* ownerOf(about) })) {",
				"\t\t\t\t\treturn yield* refuse(REFUSED.reason(about), REFUSED.next);",
				"\t\t\t\t}",
				"\t\t\t}",
				START_ID,
			].join("\n"),
		);
}

export function agentTypeFiles(
	module: string,
	name: string,
	records = true,
): Record<string, string> {
	const files = flowFiles(module, name, true);
	const directory = `${MODULES}/${module}`;
	for (const path of [
		`${directory}/flows/${name}.ts`,
		`${directory}/flows/${name}.test.ts`,
		`${directory}/${name}.start.test.ts`,
		`backend/test/integrated/${module}.${name}.kill.test.ts`,
		`backend/test/integrated/${module}.${name}.worker.ts`,
		`${directory}/services/make.ts`,
		...(records
			? []
			: [
					`${directory}/entity.test.ts`,
					`${directory}/facts.test.ts`,
					`${directory}/services/get.ts`,
					`${directory}/services/follow.ts`,
				]),
	]) {
		delete files[path];
	}
	const templates = readTemplates(templateDirectory("agent-type"));
	for (const [path, text] of Object.entries(templates)) {
		const target = targetOf(path, module, name);
		if (target === undefined || (!records && RECORD_READS.includes(path))) {
			continue;
		}
		const written =
			path === "module/services/start.ts" && records ? withAbout(text) : text;
		files[target] = sortImports(
			substitute(written, {
				Module: module,
				flow: name,
				retryAnswer: "role:admin",
			}),
		);
	}
	return files;
}

const RECORD_READS = ["flows/agent-type.test.ts"];

function agentTypeService(module: string, name: string) {
	const service = `${name}Start`;
	const alias = serviceAlias(module, service);
	return {
		alias,
		import: `import { ${service} as ${alias} } from "./services/${service}.ts";`,
	};
}

const SEND_RULE = "mayMessage";

const SEND_RULE_LINES = [
	"",
	`export const ${SEND_RULE} = rule(isStarter);`,
	"",
	"export const MESSAGE_REFUSED = {",
	`\treason: (flow: string) => \`\${flow} takes its starter's messages alone\`,`,
	'\tnext: "start a conversation of your own",',
	"};",
];

const RUN_RULE = "mayRun";

const RUN_RULE_LINES = [
	"",
	`export const ${RUN_RULE} = rule(hasRole(ADMIN));`,
	"",
	"export const RUN_REFUSED = {",
	`\treason: (agent: string) => \`running agent \${agent} at its id is for an admin\`,`,
	'\tnext: "ask an admin to run it",',
	"};",
];

function offered(module: string, service: string, kind = "mutation") {
	const directory = `${MODULES}/${module}`;
	const router = `${directory}/router.ts`;
	const alias = serviceAlias(module, service);
	const procedure: Served = {
		anchor: "procedures",
		key: by.property(service, MODULE_ROUTER),
	};
	const imported = `import { ${service} as ${alias} } from "./services/${service}.ts";`;
	return [
		{
			file: router,
			anchor: "imports",
			lines: [imported],
			key: importKey(imported),
			usedBy: [procedure],
		},
		{
			file: router,
			...procedure,
			lines: procedureLines(service, builderOf("signed-in"), alias, kind),
		},
		{
			file: `${directory}/surfaces.ts`,
			anchor: "surfaces",
			lines: declaration(service, {
				surface: `${routerKey(module)}.${service}`,
				module,
				binding: "trpc",
			}),
			key: by.declared(`${service}Surface`),
		},
	];
}

const AUTH_MODULE = "Auth";

const INBOX_RULE = "mayReadInbox";

const INBOX_RULE_LINES = [
	"",
	`export const ${INBOX_RULE} = rule(signedIn);`,
	"",
	"export const INBOX_REFUSED = {",
	'\treason: "an inbox is a signed-in person\'s own",',
	'\tnext: "sign in, then call it again",',
	"};",
];

function inboxRuleInsertions(root: string) {
	const rules = `${MODULES}/${AUTH_MODULE}/rule.ts`;
	const asked: Served = { anchor: "rules", key: by.declared(INBOX_RULE) };
	const held = join(root, ...rules.split("/"));
	const text = existsSync(held) ? readFileSync(held, "utf8") : undefined;
	return [
		...joinedImports(
			rules,
			text,
			"rule-imports",
			[
				["rule", [asked]],
				["signedIn", [asked]],
			],
			"@psytogen/flow",
		),
		{ file: rules, ...asked, lines: INBOX_RULE_LINES },
	];
}

function sendInsertions(root: string, module: string, name: string) {
	const rules = `${MODULES}/${module}/rule.ts`;
	const asked: Served = { anchor: "rules", key: by.declared(SEND_RULE) };
	const run: Served = { anchor: "rules", key: by.declared(RUN_RULE) };
	const held = join(root, ...rules.split("/"));
	const text = existsSync(held) ? readFileSync(held, "utf8") : undefined;
	return [
		...offered(module, `${name}Send`),
		...offered(module, `${name}Run`),
		...offered(module, `${name}Stop`),
		...offered(module, `${name}Resume`),
		...offered(AGENT_MODULE, "send"),
		...offered(AGENT_MODULE, "available", "query"),
		...offered(AUTH_MODULE, "inbox", "query"),
		...offered(AUTH_MODULE, "markRead"),
		...offered(AUTH_MODULE, "waiting", "query"),
		...offered(AUTH_MODULE, "answer"),
		...inboxRuleInsertions(root),
		...joinedImports(
			rules,
			text,
			"rule-imports",
			[
				["hasRole", [run]],
				["isStarter", [asked]],
				["rule", [asked, run]],
			],
			"@psytogen/flow",
		),
		{
			file: rules,
			...joinedImport(text, "role-imports", "ADMIN", ROLES_FROM_MODULE),
			usedBy: [run],
		},
		{ file: rules, ...asked, lines: SEND_RULE_LINES },
		{ file: rules, ...run, lines: RUN_RULE_LINES },
	];
}

export type AddAgentTypeResult = AddFlowResult;

export function addAgentType(
	root: string,
	options: AddAgentTypeOptions,
): AddAgentTypeResult {
	const { module, name } = options;
	const problem =
		moduleNameProblem(module, options) ?? flowNameProblem(name, options);
	if (problem !== undefined) throw new Error(problem);
	const at = (path: string) => join(root, ...path.split("/"));
	if (!existsSync(at(DECLARATION))) {
		throw new Error(
			`add agent-type needs ${DECLARATION} under the root, as psytogen new writes it`,
		);
	}
	if (module === AGENT_MODULE) {
		throw new Error(
			`the agent type "${module}.${name}" is refused: the module ${AGENT_MODULE} holds the agents' configurations, which add agent writes; an agent type goes in a module of its own (psytogen add module <Name> and psytogen add entity <Name>, then psytogen add agent-type <Name>.${name})`,
		);
	}
	const configuration = `${MODULES}/${AGENT_MODULE}/configuration.ts`;
	if (!existsSync(at(configuration))) {
		throw new Error(
			`add agent-type needs the agents an agent type is started for: no ${configuration} (add them with psytogen add agent)`,
		);
	}
	const modelName = options.modelName;
	const modelProblem =
		modelName === undefined ? undefined : modelNameProblem(modelName);
	if (modelProblem !== undefined) throw new Error(modelProblem);
	const directory = `${MODULES}/${module}`;
	const records = hasEntity(root, module);
	const absent = ["repository.ts", "rule.ts"].filter(
		(file) => !existsSync(at(`${directory}/${file}`)),
	);
	if (records && absent.length > 0) {
		throw new Error(
			`the agent type "${module}.${name}" is refused, nothing written: its start reads the record a conversation is about through the module's repository and its read rule, which add entity and add module write, and ${absent.map((file) => `${directory}/${file}`).join(" and ")} ${absent.length === 1 ? "is" : "are"} absent`,
		);
	}
	if (takesCreate(root, module) === false) {
		throw new Error(
			`the agent type "${module}.${name}" is refused, nothing written: its tests make the module's records by the create its samples send, which ${directory}/decide.ts does not take`,
		);
	}
	const flowFile = `${directory}/flows/${name}.ts`;
	if (
		existsSync(at(flowFile)) &&
		!existsSync(at(`${directory}/flows/${name}.tools.ts`))
	) {
		throw new Error(
			`the agent type "${module}.${name}" is refused: ${flowFile} is there, and add agent-type did not write it (no flows/${name}.tools.ts beside it)`,
		);
	}
	const reader = readerOf("add agent-type", root);
	const memoryRefused = memoryProblem(root, reader);
	if (memoryRefused !== undefined) {
		throw new Error(
			`the agent type "${module}.${name}" is refused, nothing written: ${memoryRefused}`,
		);
	}
	const memoryHeld = memoryModelHeld(reader);
	const memory = memoryFiles(
		memoryHeld ? undefined : (options.now ?? new Date()),
	);
	checkRebuildCommand("add agent-type", root, MEMORY_MODULE, options, memory);
	const shape: FlowShape = {
		command: "add agent-type",
		files: (each, agentTypeName) => ({
			...agentTypeFiles(each, agentTypeName, records),
			...modelsFiles(),
			...memory,
		}),
		start: (procedure, builder) =>
			procedureLines(
				procedure,
				builder,
				agentTypeService(module, name).alias,
				"mutation",
			),
		imports: [agentTypeService(module, name).import],
		limits: agentTypeLimits,
		bullets: [agentTypeBullet(), modelsBullet()],
		dependencies: { [MODEL_PACKAGE]: options.model },
		scripts: LIVE_SCRIPTS,
		deps: [...AGENT_TYPE_DEPS, ...PAGES_DEPS],
		insertions: [
			ASK_FILES,
			...sendInsertions(root, module, name),
			...modelsInsertions(modelName),
			...CONFIGURE_MODELS,
			...memoryInsertions(reader.text(`${MEMORY_DIRECTORY}/repository.ts`)),
		],
		samples: true,
		records,
		conversation: true,
	};
	const result: AddAgentTypeResult = addFlowOf(
		root,
		{
			module,
			name,
			flow: options.flow,
			runtime: options.runtime,
			formatted: options.formatted,
		},
		shape,
	);
	const remembered = withRebuildCommand(
		"add agent-type",
		root,
		MEMORY_MODULE,
		options,
		withMemoryMeaning(
			"add agent-type",
			root,
			{
				...result,
				byHand: [
					...(result.byHand ?? []),
					...(memoryHeld ? [] : [MEMORY_BY_HAND]),
				],
			},
			options.now ?? new Date(),
		),
	);
	const done = withFilesTaken(
		"add agent-type",
		root,
		withVariables(root, remembered, MODEL_KEYS),
	);
	const tools = at(`${directory}/flows/${name}.tools.ts`);
	return records &&
		existsSync(tools) &&
		!/["']\.\.\/services\/get\.ts["']/.test(readFileSync(tools, "utf8"))
		? { ...done, byHand: [...(done.byHand ?? []), offerGet(module, name)] }
		: done;
}

export const offerGet = (module: string, name: string): string =>
	`offer ${module}'s records to its agents: psytogen add surface ${module}.get --binding agent --flow ${module}.${name}`;
