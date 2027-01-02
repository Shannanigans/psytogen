import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { evalFile as evalFileOf, place } from "@psytogen/mapper";
import {
	AGENT_TYPE_DEPS,
	DEFAULT_MODEL_NAME,
	LIVE,
	LIVE_SCRIPTS,
	MODEL_KEYS,
	MODEL_PACKAGE,
	MODELS_PROVIDER,
	modelsBullet,
	modelsFiles,
	modelsInsertions,
} from "./add-agent-type.js";
import { entityFiles, hasEntity } from "./add-entity.js";
import {
	EVALS_CONFIG,
	evalBullet,
	evalDeclaration,
	evalFiles,
} from "./add-eval.js";
import {
	type FlowInsertion,
	type FlowShape,
	flowFiles,
	importKey,
	LIST_RULE_LINES,
	planFlowOf,
	readInsertions,
} from "./add-flow.js";
import { withMemoryMeaning } from "./add-memory.js";
import {
	composerKeyTaken,
	DECLARATION,
	type Formatting,
	MODULES,
	markedByAddModule,
	moduleFiles,
	moduleInsertions,
	moduleNameProblem,
	routerKey,
} from "./add-module.js";
import {
	checkRebuildCommand,
	ERASED,
	REBUILD,
	readModelFiles,
	readModelHeldElsewhere,
	rebuildEntry,
	rebuildInsertions,
	rebuildService,
	withRebuildCommand,
} from "./add-read-model.js";
import { serviceAlias } from "./add-service.js";
import {
	builderOf,
	declaration,
	MODULE_ROUTER,
	procedureLines,
} from "./add-surface.js";
import { addBackendPackage, backendPackageProblem } from "./backend-package.js";
import { EMBEDDER_FILE, embedderDims } from "./embedder.js";
import { BRIEFING_ANCHOR, briefingNamed, briefingPath } from "./new-project.js";
import {
	alignModels,
	EXTERNAL_TABLES_ANCHOR,
	MODELS_ANCHOR,
	migrationStamp,
	PRISMA_CONFIG,
	PRISMA_CONFIG_ANCHOR,
	SCHEMA_FILE,
} from "./prisma.js";
import { factsInsertions, registrationOf } from "./registration.js";
import {
	ASK,
	HOOKS,
	ROLES,
	ROLES_FROM_MODULE,
	roleConstant,
	roleHeld,
	roleInsertions,
	roleNameProblem,
} from "./roles.js";
import {
	importLines,
	LINE_WIDTH,
	readTemplates,
	substitute,
	tablesLines,
	templateDirectory,
} from "./templates.js";
import { withVariables } from "./variables.js";
import {
	by,
	checkAnchors,
	fieldsDiffer,
	insertAtAnchor,
	lineEnding,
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

export const DIMS_MIN = 128;

export const DIMS_MAX = 3072;

export const DEFAULT_DIMS = 768;

const COMMAND = "add corpus";

export const READ_RULES: Readonly<Record<string, string>> = {
	anyone: "anyone",
	"signed-in": "signedIn",
	owner: "anyOf(hasRole(ADMIN), isOwner)",
	agents: "anyOf(hasRole(ADMIN), agents)",
};

export const WRITE_RULES: Readonly<Record<string, string>> = {
	anyone: "anyone",
	"signed-in": "signedIn",
};

export const READ_FORMS = "anyone, signed-in, role:<name>, owner or agents";

export const READ_NEEDED = `add corpus needs --read <form>, who may read the corpus's documents: ${READ_FORMS}; there is no default`;

export const WRITE_FORMS = "anyone, signed-in or role:<name>";

export const WRITE_NEEDED = `add corpus needs --write <form>, who may add documents to the corpus: ${WRITE_FORMS}; there is no default`;

export function corpusRuleOf(
	form: string,
	rules: Readonly<Record<string, string>>,
): string | undefined {
	if (!form.startsWith("role:")) return rules[form];
	const role = roleConstant(form.slice("role:".length));
	return role === "ADMIN"
		? "hasRole(ADMIN)"
		: `anyOf(hasRole(ADMIN), hasRole(${role}))`;
}

export function corpusRoles(read: string, write: string): string[] {
	return [
		...new Set(
			[read, write]
				.filter((form) => form.startsWith("role:"))
				.map((form) => form.slice("role:".length))
				.filter((role) => roleConstant(role) !== "ADMIN"),
		),
	];
}

function ruleLines(name: string, admits: string, typed = ""): string[] {
	const opened = `export const ${name} = rule${typed}(`;
	const line = `${opened}${admits});`;
	return line.length <= LINE_WIDTH ? [line] : [opened, `\t${admits},`, ");"];
}

function changeRuleOf(write: string): string {
	if (!write.startsWith("role:")) return "anyOf(hasRole(ADMIN), isOwner)";
	const role = roleConstant(write.slice("role:".length));
	return role === "ADMIN"
		? "hasRole(ADMIN)"
		: `anyOf(hasRole(ADMIN), allOf(hasRole(${role}), isOwner))`;
}

function writeRefusal(write: string): { reason: string; next: string } {
	if (write === "anyone") {
		return {
			reason: "you may not add a document",
			next: ASK,
		};
	}
	if (write === "signed-in") {
		return {
			reason: "adding a document is for a signed-in person",
			next: "sign in, then add it again",
		};
	}
	const role = write.slice("role:".length);
	return roleConstant(role) === "ADMIN"
		? {
				reason: "adding a document is for an admin",
				next: "ask an admin to add the document",
			}
		: {
				reason: `adding a document is for a person holding the role ${role}, or an admin`,
				next: "ask an admin for the role, or ask a person who holds it to add the document",
			};
}

export function corpusRule(options: {
	module: string;
	read: string;
	write: string;
}): string {
	const { module, read, write } = options;
	const readRule = corpusRuleOf(read, READ_RULES);
	const writeRule = corpusRuleOf(write, WRITE_RULES);
	if (readRule === undefined || writeRule === undefined) {
		throw new Error(`no corpus rule reads ${read} and writes ${write}`);
	}
	const changeRule = changeRuleOf(write);
	const text = `rule ${readRule} ${writeRule} ${changeRule} anyOf(hasRole(ADMIN), isStarter) signedIn`;
	const words = [...new Set(text.match(/\b[a-z][A-Za-z]*\b/g))].sort();
	const roles = ["ADMIN", ...corpusRoles(read, write).map(roleConstant)].sort();
	const refusal = writeRefusal(write);
	return [
		"// The one place to change who may read, add, replace or withdraw a document, or follow a flow:",
		"// an agent's tool reads for whoever started the conversation, and its words may repeat what it read.",
		"",
		"import {",
		...words.map((word) => `\t${word},`),
		"\t// psytogen:rule-imports",
		'} from "@psytogen/flow";',
		"import {",
		...roles.map((role) => `\t${role},`),
		"\t// psytogen:role-imports",
		`} from "${ROLES_FROM_MODULE}";`,
		"",
		"type Read = { readonly owner: string | undefined; readonly agent?: boolean };",
		"",
		...ruleLines("mayRead", readRule, "<Read>"),
		"",
		"/** The same words whether or not the document exists. */",
		"export const REFUSED = {",
		`\treason: (id: string) => \`${module} \${id}: you may not read it\`,`,
		'\tnext: "read one you may read",',
		"};",
		"",
		"export const QUERY_REFUSED = {",
		'\treason: "you may read none of these documents",',
		'\tnext: "start it as someone who may read one",',
		"};",
		"",
		"export const SCOPE_REFUSED = {",
		'\treason: "you may no longer read every document this was started to read",',
		'\tnext: "start it again, to read the documents you may read now",',
		"};",
		"",
		...ruleLines("mayWrite", writeRule),
		"",
		"export const WRITE_REFUSED = {",
		`\treason: "${refusal.reason}",`,
		`\tnext: "${refusal.next}",`,
		"};",
		"",
		...ruleLines("mayChange", changeRule, "<Read>"),
		"",
		"/** The same words whether or not the document exists. */",
		"export const CHANGE_REFUSED = {",
		"\treason: (id: string) =>",
		`\t\t\`${module} \${id}: changing it is for the person who added it, or an admin\`,`,
		'\tnext: "change a document you added, or ask an admin",',
		"};",
		"",
		"export const mayFollow = rule(anyOf(hasRole(ADMIN), isStarter));",
		"",
		"export const FOLLOW_REFUSED = {",
		`\treason: (flow: string) => \`\${flow}: you may not follow it\`,`,
		'\tnext: "follow one you may follow",',
		"};",
		...LIST_RULE_LINES,
		"",
		"export const mayRebuild = rule(hasRole(ADMIN));",
		"",
		"export const REBUILD_REFUSED = {",
		'\treason: "rebuilding a read model is for an admin",',
		'\tnext: "run it as an admin",',
		"};",
		"// psytogen:rules",
		"",
	].join("\n");
}

function heldForm(
	text: string,
	name: string,
	rules: Readonly<Record<string, string>>,
	roles: string | undefined,
): string | undefined {
	const written = new RegExp(
		`^export const ${name} = rule(?:<Read>)?\\(\\s*([^;]*?),?\\s*\\);?$(?!\\s*\\))`,
		"m",
	).exec(text)?.[1];
	if (written === undefined) return undefined;
	const admits = written.replace(/\s+/g, " ").trim();
	const form = Object.keys(rules).find((each) => rules[each] === admits);
	if (form !== undefined) return form;
	const role =
		admits === "hasRole(ADMIN)"
			? "ADMIN"
			: /^anyOf\(hasRole\(ADMIN\), hasRole\(([A-Z][A-Z0-9_]*)\)\)$/.exec(
					admits,
				)?.[1];
	if (role === undefined) return undefined;
	const held = roleHeld(role, roles ?? "");
	return held === undefined ? undefined : `role:${held}`;
}

export function heldWrite(text: string, roles?: string): string | undefined {
	return heldForm(text, "mayWrite", WRITE_RULES, roles);
}

export function corpusWriteProblem(
	write: string,
	auth = true,
): string | undefined {
	if (write.startsWith("role:")) {
		const problem = roleNameProblem(write.slice("role:".length));
		if (problem !== undefined) return problem;
	} else if (write === "owner") {
		return `--write owner is not a form of adding: every document is the person's who adds it, so it would admit whoever signed-in admits; to let each person add documents only they read, give --write signed-in --read owner`;
	} else if (write === "agents") {
		return `--write agents is not a form of adding: no tool of an agent adds a document, and an agent's tool acts for the person it talks with; give who may add documents: ${WRITE_FORMS}`;
	} else if (!Object.hasOwn(WRITE_RULES, write)) {
		return `--write must be ${WRITE_FORMS}; got "${write}"`;
	}
	if (!auth && write !== "anyone") {
		return `--write ${write} needs sessions, and this project was written with --no-auth: documents are added by anyone (--write anyone)`;
	}
	return undefined;
}

export function heldRead(text: string, roles?: string): string | undefined {
	return heldForm(text, "mayRead", READ_RULES, roles);
}

export function corpusReadProblem(
	read: string,
	auth = true,
): string | undefined {
	if (read.startsWith("role:")) {
		const problem = roleNameProblem(read.slice("role:".length));
		if (problem !== undefined) return problem;
	} else if (!Object.hasOwn(READ_RULES, read)) {
		return `--read must be ${READ_FORMS}; got "${read}"`;
	}
	if (!auth && read !== "anyone") {
		return `--read ${read} needs sessions, and this project was written with --no-auth: its corpus is read by anyone (--read anyone)`;
	}
	return undefined;
}

const INGEST = "ingest";
const ANSWER = "answer";
const BENCH = "bench";

type Plan = "module" | "ingest" | "answer" | "bench" | "evals" | "prisma";

const INTEGRATED = place("integrated");

const COMPOSE = "compose.yaml";
const POSTGRES_IMAGE = "    image: postgres:17.6";
const PGVECTOR = "pgvector/pgvector:pg17-trixie";

export type AddCorpusOptions = Formatting & {
	module: string;
	dims?: number | undefined;
	read?: string | undefined;
	write?: string | undefined;
	flow: string;
	runtime: string;
	model: string;
	now?: Date | undefined;
};

type Planned = Omit<FlowInsertion, "outcome"> & PlannedInsertion;

export type AddCorpusResult = WriteResult & {
	insertions: FlowInsertion[];
	byHand: string[];
	dependencies?: string[];
};

export function dimsProblem(dims: string | number): string | undefined {
	const text = String(dims);
	if (
		!/^[0-9]+$/.test(text) ||
		Number(text) < DIMS_MIN ||
		Number(text) > DIMS_MAX
	) {
		return `--dims must be a whole number from ${DIMS_MIN} to ${DIMS_MAX} (the embedding's outputDimensionality); got "${text}"`;
	}
	return undefined;
}

function namesOf(module: string) {
	const key = routerKey(module);
	const snake = key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
	return {
		key,
		snake,
		readModel: `${key}Index`,
		index: `${snake}_index`,
		chunk: `${snake}_chunk`,
		indexModel: `${module}Index`,
		chunkModel: `${module}Chunk`,
	};
}

const LONGEST = "_chunk_embedding_hnsw";

export const CORPUS_KEY_MAX = 63 - LONGEST.length;

export function corpusNameProblem(
	module: string,
	formatting: Formatting = {},
): string | undefined {
	const problem = moduleNameProblem(module, formatting);
	if (problem !== undefined) return problem;
	const { snake } = namesOf(module);
	return snake.length > CORPUS_KEY_MAX
		? `the module name "${module}" is refused for a corpus: its key in snake case, "${snake}", is longer than ${CORPUS_KEY_MAX} characters, so its index's name, ${snake}${LONGEST}, would pass Postgres's identifier limit of 63`
		: undefined;
}

function placeOf(
	path: string,
	module: string,
	auth: boolean,
): { plan: Plan; target: string } | undefined {
	const directory = `${MODULES}/${module}`;
	const ingest = (target: string) => ({ plan: "ingest" as const, target });
	const projector = /^module\/readModels\/index(\.test)?\.ts$/.exec(path);
	if (projector !== null) {
		return {
			plan: "module",
			target: `${directory}/readModels/${namesOf(module).readModel}${projector[1] ?? ""}.ts`,
		};
	}
	const flowFile = /^flows\/(ingest|answer|bench)(\.test|\.tools)?\.ts$/.exec(
		path,
	);
	if (flowFile !== null) {
		return { plan: flowFile[1] as Plan, target: `${directory}/${path}` };
	}
	const start = /^start\/(auth\/)?(ingest|answer|bench)\.start\.test\.ts$/.exec(
		path,
	);
	if (start !== null) {
		return (start[1] !== undefined) === auth
			? {
					plan: start[2] as Plan,
					target: `${directory}/${start[2]}.start.test.ts`,
				}
			: undefined;
	}
	if (path.startsWith("evals/")) {
		return { plan: "evals", target: `${directory}/${path}` };
	}
	switch (path) {
		case "module/access.ts":
		case "module/rule.ts":
			return auth
				? undefined
				: ingest(`${directory}/${path.slice("module/".length)}`);
		case "module/entity.test.ts":
			return auth ? undefined : ingest(`${directory}/entity.test.ts`);
		case "module/services/get.ts":
			return ingest(`${directory}/services/get.ts`);
		case "module/auth/entity.test.ts":
			return auth ? ingest(`${directory}/entity.test.ts`) : undefined;
		case "module/auth/reads.test.ts":
			return auth ? ingest(`${directory}/reads.test.ts`) : undefined;
		case "test/auth/reads.test.ts":
			return auth ? ingest(`${INTEGRATED}/${module}.reads.test.ts`) : undefined;
		case "module/auth/writes.test.ts":
			return auth ? ingest(`${directory}/writes.test.ts`) : undefined;
		case "test/ingest.kill.test.ts":
			return ingest(`${INTEGRATED}/${module}.ingest.kill.test.ts`);
		case "test/ingested.ts":
			return ingest(`backend/test/${module}.ingested.ts`);
		case "test/scripted.ts":
			return ingest(`backend/test/${module}.scripted.ts`);
		case "test/ingest.worker.ts":
			return ingest(`${INTEGRATED}/${module}.ingest.worker.ts`);
		case "test/index.test.ts":
			return ingest(`${INTEGRATED}/${module}.index.test.ts`);
		case "test/erased.test.ts":
			return ingest(`${INTEGRATED}/${module}.erased.test.ts`);
		case "test/auth/starts.test.ts":
			return auth
				? ingest(`${INTEGRATED}/${module}.starts.test.ts`)
				: undefined;
		case "live/embedding.test.ts":
			return { plan: "module", target: `${LIVE}/Models.embedding.test.ts` };
		case "live/embedding.google.test.ts":
			return {
				plan: "module",
				target: `${LIVE}/Models.embedding.google.test.ts`,
			};
		case "models/embed.ts":
			return { plan: "module", target: EMBEDDER_FILE };
		case "models/ports/embedding.ts":
		case "models/adapters/embedding/google/index.ts":
			return {
				plan: "module",
				target: `${MODELS_PROVIDER}/${path.slice("models/".length)}`,
			};
		case "prisma/schema.prisma":
		case "prisma/index.sql":
		case "prisma/migration.sql":
			return { plan: "prisma", target: path };
		default:
			if (path.startsWith("module/") && !path.startsWith("module/auth/")) {
				return {
					plan: "module",
					target: `${directory}/${path.slice("module/".length)}`,
				};
			}
			throw new Error(`template corpus/${path} has no place to be written`);
	}
}

function corpusFiles(
	plan: Exclude<Plan, "prisma">,
	module: string,
	auth: boolean,
	values: Readonly<Record<string, string>>,
): Record<string, string> {
	const files: Record<string, string> = {};
	for (const [path, text] of Object.entries(
		readTemplates(templateDirectory("corpus")),
	)) {
		const place = placeOf(path, module, auth);
		if (place?.plan !== plan) continue;
		const written = substitute(text, values);
		files[place.target] = path.endsWith(".ts") ? sortImports(written) : written;
	}
	if (plan === "ingest" && auth && values.read && values.write) {
		files[`${MODULES}/${module}/rule.ts`] = corpusRule({
			module,
			read: values.read,
			write: values.write,
		});
	}
	return files;
}

function prismaFile(
	path: string,
	values: Readonly<Record<string, string>>,
): string {
	return substitute(
		readTemplates(templateDirectory("corpus"))[path] as string,
		values,
	);
}

function corpusModels(values: Readonly<Record<string, string>>): string[] {
	const schema = prismaFile("prisma/schema.prisma", values);
	return [...alignModels(linesOf(schema.replace(/\n$/, ""))), ""];
}

export function prismaConfigBlock(): string[] {
	return [
		"// Prisma would drop the chunk tables' indexes and generated column, which it cannot state, on its",
		"// next migration: each table's DDL is a migration of its own, by hand.",
		"experimental: { externalTables: true },",
		"tables: {",
		"\texternal: [",
		`\t\t// psytogen:${EXTERNAL_TABLES_ANCHOR}`,
		"\t],",
		"},",
	];
}

function corpusStart(
	module: string,
	service: string,
): Pick<FlowShape, "start" | "imports"> {
	const alias = serviceAlias(module, service);
	return {
		start: (procedure, builder) =>
			procedureLines(procedure, builder, alias, "mutation"),
		imports: [
			`import { ${service} as ${alias} } from "./services/${service}.ts";`,
		],
	};
}

const DOCUMENT_SERVICES = [
	["list", "query"],
	["replace", "mutation"],
	["withdraw", "mutation"],
] as const;

function documentProcedures(module: string, auth: boolean): Planned[] {
	const directory = `${MODULES}/${module}`;
	const builder = builderOf(auth ? "signed-in" : "anyone");
	return DOCUMENT_SERVICES.flatMap(([service, kind]) => {
		const alias = serviceAlias(module, service);
		const line = `import { ${service} as ${alias} } from "./services/${service}.ts";`;
		return [
			{
				file: `${directory}/router.ts`,
				anchor: "imports",
				lines: [line],
				key: importKey(line),
			},
			{
				file: `${directory}/router.ts`,
				anchor: "procedures",
				lines: procedureLines(service, builder, alias, kind),
				key: by.property(service, MODULE_ROUTER),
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
	});
}

export function corpusLimits(module: string, name: string): string[] {
	const fields: Record<string, string[]> = {
		ingest: [
			"\t/**",
			"\t * The ingestions one user starts in a day. `NONE`: not counted, so what",
			"\t * one account has embedded in a day is unbounded.",
			"\t */",
			"\tMOST_A_DAY: 50,",
			"\t/**",
			"\t * The longest title a document is given, in characters. `NONE`: as long",
			"\t * as a request's body lets it be, 1 MiB.",
			"\t */",
			"\tTITLE: 200,",
			"\t/**",
			"\t * The longest text a document is given, in characters: it is split into",
			"\t * chunks and every chunk embedded, so it is what one ingestion costs.",
			"\t * `NONE`: as long as a request's body lets it be, 1 MiB, about 1,500",
			"\t * chunks an ingestion.",
			"\t */",
			"\tTEXT: 100_000,",
		],
		answer: [
			"\t/**",
			"\t * The answers one user starts in a day. `NONE`: not counted, and",
			"\t * neither is what one account spends on answers in a day.",
			"\t */",
			"\tMOST_A_DAY: 100,",
			"\t/**",
			"\t * The longest question, in characters: it is embedded and sent to the",
			"\t * model. `NONE`: as long as a request's body lets it be, 1 MiB.",
			"\t */",
			"\tQUESTION: 2_000,",
			"\t/**",
			"\t * The credits one answer's asks may spend, one credit one US dollar; at",
			"\t * 0 every ask is refused, and the answer is none. `NONE`: no ask is",
			"\t * refused for its cost, and an answer spends whatever its asks cost.",
			"\t */",
			"\tBUDGET: 0.25,",
			"\t/**",
			"\t * The most tokens one reply of the model may hold, a whole number of at",
			"\t * least 1: a reply of no tokens is no reply, and an ask given any other",
			"\t * number fails before a model is called. `NONE`: a reply is as long as",
			"\t * the provider lets it be, and so is its price.",
			"\t */",
			"\tOUTPUT_TOKENS: 2048,",
		],
		bench: [
			"\t/**",
			"\t * The benches one user starts in a day. `NONE`: not counted; a bench",
			"\t * embeds every query it is given.",
			"\t */",
			"\tMOST_A_DAY: 5,",
			"\t/** The most documents a bench is given. `NONE`: as many as fit a request. */",
			"\tDOCUMENTS: 100,",
			"\t/**",
			"\t * The most queries a bench is given, each embedded in a step of its own.",
			"\t * `NONE`: as many as fit a request's body, 1 MiB.",
			"\t */",
			"\tQUERIES: 100,",
			"\t/**",
			"\t * The longest text of one query, in characters. `NONE`: as long as a",
			"\t * request's body lets it be.",
			"\t */",
			"\tQUERY: 2_000,",
		],
	};
	const own = fields[name];
	if (own === undefined) throw new Error(`a corpus has no flow "${name}"`);
	return [`"${module}.${name}": {`, ...own, "},"];
}

export function corpusBullet(): string[] {
	return [
		"- Retrieval: a corpus module, written once by `psytogen add corpus <Module>`: its ingestion",
		"  `flows/ingest.ts`, the read model `<key>Index`, `retrieval.ts` and the service `search`. The",
		"  chunk table's DDL is the hand-written migration `<stamp>_<m>_chunk`, kept out of Prisma's",
		"  migrations: add a column by your own migration. Its caps are in `Journal/limits.ts`. The",
		"  database needs pgvector, the image `compose.yaml` names.",
		"  Detail: `pnpm psytogen project-retrieval --help`.",
	];
}

function readModelDeclaration(
	module: string,
	name: string,
	index: string,
	chunk: string,
): string[] {
	return [
		`export const ${name}ReadModel = psytogen.defineReadModel({`,
		`\tname: "${name}",`,
		`\tmodule: "${module}",`,
		`\tfrom: ["${module}"],`,
		'\tkept: ["inline"],',
		...tablesLines([index, chunk]),
		`\trebuild: "${registrationOf(module)}",`,
		"});",
	];
}

function withoutMake(
	files: Record<string, string>,
	module: string,
): Record<string, string> {
	const { [`${MODULES}/${module}/services/make.ts`]: _make, ...rest } = files;
	return rest;
}

export function addCorpus(
	root: string,
	options: AddCorpusOptions,
): AddCorpusResult {
	const { module } = options;
	const nameProblem = corpusNameProblem(module, options);
	if (nameProblem !== undefined) throw new Error(nameProblem);
	if (options.dims !== undefined) {
		const dimsIssue = dimsProblem(options.dims);
		if (dimsIssue !== undefined) throw new Error(dimsIssue);
	}
	const at = (path: string) => join(root, ...path.split("/"));
	const reader = readerOf(COMMAND, root);
	const embedded = embedderDims((path) => reader.text(path));
	if (
		embedded !== undefined &&
		options.dims !== undefined &&
		options.dims !== embedded
	) {
		throw new Error(
			`${COMMAND} is refused, nothing written: the project's embedder, ${EMBEDDER_FILE}, holds ${embedded} values (its DIMS), and --dims ${options.dims} names another; one embedder serves every corpus and memory: leave --dims out, or change DIMS and every chunk table's halfvec by hand first`,
		);
	}
	const dims = embedded ?? options.dims ?? DEFAULT_DIMS;
	if (!existsSync(at(DECLARATION))) {
		throw new Error(
			`${COMMAND} needs ${DECLARATION} under the root, as psytogen new writes it`,
		);
	}
	const refused = (why: string) =>
		new Error(`${COMMAND} is refused, nothing written: ${why}`);
	const directory = `${MODULES}/${module}`;
	const moduleFile = `${directory}/module.ts`;
	const factsFile = `${directory}/facts.ts`;
	const moduleAndEntity = Object.fromEntries(
		Object.entries({
			...moduleFiles(module, options),
			...entityFiles(module),
		}).filter(([path]) => path !== `${directory}/rule.ts`),
	);
	const moduleText = reader.text(moduleFile);
	if (moduleText !== undefined && !markedByAddModule(moduleText)) {
		throw refused(`${moduleFile} is there, and ${COMMAND} did not write it`);
	}
	if (moduleText !== undefined && !hasEntity(root, module)) {
		throw refused(
			`the module "${module}" is there with no entity (no ${directory}/entities.ts), and a corpus writes its own module, entity and rules: add the corpus under a module name the project does not hold`,
		);
	}
	const kinds = ["Received", "Split", "Embedded", "Indexed"].map(
		(kind) => `${module}${kind}`,
	);
	if (
		reader.text(factsFile) !== undefined &&
		!kinds.every((kind) => reader.called(factsFile, "Literal").includes(kind))
	) {
		throw refused(
			`${factsFile} is there without the facts ${kinds.slice(0, -1).join(", ")} and ${kinds.at(-1)} (as ${COMMAND} writes it)`,
		);
	}
	const composerKey = composerKeyTaken(reader, module);
	if (composerKey !== undefined) throw refused(composerKey);
	const packageProblem = backendPackageProblem(COMMAND, root);
	if (packageProblem !== undefined) throw new Error(packageProblem);

	const { key, readModel, index, chunk, indexModel, chunkModel } =
		namesOf(module);
	const elsewhere = readModelHeldElsewhere(root, reader, module, readModel);
	if (elsewhere !== undefined) {
		throw refused(
			`${elsewhere}, the name this corpus's read model takes; rename that read model, or add the corpus under another module name`,
		);
	}
	const readModels = `${directory}/readModels.ts`;
	const declaration = readModelDeclaration(module, readModel, index, chunk);
	const retrieval = `${directory}/retrieval.ts`;
	const identifier = `${readModel}ReadModel`;
	const readModelFound = reader.declaration(readModels, identifier);
	if (readModelFound !== undefined) {
		if (reader.text(retrieval) === undefined) {
			throw refused(
				`${readModels} already holds ${identifier}, and there is no ${retrieval}; ${COMMAND} did not write it`,
			);
		}
		const why = fieldsDiffer(readModels, readModelFound, {
			name: readModel,
			module,
		});
		if (why !== undefined) throw refused(why);
	}
	const schema = reader.models(SCHEMA_FILE);
	for (const [model, table] of [
		[indexModel, index],
		[chunkModel, chunk],
	] as const) {
		const held = schema.some((each) => each.name === model);
		if (held && readModelFound === undefined) {
			throw refused(`${SCHEMA_FILE} already holds the model ${model}`);
		}
		if (!held && schema.some((each) => each.table === table)) {
			throw refused(
				`a model of ${SCHEMA_FILE} already maps the table ${table}`,
			);
		}
	}
	const auth = existsSync(at(HOOKS));
	const ruleFile = `${directory}/rule.ts`;
	const ruleText = reader.text(ruleFile);
	if (ruleText === undefined && options.read === undefined) {
		throw refused(
			options.write === undefined
				? `${READ_NEEDED}; and ${WRITE_NEEDED.slice("add corpus needs ".length)}`
				: READ_NEEDED,
		);
	}
	if (ruleText === undefined && options.write === undefined) {
		throw refused(WRITE_NEEDED);
	}
	const rolesText = reader.text(ROLES);
	const held =
		ruleText === undefined ? undefined : heldRead(ruleText, rolesText);
	if (options.read !== undefined) {
		const readIssue = corpusReadProblem(options.read, auth);
		if (readIssue !== undefined) throw refused(readIssue);
		if (ruleText !== undefined && held !== options.read) {
			throw refused(
				`${ruleFile} reads the corpus ${held === undefined ? "by a rule of its own" : `as ${held}`}, and --read ${options.read} names another form; the file is the project's and is never rewritten: change its mayRead by hand, or run add corpus without --read`,
			);
		}
	}
	const heldW =
		ruleText === undefined ? undefined : heldWrite(ruleText, rolesText);
	if (options.write !== undefined) {
		const writeIssue = corpusWriteProblem(options.write, auth);
		if (writeIssue !== undefined) throw refused(writeIssue);
		if (ruleText !== undefined && heldW !== options.write) {
			throw refused(
				`${ruleFile} adds documents ${heldW === undefined ? "by a rule of its own" : `as ${heldW}`}, and --write ${options.write} names another form; the file is the project's and is never rewritten: change its mayWrite by hand, or run add corpus without --write`,
			);
		}
	}
	const values = {
		Module: module,
		key,
		readModel,
		index,
		chunk,
		dims: String(dims),
		read: options.read ?? held ?? "",
		write: options.write ?? heldW ?? "",
		retryAnswer: auth ? "role:admin" : "anyone",
		roleOf: auth ? "../../Auth/repository.ts" : "../access.ts",
	};
	const moduleSet: Record<string, string> = {
		...moduleAndEntity,
		...corpusFiles("module", module, auth, values),
	};
	const modulePlanned: Planned[] = wantedOf(
		reader,
		moduleInsertions(module).map((insertion) => ({
			...insertion,
			lines: [...insertion.lines],
		})),
	);
	const ingestShape: FlowShape = {
		command: COMMAND,
		files: (each, name, withAuth) => ({
			...withoutMake(flowFiles(each, name, withAuth), each),
			...corpusFiles("ingest", each, withAuth, values),
		}),
		...corpusStart(module, "add"),
		limits: corpusLimits,
	};
	const ingest = planFlowOf(
		root,
		{
			module,
			name: INGEST,
			flow: options.flow,
			runtime: options.runtime,
			formatted: options.formatted,
		},
		ingestShape,
		moduleSet,
	);
	const shapeOf = (
		plan: "answer" | "bench",
		own: Readonly<Record<string, string>>,
		models?: Pick<FlowShape, "deps" | "insertions">,
	): FlowShape => ({
		command: COMMAND,
		files: (each, _name, withAuth) => ({
			...corpusFiles(plan, each, withAuth, values),
			...own,
		}),
		...corpusStart(module, `${plan}Start`),
		limits: corpusLimits,
		...models,
	});
	const answer = planFlowOf(
		root,
		{
			module,
			name: ANSWER,
			flow: options.flow,
			runtime: options.runtime,
			formatted: options.formatted,
		},
		shapeOf("answer", modelsFiles(), {
			deps: AGENT_TYPE_DEPS,
			insertions: modelsInsertions(DEFAULT_MODEL_NAME),
		}),
		{ ...moduleSet, ...ingest.files },
	);
	const bench = planFlowOf(
		root,
		{
			module,
			name: BENCH,
			flow: options.flow,
			runtime: options.runtime,
			formatted: options.formatted,
		},
		shapeOf("bench", {}),
		{ ...moduleSet, ...ingest.files, ...answer.files },
	);
	const briefing = briefingPath(root);
	const briefed = briefing ?? briefingNamed(root);
	const moduleEvals = `${directory}/evals.ts`;
	for (const flow of [BENCH, ANSWER]) {
		const found = reader.declaration(moduleEvals, `${flow}Eval`);
		if (found === undefined) continue;
		const evalFile = evalFileOf(directory, flow);
		const why =
			reader.text(evalFile) === undefined
				? `${moduleEvals} already holds ${flow}Eval, and there is no ${evalFile}; ${COMMAND} did not write it`
				: fieldsDiffer(moduleEvals, found, { name: flow, module });
		if (why !== undefined) throw refused(why);
	}
	const evalSet: Record<string, string> = {
		...corpusFiles("evals", module, auth, values),
		[moduleEvals]: evalFiles(module, BENCH)[moduleEvals] as string,
		[EVALS_CONFIG]: readTemplates(templateDirectory("project"))[
			EVALS_CONFIG
		] as string,
	};
	const evalPlanned: Planned[] = [BENCH, ANSWER].flatMap((flow) => [
		{ file: briefed, anchor: BRIEFING_ANCHOR, lines: evalBullet() },
		{
			file: moduleEvals,
			anchor: "evals",
			lines: evalDeclaration(module, flow),
			key: by.declared(`${flow}Eval`),
		},
	]);
	const registration = registrationOf(module);
	const repository = `${directory}/repository.ts`;
	const stored = readModelFiles({
		module,
		name: readModel,
		entity: module,
		kept: "inline",
		table: index,
	});
	const readModelSet: Record<string, string> = {};
	for (const path of [readModels, ERASED, REBUILD]) {
		readModelSet[path] = stored[path] as string;
	}
	Object.assign(readModelSet, rebuildService(module, auth));
	const modelHeld = schema.some((each) => each.name === indexModel);
	const now = options.now ?? new Date();
	const migrations: Record<string, string> = modelHeld
		? {}
		: {
				[`backend/prisma/migrations/${migrationStamp(now)}_${index}/migration.sql`]:
					prismaFile("prisma/index.sql", values),
				[`backend/prisma/migrations/${migrationStamp(new Date(now.getTime() + 1000))}_${chunk}/migration.sql`]:
					prismaFile("prisma/migration.sql", values),
			};
	const projection = `project${indexModel}`;
	const rebuild = `rebuild${indexModel}`;
	const projector = `./readModels/${readModel}.ts`;
	const projected: Served = {
		anchor: "projections",
		key: by.element(projection),
	};
	const rebuilt = rebuildEntry(readModel);
	const readModelPlanned: Planned[] = wantedOf(reader, [
		{
			file: readModels,
			anchor: "read-model-declarations",
			lines: declaration,
			key: by.declared(identifier),
		},
		{
			file: moduleFile,
			anchor: "module-tables",
			lines: [`"${index}",`],
			key: by.element(index),
		},
		{
			file: moduleFile,
			anchor: "module-tables",
			lines: [`"${chunk}",`],
			key: by.element(chunk),
		},
		{
			file: registration,
			anchor: "derived-tables",
			lines: [`"${index}",`],
			key: by.element(index),
		},
		{
			file: registration,
			anchor: "registration-imports",
			lines: importLines([projection, rebuild], projector),
			key: by.imported([projection, rebuild], projector),
			usedBy: [projected, rebuilt],
		},
		{
			file: registration,
			anchor: "projections",
			lines: [`${projection},`],
			key: projected.key,
		},
		...rebuildInsertions(registration, readModel, index),
		...factsInsertions(module),
		...readInsertions(
			module,
			reader.text(repository) ?? moduleAndEntity[repository],
			["Held", "next"],
		),
	]);
	const external = linesOf(reader.text(PRISMA_CONFIG) ?? "").some(
		(line) => line.trim() === `// psytogen:${EXTERNAL_TABLES_ANCHOR}`,
	);
	const ownPlanned: Planned[] = [
		{
			file: SCHEMA_FILE,
			anchor: MODELS_ANCHOR,
			lines: corpusModels(values),
			key: by.model(indexModel, chunkModel),
		},
		{
			file: PRISMA_CONFIG,
			anchor: PRISMA_CONFIG_ANCHOR,
			lines: prismaConfigBlock(),
		},
		{
			file: PRISMA_CONFIG,
			anchor: EXTERNAL_TABLES_ANCHOR,
			lines: [`"public.${chunk}",`],
			key: by.element(`public.${chunk}`),
		},
		...(auth && ruleText === undefined
			? corpusRoles(values.read, values.write).flatMap(roleInsertions)
			: []),
		...documentProcedures(module, auth),
		{ file: briefed, anchor: BRIEFING_ANCHOR, lines: modelsBullet() },
		{ file: briefed, anchor: BRIEFING_ANCHOR, lines: corpusBullet() },
	];
	const composed = [
		...modulePlanned,
		...ingest.planned,
		...answer.planned,
		...bench.planned,
		...evalPlanned,
		...readModelPlanned,
		...ownPlanned,
	];
	const keyOf = (insertion: Planned) =>
		JSON.stringify([insertion.file, insertion.anchor, insertion.lines]);
	const imported = (insertion: Planned) => {
		const found =
			insertion.lines.length === 1
				? /^import \{ ([\w, ]+) \} from "([^"]+)";$/.exec(
						insertion.lines[0] as string,
					)
				: null;
		return found === null
			? undefined
			: { names: (found[1] as string).split(", "), source: found[2] };
	};
	const coveredBy = (insertion: Planned, earlier: Planned) => {
		const later = imported(insertion);
		const first = imported(earlier);
		return (
			later !== undefined &&
			first !== undefined &&
			insertion.file === earlier.file &&
			insertion.anchor === earlier.anchor &&
			later.source === first.source &&
			later.names.length < first.names.length &&
			later.names.every((name) => first.names.includes(name))
		);
	};
	const firsts = new Map<string, number>();
	const planned: Planned[] = [];
	for (const insertion of composed) {
		if (planned.some((earlier) => coveredBy(insertion, earlier))) continue;
		const at = firsts.get(keyOf(insertion));
		if (at === undefined) {
			firsts.set(keyOf(insertion), planned.length);
			planned.push(insertion);
		} else if (
			(planned[at] as Planned).key?.kind === "settled" &&
			insertion.key?.kind !== "settled"
		) {
			planned[at] = insertion;
		}
	}
	const files: Record<string, string> = {
		...moduleSet,
		...ingest.files,
		...answer.files,
		...bench.files,
		...evalSet,
		...readModelSet,
		...migrations,
	};
	const absent = (insertion: { anchor: string }) =>
		insertion.anchor === BRIEFING_ANCHOR && briefing === undefined;
	const settled = (insertion: { file: string; anchor: string }) =>
		(insertion.anchor === MODELS_ANCHOR && modelHeld) ||
		(insertion.anchor === PRISMA_CONFIG_ANCHOR && external);
	checkAnchors(
		COMMAND,
		root,
		files,
		planned.filter(
			(insertion) =>
				!absent(insertion) &&
				!(insertion.anchor === PRISMA_CONFIG_ANCHOR && external) &&
				!(insertion.anchor === EXTERNAL_TABLES_ANCHOR && !external),
		),
	);
	checkRebuildCommand(COMMAND, root, module, options, files);
	const result = writeTree(root, files);
	const insertions: FlowInsertion[] = planned.map((insertion) => ({
		...shownOf(insertion),
		outcome: absent(insertion)
			? "absent"
			: settled(insertion)
				? "present"
				: insertAtAnchor(
						at(insertion.file),
						insertion.anchor,
						insertion.lines,
						insertion.key,
					),
	}));
	const dependencies = addBackendPackage(root, {
		dependencies: {
			...ingest.patch.dependencies,
			[MODEL_PACKAGE]: options.model,
		},
		devDependencies: ingest.patch.devDependencies,
		scripts: { ...ingest.patch.scripts, ...LIVE_SCRIPTS },
	});
	const compose = existsSync(at(COMPOSE))
		? readFileSync(at(COMPOSE), "utf8")
		: "";
	const composeLines = linesOf(compose);
	const image = composeLines.filter((line) => line === POSTGRES_IMAGE);
	const rewritten = image.length === 1;
	const onPgvector = composeLines.some(
		(line) => line === `    image: ${PGVECTOR}`,
	);
	if (rewritten) {
		writeFileSync(
			at(COMPOSE),
			composeLines
				.map((line) =>
					line === POSTGRES_IMAGE ? `    image: ${PGVECTOR}` : line,
				)
				.join(lineEnding(compose)),
		);
	}
	const byHand = [
		...(rewritten
			? [
					`run docker compose up -d --wait to recreate the database on ${PGVECTOR} (its data directory is kept)`,
				]
			: onPgvector
				? []
				: [
						`change by hand in ${COMPOSE}: image: ${PGVECTOR} (the corpus's index needs pgvector)`,
					]),
		...(modelHeld
			? []
			: [
					`run pnpm --filter ./backend db:generate, for the models ${indexModel} and ${chunkModel} written into ${SCHEMA_FILE}: the client gains their types`,
					`run pnpm --filter ./backend db:deploy: their tables ${index} and ${chunk} are created from the two migrations written beside it (the second written by hand, the chunk table external to Prisma's migrations)`,
					"the integrated run needs pgvector from now on: every test applies every migration",
				]),
		...[BENCH, ANSWER]
			.filter(
				(flow) => !existsSync(at(`${directory}/evals/${flow}/${flow}.json`)),
			)
			.map(
				(flow) =>
					`run pnpm psytogen eval ${module}.${flow} --accept after pnpm install, and commit ${directory}/evals/${flow}/${flow}.json: the eval holds a change written to fail, and pnpm evals fails a cell that does not pass while no result is committed`,
			),
		...new Set([...ingest.kept, ...answer.kept, ...bench.kept]),
	];
	const meant = withMemoryMeaning(
		COMMAND,
		root,
		{
			written: rewritten
				? [...result.written, COMPOSE].sort((a, b) =>
						a < b ? -1 : a > b ? 1 : 0,
					)
				: result.written,
			skipped: result.skipped,
			insertions,
			byHand,
		},
		now,
	);
	return withVariables(
		root,
		withRebuildCommand(COMMAND, root, module, options, {
			...meant,
			...(dependencies.length > 0 ? { dependencies } : {}),
		}),
		[
			...new Set([
				...ingest.variables,
				...answer.variables,
				...bench.variables,
			]),
			...MODEL_KEYS,
		],
	);
}
