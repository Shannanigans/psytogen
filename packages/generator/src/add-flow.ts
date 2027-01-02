import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
	factKindsOf,
	MESSAGE_KIND,
	place,
	READ_FIELDS,
} from "@psytogen/mapper";
import {
	type AddCommandOptions,
	commandPlan,
	withCommand,
} from "./add-command.js";
import {
	givesCreate,
	needsEntity,
	samplesFor,
	samplesOf,
	takesCreate,
} from "./add-entity.js";
import {
	DECLARATION,
	type Formatting,
	MODULES,
	moduleNameProblem,
	routerKey,
	UNFORMATTED,
} from "./add-module.js";
import { serviceAlias } from "./add-service.js";
import {
	builderOf,
	declaration,
	MCP_SURFACES,
	MODULE_ROUTER,
	offerImports,
	olderFormProblem,
	procedureLines,
	ROUTER_TRPC,
	SERVER_INDEX,
	toolIdentifier,
} from "./add-surface.js";
import {
	addBackendPackage,
	type BackendPackagePatch,
	backendPackageProblem,
	EFFECT_VERSION,
	FLOW_PACKAGE,
	RUNTIME_PACKAGE,
} from "./backend-package.js";
import {
	type KindInsertion,
	modulePathLine,
	PAGES_MODULE,
	SHARED_PAGES,
} from "./clients/index.js";
import {
	BRIEFING_ANCHOR,
	briefingNamed,
	briefingPath,
	ENV_FILE,
	FLOWS_PROVIDER,
} from "./new-project.js";
import {
	compositionInsertions,
	registrationOf,
	WORKER_HOST,
} from "./registration.js";
import { ASK, HOOKS, ROLES_FROM_MODULE } from "./roles.js";
import {
	fit,
	fittedLines,
	readTemplates,
	substitute,
	templateDirectory,
} from "./templates.js";
import { type Variable, withVariables } from "./variables.js";
import {
	by,
	checkAnchors,
	fieldsDiffer,
	type InsertOutcome,
	insertAtAnchor,
	joinedImport,
	joinedImports,
	type Key,
	type KeyReader,
	linesOf,
	type PlannedInsertion,
	readerOf,
	type Served,
	shownOf,
	sortImports,
	type WriteResult,
	wantedOf,
	writeTree,
} from "./write.js";

const INTEGRATED = place("integrated");

const SERVER_HOST = place("host", { host: "server" });

export const WORKER = `${WORKER_HOST}/worker.ts`;

export const WORKER_CONFIG = [
	'export const WORKER = Config.String("WORKER").pipe(',
	`\tConfig.withDefault(\`server-\${process.pid}\`),`,
	");",
];

export const WORKER_VARIABLE: Variable = {
	name: "WORKER",
	lines: [
		"# The name the server's worker records on each step; unset, server-<pid>.",
		"# WORKER=",
	],
};

const SURFACE_NAME_MAX = 32;

const NAME_MAX = SURFACE_NAME_MAX - "Follow".length;

export type AddFlowOptions = Formatting & {
	module: string;
	name: string;
	flow: string;
	runtime: string;
	startOnly?: boolean | undefined;
	on?: readonly string[] | undefined;
};

export type FlowInsertion = {
	file: string;
	anchor: string;
	lines: string[];
	outcome: InsertOutcome;
};

export type AddFlowResult = WriteResult & {
	insertions: FlowInsertion[];
	dependencies?: string[];
	byHand?: string[];
};

export function flowNameProblem(
	name: string,
	formatting: Formatting = {},
): string | undefined {
	if (!/^[a-z][A-Za-z0-9]*$/.test(name)) {
		return `the flow name "${name}" must start with a lower-case letter and hold only letters and digits`;
	}
	if (formatting.formatted !== true && name.length > NAME_MAX) {
		return `the flow name "${name}" is longer than ${NAME_MAX} characters: its follow procedure "${name}Follow" would pass the surface name's ${SURFACE_NAME_MAX}${UNFORMATTED}`;
	}
	return undefined;
}

function targetOf(
	path: string,
	module: string,
	name: string,
	auth: boolean,
): string | undefined {
	const flows = `${MODULES}/${module}/flows`;
	const start = `${MODULES}/${module}/${name}.start.test.ts`;
	const entity = `${MODULES}/${module}/entity.test.ts`;
	switch (path) {
		case "start/start.test.ts":
			return auth ? undefined : start;
		case "start/auth/start.test.ts":
			return auth ? start : undefined;
		case "entity/entity.test.ts":
			return auth ? undefined : entity;
		case "entity/auth/entity.test.ts":
			return auth ? entity : undefined;
		case "flows/biome.json":
			return `${flows}/biome.json`;
		case "flows/flow.ts":
			return `${flows}/${name}.ts`;
		case "flows/flow.test.ts":
			return `${flows}/${name}.test.ts`;
		case "test/kill.test.ts":
			return `${INTEGRATED}/${module}.${name}.kill.test.ts`;
		case "test/worker.ts":
			return `${INTEGRATED}/${module}.${name}.worker.ts`;
		case "module/flows.ts":
			return `${MODULES}/${module}/flows.ts`;
		case "module/facts.test.ts":
			return `${MODULES}/${module}/facts.test.ts`;
		case "module/registration.ts":
			return registrationOf(module);
		case "module/deps.ts":
			return depsOf(module);
		case "reaction/flow.ts":
		case "reaction/flow.test.ts":
		case "reaction/service.ts":
		case "create/service.ts":
		case "create/service.test.ts":
		case "create/start.test.ts":
		case "create/auth/start.test.ts":
		case "create/only/start.test.ts":
		case "create/only/auth/start.test.ts":
		case "start/only/start.test.ts":
		case "start/only/auth/start.test.ts":
		case "start/service.ts":
		case "start/service.test.ts":
		case "module/services/signal.ts":
		case "module/services/flowFollow.ts":
		case "module/services/flowList.ts":
			return undefined;
		case "module/services/make.ts":
		case "module/services/get.ts":
		case "module/services/follow.ts":
			return `${MODULES}/${module}/${path.slice("module/".length)}`;
		default:
			throw new Error(`template flow/${path} has no place to be written`);
	}
}

