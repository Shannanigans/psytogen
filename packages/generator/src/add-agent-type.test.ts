import {
	existsSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { addAgent } from "./add-agent.js";
import {
	AGENT_CONFIGURE,
	AGENT_TYPE_DEPS,
	addAgentType,
	agentTypeBullet,
	agentTypeLimits,
	LIVE,
	LIVE_CONFIG,
	LIVE_SCRIPTS,
	MODEL_KEYS,
	MODELS_FILE,
	MODELS_PROVIDER,
	modelKeyConfig,
	modelsBullet,
	modelsFiles,
	NAMES_FILE,
	offerGet,
	PAGES_DEPS,
} from "./add-agent-type.js";
import { addClient } from "./add-client.js";
import { addEntity, samplesFile, samplesOf } from "./add-entity.js";
import {
	addFlow,
	DECLARED_PAGES,
	flowBullet,
	NAVIGATE,
	NAVIGATE_TEST,
	WORKER_VARIABLE,
} from "./add-flow.js";
import { MEMORY_BY_HAND } from "./add-memory.js";
import { addModule } from "./add-module.js";
import { addService } from "./add-service.js";
import { addSurface } from "./add-surface.js";
import { fixtureTree } from "./fixtures.support.js";
import { ENV_FILE, newProject } from "./new-project.js";

vi.setConfig({ testTimeout: 30_000 });

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const FIXTURE = join(import.meta.dirname, "..", "fixtures", "add-agent-type");

function tree(dir: string, prefix = ""): Record<string, string> {
	const files: Record<string, string> = {};
	for (const name of readdirSync(join(dir, prefix)).sort()) {
		const path = prefix === "" ? name : `${prefix}/${name}`;
		if (statSync(join(dir, path)).isDirectory()) {
			Object.assign(files, tree(dir, path));
		} else {
			files[path] = readFileSync(join(dir, path), "utf8");
		}
	}
	return files;
}

const read = (dir: string, path: string) =>
	readFileSync(join(dir, ...path.split("/")), "utf8");

const timesIn = (held: readonly string[], block: readonly string[]) =>
	held.filter((_, at) => block.every((line, i) => held[at + i] === line.trim()))
		.length;

function project({ agents = true, get = false } = {}): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-add-agent-type-"));
	made.push(dir);
	newProject(dir, {
		name: "demo",
		mapper: "link:/m",
		flow: "link:/f",
		runtime: "link:/r",
		cli: "link:/c",
	});
	addModule(dir, { name: "Order" });
	addEntity(dir, { name: "Order" });
	if (get) addSurface(dir, { module: "Order", name: "get", binding: "trpc" });
	addFlow(dir, {
		module: "Order",
		name: "fulfil",
		flow: "link:/f",
		runtime: "link:/r",
	});
	if (agents) addAgent(dir, { now: new Date("2026-11-04T12:00:00Z") });
	return dir;
}

const NOW = new Date("2026-12-21T12:00:00Z");

const agentType = (dir: string, module: string, name: string, model?: string) =>
	addAgentType(dir, {
		now: NOW,
		module,
		name,
		flow: "link:/f",
		runtime: "link:/r",
		model: "link:/model",
		...(model === undefined ? {} : { modelName: model }),
	});

function refusal(dir: string, module: string, name: string, model?: string) {
	const before = tree(dir);
	let message: string | undefined;
	try {
		agentType(dir, module, name, model);
	} catch (error) {
		message = (error as Error).message;
	}
	expect(tree(dir)).toEqual(before);
	if (message === undefined) throw new Error("addAgentType did not refuse");
	return message;
}

const MODULE = "backend/src/modules/Order";

const PROVIDER = [NAMES_FILE, MODELS_FILE];
const KEY_LINES = MODEL_KEYS.flatMap(({ lines }) => lines);

const LIMITS = "backend/src/modules/Journal/limits.ts";

const ANCHOR = "\t// psytogen:limits:flows\n";

const entryOf = (module: string, name: string) =>
	agentTypeLimits(module, name)
		.map((line) => `\t${line}\n`)
		.join("");

const MEMORY_INSERTED = [
	"backend/prisma/schema.prisma",
	"backend/src/modules/Memory/commands/index.ts",
	"backend/src/modules/Memory/module.ts",
	"backend/src/modules/Memory/readModels.ts",
	"backend/src/modules/Memory/registration.ts",
	"backend/src/modules/Memory/repository.ts",
	"backend/src/wiring/command-runner/commands.ts",
	"backend/src/wiring/trpc/appRouter.ts",
	"backend/src/wiring/worker/registrations.ts",
];

describe("addAgentType", () => {
	test("leaves the files of fixtures/add-agent-type/ byte for byte: written (the models provider's four, the module's services triageStart, triageSend, triageRun, triageStop, triageResume, triageSignal and triageFollow, and the agents' talk, its test and send, and Auth's answer, inbox, markRead and waiting among them) and .env.example given the worker's name and the model's key, skipped (add flow's pieces the module, the worker and the pages' module hold, the declared pages by path, their urls and the tool navigate with its test, the module's get and follow and the journal's tests among them), lines inserted into the agents' configure.ts (the project's models), router.ts and surfaces.ts (its send), Auth's router.ts and surfaces.ts (its answer, inbox, markRead and waiting) and rule.ts (the inbox's rule), the journal's limits.ts, the module's deps.ts, flows.ts, registration.ts, router.ts, rule.ts (the send's rule and the run's) and surfaces.ts, backend/psytogen.ts (the provider's path and the pages' module's), the server's index.ts (its start asking the models), the env module's env.ts (the worker's name and the key's export) and the briefing alone; the agent types bullet once, after the flows bullet; @psytogen/model written", () => {
		const dir = project();
		const result = agentType(dir, "Order", "triage");
		const fixture = fixtureTree(FIXTURE, dir);
		for (const [path, text] of Object.entries(fixture)) {
			expect(read(dir, path), path).toBe(text);
		}
		const changed = [
			"backend/src/modules/Agent/router.ts",
			AGENT_CONFIGURE,
			"backend/src/modules/Agent/surfaces.ts",
			"backend/src/modules/Auth/router.ts",
			"backend/src/modules/Auth/rule.ts",
			"backend/src/modules/Auth/surfaces.ts",
			LIMITS,
			`${MODULE}/deps.ts`,
			`${MODULE}/flows.ts`,
			`${MODULE}/registration.ts`,
			`${MODULE}/router.ts`,
			`${MODULE}/rule.ts`,
			`${MODULE}/surfaces.ts`,
		];
		const pages = Object.keys(fixture).filter((path) =>
			path.startsWith("backend/src/providers/pages/"),
		);
		expect(result.written).toEqual([
			".env.example",
			...Object.keys(fixture).filter(
				(path) => !changed.includes(path) && !pages.includes(path),
			),
		]);
		expect(result.skipped).toEqual(expect.arrayContaining(pages));
		expect(
			[
				...new Set(
					result.insertions
						.filter((each) => each.outcome === "inserted")
						.map((each) => each.file),
				),
			].sort(),
		).toEqual(
			[
				"CLAUDE.md",
				"backend/psytogen.ts",
				...changed,
				ENV_FILE,
				"backend/src/wiring/server/index.ts",
				...MEMORY_INSERTED,
			].sort(),
		);
		expect(read(dir, ENV_FILE)).toContain(
			`${MODEL_KEYS.flatMap(({ name }) => modelKeyConfig(name)).join("\n")}\n// psytogen:config`,
		);
		expect(
			read(dir, "CLAUDE.md").split(`${agentTypeBullet().join("\n")}\n`),
		).toHaveLength(2);
		const briefing = read(dir, "CLAUDE.md");
		expect(briefing).toContain(
			`${agentTypeBullet().join("\n")}\n${modelsBullet().join("\n")}\n<!-- psytogen:runtime -->\n`,
		);
		expect(briefing.indexOf(flowBullet()[0] as string)).toBeLessThan(
			briefing.indexOf(agentTypeBullet()[0] as string),
		);
		expect(
			JSON.parse(read(dir, "backend/package.json")).dependencies[
				"@psytogen/model"
			],
		).toBe("link:/model");
		expect(result.dependencies).toEqual(["@psytogen/model@link:/model"]);
		expect(result.byHand).toEqual([
			MEMORY_BY_HAND,
			offerGet("Order", "triage"),
		]);
		expect(read(dir, `${MODULE}/flows/triage.ts`)).toContain(
			'retry: "role:admin",',
		);
	});

	test("the models' keys: written commented at .env.example's end, beneath its comment, in the file's own line ending; once, whatever its line says; with no .env.example, nothing created and its lines to add by hand", () => {
		const dir = project();
		const before = read(dir, ".env.example");
		agentType(dir, "Order", "triage");
		expect(read(dir, ".env.example")).toBe(
			`${before}${KEY_LINES.join("\n")}\n`,
		);
		expect(KEY_LINES).toEqual([
			"# Google's key, asked for while a model or the embedder is bound to Google's.",
			"# Unset, the development model and embedder answer under NODE_ENV=development,",
			"# as pnpm dev sets it, saying so; anywhere else a process refuses without it.",
			"# GOOGLE_GENERATIVE_AI_API_KEY=",
			"# xAI's key, asked for in the same way while a model is bound to xAI's.",
			"# XAI_API_KEY=",
		]);
		const second = agentType(dir, "Order", "assist");
		expect(second.written).not.toContain(".env.example");
		const set = `${before}GOOGLE_GENERATIVE_AI_API_KEY=mine\nXAI_API_KEY=\n`;
		const crlf = project();
		writeFileSync(join(crlf, ".env.example"), set.replaceAll("\n", "\r\n"));
		expect(agentType(crlf, "Order", "triage").written).not.toContain(
			".env.example",
		);
		const windows = project();
		const text = "DATABASE_URL=postgres://x\r\nPORT=1";
		writeFileSync(join(windows, ".env.example"), text);
		expect(agentType(windows, "Order", "triage").written).toContain(
			".env.example",
		);
		expect(read(windows, ".env.example")).toBe(
			`${text}\r\n${WORKER_VARIABLE.lines.join("\r\n")}\r\n${KEY_LINES.join("\r\n")}\r\n`,
		);
		const none = project();
		rmSync(join(none, ".env.example"));
		const result = agentType(none, "Order", "triage");
		expect(result.written).not.toContain(".env.example");
		expect(result.byHand).toEqual([
			"add by hand to .env.example (no such file):",
			...WORKER_VARIABLE.lines.map((line) => `  ${line}`),
			MEMORY_BY_HAND,
			"add by hand to .env.example (no such file):",
			...KEY_LINES.map((line) => `  ${line}`),
			offerGet("Order", "triage"),
		]);
		expect(readdirSync(none)).not.toContain(".env.example");
	});

	test("the module Memory is written with the first agent type alone, a second agent type finding it by its key; a module Memory add agent-type did not write refuses the run, nothing written", () => {
		const dir = project();
		agentType(dir, "Order", "triage");
		for (const each of ["export const keep", "export const search"]) {
			expect(read(dir, "backend/src/modules/Memory/memory.ts")).toContain(each);
		}
		expect(read(dir, `${MODULE}/flows/triage.ts`)).toMatch(
			/memory: \{\s+recall: 3,\s+earlier: 12,\s+trail: 20,\s+notes: false,\s+dayOf,/,
		);
		const second = agentType(dir, "Order", "sort");
		expect(second.written.filter((path) => path.includes("/Memory/"))).toEqual(
			[],
		);
		expect(second.byHand).not.toContain(MEMORY_BY_HAND);
		const theirs = project();
		addModule(theirs, { name: "Memory" });
		const before = tree(theirs);
		expect(() => agentType(theirs, "Order", "triage")).toThrow(
			/refused, nothing written: backend\/src\/modules\/Memory\/module\.ts is there, and add agent-type did not write it/,
		);
		expect(tree(theirs)).toEqual(before);
	});

	test("a second run writes nothing: every file skipped, every insertion present, the tree byte-equal", () => {
		const dir = project();
		agentType(dir, "Order", "triage");
		const before = tree(dir);
		const again = agentType(dir, "Order", "triage");
		expect(again.written).toEqual([]);
		expect(new Set(again.insertions.map((each) => each.outcome))).toEqual(
			new Set(["present"]),
		);
		expect(again.dependencies).toBeUndefined();
		expect(tree(dir)).toEqual(before);
	});

	test("the pages' module, written while absent by the first flow as add client writes it, with the declared pages by name and the tool navigate beside it and its path registered once, which an agent type finds there: add agent-type then add client, and add client then add agent-type, end at the same pages' files, its path in backend/psytogen.ts once", () => {
		const module = "backend/src/providers/pages/module.ts";
		const pages = "backend/src/providers/pages/pages.ts";
		const agentTypeFirst = project();
		const first = agentType(agentTypeFirst, "Order", "triage");
		expect(first.skipped).toEqual(
			expect.arrayContaining([
				module,
				pages,
				DECLARED_PAGES,
				NAVIGATE,
				NAVIGATE_TEST,
			]),
		);
		addClient(agentTypeFirst, { client: "web", form: "spa", base: "/" });
		const clientFirst = project();
		addClient(clientFirst, { client: "web", form: "spa", base: "/" });
		const second = agentType(clientFirst, "Order", "triage");
		expect(second.skipped).toEqual(
			expect.arrayContaining([
				module,
				pages,
				DECLARED_PAGES,
				NAVIGATE,
				NAVIGATE_TEST,
			]),
		);
		for (const path of [
			module,
			pages,
			DECLARED_PAGES,
			NAVIGATE,
			NAVIGATE_TEST,
		]) {
			expect(read(agentTypeFirst, path), path).toBe(read(clientFirst, path));
		}
		for (const dir of [agentTypeFirst, clientFirst]) {
			expect(
				read(dir, "backend/psytogen.ts").split(
					'\t"backend/src/providers/pages",\n',
				),
			).toHaveLength(2);
		}
	});

	test("a module holding no samples.ts: the agent type writes it as add entity writes it, listed as written; rewritten by hand, the next run leaves it byte for byte, listed neither written nor skipped", () => {
		const dir = project();
		const samples = samplesOf("Order");
		rmSync(join(dir, ...samples.split("/")));
		const result = agentType(dir, "Order", "triage");
		expect(result.written).toContain(samples);
		expect(read(dir, samples)).toBe(samplesFile("Order")[samples]);
		const changed = `${read(dir, samples)}// changed by hand\n`;
		writeFileSync(join(dir, ...samples.split("/")), changed);
		const again = agentType(dir, "Order", "triage");
		expect(read(dir, samples)).toBe(changed);
		expect(again.written).not.toContain(samples);
		expect(again.skipped).not.toContain(samples);
	});

	test("a get add surface wrote before the module's flow: the agent type keeps it as found, writes no entity.test.ts, and its line comes first among its lines by hand, before .env.example's", () => {
		const dir = project({ get: true });
		rmSync(join(dir, ".env.example"));
		const result = agentType(dir, "Order", "triage");
		expect(result.byHand).toEqual([
			`kept: ${MODULE}/router.ts holds a get add agent-type did not write, so ${MODULE}/entity.test.ts, the test of the get and the follow it writes, is not written; remove the key and run add agent-type again to have both`,
			"add by hand to .env.example (no such file):",
			...WORKER_VARIABLE.lines.map((line) => `  ${line}`),
			MEMORY_BY_HAND,
			"add by hand to .env.example (no such file):",
			...KEY_LINES.map((line) => `  ${line}`),
			offerGet("Order", "triage"),
		]);
		expect(
			existsSync(join(dir, ...`${MODULE}/entity.test.ts`.split("/"))),
		).toBe(false);
	});

	test("formatted: an agent type of 40 characters added to a module of 25; where no formatter runs, each refused naming the install", () => {
		const dir = project();
		const module = "AVeryLongModuleNameIndeed";
		const name = `k${"x".repeat(39)}`;
		addModule(dir, { name: module, formatted: true });
		addEntity(dir, { name: module, formatted: true });
		expect(refusal(dir, module, "triage")).toBe(
			`the module name "${module}" is longer than 16 characters: its entity's decide.ts would pass the project's 80 columns, which its lint refuses; run pnpm install first and the name is taken`,
		);
		expect(refusal(dir, "Order", name)).toBe(
			`the flow name "${name}" is longer than 26 characters: its follow procedure "${name}Follow" would pass the surface name's 32; run pnpm install first and the name is taken`,
		);
		const result = addAgentType(dir, {
			module,
			name,
			flow: "link:/f",
			runtime: "link:/r",
			model: "link:/model",
			formatted: true,
		});
		expect(result.written).toContain(
			`backend/src/modules/${module}/flows/${name}.ts`,
		);
	});

	test("refused, writing nothing: without add agent, naming it; on the module Agent; on a module not added; on a name over 26; on a flow add flow wrote; on a --model off its pattern, or one to insert into a provider without its anchor; and by add flow's refusals, naming add agent-type", () => {
		expect(refusal(project({ agents: false }), "Order", "triage")).toBe(
			"add agent-type needs the agents an agent type is started for: no backend/src/modules/Agent/configuration.ts (add them with psytogen add agent)",
		);
		const dir = project();
		expect(refusal(dir, "Agent", "x")).toBe(
			'the agent type "Agent.x" is refused: the module Agent holds the agents\' configurations, which add agent writes; an agent type goes in a module of its own (psytogen add module <Name> and psytogen add entity <Name>, then psytogen add agent-type <Name>.x)',
		);
		expect(refusal(dir, "Ghost", "x")).toBe(
			'the module "Ghost" is not in this project: no backend/src/modules/Ghost/module.ts (add it with psytogen add module Ghost)',
		);
		expect(refusal(dir, "Order", "a".repeat(27))).toContain(
			"is longer than 26 characters",
		);
		expect(refusal(dir, "Order", "fulfil")).toBe(
			'the agent type "Order.fulfil" is refused: backend/src/modules/Order/flows/fulfil.ts is there, and add agent-type did not write it (no flows/fulfil.tools.ts beside it)',
		);
		expect(refusal(dir, "Order", "second", "Fast")).toBe(
			'the model name "Fast" must start with a lower-case letter and hold only letters and digits, at most 32',
		);
		agentType(dir, "Order", "triage");
		const models = join(dir, ...MODELS_FILE.split("/"));
		const held = read(dir, MODELS_FILE);
		writeFileSync(models, held.replace("\t// psytogen:model-adapters\n", ""));
		expect(refusal(dir, "Order", "second", "fast")).toBe(
			`add agent-type is refused, nothing written: ${MODELS_FILE} holds no single // psytogen:model-adapters`,
		);
		writeFileSync(models, held);
		const router = join(dir, ...`${MODULE}/router.ts`.split("/"));
		writeFileSync(
			router,
			read(dir, `${MODULE}/router.ts`).replace(
				"// psytogen:procedures",
				"thirdStart: publicProcedure.query(() => 1),\n\t// psytogen:procedures",
			),
		);
		expect(refusal(dir, "Order", "third")).toBe(
			`the flow name "third" is refused: ${MODULE}/router.ts already holds thirdStart, and there is no flows/third.ts; add agent-type did not write it`,
		);
	});

	test("a module with no entity takes an agent type, a conversation its own record: none of its records read, no get, follow, samples, read rule or entity and facts tests; the start makes the conversation's id and asks no rule of a record; the tools file offers delegate and navigate, its RULES none", () => {
		const dir = project();
		addModule(dir, { name: "Tool" });
		const result = agentType(dir, "Tool", "helper");
		const directory = "backend/src/modules/Tool";
		for (const path of [
			"services/get.ts",
			"services/follow.ts",
			"samples.ts",
			"entity.test.ts",
			"facts.test.ts",
			"flows/helper.test.ts",
		]) {
			expect(existsSync(join(dir, directory, path)), path).toBe(false);
		}
		expect(result.byHand ?? []).not.toContain(offerGet("Tool", "helper"));
		expect(result.written).toEqual(
			expect.arrayContaining([
				`${directory}/flows/helper.ts`,
				`${directory}/flows/helper.tools.ts`,
				`${directory}/helper.start.test.ts`,
				`${directory}/services/helperStart.ts`,
				`${directory}/services/helperSend.ts`,
				`${directory}/services/helperFollow.ts`,
				"backend/test/integrated/Tool.helper.starts.test.ts",
			]),
		);
		const start = read(dir, `${directory}/services/helperStart.ts`);
		expect(start).toContain("const id = randomUUID();");
		expect(start).toContain(
			"input: Schema.Struct({ agent: Schema.String, from: startedFrom }),",
		);
		expect(start).not.toContain("mayRead");
		const tools = read(dir, `${directory}/flows/helper.tools.ts`);
		expect(tools).not.toContain("import { roleOf }");
		expect(tools).toContain("\tdelegate,\n\tnavigate,\n\t// psytogen:tools\n");
		expect(tools).toContain("export const RULES = {\n\t// psytogen:rules\n};");
		const rules = read(dir, `${directory}/rule.ts`);
		expect(rules).not.toContain("mayRead");
		expect(rules).toContain("export const mayFollow =");
		expect(rules).toContain("export const mayMessage = rule(isStarter);");
		const router = read(dir, `${directory}/router.ts`);
		expect(router).not.toMatch(/\bget:|\bfollow:/);
		agentType(dir, "Order", "triage");
		const own = read(dir, `${MODULE}/services/triageStart.ts`);
		expect(own).toContain("!mayRead(caller, { owner: yield* ownerOf(about) })");
		const second = agentType(dir, "Tool", "helper");
		expect(second.written).toEqual([]);
	});

	test("a session check written inside fulfilStart (add agent run first); add agent-type Order.assist is not refused, the check stays", () => {
		const dir = project();
		const router = `${MODULE}/router.ts`;
		const from = "\t\t.mutation(serve(orderFulfilStart)),\n";
		expect(read(dir, router)).toContain(from);
		writeFileSync(
			join(dir, ...router.split("/")),
			read(dir, router).replace(
				from,
				'\t\t.mutation((call) => {\n\t\t\tif (!call.ctx.session) throw new Error("no");\n\t\t\treturn serve(orderFulfilStart)(call);\n\t\t}),\n',
			),
		);
		const result = agentType(dir, "Order", "assist");
		expect(result.written).toContain(`${MODULE}/flows/assist.ts`);
		expect(read(dir, router)).toContain(
			'\t\t\tif (!call.ctx.session) throw new Error("no");\n',
		);
		expect(read(dir, router).split("assistStart:")).toHaveLength(2);
	});

	test("the module's deps.ts gains the agent type's models and pages once: each line of AGENT_TYPE_DEPS and PAGES_DEPS once, at its anchor; a second agent type finds every insertion present, the file byte-equal; an agent type in a module with no flow writes deps.ts byte-equal to Order's", () => {
		const dir = project();
		agentType(dir, "Order", "triage");
		const deps = read(dir, `${MODULE}/deps.ts`);
		const pagesAt = (anchor: string) =>
			PAGES_DEPS.filter((each) => each.anchor === anchor).flatMap(({ lines }) =>
				lines.map((line) => `\t${line}`),
			);
		for (const [lines, anchor] of [
			[
				[
					"\treadonly models: Readonly<Record<ModelName, Model<Error>>>;",
					...pagesAt("deps"),
				],
				"deps",
			],
			[["\tmodels: MODELS,", ...pagesAt("deps-values")], "deps-values"],
			[
				[
					"\tmodels: withTestModel(scriptedModel([])),",
					...pagesAt("test-deps"),
				],
				"test-deps",
			],
		] as const) {
			expect(deps, anchor).toContain(
				`${lines.join("\n")}\n\t// psytogen:${anchor}\n`,
			);
		}
		expect(deps).toContain(
			'import {\n\tMODELS,\n\ttype ModelName,\n\twithTestModel,\n} from "../../providers/models/models.ts";\nimport { declaredPages } from "../../providers/pages/declared.ts";\n// psytogen:deps-imports\n',
		);
		const lines = deps.split("\n").map((each) => each.trim());
		for (const { lines: given } of [...AGENT_TYPE_DEPS, ...PAGES_DEPS]) {
			expect(timesIn(lines, given), given.join(" ")).toBe(1);
		}
		const second = agentType(dir, "Order", "second");
		expect(
			second.insertions
				.filter((each) => each.file === `${MODULE}/deps.ts`)
				.map((each) => [each.anchor, each.outcome]),
		).toEqual(
			[...AGENT_TYPE_DEPS, ...PAGES_DEPS].map(({ anchor }) => [
				anchor,
				"present",
			]),
		);
		expect(read(dir, `${MODULE}/deps.ts`)).toBe(deps);
		addModule(dir, { name: "Desk" });
		addEntity(dir, { name: "Desk" });
		const desk = agentType(dir, "Desk", "triage");
		expect(desk.written).toContain("backend/src/modules/Desk/deps.ts");
		expect(read(dir, "backend/src/modules/Desk/deps.ts")).toBe(deps);
	});

	test("a module's deps.ts holding the models the engineer wrote: each found by its key, left alone, never doubled; the agent type's imports made only with a field they serve", () => {
		const dir = project();
		const file = `${MODULE}/deps.ts`;
		const path = join(dir, ...file.split("/"));
		const written = read(dir, file);
		const anchor = "\t// psytogen:deps\n";
		for (const mark of [
			"// psytogen:deps-imports\n",
			anchor,
			"\t// psytogen:deps-values\n",
			"\t// psytogen:test-deps\n",
		]) {
			expect(written.split(mark), mark).toHaveLength(2);
		}
		const fields = (text: string) =>
			text.split("\n").filter((each) => /^\t(readonly )?models\??:/.test(each))
				.length;
		writeFileSync(
			path,
			written.replace(anchor, `\tmodels: unknown;\n${anchor}`),
		);
		agentType(dir, "Order", "triage");
		const held = read(dir, file);
		expect(held).toContain(
			`\tmodels: unknown;\n${PAGES_DEPS[1].lines.map((each) => `\t${each}\n`).join("")}${anchor}`,
		);
		expect(held).not.toContain("readonly models");
		expect(fields(held)).toBe(3);
		const other = project();
		const otherPath = join(other, ...file.split("/"));
		writeFileSync(
			otherPath,
			written
				.replace(
					"// psytogen:deps-imports\n",
					'import { type Model } from "@psytogen/flow";\nimport { MODELS, type ModelName } from "../../providers/models/models.ts";\n// psytogen:deps-imports\n',
				)
				.replace(
					anchor,
					`${AGENT_TYPE_DEPS[2].lines.map((each) => `\t${each}\n`).join("")}${anchor}`,
				)
				.replace(
					"\t// psytogen:deps-values\n",
					"\tmodels: MODELS,\n\t// psytogen:deps-values\n",
				)
				.replace(
					"\t// psytogen:test-deps\n",
					"\tmodels: MODELS,\n\t// psytogen:test-deps\n",
				),
		);
		const handWritten = read(other, file);
		const result = agentType(other, "Order", "triage");
		expect(
			result.insertions
				.filter((each) => each.file === file)
				.map((each) => each.outcome),
		).toEqual([
			...AGENT_TYPE_DEPS.map(() => "present"),
			...PAGES_DEPS.map(() => "inserted"),
		]);
		const pages = new Set<string>(PAGES_DEPS.flatMap(({ lines }) => lines));
		expect(
			read(other, file)
				.split("\n")
				.filter((each) => !pages.has(each.trim()))
				.join("\n"),
		).toBe(handWritten);
		expect(fields(handWritten)).toBe(3);
	});

	test("a second agent type in the module: its caps' entry stands directly above the limits file's anchor, after the first's, whose lines are byte-equal; the router imports no FLOWS, the server's store counting each agent type's starts", () => {
		const dir = project();
		agentType(dir, "Order", "triage");
		const first = read(dir, LIMITS);
		expect(first).toContain('\t"Order.triage": {\n');
		expect(first).toContain(`${entryOf("Order", "triage")}${ANCHOR}`);
		agentType(dir, "Order", "second");
		expect(read(dir, LIMITS)).toBe(
			first.replace(ANCHOR, `${entryOf("Order", "second")}${ANCHOR}`),
		);
		expect(read(dir, `${MODULE}/router.ts`)).not.toContain("FLOWS");
	});

	test("an agent type's entry and MAX_ASK_FILE_BYTES written by hand before the command, their values other than the defaults: left byte for byte, the agent type's files written, both insertions present", () => {
		const dir = project();
		const path = join(dir, ...LIMITS.split("/"));
		const own = [
			'"Order.triage": {',
			"\tMOST_A_DAY: 3,",
			"\tBUDGET: 1,",
			"\tSEGMENTS: NONE,",
			"\tTURNS: 30,",
			"\tRECENT: 10,",
			'\tMESSAGE_WITHIN: "2 hours",',
			"\tREPLY_WITHIN: NONE,",
			"},",
		];
		const text = read(dir, LIMITS);
		expect(text.split(ANCHOR)).toHaveLength(2);
		writeFileSync(
			path,
			text
				.replace(
					ANCHOR,
					`${own.map((line) => `\t${line}\n`).join("")}${ANCHOR}`,
				)
				.replace(
					"// psytogen:limits\n",
					"export const MAX_ASK_FILE_BYTES = 1;\n\n// psytogen:limits\n",
				),
		);
		const handWritten = read(dir, LIMITS);
		const result = agentType(dir, "Order", "triage");
		expect(read(dir, LIMITS)).toBe(handWritten);
		expect(result.written).toContain(`${MODULE}/flows/triage.ts`);
		expect(
			result.insertions
				.filter((each) => each.file === LIMITS)
				.map((each) => [each.anchor, each.outcome]),
		).toEqual([
			["limits:flows", "present"],
			["limits", "present"],
		]);
	});

	test("a limits file holding no // psytogen:limits:flows, and one holding it twice: refused in one line naming the file and the anchor, no byte moved", () => {
		for (const times of [0, 2]) {
			const dir = project();
			const path = join(dir, ...LIMITS.split("/"));
			const text = read(dir, LIMITS);
			expect(text.split(ANCHOR)).toHaveLength(2);
			writeFileSync(path, text.replace(ANCHOR, ANCHOR.repeat(times)));
			expect(refusal(dir, "Order", "triage")).toBe(
				`add agent-type is refused, nothing written: ${LIMITS} holds no single // psytogen:limits:flows`,
			);
		}
	});

	test("an agent type whose flows/<name>.ts is on disk and whose entry is not: the command run again inserts no entry, the limits file byte-equal", () => {
		const dir = project();
		agentType(dir, "Order", "triage");
		const text = read(dir, LIMITS);
		expect(text).toContain('\t"Order.triage": {\n');
		const entry = entryOf("Order", "triage");
		expect(text.split(entry)).toHaveLength(2);
		writeFileSync(join(dir, ...LIMITS.split("/")), text.replace(entry, ""));
		const without = read(dir, LIMITS);
		const again = agentType(dir, "Order", "triage");
		expect(
			again.insertions
				.filter((each) => each.file === LIMITS)
				.map((each) => [each.anchor, each.outcome]),
		).toEqual([["limits", "present"]]);
		expect(read(dir, LIMITS)).toBe(without);
	});

	test("the project's models: the provider written while absent, its files as modelsFiles answers them (the port, its adapters and their live tests, the names, the models and the root's live config) and the back end's script test:live, registered once at // psytogen:modulePaths; no models file in the module; a second agent type, in the module and in another, skips both files and finds the registration present, the agents' configure.ts byte-equal", () => {
		const dir = project();
		const first = agentType(dir, "Order", "triage");
		for (const [path, text] of Object.entries(modelsFiles())) {
			expect(read(dir, path), path).toBe(text);
			expect(first.written).toContain(path);
		}
		expect(Object.keys(modelsFiles())).toEqual([
			`${MODELS_PROVIDER}/adapters/model/google/index.ts`,
			`${MODELS_PROVIDER}/adapters/model/xai/index.ts`,
			`${MODELS_PROVIDER}/keys.ts`,
			`${LIVE}/Models.model.google.test.ts`,
			`${LIVE}/Models.model.xai.test.ts`,
			`${LIVE}/models.test.ts`,
			`${MODELS_PROVIDER}/models.test.ts`,
			MODELS_FILE,
			`${MODELS_PROVIDER}/module.ts`,
			NAMES_FILE,
			`${MODELS_PROVIDER}/ports/model.ts`,
			`${MODELS_PROVIDER}/rates.ts`,
			LIVE_CONFIG,
		]);
		expect(JSON.parse(read(dir, "backend/package.json")).scripts).toEqual(
			expect.objectContaining(LIVE_SCRIPTS),
		);
		expect(existsSync(join(dir, MODULE, "models.ts"))).toBe(false);
		const registered = () =>
			read(dir, "backend/psytogen.ts")
				.split("\n")
				.filter((line) => line.trim() === `"${MODELS_PROVIDER}",`);
		expect(registered()).toHaveLength(1);
		const providerPath = (each: { anchor: string; lines: string[] }) =>
			each.anchor === "modulePaths" &&
			each.lines[0] === `"${MODELS_PROVIDER}",`;
		expect(
			first.insertions
				.filter(providerPath)
				.map((each) => [each.lines, each.outcome]),
		).toEqual([[[`"${MODELS_PROVIDER}",`], "inserted"]]);
		expect(
			first.insertions.filter((each) => PROVIDER.includes(each.file)),
		).toEqual([]);
		const provider = read(dir, MODELS_FILE);
		const configure = read(dir, AGENT_CONFIGURE);
		const second = agentType(dir, "Order", "second");
		expect(second.skipped).toEqual(
			expect.arrayContaining(Object.keys(modelsFiles())),
		);
		addModule(dir, { name: "Desk" });
		addEntity(dir, { name: "Desk" });
		const desk = agentType(dir, "Desk", "triage");
		expect(desk.skipped).toEqual(
			expect.arrayContaining(Object.keys(modelsFiles())),
		);
		expect(existsSync(join(dir, "backend/src/modules/Desk/models.ts"))).toBe(
			false,
		);
		for (const each of [second, desk]) {
			expect(
				each.insertions
					.filter(providerPath)
					.map((insertion) => insertion.outcome),
			).toEqual(["present"]);
		}
		expect(registered()).toHaveLength(1);
		expect(read(dir, MODELS_FILE)).toBe(provider);
		expect(read(dir, AGENT_CONFIGURE)).toBe(configure);
		expect(read(dir, `${MODULE}/registration.ts`)).toContain(
			"\t\torderTriage(deps),\n\t\torderSecond(deps),\n",
		);
	});

	test("--model inserts its name beside default, one line in each of the provider's two lists, at their anchors; the same name again inserts nothing; a second module's --model is inserted too, never refused; a name held in words of the engineer's own is found by its key", () => {
		const dir = project();
		const result = agentType(dir, "Order", "triage", "fast");
		const provider = () => read(dir, NAMES_FILE) + read(dir, MODELS_FILE);
		const lists = (text: string) => ({
			names: /export const MODEL_NAMES = \[\n([^\]]*)\] as const;/.exec(
				text,
			)?.[1],
			models: /export const MODELS: [^\n]* = \{\n([\s\S]*?)\n\};/.exec(
				text,
			)?.[1],
		});
		expect(lists(provider())).toEqual({
			names: '\t"default",\n\t"fast",\n\t// psytogen:model-names\n',
			models:
				"\tdefault: on(google, DEFAULT_MODEL),\n\tfast: on(google, DEFAULT_MODEL),\n\t// psytogen:model-adapters",
		});
		expect(
			result.insertions
				.filter((each) => PROVIDER.includes(each.file))
				.map((each) => [each.anchor, each.outcome]),
		).toEqual([
			["model-names", "inserted"],
			["model-adapters", "inserted"],
		]);
		expect(read(dir, MODELS_FILE)).toContain(
			'export const TEST_MODEL: ModelName = "default";\n',
		);
		const held = provider();
		const again = agentType(dir, "Order", "second", "fast");
		expect(
			again.insertions
				.filter((each) => PROVIDER.includes(each.file))
				.map((each) => each.outcome),
		).toEqual(["present", "present"]);
		expect(provider()).toBe(held);
		addModule(dir, { name: "Billing" });
		addEntity(dir, { name: "Billing" });
		const billing = agentType(dir, "Billing", "help", "slow");
		expect(billing.written).toContain(
			"backend/src/modules/Billing/flows/help.ts",
		);
		expect(lists(provider()).names).toBe(
			'\t"default",\n\t"fast",\n\t"slow",\n\t// psytogen:model-names\n',
		);
		expect(read(dir, MODELS_FILE)).toContain(
			"\tslow: on(google, DEFAULT_MODEL),\n\t// psytogen:model-adapters\n",
		);
		writeFileSync(
			join(dir, ...NAMES_FILE.split("/")),
			read(dir, NAMES_FILE).replace(
				'\t"slow",\n',
				'\t"slow",\n\t"deep", // the careful one\n',
			),
		);
		const handWritten = read(dir, MODELS_FILE).replace(
			"\tslow: on(google, DEFAULT_MODEL),\n",
			'\tslow: on(google, DEFAULT_MODEL),\n\tdeep: on(google, "gemini-2.5-pro"),\n',
		);
		writeFileSync(join(dir, ...MODELS_FILE.split("/")), handWritten);
		const deep = agentType(dir, "Billing", "think", "deep");
		expect(
			deep.insertions
				.filter((each) => PROVIDER.includes(each.file))
				.map((each) => each.outcome),
		).toEqual(["present", "present"]);
		expect(read(dir, MODELS_FILE)).toBe(handWritten);
	});
});