export function flowFiles(
	module: string,
	name: string,
	auth: boolean,
): Record<string, string> {
	const files: Record<string, string> = {};
	const templates = readTemplates(templateDirectory("flow"));
	for (const [path, text] of Object.entries(templates)) {
		const target = targetOf(path, module, name, auth);
		if (target === undefined) continue;
		const written =
			path === "flows/flow.ts" && !auth ? withoutRoleOf(text) : text;
		files[target] = sortImports(
			substitute(written, {
				Module: module,
				flow: name,
				retryAnswer: auth ? "role:admin" : "anyone",
			}),
		);
	}
	return files;
}

const ROLE_OF_IMPORT = 'import { roleOf } from "../../Auth/repository.ts";\n';
const ROLE_OF_STEP = "inStep(make, { id: input.id }, roleOf)";

function withoutRoleOf(text: string): string {
	if (!text.includes(ROLE_OF_IMPORT) || !text.includes(ROLE_OF_STEP)) {
		throw new Error(
			"template flow/flows/flow.ts no longer hands its step Auth's roleOf as add flow writes it without auth",
		);
	}
	return text
		.replace(ROLE_OF_IMPORT, "")
		.replace(ROLE_OF_STEP, "inStep(make, { id: input.id })");
}

export function reactionFiles(
	module: string,
	name: string,
	auth: boolean,
	on: readonly string[],
	tested: { kind: string; entity: string },
): Record<string, string> {
	const plain = flowFiles(module, name, auth);
	const flows = `${MODULES}/${module}/flows`;
	const shared = [
		`${flows}/biome.json`,
		`${MODULES}/${module}/flows.ts`,
		`${MODULES}/${module}/facts.test.ts`,
		registrationOf(module),
		depsOf(module),
	];
	const templates = readTemplates(templateDirectory("flow"));
	const listed = on.map((kind) => JSON.stringify(kind));
	const values = {
		Module: module,
		flow: name,
		retryAnswer: auth ? "role:admin" : "anyone",
		...tested,
	};
	const reaction = (path: string) =>
		sortImports(substitute(templates[path] as string, values));
	const body = (templates["reaction/flow.ts"] as string).replace(
		"\t\t\ton: {{on}},",
		fit(`\t\t\ton: [${listed.join(", ")}],`, [
			"\t\t\ton: [",
			...listed.map((kind) => `\t\t\t\t${kind},`),
			"\t\t\t],",
		]).join("\n"),
	);
	return {
		...Object.fromEntries(shared.map((path) => [path, plain[path] as string])),
		[`${flows}/${name}.ts`]: fittedLines(
			sortImports(substitute(body, values)),
			[
				{
					line: `\t\t\t\treturn yield* step("take", inStep(${name}Take, input));`,
					broken: [
						"\t\t\t\treturn yield* step(",
						'\t\t\t\t\t"take",',
						`\t\t\t\t\tinStep(${name}Take, input),`,
						"\t\t\t\t);",
					],
				},
			],
		),
		[`${flows}/${name}.test.ts`]: reaction("reaction/flow.test.ts"),
		[`${MODULES}/${module}/services/${name}Take.ts`]: reaction(
			"reaction/service.ts",
		),
	};
}