describe("a service offered to the agent type's agents (add surface --binding agent)", () => {
	const TOOLS = "backend/src/modules/Order/flows/triage.tools.ts";

	test("the service written while absent, its import and agentTool(<svc>, roleOf) at the agent type's anchors, once; a second run writes nothing", () => {
		const dir = project();
		agentType(dir, "Order", "triage");
		const first = addSurface(dir, {
			module: "Order",
			name: "status",
			binding: "agent",
			flow: "Order.triage",
		});
		expect(first.written).toEqual([
			"backend/src/modules/Order/services/status.ts",
		]);
		expect(
			first.insertions.map((each) => [each.file, each.anchor, each.outcome]),
		).toEqual([
			[TOOLS, "imports", "inserted"],
			[TOOLS, "imports", "inserted"],
			[TOOLS, "imports", "inserted"],
			[TOOLS, "tools", "inserted"],
		]);
		const text = read(dir, TOOLS);
		expect(text).toContain(
			'import { status as orderStatus } from "../services/status.ts";\n// psytogen:imports\n',
		);
		expect(text).toContain(
			"\tagentTool(orderStatus, roleOf, { approval: true }),\n\t// psytogen:tools\n",
		);
		expect(read(dir, "backend/src/modules/Order/surfaces.ts")).not.toContain(
			"status",
		);
		const before = tree(dir);
		const again = addSurface(dir, {
			module: "Order",
			name: "status",
			binding: "agent",
			flow: "Order.triage",
		});
		expect(again.written).toEqual([]);
		expect(again.insertions.map((each) => each.outcome)).toEqual([
			"present",
			"present",
			"present",
			"present",
		]);
		expect(tree(dir)).toEqual(before);
	});

	test("on an agent type not added: refused naming add agent-type, nothing written", () => {
		const dir = project();
		const before = tree(dir);
		expect(() =>
			addSurface(dir, {
				module: "Order",
				name: "status",
				binding: "agent",
				flow: "Order.triage",
			}),
		).toThrow("add it with psytogen add agent-type Order.triage");
		expect(tree(dir)).toEqual(before);
	});

	test("a service of another module: imported from that module's services; asking a role as add service writes it, named in RULES by that rule, its module's rule.ts imported whole once for two such services, and the test beside the agent type that a holder of the role grants it through Auth's answer; another text, neither", () => {
		const dir = project();
		agentType(dir, "Order", "triage");
		addModule(dir, { name: "Tool" });
		addService(dir, {
			module: "Tool",
			name: "inspect",
			access: "role:reviewer",
		});
		addService(dir, { module: "Tool", name: "count" });
		addService(dir, { module: "Tool", name: "audit", access: "role:auditor" });
		const offered = (name: string) =>
			addSurface(dir, {
				module: "Tool",
				name,
				binding: "agent",
				flow: "Order.triage",
			});
		const test = "backend/src/modules/Order/flows/triage.toolInspect.test.ts";
		expect(offered("inspect").written).toEqual([test]);
		expect(offered("count").written).toEqual([]);
		expect(offered("audit").written).toEqual([
			"backend/src/modules/Order/flows/triage.toolAudit.test.ts",
		]);
		const text = read(dir, TOOLS);
		expect(text).toContain(
			'import * as ToolRules from "../../Tool/rule.ts";\nimport { audit as toolAudit } from "../../Tool/services/audit.ts";\nimport { count as toolCount } from "../../Tool/services/count.ts";\nimport { inspect as toolInspect } from "../../Tool/services/inspect.ts";\n',
		);
		expect(text.split("import * as ToolRules")).toHaveLength(2);
		expect(text).toContain(
			"export const RULES = {\n\tinspect: ToolRules.holdsReviewer,\n\taudit: ToolRules.holdsAuditor,\n\t// psytogen:rules\n};\n",
		);
		expect(text).toContain(
			"\tagentTool(toolInspect, roleOf, { approval: true }),\n\tagentTool(toolCount, roleOf, { approval: true }),\n\tagentTool(toolAudit, roleOf, { approval: true }),\n\t// psytogen:tools\n",
		);
		const written = read(dir, test);
		expect(written).toContain(
			'import { answer } from "../../Auth/services/answer.ts";\n',
		);
		expect(written).toContain(
			'import { inspect as offered } from "../../Tool/services/inspect.ts";\n',
		);
		expect(written).toContain(
			'import { REVIEWER as ROLE } from "../../../providers/procedures/roles.ts";\n',
		);
		expect(written).toContain(`\t\topened: { may: [\`role:\${ROLE}\`] },\n`);
		const before = tree(dir);
		expect(offered("inspect").written).toEqual([]);
		expect(tree(dir)).toEqual(before);
	});

	test("a service asking another rule of a module's rule.ts, the flow's get under mayRead: named in RULES by that rule, and the get as add flow writes it offered unmarked, a read, given its two tests; one asking two rules, by none, a line saying what to write, marked; a second run writes nothing; that get offered by MCP is unmarked too", () => {
		const dir = project();
		agentType(dir, "Order", "triage");
		writeFileSync(
			join(dir, "backend/src/modules/Order/services/both.ts"),
			'import { Caller, service } from "@psytogen/flow";\nimport { Effect, Schema } from "effect";\nimport { mayCreate, mayRead, REFUSED } from "../rule.ts";\n\nexport const both = service({\n\tname: "both",\n\tdescription: "Both.",\n\tinput: Schema.Struct({}),\n\trun: () =>\n\t\tEffect.gen(function* () {\n\t\t\tconst caller = yield* Caller;\n\t\t\treturn mayCreate(caller) && mayRead(caller, {}) ? REFUSED.next : "";\n\t\t}),\n});\n',
		);
		const offered = (name: string) =>
			addSurface(dir, {
				module: "Order",
				name,
				binding: "agent",
				flow: "Order.triage",
			});
		const first = offered("get");
		expect(first.written).toEqual([
			"backend/src/modules/Order/flows/triage.orderGet.test.ts",
			"backend/test/integrated/Order.triage.orderGet.test.ts",
		]);
		expect(first.byHand).toBeUndefined();
		const unnamed = [
			`RULES in ${TOOLS} names no rule for both: its service asks OrderRules.mayCreate and OrderRules.mayRead; write both: <the one rule a request for it is answered by>, at its // psytogen:rules`,
		];
		expect(offered("both").byHand).toEqual(unnamed);
		expect(read(dir, TOOLS)).toContain(
			"export const RULES = {\n\tget: OrderRules.mayRead,\n\t// psytogen:rules\n};\n",
		);
		expect(read(dir, TOOLS)).toContain(
			"\tagentTool(orderGet, roleOf),\n\tagentTool(orderBoth, roleOf, { approval: true }),\n",
		);
		const before = tree(dir);
		expect(offered("get").written).toEqual([]);
		expect(offered("both").byHand).toEqual(unnamed);
		expect(tree(dir)).toEqual(before);
		expect(agentType(dir, "Order", "triage").byHand ?? []).not.toContain(
			offerGet("Order", "triage"),
		);
		addSurface(dir, { module: "Order", name: "get", binding: "mcp" });
		expect(read(dir, "backend/src/wiring/mcp/tools.ts")).toContain(
			'\ttool({ name: "order_get", service: orderGet }),\n',
		);
	});

	test("a get an engineer has edited, still asking mayRead but no longer the one add flow writes, is offered marked approval: true, by agent and by MCP, given no test of a read, and each command says so in one line", () => {
		const dir = project();
		agentType(dir, "Order", "triage");
		const get = "backend/src/modules/Order/services/get.ts";
		writeFileSync(
			join(dir, get),
			read(dir, get).replace(
				"return yield* load(id);",
				"return { ...(yield* load(id)), read: true };",
			),
		);
		const edited = (file: string) =>
			`Order.get is offered marked approval: true, each call a request: ${get} asks Order's mayRead but is not the get add flow writes, so it is not taken for a read; where it only reads, remove the mark from its line in ${file}`;
		const agent = addSurface(dir, {
			module: "Order",
			name: "get",
			binding: "agent",
			flow: "Order.triage",
		});
		expect(agent.written).toEqual([]);
		expect(agent.byHand).toEqual([edited(TOOLS)]);
		expect(read(dir, TOOLS)).toContain(
			"\tagentTool(orderGet, roleOf, { approval: true }),\n",
		);
		const mcp = addSurface(dir, {
			module: "Order",
			name: "get",
			binding: "mcp",
		});
		expect(mcp.byHand).toContain(edited("backend/src/wiring/mcp/tools.ts"));
		expect(read(dir, "backend/src/wiring/mcp/tools.ts")).toContain(
			'\ttool({ name: "order_get", service: orderGet, approval: true }),\n',
		);
		expect(
			addSurface(dir, {
				module: "Order",
				name: "get",
				binding: "agent",
				flow: "Order.triage",
			}).byHand,
		).toBeUndefined();
	});

	test("a rule asked through a helper beside the one it hands, or a file defining two services, names no rule; one aliased, another module's, or beside a service a helper hands, is named by its module and its own name, that rule.ts imported once", () => {
		const dir = project();
		agentType(dir, "Order", "triage");
		addModule(dir, { name: "Tool" });
		addEntity(dir, { name: "Tool" });
		const services = "backend/src/modules/Order/services";
		const body = (imports: string, name: string, asked: string) =>
			`import { Caller, service } from "@psytogen/flow";\nimport { Effect, Schema } from "effect";\n${imports}\n\nexport const ${name} = service({\n\tname: "${name}",\n\tdescription: "${name}.",\n\tinput: Schema.Struct({}),\n\trun: () =>\n\t\tEffect.gen(function* () {\n\t\t\tconst caller = yield* Caller;\n\t\t\treturn ${asked} ? "yes" : "no";\n\t\t}),\n});\n`;
		writeFileSync(
			join(dir, "backend/src/modules/Order/guard.ts"),
			'import type { Calling } from "@psytogen/flow";\nimport { mayCreate } from "./rule.ts";\n\nexport const guard = (caller: Calling, _rule: unknown) => mayCreate(caller);\n',
		);
		writeFileSync(
			join(dir, services, "guarded.ts"),
			body(
				'import { guard } from "../guard.ts";\nimport { mayRead } from "../rule.ts";',
				"guarded",
				"guard(caller, mayRead)",
			),
		);
		writeFileSync(
			join(dir, services, "twin.ts"),
			`${body('import { mayCreate } from "../rule.ts";', "twin", "caller.user !== undefined")}\nexport const other = service({\n\tname: "other",\n\tdescription: "other.",\n\tinput: Schema.Struct({}),\n\trun: () =>\n\t\tEffect.gen(function* () {\n\t\t\treturn mayCreate(yield* Caller);\n\t\t}),\n});\n`,
		);
		writeFileSync(
			join(dir, services, "peek.ts"),
			body(
				'import { mayRead as allowed } from "../rule.ts";',
				"peek",
				"allowed(caller, {})",
			),
		);
		writeFileSync(
			join(dir, services, "across.ts"),
			body(
				'import { mayCreate } from "../../Tool/rule.ts";',
				"across",
				"mayCreate(caller)",
			),
		);
		writeFileSync(
			join(dir, services, "across2.ts"),
			body(
				'import { mayCreate as made } from "../../Tool/rule.ts";',
				"across2",
				"made(caller) && made(caller)",
			),
		);
		writeFileSync(
			join(dir, "backend/src/modules/Order/relay.ts"),
			'import { peek } from "./services/peek.ts";\n\nexport const relay = (run: (service: unknown) => boolean) => run(peek);\n',
		);
		writeFileSync(
			join(dir, services, "chained.ts"),
			body(
				'import { relay } from "../relay.ts";\nimport { mayCreate } from "../rule.ts";',
				"chained",
				"mayCreate(caller) && relay(() => true)",
			),
		);
		const offered = (name: string) =>
			addSurface(dir, {
				module: "Order",
				name,
				binding: "agent",
				flow: "Order.triage",
			});
		const write = (name: string) =>
			`write ${name}: <the one rule a request for it is answered by>, at its // psytogen:rules`;
		expect(offered("guarded").byHand).toEqual([
			`RULES in ${TOOLS} names no rule for guarded: its service asks OrderRules.mayCreate and OrderRules.mayRead; ${write("guarded")}`,
		]);
		expect(offered("twin").byHand).toEqual([
			`RULES in ${TOOLS} names no rule for twin: ${services}/twin.ts defines more than one service; ${write("twin")}`,
		]);
		for (const name of ["peek", "across", "across2", "chained"]) {
			expect(offered(name).byHand ?? []).toEqual([]);
		}
		const tools = read(dir, TOOLS);
		expect(tools).toContain(
			"export const RULES = {\n\tpeek: OrderRules.mayRead,\n\tacross: ToolRules.mayCreate,\n\tacross2: ToolRules.mayCreate,\n\tchained: OrderRules.mayCreate,\n\t// psytogen:rules\n};\n",
		);
		expect(
			tools.split('import * as ToolRules from "../../Tool/rule.ts";'),
		).toHaveLength(2);
		const before = tree(dir);
		for (const name of [
			"guarded",
			"twin",
			"peek",
			"across",
			"across2",
			"chained",
		]) {
			offered(name);
		}
		expect(tree(dir)).toEqual(before);
	});

	test("a helper reached through a namespace import or a module re-exporting it is followed, a rule.ts imported whole names no rule, and helpers importing each other are read once", () => {
		const dir = project();
		agentType(dir, "Order", "triage");
		const at = (path: string) => join(dir, "backend/src/modules/Order", path);
		const body = (imports: string, name: string, asked: string) =>
			`import { Caller, service } from "@psytogen/flow";\nimport { Effect, Schema } from "effect";\n${imports}\n\nexport const ${name} = service({\n\tname: "${name}",\n\tdescription: "${name}.",\n\tinput: Schema.Struct({}),\n\trun: () =>\n\t\tEffect.gen(function* () {\n\t\t\tconst caller = yield* Caller;\n\t\t\treturn ${asked} ? "yes" : "no";\n\t\t}),\n});\n`;
		writeFileSync(
			at("guard.ts"),
			'import type { Calling } from "@psytogen/flow";\nimport { mayCreate } from "./rule.ts";\n\nexport const guard = (caller: Calling, _rule: unknown) => mayCreate(caller);\n',
		);
		writeFileSync(at("helpers.ts"), 'export { guard } from "./guard.ts";\n');
		writeFileSync(
			at("one.ts"),
			'import { two } from "./two.ts";\n\nexport const one = (n: number): number => (n > 0 ? two(n - 1) : 0);\n',
		);
		writeFileSync(
			at("two.ts"),
			'import { one } from "./one.ts";\n\nexport const two = (n: number): number => (n > 0 ? one(n - 1) : 0);\n',
		);
		const files: Record<string, string> = {
			spaced: body(
				'import * as H from "../guard.ts";\nimport { mayRead } from "../rule.ts";',
				"spaced",
				"H.guard(caller, mayRead)",
			),
			barrel: body(
				'import { guard } from "../helpers.ts";\nimport { mayRead } from "../rule.ts";',
				"barrel",
				"guard(caller, mayRead)",
			),
			whole: body(
				'import * as Rules from "../rule.ts";',
				"whole",
				"Rules.mayRead(caller, {})",
			),
			looped: body(
				'import { one } from "../one.ts";\nimport { mayRead } from "../rule.ts";',
				"looped",
				"one(2) === 0 && mayRead(caller, {})",
			),
		};
		for (const [name, text] of Object.entries(files)) {
			writeFileSync(at(`services/${name}.ts`), text);
		}
		const offered = (name: string) =>
			addSurface(dir, {
				module: "Order",
				name,
				binding: "agent",
				flow: "Order.triage",
			}).byHand ?? [];
		const unnamed = (name: string, why: string) => [
			`RULES in ${TOOLS} names no rule for ${name}: ${why}; write ${name}: <the one rule a request for it is answered by>, at its // psytogen:rules`,
		];
		const both = "its service asks OrderRules.mayCreate and OrderRules.mayRead";
		expect(offered("spaced")).toEqual(unnamed("spaced", both));
		expect(offered("barrel")).toEqual(unnamed("barrel", both));
		expect(offered("whole")).toEqual(
			unnamed(
				"whole",
				"its service reaches backend/src/modules/Order/rule.ts whole, not a rule of it by name",
			),
		);
		expect(offered("looped")).toEqual([]);
		expect(read(dir, TOOLS)).toContain(
			"export const RULES = {\n\tlooped: OrderRules.mayRead,\n\t// psytogen:rules\n};\n",
		);
	});

	test("a service named as a tool the agent type already offers, the module's get offered to it, delegate or navigate: refused naming where, nothing written", () => {
		const dir = project();
		agentType(dir, "Order", "triage");
		addSurface(dir, {
			module: "Order",
			name: "get",
			binding: "agent",
			flow: "Order.triage",
		});
		addModule(dir, { name: "Tool" });
		for (const name of ["get", "delegate", "navigate"]) {
			addService(dir, { module: "Tool", name });
		}
		const before = tree(dir);
		for (const [name, where] of [
			["get", "../services/get.ts"],
			["delegate", "../../Agent/delegate.ts"],
			["navigate", "../../../providers/pages/navigate.ts"],
		]) {
			expect(() =>
				addSurface(dir, {
					module: "Tool",
					name: name as string,
					binding: "agent",
					flow: "Order.triage",
				}),
			).toThrow(
				`the tool ${name} is refused: the agent type Order.triage already offers a tool of that name (${where})`,
			);
		}
		expect(tree(dir)).toEqual(before);
	});
});