function kindsHeld(root: string, reader: KeyReader): Map<string, string[]> {
	const directory = join(root, ...MODULES.split("/"));
	const held = new Map<string, string[]>();
	if (!existsSync(directory)) return held;
	const modules = readdirSync(directory, { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => entry.name)
		.sort();
	for (const module of modules) {
		const file = `${MODULES}/${module}/facts.ts`;
		const text = reader.text(file);
		for (const kind of text === undefined
			? []
			: (factKindsOf(file, text) ?? [])) {
			held.set(kind, [...(held.get(kind) ?? []), module]);
		}
	}
	return held;
}

function reactionProblems(
	root: string,
	reader: KeyReader,
	options: AddFlowOptions,
): { kind: string; entity: string } {
	const { module, name, on = [] } = options;
	const refused = `the flow "${module}.${name}" is refused:`;
	if (options.startOnly === true) {
		throw new Error(
			`${refused} --on and --start-only are given together, and a flow listing on has no start: the facts of its kinds alone start it`,
		);
	}
	if (
		on.length === 0 ||
		on.some((kind, at) => kind === "" || on.indexOf(kind) !== at)
	) {
		throw new Error(
			`${refused} --on names each kind of fact that starts it once, none empty; it was given ${JSON.stringify(on)}`,
		);
	}
	const held = kindsHeld(root, reader);
	const unheld = on.find((kind) => kind !== MESSAGE_KIND && !held.has(kind));
	if (unheld !== undefined) {
		const kinds = [...held.keys()].sort();
		throw new Error(
			`${refused} no module's facts.ts holds the kind "${unheld}" it is to start on; this project's modules hold ${kinds.length === 0 ? "none" : kinds.join(", ")}, and a party's message is ${MESSAGE_KIND}`,
		);
	}
	const kind = on.find((each) => each !== MESSAGE_KIND);
	const owner = kind === undefined ? undefined : held.get(kind)?.[0];
	return kind === undefined || owner === undefined
		? { kind: MESSAGE_KIND, entity: "user:ada/inbox" }
		: { kind, entity: `${owner}:${owner}-1` };
}

function startTestOf(
	module: string,
	name: string,
	auth: boolean,
	set: "create" | "create/only" | "start/only",
): Record<string, string> {
	const text = readTemplates(templateDirectory("flow"))[
		`${set}/${auth ? "auth/" : ""}start.test.ts`
	] as string;
	return {
		[`${MODULES}/${module}/${name}.start.test.ts`]: sortImports(
			substitute(text, { Module: module, flow: name }),
		),
	};
}

function startService(
	module: string,
	name: string,
	set: "create" | "start",
): Record<string, string> {
	const templates = readTemplates(templateDirectory("flow"));
	const at = `${MODULES}/${module}/services/${name}Start`;
	const written = (path: string) =>
		sortImports(
			substitute(templates[`${set}/${path}`] as string, {
				Module: module,
				flow: name,
			}),
		);
	return {
		[`${at}.ts`]: written("service.ts"),
		[`${at}.test.ts`]: written("service.test.ts"),
	};
}

function signalService(module: string, name: string): Record<string, string> {
	const text = readTemplates(templateDirectory("flow"))[
		"module/services/signal.ts"
	] as string;
	return {
		[`${MODULES}/${module}/services/${name}Signal.ts`]: sortImports(
			substitute(text, { Module: module, flow: name }),
		),
	};
}

const FOLLOW_ASKED =
	"\t\t\tif (!mayFollow(caller, { starter: started?.by })) {\n";

function knownOnly(text: string): string {
	if (!text.includes(FOLLOW_ASKED)) {
		throw new Error(
			`template flow/module/services/flowFollow.ts no longer holds the line "${FOLLOW_ASKED.trim()}" a conversation's follow is written from`,
		);
	}
	return text.replace(
		FOLLOW_ASKED,
		"\t\t\tif (\n\t\t\t\tstarted === undefined ||\n\t\t\t\t!mayFollow(caller, { starter: started.by })\n\t\t\t) {\n",
	);
}

function followService(
	module: string,
	name: string,
	conversation: boolean,
): Record<string, string> {
	const text = readTemplates(templateDirectory("flow"))[
		"module/services/flowFollow.ts"
	] as string;
	return {
		[`${MODULES}/${module}/services/${name}Follow.ts`]: sortImports(
			substitute(conversation ? knownOnly(text) : text, {
				Module: module,
				flow: name,
			}),
		),
	};
}

const LIST_RULE = "mayList";

export const LIST_RULE_LINES: readonly string[] = [
	"",
	`export const ${LIST_RULE} = rule(signedIn);`,
	"",
	"export const LIST_REFUSED = {",
	'\treason: "listing the flows one started is for a signed-in person",',
	'\tnext: "sign in, then call it again",',
	"};",
];

export type ModuleRule = "read" | "follow" | "start";

function ruleOf(rule: ModuleRule, module: string, auth: boolean) {
	const asks = auth
		? {
				read: "anyOf(hasRole(ADMIN), isOwner)",
				follow: "anyOf(hasRole(ADMIN), isStarter)",
				start: "isOwner",
			}[rule]
		: "anyone";
	const [name, refused, told] = {
		read: [
			"mayRead",
			"REFUSED",
			[
				`/** The same words whether or not the ${module} exists. */`,
				"export const REFUSED = {",
				`\treason: (id: string) => \`${module} \${id}: you may not read it\`,`,
				'\tnext: "read one you may read",',
			],
		],
		follow: [
			"mayFollow",
			"FOLLOW_REFUSED",
			[
				"export const FOLLOW_REFUSED = {",
				`\treason: (flow: string) => \`\${flow}: you may not follow it\`,`,
				'\tnext: "follow one you may follow",',
			],
		],
		start: [
			"mayStart",
			"START_REFUSED",
			[
				"export const START_REFUSED = {",
				`\treason: (id: string) => \`${module} \${id} is not one you created\`,`,
				`\tnext: "${auth ? "start it on one you created" : ASK}",`,
			],
		],
	}[rule] as [string, string, string[]];
	return {
		name,
		refused,
		words: ["rule", ...(asks.match(/\b[a-z][A-Za-z]*\b/g) ?? [])],
		admin: asks.includes("ADMIN"),
		lines: ["", `export const ${name} = rule(${asks});`],
		told: ["", ...told, "};"],
	};
}

export function ruleInsertions(
	module: string,
	auth: boolean,
	held: string | undefined,
	rules: readonly ModuleRule[],
): (Omit<FlowInsertion, "outcome"> & PlannedInsertion)[] {
	const file = `${MODULES}/${module}/rule.ts`;
	const each = rules.map((rule) => ruleOf(rule, module, auth));
	const served = (name: string): Served => ({
		anchor: "rules",
		key: by.declared(name),
	});
	const words = [...new Set(each.flatMap((rule) => rule.words))];
	const admins = each.filter((rule) => rule.admin);
	return [
		...joinedImports(
			file,
			held,
			"rule-imports",
			words.map(
				(word) =>
					[
						word,
						each
							.filter((rule) => rule.words.includes(word))
							.map((rule) => served(rule.name)),
					] as const,
			),
			"@psytogen/flow",
		),
		...(admins.length === 0
			? []
			: [
					{
						file,
						...joinedImport(held, "role-imports", "ADMIN", ROLES_FROM_MODULE),
						usedBy: admins.map((rule) => served(rule.name)),
					},
				]),
		...each.flatMap((rule) => [
			{ file, ...served(rule.name), lines: rule.lines },
			{ file, ...served(rule.refused), lines: rule.told },
		]),
	];
}

export type ModuleRead = "ownerOf" | "watch" | "Held" | "next";

const READ_LINES: Record<ModuleRead, readonly string[]> = {
	Held: [
		"",
		"export interface Held extends Loaded {",
		"\treadonly id: string;",
		"}",
	],
	next: [
		"",
		"export function next(held: Held | undefined, fact: Stored): Held | undefined {",
		"\tconst read = readFact(fact, Fact, { versions, upcast });",
		"\tif (read === undefined) return held;",
		"\treturn {",
		"\t\tid: fact.entityId,",
		"\t\tseq: fact.seq,",
		"\t\tstate: apply(held?.state ?? initial, read),",
		"\t};",
		"}",
	],
	ownerOf: [
		"",
		"export const ownerOf = repository(",
		"\t(id: string): Effect.Effect<string | undefined, never, JournalStore> =>",
		"\t\tEffect.gen(function* () {",
		"\t\t\tconst store: StoreReads = yield* JournalStore;",
		"\t\t\tconst [first] = yield* Effect.orDie(",
		"\t\t\t\tstore.load(entityId(id), { after: 0, upTo: 1 }),",
		"\t\t\t);",
		"\t\t\tconst read =",
		"\t\t\t\tfirst === undefined",
		"\t\t\t\t\t? undefined",
		"\t\t\t\t\t: readFact(first, Fact, { versions, upcast });",
		'\t\t\treturn read !== undefined && "by" in read ? read.by : undefined;',
		"\t\t}),",
		");",
	],
	watch: [
		"",
		"export const watch = repository(",
		"\t(",
		"\t\tid: string,",
		"\t\tafter: number,",
		"\t): Effect.Effect<",
		"\t\tStream.Stream<{ seq: number; kind: string }>,",
		"\t\tnever,",
		"\t\tJournalStore",
		"\t> =>",
		"\t\tEffect.gen(function* () {",
		"\t\t\tconst store: StoreReads = yield* JournalStore;",
		"\t\t\tconst kinds = new Set(Object.keys(versions));",
		"\t\t\treturn store.subscribe(entityId(id), { from: after }).pipe(",
		"\t\t\t\tStream.orDie,",
		"\t\t\t\tStream.filter(({ kind }) => kinds.has(kind)),",
		"\t\t\t\tStream.map(({ seq, kind }) => ({ seq, kind })),",
		"\t\t\t);",
		"\t\t}),",
		");",
	],
};

export function readInsertions(
	module: string,
	held: string | undefined,
	reads: readonly ModuleRead[],
): (Omit<FlowInsertion, "outcome"> & PlannedInsertion)[] {
	const file = `${MODULES}/${module}/repository.ts`;
	const served = (read: ModuleRead): Served => ({
		anchor: "repository",
		key: by.declared(read),
	});
	return [
		...joinedImports(
			file,
			held,
			"effect-imports",
			reads.includes("watch") ? [["Stream", [served("watch")]] as const] : [],
			"effect",
		),
		...reads.map((read) => ({
			file,
			...served(read),
			lines: [...READ_LINES[read]],
		})),
	];
}

function listService(module: string, name: string): Record<string, string> {
	const text = readTemplates(templateDirectory("flow"))[
		"module/services/flowList.ts"
	] as string;
	return {
		[`${MODULES}/${module}/services/${name}List.ts`]: sortImports(
			substitute(text, { Module: module, flow: name }),
		),
	};
}

export const DECLARED_PAGES = `${PAGES_MODULE}/declared.ts`;

export const NAVIGATE = `${PAGES_MODULE}/navigate.ts`;
export const NAVIGATE_TEST = `${PAGES_MODULE}/navigate.test.ts`;

export function pagesFiles(): Record<string, string> {
	const agentType = readTemplates(templateDirectory("agent-type"));
	return {
		...Object.fromEntries(
			Object.entries(readTemplates(templateDirectory(SHARED_PAGES))).map(
				([path, text]) => [`backend/${path}`, text],
			),
		),
		[DECLARED_PAGES]: agentType["pages/declared.ts"] as string,
		[NAVIGATE]: agentType["pages/navigate.ts"] as string,
		[NAVIGATE_TEST]: agentType["pages/navigate.test.ts"] as string,
	};
}

export function pagesInsertions(): KindInsertion[] {
	return [modulePathLine(PAGES_MODULE)];
}

export function depsOf(module: string): string {
	return `${MODULES}/${module}/deps.ts`;
}

export const DEPS_ANCHORS = {
	"deps-imports": "after the imports",
	deps: "last in interface Deps",
	"deps-values": "last in deps",
	"test-deps": "in testDeps, before ...given",
} as const;

export function importTaken(
	reader: KeyReader,
	file: string,
	name: string,
	own: string,
): string | undefined {
	return reader.importsOf(file, name).find((source) => source !== own);
}

export function importKey(line: string): Key {
	const match = /^import (?:type )?\{ (.+) \} from "([^"]+)";$/.exec(line);
	if (match === null)
		throw new Error(`no import the generator writes: ${line}`);
	return by.imported(
		(match[1] as string)
			.split(", ")
			.map((each) => each.replace(/^type /, "").replace(/^.* as /, "")),
		match[2] as string,
	);
}

const SCHEMA_TEST = "test/schema.test.ts";

function providerFiles(auth: boolean): Record<string, string> {
	const files: Record<string, string> = {};
	const templates = readTemplates(templateDirectory("flow-provider"));
	for (const [path, text] of Object.entries(templates)) {
		const target = providerTargetOf(path, auth);
		if (target !== undefined) files[target] = text;
	}
	return files;
}

function providerTargetOf(path: string, auth: boolean): string | undefined {
	switch (path) {
		case SCHEMA_TEST:
			return `${INTEGRATED}/schema.test.ts`;
		case "auth/procedures.test.ts":
			return auth
				? `${FLOWS_PROVIDER}/${path.slice("auth/".length)}`
				: undefined;
		case "procedures.test.ts":
			return auth ? undefined : `${FLOWS_PROVIDER}/${path}`;
		case "worker.ts":
		case "worker.test.ts":
			return `${WORKER_HOST}/${path}`;
		case "server/address.test.ts":
			return `${SERVER_HOST}/address.test.ts`;
		default:
			return `${FLOWS_PROVIDER}/${path}`;
	}
}

export function flowBullet(): string[] {
	return [
		"- Flows: each in `backend/src/modules/<Module>/flows/`, written by `psytogen add flow",
		"  <Module>.<name>`, registered in the module's `registration.ts` and run by the worker in",
		`  \`${WORKER_HOST}/\`. Code there is under the lint door, \`flows/biome.json\`: it`,
		"  reaches outside only through a `step`. The body runs again from its top on every resume,",
		"  so a call outside a `step` (a dependency's too) runs each time, and no replay",
		"  reports it. A step's result comes back as JSON: a `Date` is a string, a `Map` is `{}`.",
		"  A flow and its tools are handed the module's `deps.ts`. A flow's own test,",
		"  `flows/<name>.test.ts`, is rewritten with its body. An approval is a `guard` or",
		"  `waitFor(name, { fresh: true })`: a plain `waitFor` takes signals sent before it opened.",
		"  A change to a body that a waiting run would not replay changes the flow's `version`.",
		"  No worker of the new one runs a run of the old; `pnpm psytogen migrate <flow id>`",
		"  crosses it (`--apply`), as `migrations` in the flow's options states.",
		"  A held flow (stderr: `flow <id> held`) waits for code that",
		"  does not run into it and the signal `retry`. A fact is never rewritten: a changed shape bumps",
		"  its kind's version in `facts.ts` and adds an upcaster.",
		"  Detail: `pnpm psytogen project-flows --help`.",
	];
}

export type EntityReads = {
	get: string[];
	follow: string[];
	getImport: string;
	followImport: string;
	getDeclared: string[];
	followDeclared: string[];
};

export function entityReads(module: string, builder: string): EntityReads {
	const key = routerKey(module);
	const fields = (name: string) => ({
		surface: `${key}.${name}`,
		module,
		binding: "trpc",
	});
	const getAlias = serviceAlias(module, "get");
	const followAlias = serviceAlias(module, "follow");
	return {
		get: procedureLines("get", builder, getAlias, "query"),
		follow: procedureLines("follow", builder, followAlias, "subscription"),
		getImport: `import { get as ${getAlias} } from "./services/get.ts";`,
		followImport: `import { follow as ${followAlias} } from "./services/follow.ts";`,
		getDeclared: declaration("get", fields("get")),
		followDeclared: declaration("follow", fields("follow")),
	};
}

function flowPatch(
	spec: string,
	runtime: string,
	more: Readonly<Record<string, string>> = {},
	scripts: Readonly<Record<string, string>> = {},
): BackendPackagePatch {
	return {
		dependencies: {
			effect: EFFECT_VERSION,
			[FLOW_PACKAGE]: spec,
			[RUNTIME_PACKAGE]: runtime,
			...more,
		},
		devDependencies: {},
		scripts,
	};
}

export function addFlow(root: string, options: AddFlowOptions): AddFlowResult {
	return addFlowOf(root, options, PLAIN);
}

export type FlowShape = {
	readonly command: string;
	readonly files: (
		module: string,
		name: string,
		auth: boolean,
	) => Record<string, string>;
	readonly start?:
		| ((procedure: string, builder: string) => string[])
		| undefined;
	readonly imports: readonly string[];
	readonly bullets?: readonly (readonly string[])[] | undefined;
	readonly dependencies?: Readonly<Record<string, string>> | undefined;
	readonly scripts?: Readonly<Record<string, string>> | undefined;
	readonly deps?:
		| readonly {
				readonly anchor: keyof typeof DEPS_ANCHORS;
				readonly lines: readonly string[];
				readonly key?: Key | undefined;
				readonly usedBy?: readonly Served[] | undefined;
		  }[]
		| undefined;
	readonly insertions?:
		| readonly {
				readonly file: string;
				readonly anchor: string;
				readonly lines: readonly string[];
				readonly key?: Key | undefined;
				readonly usedBy?: readonly Served[] | undefined;
		  }[]
		| undefined;
	readonly limits?:
		| ((module: string, name: string) => readonly string[])
		| undefined;
	readonly samples?: boolean | undefined;
	readonly create?: boolean | undefined;
	readonly records?: boolean | undefined;
	readonly conversation?: boolean | undefined;
	readonly offered?: false | undefined;
};

const PLAIN: FlowShape = {
	command: "add flow",
	files: flowFiles,
	imports: [],
	samples: true,
	create: true,
};

export function agentModule(root: string, module: string): boolean {
	return (
		module === "Agent" &&
		existsSync(join(root, ...`${MODULES}/Agent/configuration.ts`.split("/")))
	);
}

export type FlowPlan = {
	files: Record<string, string>;
	planned: (Omit<FlowInsertion, "outcome"> & PlannedInsertion)[];
	patch: BackendPackagePatch;
	kept: string[];
	variables: readonly Variable[];
};

export function addFlowOf(
	root: string,
	options: AddFlowOptions,
	shape: FlowShape,
): AddFlowResult {
	const { files, planned, patch, kept, variables } = planFlowOf(
		root,
		options,
		shape,
	);
	const at = (path: string) => join(root, ...path.split("/"));
	const briefing = briefingPath(root);
	checkAnchors(
		shape.command,
		root,
		files,
		planned.filter(
			(i) => !(i.anchor === BRIEFING_ANCHOR && briefing === undefined),
		),
	);
	const retry =
		options.startOnly === true || options.on !== undefined
			? retryCommand(options, shape.command)
			: undefined;
	if (retry !== undefined) commandPlan(root, retry, files);
	const result = writeTree(root, files);
	const dependencies = addBackendPackage(root, patch);
	const insertions: FlowInsertion[] = planned.map((insertion) => ({
		...shownOf(insertion),
		outcome:
			insertion.anchor === BRIEFING_ANCHOR && briefing === undefined
				? "absent"
				: insertAtAnchor(
						at(insertion.file),
						insertion.anchor,
						insertion.lines,
						insertion.key,
					),
	}));
	const done = withVariables(
		root,
		{
			...result,
			insertions,
			...(dependencies.length > 0 ? { dependencies } : {}),
			...(kept.length > 0 ? { byHand: kept } : {}),
		},
		variables,
	);
	return retry === undefined ? done : withCommand(root, retry, done);
}

const retryCommand = (
	formatting: Formatting,
	add: string,
): AddCommandOptions => ({
	formatted: formatting.formatted,
	module: "Journal",
	name: "signal",
	offers: "signal",
	add,
});

export function planFlowOf(
	root: string,
	options: AddFlowOptions,
	shape: FlowShape,
	pending: Readonly<Record<string, string>> = {},
): FlowPlan {
	const { module, name, flow, runtime } = options;
	const { command } = shape;
	const problem =
		moduleNameProblem(module, options) ?? flowNameProblem(name, options);
	if (problem !== undefined) throw new Error(problem);
	const at = (path: string) => join(root, ...path.split("/"));
	const exists = (path: string) =>
		existsSync(at(path)) || Object.hasOwn(pending, path);
	if (!exists(DECLARATION)) {
		throw new Error(
			`${command} needs ${DECLARATION} under the root, as psytogen new writes it`,
		);
	}
	const directory = `${MODULES}/${module}`;
	if (!exists(`${directory}/module.ts`)) {
		throw new Error(
			`the module "${module}" is not in this project: no ${directory}/module.ts (add it with psytogen add module ${module})`,
		);
	}
	const records = shape.records !== false;
	if (records) needsEntity(root, command, module, pending);
	if (agentModule(root, module)) {
		throw new Error(
			`the flow "${module}.${name}" is refused: the module Agent holds the agents' configurations (add agent wrote it), and its decide takes no create; an agent type goes in a module of its own, by psytogen add agent-type <Module>.<name>`,
		);
	}
	const reader = readerOf(command, root, pending);
	const flowFile = `${directory}/flows/${name}.ts`;
	const { on } = options;
	const reacting = on !== undefined;
	const tested = reacting ? reactionProblems(root, reader, options) : undefined;
	const ownText = reader.text(flowFile);
	if (ownText !== undefined && ownText.includes("ReactionInput") !== reacting) {
		throw new Error(
			reacting
				? `the flow "${module}.${name}" is refused: ${flowFile} is there and lists no on, and --on writes a reaction; give the reaction a name of its own`
				: `the flow "${module}.${name}" is refused: ${flowFile} lists on, so the facts of its kinds alone start it and ${command} writes it no start; give --on with its kinds to add what it lacks`,
		);
	}
	const auth = existsSync(at(HOOKS));
	const key = routerKey(module);
	const surfaces = `${directory}/surfaces.ts`;
	const router = `${directory}/router.ts`;
	const procedure = `${name}Start`;
	const builder = builderOf(auth ? "signed-in" : "anyone");
	const imported = `${name}Flow`;
	const surfaceOf = (each: string) =>
		declaration(each, {
			surface: `${key}.${each}`,
			module,
			binding: "trpc",
		});
	const declared = surfaceOf(procedure);
	const following = `${name}Follow`;
	const followAlias = serviceAlias(module, following);
	const followBlock = procedureLines(
		following,
		builder,
		followAlias,
		"subscription",
	);
	const followImport = `import { ${following} as ${followAlias} } from "./services/${following}.ts";`;
	const followDeclared = surfaceOf(following);
	const signalling = `${name}Signal`;
	const signalBuilder = builderOf("anyone");
	const signalAlias = serviceAlias(module, signalling);
	const signalBlock = procedureLines(
		signalling,
		signalBuilder,
		signalAlias,
		"mutation",
	);
	const signalImport = `import { ${signalling} as ${signalAlias} } from "./services/${signalling}.ts";`;
	const signalDeclared = surfaceOf(signalling);
	const listing = `${name}List`;
	const listAlias = serviceAlias(module, listing);
	const listBlock = procedureLines(listing, builder, listAlias, "query");
	const listImport = `import { ${listing} as ${listAlias} } from "./services/${listing}.ts";`;
	const listDeclared = surfaceOf(listing);
	const rules = `${directory}/rule.ts`;
	const repositoryFile = `${directory}/repository.ts`;
	const listAsked: Served = {
		anchor: "rules",
		key: by.declared(LIST_RULE),
	};
	const {
		get: getBlock,
		follow: entityFollowBlock,
		getImport,
		followImport: entityFollowService,
		getDeclared,
		followDeclared: entityFollowDeclared,
	} = entityReads(module, builder);
	const moduleFlows = `${directory}/flows.ts`;
	const own = ownText !== undefined;
	const refused = `the flow name "${name}" is refused:`;
	const notOwn = (file: string, held: string) =>
		new Error(
			`${refused} ${file} already holds ${held}, and there is no flows/${name}.ts; ${command} did not write it`,
		);
	const checkDeclared = (
		file: string,
		identifier: string,
		wanted: Readonly<Record<string, string>>,
		readFields: readonly string[],
		prefix: string,
		ours: boolean,
	) => {
		const found = reader.declaration(file, identifier);
		if (found === undefined) return;
		if (!ours) throw notOwn(file, identifier);
		const why =
			olderFormProblem(
				file,
				identifier,
				readFields.filter((field) => found.fields.has(field)),
			) ?? fieldsDiffer(file, found, wanted);
		if (why !== undefined) throw new Error(`${prefix} ${why}`);
	};
	for (const each of [procedure, following, signalling, listing]) {
		checkDeclared(
			surfaces,
			`${each}Surface`,
			{ name: `${key}.${each}`, module },
			READ_FIELDS.surface,
			refused,
			own,
		);
	}
	for (const each of [procedure, following, signalling, listing]) {
		const tool = toolIdentifier(key, each);
		if (
			reader.has(MCP_SURFACES, "surfaces", by.declared(tool)) &&
			!reader.has(surfaces, "surfaces", by.declared(`${each}Surface`))
		) {
			throw new Error(
				`${refused} ${MCP_SURFACES} declares ${tool}, an MCP tool of that name`,
			);
		}
	}
	const entityRefused = `the flow "${module}.${name}" is refused:`;
	for (const each of ["get", "follow"]) {
		checkDeclared(
			surfaces,
			`${each}Surface`,
			{ name: `${key}.${each}`, module },
			READ_FIELDS.surface,
			entityRefused,
			true,
		);
	}
	const flowDeclaration = [
		`export const ${imported} = defineFlow({`,
		`\tname: "${module}.${name}",`,
		`\tmodule: "${module}",`,
		"});",
	];
	checkDeclared(
		moduleFlows,
		imported,
		{ name: `${module}.${name}`, module },
		READ_FIELDS.flow,
		refused,
		own,
	);
	const startKey: Served = {
		anchor: "procedures",
		key: by.property(procedure, MODULE_ROUTER),
	};
	const followKey: Served = {
		anchor: "procedures",
		key: by.property(following, MODULE_ROUTER),
	};
	const signalKey: Served = {
		anchor: "procedures",
		key: by.property(signalling, MODULE_ROUTER),
	};
	const listKey: Served = {
		anchor: "procedures",
		key: by.property(listing, MODULE_ROUTER),
	};
	const getKey: Served = {
		anchor: "procedures",
		key: by.property("get", MODULE_ROUTER),
	};
	const entityFollowKey: Served = {
		anchor: "procedures",
		key: by.property("follow", MODULE_ROUTER),
	};
	if (!own) {
		for (const [held, each] of [
			[procedure, startKey],
			[following, followKey],
			[signalling, signalKey],
			[listing, listKey],
		] as const) {
			if (reader.has(router, each.anchor, each.key)) throw notOwn(router, held);
		}
	}
	const registered = `${key}${name.slice(0, 1).toUpperCase()}${name.slice(1)}`;
	const registration = registrationOf(module);
	const ownFile = `./flows/${name}.ts`;
	const taken = importTaken(reader, registration, registered, ownFile);
	if (taken !== undefined) {
		throw new Error(
			`the flow "${module}.${name}" is refused: its alias "${registered}" in ${registration} is taken by ${taken}; rename the flow`,
		);
	}
	const depsFile = depsOf(module);
	const depsText = reader.text(depsFile);
	if (depsText !== undefined) {
		const depsLines = linesOf(depsText).map((text) => text.trim());
		const unmarked = Object.entries(DEPS_ANCHORS).filter(
			([anchor]) =>
				depsLines.filter((text) => text === `// psytogen:${anchor}`).length !==
				1,
		);
		if (unmarked.length > 0) {
			throw new Error(
				`${command} is refused, nothing written: ${unmarked.map(([anchor, where]) => `${depsFile} holds no single // psytogen:${anchor} (a line of its own, ${where})`).join("; ")}`,
			);
		}
	}

	const packageProblem = backendPackageProblem(command, root);
	if (packageProblem !== undefined) throw new Error(packageProblem);
	const keptAsFound = (
		served: Served,
		service: "get" | "follow",
		reads: "load" | "watch",
	) => {
		const file = `${directory}/services/${service}.ts`;
		return (
			reader.has(router, served.anchor, served.key) &&
			!(
				reader.has(
					router,
					"imports",
					by.imported(
						[serviceAlias(module, service)],
						`./services/${service}.ts`,
					),
				) &&
				(reader.text(file) === undefined ||
					reader.has(file, "imports", by.imported([reads], "../repository.ts")))
			)
		);
	};
	const getKept = keptAsFound(getKey, "get", "load");
	const followKept = keptAsFound(entityFollowKey, "follow", "watch");
	const keptBlocks = [
		...(getKept ? [getKey] : []),
		...(followKept ? [entityFollowKey] : []),
	];
	const skeletons = readTemplates(templateDirectory("surface"));
	const samples =
		shape.samples === true && !reacting && records
			? samplesFor(root, command, module, exists(samplesOf(module)))
			: { files: {}, byHand: [] };
	const makeFile = `${directory}/services/make.ts`;
	const writes = shape.create === true && !reacting && !exists(makeFile);
	const startFile = `${directory}/services/${name}Start.ts`;
	const makesRecord =
		writes ||
		(reader.text(startFile) !== undefined &&
			reader.has(
				startFile,
				"imports",
				by.imported(["append"], "../repository.ts"),
			));
	const plainService = `${name}Start`;
	const plainAlias = serviceAlias(module, plainService);
	const block =
		shape.start?.(procedure, builder) ??
		procedureLines(procedure, builder, plainAlias, "mutation");
	const startImports =
		shape.start === undefined
			? [
					`import { ${plainService} as ${plainAlias} } from "./services/${plainService}.ts";`,
				]
			: shape.imports;
	const unfit =
		writes &&
		takesCreate(root, module) === false &&
		givesCreate(root, module) !== true
			? [
					`by hand: ${makeFile}, the service ${flowFile}'s first step runs, and ${startFile}, which begins the flow, are written for a module whose decide takes a create command, which ${directory}/decide.ts does not: rewrite them for the module's commands, and the flow's tests with them (${directory}/flows/${name}.test.ts, backend/test/integrated/${module}.${name}.kill.test.ts); pnpm typecheck fails until then`,
				]
			: writes && givesCreate(root, module) === false
				? [
						`by hand: ${makeFile}, the service ${flowFile}'s first step runs, and ${startFile}, which begins the flow, send the create ${samplesOf(module)} exports as sampleCreate, and that file exports none: export it there, or rewrite them for the command the flow is to send; pnpm typecheck fails until then`,
					]
				: [];
	const startOnly = options.startOnly === true;
	const entire = !startOnly && !reacting;
	const whole = <T>(items: readonly T[]): readonly T[] => (entire ? items : []);
	const offered = shape.offered !== false;
	const later =
		offered && !reacting && shape.start === undefined && !makesRecord;
	const asked: ModuleRule[] = [
		...(entire && records ? (["read"] as const) : []),
		...(entire ? (["follow"] as const) : []),
		...(later ? (["start"] as const) : []),
	];
	const called: ModuleRead[] = entire
		? records
			? ["ownerOf", "watch"]
			: []
		: later
			? ["ownerOf"]
			: [];
	const started = <T>(items: readonly T[]): readonly T[] =>
		reacting || !offered ? [] : items;
	const startTests = startOnly
		? makesRecord
			? "create/only"
			: "start/only"
		: makesRecord
			? "create"
			: undefined;
	const files: Record<string, string> = tested
		? {
				...reactionFiles(module, name, auth, on ?? [], tested),
				...pagesFiles(),
				...providerFiles(auth),
			}
		: !offered
			? {
					...shape.files(module, name, auth),
					...pagesFiles(),
					...providerFiles(auth),
				}
			: {
					...samples.files,
					...shape.files(module, name, auth),
					...(shape.start === undefined && startTests !== undefined
						? startTestOf(module, name, auth, startTests)
						: {}),
					...(shape.start === undefined
						? startService(module, name, makesRecord ? "create" : "start")
						: {}),
					...(startOnly ? {} : signalService(module, name)),
					...(startOnly
						? {}
						: followService(module, name, shape.conversation === true)),
					...(startOnly || !auth ? {} : listService(module, name)),
					...pagesFiles(),
					...providerFiles(auth),
					[surfaces]: skeletons["surfaces.ts"] as string,
				};
	if (startOnly) {
		for (const each of [
			"services/get.ts",
			"services/follow.ts",
			"entity.test.ts",
		])
			delete files[`${directory}/${each}`];
	}
	const entityTest = `${directory}/entity.test.ts`;
	const untested =
		keptBlocks.length > 0 &&
		Object.hasOwn(files, entityTest) &&
		!exists(entityTest);
	if (untested) delete files[entityTest];
	const held =
		getKept && followKept
			? "a get and a follow"
			: getKept
				? "a get"
				: "a follow";
	const kept = [
		...(untested
			? [
					`kept: ${router} holds ${held} ${command} did not write, so ${entityTest}, the test of the get and the follow it writes, is not written; remove the ${getKept && followKept ? "keys" : "key"} and run ${command} again to have both`,
				]
			: []),
		...unfit,
		...samples.byHand,
	];
	const briefing = briefingPath(root);
	const heldRules = reader.text(rules) ?? files[rules];
	const heldAfterRules =
		heldRules !== undefined &&
		asked.length > 0 &&
		!heldRules.includes("// psytogen:rule-imports")
			? `${heldRules}// psytogen:rule-imports\n`
			: heldRules;
	const flowEntry: Served = { anchor: "flows", key: by.element(registered) };
	const mounted: Served = { anchor: "worker", key: by.property("worker") };
	const imports = (
		file: string,
		anchor: string,
		line: string,
		usedBy: readonly Served[],
	) => ({ file, anchor, lines: [line], key: importKey(line), usedBy });
	const planned: (Omit<FlowInsertion, "outcome"> & PlannedInsertion)[] = [
		{
			file: briefing ?? briefingNamed(root),
			anchor: BRIEFING_ANCHOR,
			lines: flowBullet(),
		},
		imports(
			SERVER_INDEX,
			"start-imports",
			'import { mountWorker } from "../worker/worker.ts";',
			[mounted],
		),
		{
			file: SERVER_INDEX,
			anchor: "worker",
			lines: ["worker: mountWorker,"],
			key: mounted.key,
		},
		imports(
			registration,
			"registration-imports",
			'import { deps } from "./deps.ts";',
			[flowEntry],
		),
		imports(
			registration,
			"registration-imports",
			`import { definition as ${registered} } from "${ownFile}";`,
			[flowEntry],
		),
		{
			file: registration,
			anchor: "flows",
			lines: [`${registered}(deps),`],
			key: flowEntry.key,
		},
		...(shape.deps ?? []).map(({ anchor, lines, key: depKey, usedBy }) => ({
			file: depsFile,
			anchor,
			lines: [...lines],
			key: depKey,
			usedBy,
		})),
		...compositionInsertions(module),
		...started([
			{
				file: router,
				anchor: "builder-imports",
				lines: [`${builder},`],
				key: by.imported([builder], ROUTER_TRPC),
				usedBy: [
					startKey,
					followKey,
					getKey,
					entityFollowKey,
					...(auth ? [listKey] : []),
				],
			},
			...startImports.map((line) =>
				imports(router, "imports", line, [startKey]),
			),
		]),
		...whole([imports(router, "imports", followImport, [followKey])]),
		...(shape.limits === undefined || own
			? []
			: [
					{
						file: `${FLOWS_PROVIDER}/limits.ts`,
						anchor: "limits:flows",
						lines: [...shape.limits(module, name)],
						key: by.property(`${module}.${name}`, "FLOWS"),
					},
				]),
		...started([
			{ file: router, anchor: "procedures", lines: block, key: startKey.key },
		]),
		...whole([
			{
				file: router,
				anchor: "procedures",
				lines: followBlock,
				key: followKey.key,
			},
		]),
		...started([
			{
				file: surfaces,
				anchor: "surfaces",
				lines: declared,
				key: by.declared(`${procedure}Surface`),
			},
		]),
		...whole([
			{
				file: surfaces,
				anchor: "surfaces",
				lines: followDeclared,
				key: by.declared(`${following}Surface`),
			},
		]),
		{
			file: moduleFlows,
			anchor: "flow-declarations",
			lines: flowDeclaration,
			key: by.declared(imported),
		},
		...ruleInsertions(module, auth, reader.text(rules) ?? files[rules], asked),
		...readInsertions(
			module,
			reader.text(repositoryFile) ?? files[repositoryFile],
			called,
		),
		...started(
			offerImports(
				router,
				reader.text(router),
				(startOnly
					? ([["serve", [startKey]]] as const)
					: ([
							[
								"serve",
								[
									...(records ? [getKey] : []),
									startKey,
									signalKey,
									...(auth ? [listKey] : []),
								],
							],
							[
								"serveStream",
								[...(records ? [entityFollowKey] : []), followKey],
							],
						] as const)
				).filter(([, blocks]) =>
					blocks.some((block) => !keptBlocks.includes(block)),
				),
			),
		),
		...whole([
			...(records
				? [
						...(getKept
							? []
							: [imports(router, "imports", getImport, [getKey])]),
						...(followKept
							? []
							: [
									imports(router, "imports", entityFollowService, [
										entityFollowKey,
									]),
								]),
						{
							file: router,
							anchor: "procedures",
							lines: getBlock,
							key: getKey.key,
						},
						{
							file: router,
							anchor: "procedures",
							lines: entityFollowBlock,
							key: entityFollowKey.key,
						},
						{
							file: surfaces,
							anchor: "surfaces",
							lines: getDeclared,
							key: by.declared("getSurface"),
						},
						{
							file: surfaces,
							anchor: "surfaces",
							lines: entityFollowDeclared,
							key: by.declared("followSurface"),
						},
					]
				: []),
			imports(router, "imports", signalImport, [signalKey]),
			{
				file: router,
				anchor: "procedures",
				lines: signalBlock,
				key: signalKey.key,
			},
			{
				file: surfaces,
				anchor: "surfaces",
				lines: signalDeclared,
				key: by.declared(`${signalling}Surface`),
			},
			...(auth
				? [
						imports(router, "imports", listImport, [listKey]),
						{
							file: router,
							anchor: "procedures",
							lines: listBlock,
							key: listKey.key,
						},
						{
							file: surfaces,
							anchor: "surfaces",
							lines: listDeclared,
							key: by.declared(`${listing}Surface`),
						},
						...joinedImports(
							rules,
							heldAfterRules,
							"rule-imports",
							[["signedIn", [listAsked]]],
							"@psytogen/flow",
						),
						{ file: rules, ...listAsked, lines: [...LIST_RULE_LINES] },
					]
				: []),
		]),
		...(shape.bullets ?? []).map((lines) => ({
			file: briefing ?? briefingNamed(root),
			anchor: BRIEFING_ANCHOR,
			lines: [...lines],
		})),
		...whole([
			{
				file: router,
				anchor: "builder-imports",
				lines: [`${signalBuilder},`],
				key: by.imported([signalBuilder], ROUTER_TRPC),
				usedBy: [signalKey],
			},
		]),
		...pagesInsertions(),
		{
			file: ENV_FILE,
			anchor: "config",
			lines: [...WORKER_CONFIG],
			key: by.declared("WORKER"),
		},
		...(shape.insertions ?? []).map(
			({ file, anchor, lines, key: own, usedBy }) => ({
				file,
				anchor,
				lines: [...lines],
				key: own,
				usedBy,
			}),
		),
	];
	return {
		files,
		planned: wantedOf(
			readerOf(command, root, { ...files, ...pending }),
			planned,
		),
		patch: flowPatch(flow, runtime, shape.dependencies, shape.scripts),
		kept,
		variables: [WORKER_VARIABLE],
	};
}
