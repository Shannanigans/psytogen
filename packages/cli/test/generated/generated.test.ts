import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { type AddressInfo, connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { postgresStore } from "@psytogen/flow";
import { requiredTables } from "@psytogen/flow/schema";
import {
	corpusRule,
	HTTP_METHODS,
	KIND_FORMS,
	PROCEDURE_KINDS,
	READ_MODEL_KINDS,
	READ_RULES,
	SURFACE_BINDINGS,
} from "@psytogen/generator";
import {
	flowReach,
	flowReachFacts,
	framedMigration,
	type Manifest,
	PAGE_RENDERS,
	readPsytogenPackages,
	WEBHOOK_SCHEMES,
} from "@psytogen/mapper";
import {
	ARRANGEMENTS,
	CONNECTORS,
	diagramProblems,
	flowDiagram,
	flowsOf,
	layoutProblems,
	mapModel,
	placeMap,
	routeMap,
} from "@psytogen/observatory/model";
import { Effect } from "effect";
import { afterAll, describe, expect, test } from "vitest";
import { withTestDatabase } from "../../../flow/test/database.js";
import { COMMANDS } from "../../dist/commands/index.js";
import { RELEASE_FILES } from "../../dist/generate.js";
import { RECIPE, recipeCommands } from "../../dist/recipe.js";
import { replayIn } from "../../dist/replay.js";
import {
	type ProjectRunner,
	projectReads,
	runnerAt,
} from "../../dist/view-project.js";
import { readOnly } from "../../dist/view-running.js";
import { copiesIn, copyProblems } from "../copies.js";
import { recipe } from "../recipe.js";
import { packRelease } from "../release.js";
import { generatedServer, generatedStorage } from "./database.js";

const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const CLI = join(REPO, "packages/cli/dist/main.js");
const KIND_MS = 300_000;

function inOrder(): (
	name: string,
	body: () => void | Promise<void>,
	timeout: number,
) => void {
	let failed: string | undefined;
	return (name, body, timeout) =>
		test(
			name,
			async () => {
				if (failed !== undefined)
					throw new Error(`not run: the step "${failed}" did not pass`);
				failed = name;
				await body();
				failed = undefined;
			},
			timeout,
		);
}

const EVALS = [
	["answer", "Document"],
	["bench", "Document"],
	["fulfil", "Order"],
	["triage", "Order"],
] as const;

const EXPECTED: Record<
	"spa" | "ssr" | "noauth",
	{
		unaccepted: readonly (readonly [string, string])[];
	}
> = {
	spa: { unaccepted: EVALS },
	ssr: { unaccepted: EVALS },
	noauth: {
		unaccepted: EVALS.map((each) =>
			each[0] === "triage" ? (["noted", "Order"] as const) : each,
		),
	},
};

function testFilesIn(root: string, at = ""): number {
	let found = 0;
	for (const entry of readdirSync(join(root, at), { withFileTypes: true })) {
		const path = at === "" ? entry.name : `${at}/${entry.name}`;
		if (entry.isDirectory()) {
			if (entry.name !== "node_modules" && entry.name !== "evals") {
				found += testFilesIn(root, path);
			}
		} else if (/(^|\/)src\/.*\.test\.tsx?$/.test(path)) found++;
	}
	return found;
}

function expectAllPassed(output: string, root: string): void {
	const files = /Test Files {2}(\d+) passed \((\d+)\)/.exec(output);
	const tests = /Tests {2}(\d+) passed \((\d+)\)/.exec(output);
	expect(files, output).not.toBeNull();
	expect(tests, output).not.toBeNull();
	expect(files?.[1], output).toBe(files?.[2]);
	expect(tests?.[1], output).toBe(tests?.[2]);
	expect(Number(files?.[1]), output).toBe(testFilesIn(root));
	expect(output).not.toContain("skipped");
}

function expectHistories(
	root: string,
	flows: readonly (keyof typeof HISTORIES)[],
	env: NodeJS.ProcessEnv,
): void {
	const at = "backend/src/modules/Order/flows";
	const awaiting = run(
		root,
		"pnpm",
		["exec", "vitest", "run", ...flows.map((flow) => `${at}/${flow}.from-`)],
		env,
	);
	expect(awaiting.status, awaiting.output).toBe(0);
	expect(awaiting.output).toContain(
		`Tests  ${flows.length} skipped (${flows.length})`,
	);
	for (const flow of flows) {
		expect(awaiting.output).toContain(
			`pnpm psytogen history <flow id> --out ${at}/${flow}.from-`,
		);
		const script = join(root, "backend/src", `${flow}History.ts`);
		writeFileSync(script, HISTORIES[flow]);
		const wrote = run(root, process.execPath, [script], env);
		rmSync(script);
		expect(wrote.status, wrote.output).toBe(0);
	}
}

const HISTORIES = {
	fulfil: `import { writeFileSync } from "node:fs";
import { flowOn, historyText, memoryStore, recordHistory, runFlow } from "@psytogen/flow";
import { Effect } from "effect";
import { testDeps } from "./modules/Order/deps.ts";
import { definition, NAME } from "./modules/Order/flows/fulfil.ts";
const store = memoryStore();
const id = flowOn(NAME, "one");
const older = { ...definition(testDeps()), version: "0" };
await Effect.runPromise(Effect.ignore(runFlow(older, { store, id, input: { id: "one" }, worker: "test" })));
const history = await Effect.runPromise(recordHistory(store, id));
writeFileSync(import.meta.dirname + "/modules/Order/flows/fulfil.from-0.history.json", historyText(history));
`,
	triage: `import { writeFileSync } from "node:fs";
import { flowOn, historyText, memoryStore, provideCaller, recordHistory, runFlow, runService, scriptedModel, signal, userParty } from "@psytogen/flow";
import { Effect } from "effect";
import { memoryUsers } from "../test/users.ts";
import { entityId, versions } from "./modules/Agent/facts.ts";
import { testDeps } from "./modules/Order/deps.ts";
import { definition, NAME } from "./modules/Order/flows/triage.ts";
import { triageSend } from "./modules/Order/services/triageSend.ts";
import { TEST_MODEL, withTestModel } from "./providers/models/models.ts";
const page = { name: "/chat/:id", path: "/chat/:id", reads: [], tools: ["get"] };
const older = { ...definition(testDeps({ models: withTestModel(scriptedModel([{ text: "Hello." }])), pages: new Map([[page.name, page]]) })), version: "8" };
const id = flowOn(NAME, "c-1");
const caller = { source: "command", user: { id: "ada" } } as const;
await Effect.runPromise(Effect.gen(function* () {
	const store = memoryStore();
	yield* store.append([{ entityId: entityId("support"), facts: [{ type: "AgentConfigured", id: "support", persona: "You help.", model: TEST_MODEL, tools: ["get"], callers: ["signed-in"], by: "admin" }], versions }]);
	const run = runFlow(older, { store, id, input: { id: "c-1", agent: "support" }, worker: "test", by: userParty("ada") });
	yield* Effect.ignore(run);
	yield* runService(triageSend, { id: "c-1", payload: { text: "Hi", from: { page: page.name, entity: "c-1" } } }, caller, store);
	yield* signal(store, older, id, "end", {}).pipe(provideCaller(caller));
	yield* run;
	const history = yield* recordHistory(store, id);
	writeFileSync(import.meta.dirname + "/modules/Order/flows/triage.from-8.history.json", historyText(history));
}).pipe(memoryUsers({})));
`,
};

function expectLintClean(lint: { status: number | null; output: string }) {
	expect(lint.status, lint.output).toBe(0);
	expect(lint.output).toMatch(
		/Checked \d+ files in \d+m?s\. No fixes applied\./,
	);
}

function expectLiveRefused(root: string, env: NodeJS.ProcessEnv) {
	const live = run(root, "pnpm", ["--filter", "./backend", "test:live"], {
		...env,
		GOOGLE_GENERATIVE_AI_API_KEY: "",
	});
	expect(live.status, live.output).toBe(1);
	expect(live.output).toContain(
		"\nGOOGLE_GENERATIVE_AI_API_KEY is not set. Set it in .env (.env.example names it).\n",
	);
	expect(live.output).not.toContain(" RUN ");
	expect(live.output).not.toContain("    at ");
}

function expectCheckLines(
	check: { status: number | null; output: string },
	kind: keyof typeof EXPECTED,
): void {
	expect(check.status, check.output).toBe(0);
	const { unaccepted } = EXPECTED[kind];
	const files = /^coverage: (\d+)\/\1 = 1\.0000$/m.exec(check.output)?.[1];
	expect(files, check.output).toBeDefined();
	expect(
		check.output
			.split("\n")
			.filter((line) => line !== "" && !line.startsWith("$ ")),
		check.output,
	).toEqual([
		"reader: fastify-trpc",
		"deviations: 0",
		"unresolved: 0",
		"unread text: 0",
		"undeclared in unmanaged code: 0",
		"access unread: 0",
		"imports into unmanaged code: 0",
		"excused writes: 0",
		"writes from unmanaged code: 0",
		"callers written in code: 0",
		...(kind === "noauth"
			? ["files taking the database client: 0"]
			: [
					"files taking the database client: 1",
					"  backend/src/modules/Backup/rows.ts: pg",
				]),
		"read models unwritten: 0",
		`evals with no accepted result: ${unaccepted.length}`,
		...unaccepted.map(
			([name, module]) =>
				`  ${name} (${module}): no result at backend/src/modules/${module}/evals/${name}/${name}.json; accept a run with psytogen eval ${module}.${name} --accept`,
		),
		"fact versions unrecorded: 0",
		`coverage: ${files}/${files} = 1.0000`,
		`coverage, opted-out files not counted: ${files}/${files} = 1.0000`,
	]);
}

const LIMITS = "backend/src/modules/Journal/limits.ts";

const CAPS_RUN_MS = 120_000;
const CAPS_MS = 6 * CAPS_RUN_MS + 30_000;
const CHOICES_MS = 2 * CAPS_RUN_MS + 30_000;
const LONG_NAME_MS = 120_000;

const CAPS: Readonly<
	Record<string, readonly [least: string, off: string, large?: string]>
> = {
	STEP_TIMEOUT: ['"1 millis"', "NONE"],
	MAX_SIGNAL_BYTES: ["0", "NONE", "1_000_000"],
	MAX_FILE_BYTES: ["0", "NONE", "1_000_000"],
	MOST_MESSAGE_FILES: ["0", "NONE", "1_000_000"],
	MAX_ASK_FILE_BYTES: ["0", "NONE", "1_000_000"],
	FROM_PAGE: ["0", "NONE", "1_000_000"],
	FROM_ENTITY: ["0", "NONE", "1_000_000"],
	ADDRESS_WINDOW: ['"1 millis"', "NONE"],
	ADDRESS_STARTS: ["0", "NONE", "1_000_000"],
	ADDRESS_SIGNALS: ["0", "NONE", "1_000_000"],
	ADDRESSES: ["0", "NONE", "1_000_000"],
	MOST_A_DAY: ["0", "NONE", "1_000_000"],
	BUDGET: ["0", "NONE", "1_000_000"],
	SUMMARY_BUDGET: ["0", "NONE", "1_000_000"],
	SEGMENTS: ["0", "NONE", "1_000_000"],
	TURNS: ["1", "NONE", "1_000_000"],
	RECENT: ["0", "NONE", "1_000_000"],
	MESSAGE_WITHIN: ['"1 millis"', "NONE"],
	REPLY_WITHIN: ['"1 millis"', "NONE"],
	DELEGATIONS: ["0", "NONE", "1_000_000"],
	OUTPUT_TOKENS: ["1", "NONE", "1_000_000"],
	TITLE: ["0", "NONE", "1_000_000"],
	TEXT: ["0", "NONE", "1_000_000"],
	QUESTION: ["0", "NONE", "1_000_000"],
	DOCUMENTS: ["0", "NONE", "1_000_000"],
	QUERIES: ["0", "NONE", "1_000_000"],
	QUERY: ["0", "NONE", "1_000_000"],
};

const LEFT = ["NONE"];

function capsAt(text: string, which: 0 | 1 | 2): string {
	const met = new Set<string>();
	const value = (name: string): string | undefined => {
		const cap = CAPS[name];
		if (cap === undefined && !LEFT.includes(name))
			throw new Error(
				`limits.ts holds a cap this test has no value for: ${name}`,
			);
		if (cap !== undefined) met.add(name);
		return cap?.[which];
	};
	const rewritten = text
		.replace(/^(\t\t)([A-Z_]+): [^\n]+,$/gm, (line, indent, name) => {
			const to = value(name);
			return to === undefined ? line : `${indent}${name}: ${to},`;
		})
		.replace(/^export const ([A-Z_]+) = [^;\n]+;$/gm, (line, name) => {
			const to = value(name);
			return to === undefined ? line : `export const ${name} = ${to};`;
		});
	const unmet = Object.keys(CAPS).filter((name) => !met.has(name));
	if (unmet.length > 0)
		throw new Error(`limits.ts holds no line of ${unmet.join(", ")}`);
	return rewritten;
}

const CHOICES: readonly (readonly [file: string, from: string, to: string])[] =
	[
		...["Order", "Document"].map(
			(module) =>
				[
					`backend/src/modules/${module}/rule.ts`,
					"export const mayFollow = rule(anyOf(hasRole(ADMIN), isStarter));",
					"export const mayFollow = rule(hasRole(ADMIN));",
				] as const,
		),
		[
			"backend/src/modules/Order/rule.ts",
			"export const mayRead = rule(anyOf(hasRole(ADMIN), isOwner));",
			"export const mayRead = rule(hasRole(ADMIN));",
		],
		[
			"backend/src/modules/Document/rule.ts",
			"export const mayRead = rule<Read>(anyOf(hasRole(ADMIN), isOwner));",
			"export const mayRead = rule<Read>(hasRole(ADMIN));",
		],
		[
			"backend/src/modules/Document/rule.ts",
			"export const mayWrite = rule(signedIn);",
			"export const mayWrite = rule(hasRole(ADMIN));",
		],
		[
			"backend/src/providers/procedures/roles.ts",
			'export const ADMIN = "admin";',
			'export const ADMIN = "operator";',
		],
		[
			"clients/web/src/chat.ts",
			'end: "The conversation was ended.",',
			'end: "Goodbye.",',
		],
		[
			"clients/web/src/seo/site.ts",
			"export const S_MAXAGE = 300;",
			"export const S_MAXAGE = 600;",
		],
		[
			"clients/web/src/seo/site.ts",
			'export const PRIVATE = "private, no-store";',
			'export const PRIVATE = "no-store";',
		],
		[
			"backend/src/wiring/clients/web/web.ts",
			'export const IMMUTABLE = "public, max-age=31536000, immutable";',
			'export const IMMUTABLE = "public, max-age=604800, immutable";',
		],
		[
			"backend/src/providers/env/env.ts",
			`export const SITE_ORIGIN = Config.String("SITE_ORIGIN").pipe(
	inDevelopment(PORT.pipe(Config.map((port) => \`http://127.0.0.1:\${port}\`))),`,
			`export const SITE_ORIGIN = Config.URL("SITE_ORIGIN").pipe(
	inDevelopment(
		PORT.pipe(Config.map((port) => new URL(\`http://127.0.0.1:\${port}\`))),
	),`,
		],
	];

const scratch = mkdtempSync(join(tmpdir(), "psytogen-generated-it-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }), 60_000);
const RELEASE = packRelease(join(scratch, "release"));

const LOADED = `import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
const seen = new Set();
registerHooks({
	resolve(specifier, context, next) {
		if (/@psytogen\\/mapper|oxc-parser/.test(specifier)) seen.add(specifier);
		return next(specifier, context);
	},
});
await import(pathToFileURL("src/wiring/server/app.ts").href);
process.stdout.write([...seen].sort().join("\\n"));
`;

function environment(temporary: string): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = {};
	for (const [key, value] of Object.entries(process.env)) {
		if (
			key.startsWith("VITEST") ||
			key === "NODE_ENV" ||
			key === "FORCE_COLOR" ||
			key === "DATABASE_URL"
		)
			continue;
		env[key] = value;
	}
	env.TMPDIR = temporary;
	env.NO_COLOR = "1";
	return env;
}

function run(
	cwd: string,
	command: string,
	args: readonly string[],
	env: NodeJS.ProcessEnv,
): { status: number | null; output: string } {
	const result = spawnSync(command, args, { cwd, env, encoding: "utf8" });
	return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

const runBeside = (
	cwd: string,
	args: readonly string[],
	env: NodeJS.ProcessEnv,
): Promise<{ status: number | null; output: string }> =>
	new Promise((resolve) => {
		const child = spawn("pnpm", args, { cwd, env, timeout: CAPS_RUN_MS });
		let output = "";
		for (const each of [child.stdout, child.stderr])
			each.setEncoding("utf8").on("data", (part) => {
				output += part;
			});
		child.on("close", (status) => resolve({ status, output }));
	});

async function answerCut(
	url: string,
	sent: string,
	use: (url: string) => Promise<void>,
): Promise<void> {
	const at = new URL(url);
	const way = createServer((client) => {
		const server = connect(Number(at.port), at.hostname);
		let cut = false;
		client.on("data", (bytes) => {
			cut ||= bytes.includes(sent) && bytes.includes("BEGIN;");
			server.write(bytes);
		});
		server.on("data", (bytes) => {
			if (cut) client.destroy();
			else client.write(bytes);
		});
		client.on("error", () => {}).on("close", () => server.destroy());
		server.on("error", () => {}).on("close", () => client.destroy());
	});
	await new Promise<void>((ready) => way.listen(0, "127.0.0.1", ready));
	const through = new URL(url);
	through.hostname = "127.0.0.1";
	through.port = String((way.address() as AddressInfo).port);
	try {
		await use(through.href);
	} finally {
		way.close();
	}
}

function digestsUnder(dir: string, at = ""): string[] {
	const found: string[] = [];
	for (const entry of readdirSync(join(dir, at), { withFileTypes: true })) {
		const path = at === "" ? entry.name : `${at}/${entry.name}`;
		if (entry.isDirectory()) found.push(...digestsUnder(dir, path));
		else {
			const bytes = readFileSync(join(dir, path));
			const stamp = /\/migrations\/(\d{14})_/.exec(path)?.[1];
			const unstamped = (text: string) =>
				stamp === undefined ? text : text.replaceAll(stamp, "<minute>");
			const held = stamp === undefined ? bytes : unstamped(bytes.toString());
			found.push(
				`${unstamped(path)} ${createHash("sha256").update(held).digest("hex")}`,
			);
		}
	}
	return found.sort();
}

async function expectReplayed(
	root: string,
	into: string,
	env: NodeJS.ProcessEnv,
): Promise<void> {
	const recipe = readFileSync(join(root, RECIPE), "utf8");
	for (const path of [scratch, realpathSync(scratch), REPO.replace(/\/$/, "")])
		expect(recipe).not.toContain(path);
	const read = recipeCommands(recipe);
	const commands = "commands" in read ? read.commands : [];
	expect(read).toEqual({ commands });
	const held = readPsytogenPackages(root).packages?.["@psytogen/cli"];
	expect(held).toMatch(/^0\.0\.0\+[0-9a-f]{12}$/);
	expect(commands[0]?.words.slice(0, 2)).toEqual(["new", "demo"]);
	for (const command of commands.slice(1)) expect(command.words[0]).toBe("add");
	for (const command of commands) expect(command.release).toBe(held);
	mkdirSync(into);
	expect(await replayIn(into, commands, RELEASE, root, env)).toBeUndefined();
	expect(digestsUnder(into)).toEqual(digestsUnder(root));
}

const INTEGRATED_RUN_MS = 300_000;

const UNREACHED = "postgres://postgres:postgres@127.0.0.1:1/unreached";

const FORMS = [...Object.keys(READ_RULES), "role:staff"].filter(
	(form) => form !== "owner",
);

function integratedFilesIn(root: string, at = ""): number {
	let found = 0;
	for (const entry of readdirSync(join(root, at), { withFileTypes: true })) {
		const path = at === "" ? entry.name : `${at}/${entry.name}`;
		if (entry.isDirectory()) {
			if (entry.name !== "node_modules" && entry.name !== "evals")
				found += integratedFilesIn(root, path);
		} else if (/(^|\/)test\/integrated\/.*\.test\.ts$/.test(path)) found++;
	}
	return found;
}

async function integrated(
	root: string,
	env: NodeJS.ProcessEnv,
	args: readonly string[],
): Promise<{ status: number | null; output: string }> {
	let ran: { status: number | null; output: string } | undefined;
	await withTestDatabase(async (url) => {
		const result = spawnSync("pnpm", args, {
			cwd: root,
			env: { ...env, ...generatedStorage(), DATABASE_URL: url },
			encoding: "utf8",
			timeout: INTEGRATED_RUN_MS,
			killSignal: "SIGKILL",
		});
		if (result.error !== undefined) spawnSync("pkill", ["-KILL", "-f", root]);
		ran = {
			status: result.status,
			output: `${result.stdout}${result.stderr}${result.error === undefined ? "" : `\n${result.error.message}`}`,
		};
	}, generatedServer());
	if (ran === undefined) throw new Error("the integrated run never started");
	return ran;
}

function expectIntegratedPassed(
	ran: { status: number | null; output: string },
	files: number,
): void {
	expect(ran.status, ran.output).toBe(0);
	const passed = /Test Files {2}(\d+) passed \((\d+)\)/.exec(ran.output);
	const tests = /Tests {2}(\d+) passed \((\d+)\)/.exec(ran.output);
	expect(passed?.slice(1), ran.output).toEqual([`${files}`, `${files}`]);
	expect(tests?.[1], ran.output).toBe(tests?.[2]);
	expect(ran.output).not.toContain("skipped");
}

const COLLISION = `// Two modules' flows at one bare id, on one memory store: each module's facts
// are stored under its own \`entityId\`, so neither writes into the other's
// history, in either order, and the bare id holds no fact. The document is
// added by \`ingestedAsAdmin\`, whom the corpus's write rule admits whatever
// its form, its embedding scripted (\`scriptedCorpus\`).

import { memoryStore, runFlow, type Store } from "@psytogen/flow";
import { Effect } from "effect";
import { afterEach, beforeEach, expect, test } from "vitest";
import { ingestedAsAdmin } from "../../../test/Document.ingested.ts";
import { scriptedCorpus } from "../../../test/Document.scripted.ts";
import { useFlows } from "../../providers/offers/offers.ts";
import { testDeps as documentDeps } from "../Document/deps.ts";
import { entityId as documentId } from "../Document/facts.ts";
import * as ingest from "../Document/flows/ingest.ts";
import { testDeps } from "./deps.ts";
import { entityId } from "./facts.ts";
import * as fulfil from "./flows/fulfil.ts";

const ID = "shared-1";

/** The kinds of the facts stored under \`id\`, in order. */
const kinds = async (store: Store, id: string) =>
\t(await Effect.runPromise(store.load(id))).map((fact) => fact.kind);

/** The document at \`ID\`, added and ingested. */
const document = (store: Store) =>
\tEffect.runPromise(
\t\tEffect.result(
\t\t\tingestedAsAdmin(ingest.definition(documentDeps()), store, {
\t\t\t\tid: ID,
\t\t\t\ttitle: "t",
\t\t\t\ttext: "a refund",
\t\t\t}).pipe(scriptedCorpus([])),
\t\t),
\t);

beforeEach(() => useFlows([ingest.definition(documentDeps())]));

afterEach(() => useFlows(undefined));

/** Order's flow at \`ID\`, as its start records it. */
const order = (store: Store) =>
\tEffect.runPromise(
\t\tEffect.result(
\t\t\trunFlow(fulfil.definition(testDeps()), {
\t\t\t\tstore,
\t\t\t\tid: \`\${fulfil.NAME}:\${ID}\`,
\t\t\t\tinput: { id: ID },
\t\t\t\tworker: "test",
\t\t\t}),
\t\t),
\t);

/** Each module's history under its own stored id, and nothing at the bare one. */
async function separate(store: Store) {
\texpect(await kinds(store, ID)).toEqual([]);
\texpect(await kinds(store, documentId(ID))).toEqual([
\t\t"DocumentReceived",
\t\t"DocumentSplit",
\t\t"DocumentEmbedded",
\t\t"DocumentIndexed",
\t]);
\texpect(await kinds(store, entityId(ID))).toEqual(["OrderCreated"]);
}

test("Order's flow at a document's bare id writes nothing into the document's history", async () => {
\tconst store = memoryStore();
\texpect((await document(store))._tag).toBe("Success");
\texpect((await order(store))._tag).toBe("Success");
\tawait separate(store);
});

test("the document's ingestion at an order's bare id writes nothing into the order's history", async () => {
\tconst store = memoryStore();
\texpect((await order(store))._tag).toBe("Success");
\texpect((await document(store))._tag).toBe("Success");
\tawait separate(store);
});
`;

const BODIES = `// The bodies the generator's templates write, \`Order.fulfil\` as \`psytogen add
// flow\` wrote it and \`Document.ingest\` as \`psytogen add corpus\` did, held to the
// engine's rules a body must keep: each fences its write at the last \`seq\` it
// read, so a fact landing between its read and its write is refused, never
// written over, and a fact it passed over is no conflict; each folds the
// entity's visible facts, so a fact a rewind hid is not read, through
// \`readFact\`, so a fact of the module's kinds that no longer parses fails the
// step, naming it, and a kind the module does not hold is passed over; the
// flow's fact lands under its module's \`entityId\`, another module's entity of
// the same bare id untouched; and the flow records the version it states and
// is not resumed under another. The document is added by the corpus's
// service \`add\` for a writer read as an admin, whom the corpus's write rule
// admits whatever its form, its embedding scripted (\`scriptedCorpus\`).

import {
\tmemoryStore,
\trewind,
\trunFlow,
\trunService,
\ttype Store,
} from "@psytogen/flow";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { scriptedCorpus } from "../../../test/Document.scripted.ts";
import { useFlows } from "../../providers/offers/offers.ts";
import { ADMIN } from "../../providers/procedures/roles.ts";
import { testDeps as documentDeps } from "../Document/deps.ts";
import {
\tentityId as documentId,
\tversions as documentVersions,
} from "../Document/facts.ts";
import * as ingest from "../Document/flows/ingest.ts";
import { sampleFacts as documentFacts } from "../Document/samples.ts";
import { add } from "../Document/services/add.ts";
import { testDeps } from "./deps.ts";
import { entityId, versions } from "./facts.ts";
import * as fulfil from "./flows/fulfil.ts";
import { sampleFacts } from "./samples.ts";

const ID = "held-1";

/** The kinds of the facts stored under \`id\`, in order. */
const kinds = async (store: Store, id: string) =>
\t(await Effect.runPromise(store.load(id))).map((fact) => fact.kind);

/** \`held\`, appending \`write\` once, between the first read of \`entity\` and what follows it. */
const racing = (
\theld: Store,
\tentity: string,
\twrite: Parameters<Store["append"]>[0][number],
): Store => {
\tlet raced = false;
\treturn {
\t\t...held,
\t\tload: (id) =>
\t\t\tEffect.tap(held.load(id), () => {
\t\t\t\tif (id !== entity || raced) return Effect.void;
\t\t\t\traced = true;
\t\t\t\treturn Effect.orDie(held.append([write]));
\t\t\t}),
\t};
};

/** Two facts of a kind no module holds, stored under \`entity\`: what a fold passes over. */
const elsewhere = (store: Store, entity: string) =>
\tEffect.runPromise(
\t\tstore.append([
\t\t\t{
\t\t\t\tentityId: entity,
\t\t\t\tfacts: [{ type: "Elsewhere" }, { type: "Elsewhere" }],
\t\t\t\tversions: { Elsewhere: 1 },
\t\t\t},
\t\t]),
\t);

describe(\`\${fulfil.NAME}, as psytogen add flow wrote it\`, () => {
\tconst STORED = entityId(ID);
\tconst FLOW_ID = \`\${fulfil.NAME}:\${ID}\`;
\tconst CREATED = sampleFacts(ID);
\tconst KINDS = CREATED.map((fact) => fact.type);
\tconst KIND = KINDS[0] ?? "";
\tconst run = (store: Store, id = FLOW_ID) =>
\t\trunFlow(fulfil.definition(testDeps()), {
\t\t\tstore,
\t\t\tid,
\t\t\tinput: { id: ID },
\t\t\tworker: "test",
\t\t});

\ttest("a create landing between the step's read and its write is refused StaleWrite", async () => {
\t\tconst held = memoryStore();
\t\tconst store = racing(held, STORED, {
\t\t\tentityId: STORED,
\t\t\tfacts: CREATED,
\t\t\tversions,
\t\t});
\t\tconst failed = await Effect.runPromise(Effect.flip(run(store)));
\t\texpect(failed).toMatchObject({ _tag: "StaleWrite", entityId: STORED });
\t\texpect(await kinds(held, STORED)).toEqual(KINDS);
\t\texpect(await kinds(held, FLOW_ID)).toEqual([
\t\t\t"flow_started",
\t\t\t"step_started",
\t\t]);
\t});

\ttest("another module's entity of the same bare id keeps its own history: its fact landing between the step's read and its write is no conflict", async () => {
\t\tconst held = memoryStore();
\t\tconst theirs = \`Elsewhere:\${ID}\`;
\t\tconst store = racing(held, STORED, {
\t\t\tentityId: theirs,
\t\t\tfacts: [{ type: "ElsewhereCreated", id: ID }],
\t\t\tversions: { ElsewhereCreated: 1 },
\t\t});
\t\texpect(await Effect.runPromise(run(store))).toEqual({
\t\t\tid: ID,
\t\t\trecorded: CREATED.length,
\t\t});
\t\texpect(await kinds(held, STORED)).toEqual(KINDS);
\t\texpect(await kinds(held, theirs)).toEqual(["ElsewhereCreated"]);
\t\texpect(await kinds(held, ID)).toEqual([]);
\t});

\ttest("records its version, and a run started at another is not resumed", async () => {
\t\tconst store = memoryStore();
\t\tawait Effect.runPromise(run(store));
\t\tconst [first] = await Effect.runPromise(store.load(FLOW_ID));
\t\texpect(first?.payload).toMatchObject({ flow: fulfil.NAME, version: "1" });
\t\tconst other = \`other:\${ID}\`;
\t\tawait Effect.runPromise(
\t\t\tstore.append([
\t\t\t\t{
\t\t\t\t\tentityId: other,
\t\t\t\t\tfacts: [
\t\t\t\t\t\t{
\t\t\t\t\t\t\ttype: "flow_started",
\t\t\t\t\t\t\tflow: fulfil.NAME,
\t\t\t\t\t\t\tinput: {},
\t\t\t\t\t\t\tversion: "0",
\t\t\t\t\t\t},
\t\t\t\t\t],
\t\t\t\t},
\t\t\t]),
\t\t);
\t\tconst failed = await Effect.runPromise(Effect.flip(run(store, other)));
\t\texpect(failed).toMatchObject({ _tag: "VersionDiffers", recorded: "0" });
\t\texpect(await kinds(store, other)).toEqual(["flow_started"]);
\t});

\ttest("a fact of the module's kinds that no longer parses is the server's error, never the step's answer: the run dies naming its seq and kind, nothing written; a kind the module does not hold is passed over", async () => {
\t\tconst store = memoryStore();
\t\tawait Effect.runPromise(
\t\t\tstore.append([
\t\t\t\t{
\t\t\t\t\tentityId: STORED,
\t\t\t\t\tfacts: [{ type: "Elsewhere" }],
\t\t\t\t\tversions: { Elsewhere: 1 },
\t\t\t\t},
\t\t\t\t{ entityId: STORED, facts: [{ type: KIND }], versions },
\t\t\t]),
\t\t);
\t\tawait expect(Effect.runPromise(run(store))).rejects.toThrow(
\t\t\t\`fact 2 of \${STORED}, a \${KIND}, does not parse\`,
\t\t);
\t\texpect(await kinds(store, STORED)).toEqual(["Elsewhere", KIND]);
\t});

\ttest("a fact a rewind hid is not read: an entity created, then rewound to before it, is created again", async () => {
\t\tconst store = memoryStore();
\t\tawait Effect.runPromise(
\t\t\tstore.append([{ entityId: STORED, facts: CREATED, versions }]),
\t\t);
\t\tawait Effect.runPromise(rewind(store, STORED, 0));
\t\texpect(await Effect.runPromise(run(store))).toEqual({
\t\t\tid: ID,
\t\t\trecorded: CREATED.length,
\t\t});
\t\texpect(await kinds(store, STORED)).toEqual([...KINDS, "rewound", ...KINDS]);
\t});

\ttest("the write is fenced at the last seq read, not the first: an entity holding two facts the module passes over is created after them", async () => {
\t\tconst store = memoryStore();
\t\tawait elsewhere(store, STORED);
\t\texpect(await Effect.runPromise(run(store))).toEqual({
\t\t\tid: ID,
\t\t\trecorded: CREATED.length,
\t\t});
\t\texpect(await kinds(store, STORED)).toEqual([
\t\t\t"Elsewhere",
\t\t\t"Elsewhere",
\t\t\t...KINDS,
\t\t]);
\t});
});

describe(\`\${ingest.NAME}, as psytogen add corpus wrote it\`, () => {
\tbeforeEach(() => useFlows([ingest.definition(documentDeps())]));
\tafterEach(() => useFlows(undefined));
\tconst STORED = documentId(ID);
\tconst FLOW_ID = \`\${ingest.NAME}:\${ID}\`;
\tconst RECEIVED = documentFacts(ID, "a refund");
\tconst KIND = RECEIVED[0]?.type ?? "";
\tconst added = (store: Store) =>
\t\tEffect.runPromise(
\t\t\trunService(
\t\t\t\tadd,
\t\t\t\t{ id: ID, title: ID, text: "a refund" },
\t\t\t\t{ source: "command", user: { id: "writer", role: ADMIN } },
\t\t\t\tstore,
\t\t\t),
\t\t);
\tconst run = (store: Store) =>
\t\trunFlow(ingest.definition(documentDeps()), {
\t\t\tstore,
\t\t\tid: FLOW_ID,
\t\t\tinput: { id: ID },
\t\t\tworker: "test",
\t\t}).pipe(scriptedCorpus([]));
\t/** The kinds a whole ingestion records, in order: received, split, embedded, indexed. */
\tconst stages = async () => {
\t\tconst store = memoryStore();
\t\tawait added(store);
\t\tawait Effect.runPromise(run(store));
\t\treturn kinds(store, STORED);
\t};

\ttest("a fact landing between the first stage's read and its write is refused StaleWrite", async () => {
\t\tconst held = memoryStore();
\t\tawait added(held);
\t\tconst store = racing(held, STORED, {
\t\t\tentityId: STORED,
\t\t\tfacts: RECEIVED,
\t\t\tversions: documentVersions,
\t\t});
\t\tconst failed = await Effect.runPromise(Effect.flip(run(store)));
\t\texpect(failed).toMatchObject({ _tag: "StaleWrite", entityId: STORED });
\t\texpect(await kinds(held, STORED)).toEqual([KIND, KIND]);
\t});

\ttest("a fact of the document's kinds that no longer parses ends the run, naming its seq and kind; a kind the module does not hold is passed over", async () => {
\t\tconst store = memoryStore();
\t\tawait Effect.runPromise(
\t\t\tstore.append([
\t\t\t\t{
\t\t\t\t\tentityId: STORED,
\t\t\t\t\tfacts: [{ type: "Elsewhere" }],
\t\t\t\t\tversions: { Elsewhere: 1 },
\t\t\t\t},
\t\t\t\t{
\t\t\t\t\tentityId: STORED,
\t\t\t\t\tfacts: [{ type: KIND }],
\t\t\t\t\tversions: documentVersions,
\t\t\t\t},
\t\t\t]),
\t\t);
\t\t// The stage's read is no part of what the step may fail with, so the
\t\t// run ends on the reader's own error.
\t\tawait expect(Effect.runPromise(run(store))).rejects.toThrow(
\t\t\t\`fact 2 of \${STORED}, a \${KIND}, does not parse\`,
\t\t);
\t\texpect(await kinds(store, STORED)).toEqual(["Elsewhere", KIND]);
\t});

\ttest("a fact a rewind hid is not read: a document received, then rewound to before it, is added again and goes through every stage", async () => {
\t\tconst whole = await stages();
\t\tconst store = memoryStore();
\t\tawait Effect.runPromise(
\t\t\tstore.append([
\t\t\t\t{ entityId: STORED, facts: RECEIVED, versions: documentVersions },
\t\t\t]),
\t\t);
\t\tawait Effect.runPromise(rewind(store, STORED, 0));
\t\tawait added(store);
\t\tawait Effect.runPromise(run(store));
\t\texpect(await kinds(store, STORED)).toEqual([KIND, "rewound", ...whole]);
\t});

\ttest("each stage's write is fenced at the last seq read, not the first: a document holding two facts the module passes over goes through every stage after them", async () => {
\t\tconst whole = await stages();
\t\tconst store = memoryStore();
\t\tawait elsewhere(store, STORED);
\t\tawait added(store);
\t\tawait Effect.runPromise(run(store));
\t\texpect(await kinds(store, STORED)).toEqual([
\t\t\t"Elsewhere",
\t\t\t"Elsewhere",
\t\t\t...whole,
\t\t]);
\t});
});
`;

const ROLES_HELD = `import { type Calling, memoryStore, runService } from "@psytogen/flow";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { ADMIN, AUDITOR, REVIEWER } from "../../providers/procedures/roles.ts";
import { HOLDS_REVIEWER_REFUSED } from "../Tool/rule.ts";
import { inspect } from "../Tool/services/inspect.ts";
import { HOLDS_AUDITOR_REFUSED } from "./rule.ts";
import { audit } from "./services/audit.ts";

const ran = (service: typeof audit | typeof inspect, role: string) => {
\tconst caller: Calling = { source: "command", user: { id: "ada", role } };
\treturn Effect.runPromise(
\t\tEffect.result(runService(service, { id: "one" }, caller, memoryStore())),
\t);
};

test("a person holding one role is refused the other role's service and admitted to its own; an admin to neither", async () => {
\texpect(await ran(audit, AUDITOR)).toMatchObject({ _tag: "Success" });
\texpect(await ran(inspect, REVIEWER)).toMatchObject({ _tag: "Success" });
\tfor (const role of [REVIEWER, ADMIN])
\t\texpect(await ran(audit, role)).toMatchObject({
\t\t\t_tag: "Failure",
\t\t\tfailure: HOLDS_AUDITOR_REFUSED,
\t\t});
\tfor (const role of [AUDITOR, ADMIN])
\t\texpect(await ran(inspect, role)).toMatchObject({
\t\t\t_tag: "Failure",
\t\t\tfailure: HOLDS_REVIEWER_REFUSED,
\t\t});
});
`;

const REFUSALS = `import {
\tagentTool,
\task,
\tflow,
\tmemoryStore,
\toffer,
\tperform,
\trunFlow,
\trunService,
\tsaid,
\tscriptedModel,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";
import Fastify from "fastify";
import { afterEach, beforeEach, expect, test } from "vitest";
import { called } from "../../../test/callers.ts";
import { handle, useFlowStore } from "../../providers/offers/offers.ts";
import type { Session } from "../../providers/procedures/trpc.ts";
import { mountMcp } from "../../wiring/mcp/mcp.ts";
import { tool } from "../../wiring/mcp/tools.ts";
import { moduleRouter } from "./router.ts";
import { REFUSED } from "./rule.ts";
import { get } from "./services/get.ts";

const BOB: Session = { user: { id: "bob", role: null } };

const store = memoryStore();

beforeEach(() => useFlowStore(store));

afterEach(() => useFlowStore(undefined));

const server = () => {
\tconst app = Fastify({ routerOptions: { maxParamLength: 5_000 } });
\tapp.decorate("sessions", { getSession: async () => BOB });
\tapp.get("/orders/:id", handle(get));
\tmountMcp(app, [tool({ name: "order_get", service: get })]);
\treturn app;
};

const refusedOn: Record<string, (id: string) => Promise<string>> = {
\ttrpc: (id) =>
\t\tmoduleRouter
\t\t\t.createCaller(called(BOB))
\t\t\t.get({ id })
\t\t\t.then(
\t\t\t\t() => "answered",
\t\t\t\t(error: Error) => error.message,
\t\t\t),
\thttp: async (id) => {
\t\tconst answer = await server().inject({ url: \`/orders/\${id}\` });
\t\treturn answer.json().message;
\t},
\tmcp: async (id) => {
\t\tconst answer = await server().inject({
\t\t\tmethod: "POST",
\t\t\turl: "/mcp",
\t\t\theaders: { accept: "application/json, text/event-stream" },
\t\t\tpayload: {
\t\t\t\tjsonrpc: "2.0",
\t\t\t\tid: 1,
\t\t\t\tmethod: "tools/call",
\t\t\t\tparams: { name: "order_get", arguments: { id } },
\t\t\t},
\t\t});
\t\treturn answer.json().result.content[0].text;
\t},
\tagent: async (id) => {
\t\tconst tools = [agentTool(get)];
\t\tconst model = scriptedModel([{ tool: { name: "get", input: { id } } }]);
\t\tconst asking = offer(
\t\t\tflow(
\t\t\t\t"Order.asking",
\t\t\t\t() => ask("a", model, { prompt: "p", tools }),
\t\t\t\t{ version: "1", input: Schema.Struct({}) },
\t\t\t),
\t\t\ttools,
\t\t);
\t\tconst answer = await Effect.runPromise(
\t\t\trunFlow(asking, {
\t\t\t\tstore,
\t\t\t\tid: \`Order.asking:\${id.length}\`,
\t\t\t\tinput: {},
\t\t\t\tworker: "test",
\t\t\t\tby: "user:bob",
\t\t\t}),
\t\t);
\t\treturn answer.type === "tool_unavailable" ? said(answer) : answer.type;
\t},
\tcommand: async (id) => {
\t\tlet line = "";
\t\tawait perform(
\t\t\t{
\t\t\t\targs: [JSON.stringify({ id })],
\t\t\t\tstdout: { write: () => true },
\t\t\t\tstderr: { write: (text: string) => (line += text) },
\t\t\t\tuser: { id: "bob" },
\t\t\t\tstore,
\t\t\t},
\t\t\tget,
\t\t\t(input, calling, held) => runService(get, input, calling, held),
\t\t);
\t\treturn line.replace(/^get: /, "").trimEnd();
\t},
};

test.each(Object.entries(refusedOn))(
\t"a refusal over %s names a short id whole and a long one by its first 120 characters",
\tasync (_, refused) => {
\t\tfor (const [id, named] of [
\t\t\t["absent", "absent"],
\t\t\t["x".repeat(3_000), \`\${"x".repeat(120)}…\`],
\t\t] as const) {
\t\t\texpect(await refused(id)).toBe(
\t\t\t\tsaid({ reason: REFUSED.reason(named), next: REFUSED.next }),
\t\t\t);
\t\t}
\t},
);
`;

const commands = (kind: "spa" | "ssr" | "noauth") => recipe(kind, RELEASE);

const CLOSED: Readonly<
	Record<string, Readonly<Record<string, readonly string[]>>>
> = {
	"add.surface": {
		binding: SURFACE_BINDINGS,
		kind: PROCEDURE_KINDS,
		method: HTTP_METHODS,
	},
	"add.client": { kind: KIND_FORMS },
	"add.read-model": { kept: READ_MODEL_KINDS },
	"add.page": { render: PAGE_RENDERS },
	"add.gateway": { receives: WEBHOOK_SCHEMES },
};

describe("the recipe the projects below are grown by", () => {
	test("runs every add of the command line's registry, gives every option each one's record takes, and every value of an option CLOSED lists", () => {
		const lines = (["spa", "ssr", "noauth"] as const).flatMap((kind) =>
			commands(kind),
		);
		const left: string[] = [];
		for (const { name, options } of COMMANDS) {
			if (!name.startsWith("add.")) continue;
			const word = name.slice("add.".length);
			const mine = lines.filter(
				(args) => args[0] === "add" && args[1] === word,
			);
			if (mine.length === 0) left.push(`add ${word}`);
			for (const option of options) {
				const given = mine.flatMap((args) =>
					args.flatMap((arg, at) =>
						arg === `--${option}` ? [args[at + 1] ?? ""] : [],
					),
				);
				if (given.length === 0) left.push(`add ${word} --${option}`);
				for (const value of CLOSED[name]?.[option] ?? [])
					if (!given.includes(value))
						left.push(`add ${word} --${option} ${value}`);
			}
		}
		expect(left).toEqual([]);
		for (const [name, closed] of Object.entries(CLOSED)) {
			const taken = COMMANDS.find((each) => each.name === name)?.options;
			expect(
				Object.keys(closed).filter(
					(option) => !(taken ?? []).includes(option as never),
				),
				name,
			).toEqual([]);
		}
	});
});

for (const kind of ["spa", "ssr"] as const) {
	describe(`a generated ${kind} project, installed`, () => {
		const temporary = join(scratch, `${kind}-tmp`);
		const env = environment(temporary);
		const root = join(scratch, kind);
		const server = join(root, "backend");
		const schemaFile = join(server, "prisma/schema.prisma");
		const pnpm = (...args: string[]) => run(root, "pnpm", args, env);
		const held = "a-value-no-output-may-hold-0123456789";
		const step = inOrder();

		step(
			"new and every add and form of the recipe exit 0, and the recipe it records, replayed, writes the same files",
			async () => {
				mkdirSync(temporary, { recursive: true });
				const env = environment(temporary);
				const root = join(scratch, kind);
				for (const args of commands(kind)) {
					const cwd = args[0] === "new" ? scratch : root;
					const { status, output } = run(
						cwd,
						process.execPath,
						[CLI, ...args],
						env,
					);
					expect([args.join(" "), status], output).toEqual([args.join(" "), 0]);
				}
				await expectReplayed(root, join(scratch, `${kind}-replay`), env);
			},
			KIND_MS,
		);

		step(
			"it installs from the release's tarballs, named by relative paths alone, and its command line is the release's version, printing a topic's reference from the packed files",
			() => {
				const install = pnpm("install", "--prefer-offline");
				expect(install.status, install.output).toBe(0);

				const named = [
					"package.json",
					"backend/package.json",
					"clients/web/package.json",
					...(kind === "ssr" ? ["clients/admin/package.json"] : []),
					"pnpm-workspace.yaml",
				];
				for (const file of named)
					expect(readFileSync(join(root, file), "utf8"), file).not.toContain(
						"link:",
					);
				const lockfile = readFileSync(join(root, "pnpm-lock.yaml"), "utf8");
				expect(
					lockfile
						.split("\n")
						.filter((line) => line.includes("link:"))
						.map((line) => line.trim()),
				).toEqual(
					kind === "ssr"
						? ["version: link:../../backend", "version: link:../../backend"]
						: ["version: link:../../backend"],
				);
				const paths = [scratch, realpathSync(scratch), REPO.replace(/\/$/, "")];
				for (const file of [...named, "pnpm-lock.yaml"]) {
					const text = readFileSync(join(root, file), "utf8");
					for (const path of paths) expect(text, file).not.toContain(path);
				}
				const version = pnpm("psytogen", "--version");
				expect(version.status, version.output).toBe(0);
				expect(version.output.split("\n"), version.output).toContain(
					"psytogen 0.0.0",
				);
				expect(version.output).not.toContain("(checkout");
				const topic = pnpm("psytogen", "project", "--help");
				expect(topic.status, topic.output).toBe(0);
				expect(topic.output).toContain(
					readFileSync(
						join(REPO, "packages/cli/reference/topics/project.md"),
						"utf8",
					),
				);
			},
			KIND_MS,
		);

		step(
			"auth:generate and Prisma render the schema and the migrations new and the adds wrote, and auth:generate prints no secret it reads",
			() => {
				const schema = readFileSync(schemaFile, "utf8");
				const generate = pnpm("--filter", "@demo/backend", "auth:generate");
				expect(generate.status, generate.output).toBe(0);
				expect(generate.output).toContain("auth: the schema is up to date");
				expect(readFileSync(schemaFile, "utf8")).toBe(schema);
				const kept = (path: string) => {
					const before = existsSync(path)
						? readFileSync(path, "utf8")
						: undefined;
					return () => {
						if (before === undefined) rmSync(path, { force: true });
						else writeFileSync(path, before);
					};
				};
				const backendEnv = join(server, ".env");
				const backendLocal = join(server, ".env.local");
				const restoreBackendEnv = kept(backendEnv);
				const restoreBackendLocal = kept(backendLocal);
				try {
					writeFileSync(backendEnv, `AUTH_SECRET=${held}\n`);
					writeFileSync(backendLocal, `BETTER_AUTH_SECRETS=1:${held}\n`);
					const unread = pnpm("--filter", "@demo/backend", "auth:generate");
					expect(unread.status, unread.output).toBe(0);
					expect(unread.output).toContain("auth: the schema is up to date");
					expect(readFileSync(schemaFile, "utf8")).toBe(schema);
				} finally {
					restoreBackendEnv();
					restoreBackendLocal();
				}
				const rootEnv = join(root, ".env");
				const restoreRootEnv = kept(rootEnv);
				try {
					writeFileSync(rootEnv, `AUTH_SECRET=${held}\n`);
					const refused = pnpm("--filter", "@demo/backend", "auth:generate");
					expect(refused.status, refused.output).toBe(1);
					expect(refused.output).toContain("auth: AUTH_SECRET is set,");
					expect(
						refused.output
							.split("\n")
							.filter((line) => line.startsWith("    at ")),
					).toEqual([]);
					expect(refused.output).not.toContain("[#better-auth]");
					expect(refused.output).not.toContain(held);
				} finally {
					restoreRootEnv();
				}
				const restoreSchema = kept(schemaFile);
				try {
					writeFileSync(
						schemaFile,
						schema.replace("model User {\n", "model User {\n  tag String\n"),
					);
					const warned = pnpm("--filter", "@demo/backend", "auth:generate");
					expect(warned.status, warned.output).toBe(0);
					expect(warned.output).toContain(
						'auth: Column "tag" on table "User" is required but Better Auth never writes it',
					);
				} finally {
					restoreSchema();
				}
				const anchor = "// psytogen:models\n";
				const facts = join(temporary, "facts.prisma");
				writeFileSync(
					facts,
					schema.slice(0, schema.indexOf(anchor) + anchor.length),
				);
				const rendered = spawnSync(
					"pnpm",
					[
						...["exec", "prisma", "migrate", "diff", "--from-schema", facts],
						...["--to-schema", "prisma/schema.prisma", "--script"],
					],
					{ cwd: server, env, encoding: "utf8" },
				);
				expect(rendered.status, rendered.stderr).toBe(0);
				expect(framedMigration("00000000000001_auth", rendered.stdout)).toBe(
					readFileSync(
						join(server, "prisma/migrations/00000000000001_auth/migration.sql"),
						"utf8",
					),
				);

				const model = /^model Totals \{\n[^}]*\}\n\n/m;
				expect(schema).toMatch(model);
				const less = join(temporary, "less.prisma");
				writeFileSync(less, schema.replace(model, ""));
				const totals = spawnSync(
					"pnpm",
					[
						...["exec", "prisma", "migrate", "diff", "--from-schema", less],
						...["--to-schema", "prisma/schema.prisma", "--script"],
					],
					{ cwd: server, env, encoding: "utf8" },
				);
				expect(totals.status, totals.stderr).toBe(0);
				const stamped = readdirSync(join(server, "prisma/migrations")).filter(
					(name) => /^\d{14}_totals$/.test(name),
				);
				expect(stamped).toHaveLength(1);
				expect(framedMigration(`${stamped[0]}`, totals.stdout)).toBe(
					readFileSync(
						join(server, "prisma/migrations", `${stamped[0]}`, "migration.sql"),
						"utf8",
					),
				);

				const noteModel = /^model Note \{\n[^}]*\}\n\n/m;
				expect(schema).toMatch(noteModel);
				const lessNote = join(temporary, "less-note.prisma");
				writeFileSync(lessNote, schema.replace(noteModel, ""));
				const note = spawnSync(
					"pnpm",
					[
						...["exec", "prisma", "migrate", "diff", "--from-schema", lessNote],
						...["--to-schema", "prisma/schema.prisma", "--script"],
					],
					{ cwd: server, env, encoding: "utf8" },
				);
				expect(note.status, note.stderr).toBe(0);
				const noteStamped = readdirSync(
					join(server, "prisma/migrations"),
				).filter((name) => /^\d{14}_note$/.test(name));
				expect(noteStamped).toHaveLength(1);
				expect(framedMigration(`${noteStamped[0]}`, note.stdout)).toBe(
					readFileSync(
						join(
							server,
							"prisma/migrations",
							`${noteStamped[0]}`,
							"migration.sql",
						),
						"utf8",
					),
				);

				let lessAgents = schema;
				for (const name of ["Agents", "AgentTools", "AgentDelegates"]) {
					const block = new RegExp(`^model ${name} \\{\\n[^}]*\\}\\n\\n`, "m");
					expect(lessAgents).toMatch(block);
					lessAgents = lessAgents.replace(block, "");
				}
				const agentsLess = join(temporary, "less-agents.prisma");
				writeFileSync(agentsLess, lessAgents);
				const agents = spawnSync(
					"pnpm",
					[
						...[
							"exec",
							"prisma",
							"migrate",
							"diff",
							"--from-schema",
							agentsLess,
						],
						...["--to-schema", "prisma/schema.prisma", "--script"],
					],
					{ cwd: server, env, encoding: "utf8" },
				);
				expect(agents.status, agents.stderr).toBe(0);
				expect(agents.stdout.match(/FOREIGN KEY \("agent_id"\)/g)).toHaveLength(
					2,
				);
				expect(agents.stdout.match(/FOREIGN KEY/g)).toHaveLength(2);
				const agentsStamped = readdirSync(
					join(server, "prisma/migrations"),
				).filter((name) => /^\d{14}_agents$/.test(name));
				expect(agentsStamped).toHaveLength(1);
				expect(framedMigration(`${agentsStamped[0]}`, agents.stdout)).toBe(
					readFileSync(
						join(
							server,
							"prisma/migrations",
							`${agentsStamped[0]}`,
							"migration.sql",
						),
						"utf8",
					),
				);

				let lessCorpus = schema;
				for (const block of [
					/^model DocumentIndex \{\n[^}]*\}\n\n/m,
					/^(?:\/\/\/[^\n]*\n)*model DocumentChunk \{\n[^}]*\}\n\n/m,
				]) {
					expect(lessCorpus).toMatch(block);
					lessCorpus = lessCorpus.replace(block, "");
				}
				const corpusLess = join(temporary, "less-corpus.prisma");
				writeFileSync(corpusLess, lessCorpus);
				const corpus = spawnSync(
					"pnpm",
					[
						...[
							"exec",
							"prisma",
							"migrate",
							"diff",
							"--from-schema",
							corpusLess,
						],
						...["--to-schema", "prisma/schema.prisma", "--script"],
					],
					{ cwd: server, env, encoding: "utf8" },
				);
				expect(corpus.status, corpus.stderr).toBe(0);
				const corpusStamped = readdirSync(join(server, "prisma/migrations"))
					.filter((name) => /^\d{14}_document_(index|chunk)$/.test(name))
					.sort();
				expect(corpusStamped.map((name) => name.slice(15))).toEqual([
					"document_index",
					"document_chunk",
				]);
				expect(framedMigration(`${corpusStamped[0]}`, corpus.stdout)).toBe(
					readFileSync(
						join(
							server,
							"prisma/migrations",
							`${corpusStamped[0]}`,
							"migration.sql",
						),
						"utf8",
					),
				);
			},
			KIND_MS,
		);

		step(
			"typecheck exits 0, run through a linked path",
			() => {
				const linked = join(scratch, `${kind}-linked`);
				symlinkSync(root, linked);
				const typecheck = run(linked, "pnpm", ["typecheck"], {
					...env,
					PWD: linked,
				});
				expect(typecheck.status, typecheck.output).toBe(0);
				expect(typecheck.output).not.toContain("error TS");
			},
			KIND_MS,
		);

		step(
			"test:unit exits 0, every test file collected and passed, none skipped",
			() => {
				expectHistories(root, ["fulfil", "triage"], env);
				const unit = pnpm("test:unit");
				expect(unit.status, unit.output).toBe(0);
				expectAllPassed(unit.output, root);
			},
			KIND_MS,
		);

		step(
			"lint exits 0, no fix and no warning",
			() => {
				expectLintClean(pnpm("lint"));
			},
			KIND_MS,
		);

		step(
			"psytogen check exits 0, every line as EXPECTED holds it",
			() => {
				const check = pnpm("psytogen", "check");
				expectCheckLines(check, kind);
			},
			KIND_MS,
		);

		step(
			"test:live with no key writes one line and exits 1, calling nothing",
			() => {
				expectLiveRefused(root, env);
			},
			KIND_MS,
		);

		step(
			"psytogen map writes its JSON and its page, and the map holds what the adds wrote: the configuration, the ports, templates and gateways, the map's model and its layout in bands and in rings, the services, flows, imports, writes, reads and access, the gate, the services it leaves open and the flow the worker begins, the agent types, the caps and Psytogen's versions",
			() => {
				const mapped = pnpm(
					"psytogen",
					"map",
					"--format",
					"json",
					"--out",
					"map.json",
				);
				expect(mapped.status, mapped.output).toBe(0);
				const page = pnpm(
					"psytogen",
					"map",
					"--format",
					"html",
					"--out",
					"map.html",
				);
				expect(page.status, page.output).toBe(0);
				const read = JSON.parse(
					readFileSync(join(root, "map.json"), "utf8"),
				) as {
					modules: {
						name: string;
						gate?: string;
						imports?: string[];
						ports?: {
							name: string;
							variable?: string;
							adapters?: { name: string; runs: string[] }[];
						}[];
						templates?: { name: string; slots?: string[] }[];
						gateways?: { name: string; config?: string[] }[];
						services?: {
							name: string;
							module: string;
							steps?: { kind: string }[];
							admits?: string;
							gate?: string;
							reads?: string[];
							writes?: string[];
							sends?: string[];
							tool?: string;
						}[];
						flows?: {
							name: string;
							steps?: { kind: string }[];
							[field: string]: unknown;
						}[];
						repositories?: {
							name: string;
							writes?: string[];
							reads?: string[];
							staged?: string[];
						}[];
						commands?: {
							name: string;
							offers?: string;
							needs?: string[];
						}[];
						surfaces: {
							name: string;
							binding?: string;
							offers?: string;
							writes?: string[];
							reads?: string[];
							access?: string;
							approval?: boolean;
						}[];
					}[];
					config?: { name: string; secret: boolean; readBy: string[] }[];
					limits?: Record<string, number | string>;
					psytogen?: Record<string, string>;
				};
				const secrets = [
					"BACKUP_KEY",
					"BACKUP_KEY_BEFORE",
					"DATABASE_URL",
					"BETTER_AUTH_SECRET",
					"GOOGLE_GENERATIVE_AI_API_KEY",
					"ORDER_SMS_WEBHOOK_SECRET",
					"ORDER_WIKI_MCP_TOKEN",
					"ORDER_WIKI_MCP_URL",
					"OTEL_EXPORTER_OTLP_HEADERS",
					"RESEND_API_KEY",
					"S3_SECRET_ACCESS_KEY",
					"XAI_API_KEY",
				];
				expect(
					read.config
						?.filter((v) => v.secret)
						.map((v) => v.name)
						.sort(),
				).toEqual([...secrets].sort());
				const imports = Object.fromEntries(
					read.modules.map((each) => [each.name, each.imports]),
				);
				expect(
					read.modules.flatMap((m) =>
						(m.ports ?? []).map((p) => [
							m.name,
							p.name,
							p.variable,
							(p.adapters ?? []).map((a) => [a.name, a.runs.length]),
						]),
					),
				).toEqual([
					[
						"Auth",
						"mail",
						"AUTH_MAIL",
						[
							["development", 1],
							["resend", 1],
						],
					],
					["Backup", "backup", "BACKUP", [["store", 1]]],
					["Deploy", "deploy", "DEPLOY", [["railway", 1]]],
					[
						"Order",
						"payments",
						"ORDER_PAYMENTS",
						[
							["card", 1],
							["development", 1],
						],
					],
					["Models", "embedding", undefined, [["google", 1]]],
					[
						"Models",
						"model",
						undefined,
						[
							["google", 1],
							["xai", 1],
						],
					],
				]);
				expect(
					read.modules.flatMap((m) =>
						(m.templates ?? []).map((t) => [m.name, t.name, t.slots]),
					),
				).toEqual([["Order", "welcome", ["name"]]]);
				const S3 = [
					"S3_ACCESS_KEY_ID",
					"S3_BUCKET",
					"S3_ENDPOINT",
					"S3_REGION",
					"S3_SECRET_ACCESS_KEY",
				];
				const KEYS = ["BACKUP_KEY", "BACKUP_KEY_BEFORE"];
				const BACKUPS = ["BACKUP", ...KEYS, "DATABASE_URL"];
				expect(
					read.modules.flatMap((m) =>
						(m.gateways ?? []).map((g) => [
							`${m.name}.${g.name}`,
							g.config ?? [],
						]),
					),
				).toEqual([
					["Agent.unanswered", []],
					["Auth.credential", []],
					["Auth.mail", ["AUTH_MAIL", "MAIL_FROM", "RESEND_API_KEY"]],
					["Backup.copiesLate", BACKUPS],
					["Backup.copyAt", BACKUPS],
					["Backup.keepSchedule", BACKUPS],
					["Backup.listCopies", BACKUPS],
					["Backup.restoreCopy", BACKUPS],
					["Backup.takeCopy", BACKUPS],
					["Backup.place", ["DATABASE_URL"]],
					["Backup.exportRemembered", [...KEYS, ...S3]],
					["Backup.forgetNotes", [...KEYS, ...S3]],
					["Backup.notesSince", [...KEYS, ...S3]],
					["Backup.rememberErased", [...KEYS, ...S3]],
					["Backup.rememberRequest", [...KEYS, ...S3]],
					["Backup.rememberWaiting", [...KEYS, ...S3]],
					["Backup.settle", ["DATABASE_URL"]],
					["Deploy.missingOnHost", ["DEPLOY"]],
					["Deploy.openShell", ["DEPLOY"]],
					["Deploy.prepareHost", ["DEPLOY"]],
					["Deploy.putLive", ["DEPLOY"]],
					["Deploy.readLog", ["DEPLOY"]],
					["Deploy.rollout", ["DEPLOY"]],
					["Files.erase", S3],
					["Files.eraseFiles", []],
					["Files.exportFiles", ["BETTER_AUTH_URL", ...S3]],
					["Files.opened", S3],
					["Files.put", S3],
					["Files.read", S3],
					["Files.stored", S3],
					[
						"Journal.telemetry",
						[
							"OTEL_EXPORTER_OTLP_ENDPOINT",
							"OTEL_EXPORTER_OTLP_HEADERS",
							"OTEL_EXPORTER_OTLP_TRACES_ENDPOINT",
							"OTEL_TRACES_SAMPLER_ARG",
						],
					],
					...(kind === "ssr" ? [["Order.origin", ["SITE_ORIGIN"]]] : []),
					["Order.payments", ["ORDER_PAYMENTS"]],
					["Order.rates", []],
					["Order.sms", ["ORDER_SMS_WEBHOOK_SECRET"]],
					["Order.wiki", ["ORDER_WIKI_MCP_TOKEN", "ORDER_WIKI_MCP_URL"]],
					["Models.embed", ["GOOGLE_GENERATIVE_AI_API_KEY"]],
				]);
				const map = JSON.parse(
					readFileSync(join(root, "map.json"), "utf8"),
				) as Manifest;
				const drawn = mapModel(map);
				const cards = new Set(drawn.cards.map((c) => c.id));
				expect({
					lanes: drawn.lanes.map((l) => l.title),
					cards: drawn.cards.length,
					connectors: drawn.connectors.length,
					unplaced: drawn.unplaced,
					unjoined: drawn.unjoined,
					undrawnImports: drawn.undrawnImports.map(
						(u) => `${u.from} imports ${u.to}`,
					),
					loose: drawn.connectors.filter(
						(c) => !cards.has(c.from) || !cards.has(c.to),
					),
					unused: drawn.cards.filter((c) => c.unused).map((c) => c.id),
					systems: drawn.groups
						.filter((g) => g.kind === "system" || g.kind === "unnamed")
						.map((g) => [
							g.title,
							...drawn.cards.filter((c) => c.group === g.id).map((c) => c.id),
						]),
				}).toEqual({
					lanes: [
						"Acceptance",
						"Agent",
						"Auth",
						"Backup",
						"Deploy",
						"Document",
						"Erasure",
						"Files",
						"Journal",
						"Memory",
						"Order",
						"Policies",
						"Tool",
						"Platform",
					],
					cards: kind === "ssr" ? 493 : 472,
					connectors: kind === "ssr" ? 1338 : 1271,
					unplaced: [],
					unjoined: [],
					undrawnImports: [
						...["Acceptance imports Journal", "Acceptance imports Policies"],
						"Auth imports Database",
						...["Backup imports Files", "Backup imports Procedures"],
						"Deploy imports Procedures",
						...["Erasure imports Acceptance", "Erasure imports Files"],
						...["Erasure imports Journal", "Erasure imports Order"],
						"Files imports Auth",
						...["Files imports Journal", "Files imports Procedures"],
						"Journal imports Procedures",
						...["Memory imports Journal", "Memory imports Models"],
						"Memory imports Procedures",
						...(kind === "ssr" ? ["Order imports Purge"] : []),
						kind === "ssr"
							? "AdminClient imports Trpc"
							: "WebClient imports Trpc",
						"Mcp imports Auth",
						"Trpc imports Backup",
						"Trpc imports Deploy",
						"Trpc imports Files",
						"Trpc imports Memory",
						"Worker imports Auth",
						"Worker imports Backup",
						"Worker imports Erasure",
						"Worker imports Files",
						"Worker imports Journal",
						"Worker imports Policies",
						"Worker imports Tool",
					],
					loose: [],
					unused: ["gateway:Files.read", "gateway:Order.rates"],
					systems: [
						["a rates API", "gateway:Order.rates"],
						["a wiki's MCP server", "gateway:Order.wiki"],
						["an SMS API", "gateway:Order.sms"],
						[
							"object storage",
							"gateway:Backup.exportRemembered",
							"gateway:Backup.forgetNotes",
							"gateway:Backup.notesSince",
							"gateway:Backup.rememberErased",
							"gateway:Backup.rememberRequest",
							"gateway:Backup.rememberWaiting",
							"gateway:Files.erase",
							"gateway:Files.eraseFiles",
							"gateway:Files.exportFiles",
							"gateway:Files.opened",
							"gateway:Files.put",
							"gateway:Files.read",
							"gateway:Files.stored",
						],
						[
							"the backup port's adapters",
							"gateway:Backup.copiesLate",
							"gateway:Backup.copyAt",
							"gateway:Backup.keepSchedule",
							"gateway:Backup.listCopies",
							"gateway:Backup.restoreCopy",
							"gateway:Backup.takeCopy",
						],
						[
							"the database server",
							"gateway:Backup.place",
							"gateway:Backup.settle",
						],
						[
							"the deploy port's adapters",
							"gateway:Deploy.missingOnHost",
							"gateway:Deploy.openShell",
							"gateway:Deploy.prepareHost",
							"gateway:Deploy.putLive",
							"gateway:Deploy.readLog",
							"gateway:Deploy.rollout",
						],
						["the embedding model", "gateway:Models.embed"],
						...(kind === "ssr"
							? [["the environment", "gateway:Order.origin"]]
							: []),
						["the mail port's adapters", "gateway:Auth.mail"],
						["the metrics and traces collector", "gateway:Journal.telemetry"],
						["the payments port's adapters", "gateway:Order.payments"],
						["the server's log", "gateway:Agent.unanswered"],
						["the sign-in library", "gateway:Auth.credential"],
					],
				});
				const signIn = ["GET /api/auth/*", "POST /api/auth/*"];
				const streams = (flow: string, ...more: string[]) =>
					["Follow", ...more, "Signal", "Start"].map(
						(p) => `order.${flow}${p}`,
					);
				const shows = ["order.follow", "order.get"];
				const asks = [
					...signIn,
					"acceptance.accept",
					"acceptance.owed",
					"erasure.ask",
					"erasure.cancel",
				];
				const mine = [
					"acceptance.accept",
					"acceptance.owed",
					"acceptance.withdraw",
					"erasure.ask",
					"erasure.asked",
					"erasure.cancel",
					"erasure.exported",
				];
				const calls: [string, string[]][] = [
					["web.home", kind === "ssr" ? ["auth.me"] : []],
					["web.accept", asks],
					["web.myData", mine],
					["web.signIn", signIn],
					["web.signUp", signIn],
					["web.verifyEmail", signIn],
					["web.resetPassword", signIn],
					["web.chat", streams("fulfil")],
					[
						"web.talk",
						[
							"POST /api/files",
							...["agent.available", "agent.send", "auth.answer", "auth.inbox"],
							...["auth.markRead", "auth.waiting"],
							...streams("triage", "Send"),
						],
					],
					["web.order", shows],
					["web.about", []],
					["web.terms", ["policies.read"]],
					...(kind === "ssr"
						? ([
								["admin.home", []],
								["admin.accept", asks],
								["admin.myData", mine],
								["admin.signIn", signIn],
								["admin.signUp", signIn],
								["admin.verifyEmail", signIn],
								["admin.resetPassword", signIn],
								["admin.orders", shows],
							] as [string, string[]][])
						: []),
				];
				expect(
					map.clients.flatMap((c) =>
						c.pages.map((p) => {
							const from = `page:${c.name}.${p.name}`;
							return [
								`${c.name}.${p.name}`,
								p.calls,
								drawn.connectors
									.filter((x) => x.kind === "calls-in" && x.from === from)
									.map((x) => x.to),
							];
						}),
					),
				).toEqual(
					calls.map(([page, surfaces]) => [
						page,
						surfaces,
						surfaces.map(
							(s) =>
								`surface:${s.startsWith("order.") ? "Order" : s.startsWith("agent.") ? "Agent" : s === "POST /api/files" ? "Files" : s.startsWith("policies.") ? "Policies" : s.startsWith("acceptance.") ? "Acceptance" : s.startsWith("erasure.") ? "Erasure" : "Auth"}.${s}`,
						),
					]),
				);
				expect(
					ARRANGEMENTS.map((arrangement) => {
						const layout = routeMap(drawn, placeMap(drawn, arrangement));
						return {
							arrangement,
							bounds: layout.bounds,
							placed: layout.cards.length,
							routed: layout.routes.length,
							found: CONNECTORS.styles.flatMap(({ style }) =>
								Object.entries(layoutProblems(drawn, layout, style).found)
									.filter(([, named]) => named.length > 0)
									.map(([problem, named]) => [style, problem, named]),
							),
						};
					}),
				).toEqual([
					{
						arrangement: "bands",
						bounds: { x: 0, y: 0, w: 5244, h: kind === "ssr" ? 2177 : 2047 },
						placed: kind === "ssr" ? 493 : 472,
						routed: kind === "ssr" ? 1338 : 1271,
						found: [],
					},
					{
						arrangement: "rings",
						bounds:
							kind === "ssr"
								? { x: -2319.9, y: -2319.9, w: 4639.7, h: 4639.7 }
								: { x: -2305.9, y: -2305.9, w: 4611.7, h: 4611.7 },
						placed: kind === "ssr" ? 493 : 472,
						routed: kind === "ssr" ? 1338 : 1271,
						found: [],
					},
				]);
				expect(
					flowsOf(map).map((flow) => {
						const diagram = flowDiagram(flow);
						return [
							flow.name,
							JSON.stringify(flowDiagram(flow)) === JSON.stringify(diagram),
							diagramProblems(flow, diagram),
						];
					}),
				).toEqual(
					[
						"Backup.schedule",
						"Document.answer",
						"Document.bench",
						"Document.ingest",
						"Erasure.walk",
						"Order.fulfil",
						"Order.noted",
						"Order.triage",
						"Tool.helper",
					].map((name) => [name, true, []]),
				);
				rmSync(join(root, "map.json"));
				const services = read.modules.flatMap((m) =>
					(m.services ?? []).map((v) => ({ id: `${m.name}.${v.name}`, ...v })),
				);
				expect({
					gates: read.modules.flatMap((m) => m.gate ?? []),
					open: services
						.filter((v) => v.gate === "open")
						.map((v) => v.id)
						.sort(),
					unsaid: services.filter((v) => v.gate === undefined).map((v) => v.id),
					standing: read.modules
						.flatMap((m) => m.flows ?? [])
						.filter((f) => f.standing === true)
						.map((f) => f.name),
				}).toEqual({
					gates: ["backend/src/modules/Acceptance/gate.ts"],
					open: [
						"Acceptance.accept",
						"Acceptance.owed",
						"Acceptance.withdraw",
						"Auth.me",
						"Erasure.ask",
						"Erasure.asked",
						"Erasure.cancel",
						"Erasure.exported",
						"Files.open",
						"Policies.read",
					],
					unsaid: [],
					standing: ["Backup.schedule", "Erasure.walk"],
				});
				expect(services.length).toBeGreaterThan(0);
				expect(
					services
						.filter((each) => each.sends !== undefined)
						.map((each) => [each.id, each.sends, each.tool]),
				).toEqual([
					["Auth.sendMail", ["Auth.mail"], undefined],
					["Deploy.live", ["Deploy.putLive"], undefined],
					["Deploy.prepare", ["Deploy.prepareHost"], undefined],
					["Deploy.shell", ["Deploy.openShell"], undefined],
					["Order.wikiSearchPages", ["Order.wiki"], "search_pages"],
				]);
				expect(
					services.find((each) => each.id === "Auth.setRole"),
				).toMatchObject({
					admits: "role:admin",
					reads: ["session", "user"],
					writes: ["user"],
				});
				expect(
					services.find((each) => each.id === "Auth.provision"),
				).toMatchObject({
					admits: "anyone",
					reads: ["account", "apiKey", "session", "user"],
					writes: ["account", "user"],
					gateways: ["Auth.credential"],
				});
				expect(
					read.modules
						.find((each) => each.name === "Auth")
						?.repositories?.find((each) => each.name === "setRoleOf"),
				).toMatchObject({ writes: ["user"], staged: ["user"] });
				expect(
					read.modules
						.find((each) => each.name === "Auth")
						?.repositories?.find((each) => each.name === "addUser"),
				).toMatchObject({
					writes: ["account", "user"],
					staged: ["account", "user"],
				});
				const order = read.modules.find(
					(each) => each.name === "Order",
				)?.repositories;
				expect(
					["insertNote", "rebuildOf", "append"].map(
						(name) => order?.find((each) => each.name === name)?.staged,
					),
				).toEqual([["note"], undefined, ["Order"]]);
				expect(order?.find((each) => each.name === "rebuildOf")?.reads).toEqual(
					["Order"],
				);
				expect(
					services
						.filter(
							(v) =>
								v.steps === undefined ||
								(v.steps.length === 1 && v.steps[0]?.kind === "unread"),
						)
						.map((v) => v.id),
				).toEqual([]);
				const flows = read.modules.flatMap((m) => m.flows ?? []);
				expect(flows.map((f) => f.name).sort()).toEqual([
					"Backup.schedule",
					"Document.answer",
					"Document.bench",
					"Document.ingest",
					"Erasure.walk",
					"Order.fulfil",
					"Order.noted",
					"Order.triage",
					"Tool.helper",
				]);
				expect(
					Object.fromEntries(flows.map((f) => [f.name, f.version ?? null])),
				).toEqual({
					"Backup.schedule": "1",
					"Document.answer": "1",
					"Document.bench": "1",
					"Document.ingest": "1",
					"Erasure.walk": "3",
					"Order.fulfil": "1",
					"Order.noted": "1",
					"Order.triage": null,
					"Tool.helper": null,
				});
				expect(
					flows.filter((f) => f.on !== undefined).map((f) => [f.name, f.on]),
				).toEqual([["Order.noted", ["OrderCreated", "message_received"]]]);
				expect(
					flows
						.filter(
							(f) =>
								f.steps === undefined ||
								(f.steps.length === 1 && f.steps[0]?.kind === "unread"),
						)
						.map((f) => f.name),
				).toEqual([]);
				const serverImports = [
					"Auth",
					"Backup",
					"Csp",
					"Database",
					"Env",
					"Files",
					"Journal",
					"Mcp",
					"Models",
					"Offers",
					"Order",
					"Procedures",
					"Trpc",
					"WebClient",
					"Worker",
				];
				if (kind === "ssr") serverImports.unshift("AdminClient");
				expect(imports).toEqual({
					Acceptance: [
						"Command",
						"Journal",
						"Offers",
						"Policies",
						"Procedures",
					],
					Agent: [
						"Command",
						"Files",
						"Journal",
						"Models",
						"Offers",
						"Procedures",
					],
					Auth: [
						"Command",
						"Database",
						"Env",
						"Journal",
						"Offers",
						"Procedures",
					],
					Backup: ["Command", "Env", "Files", "Procedures"],
					Deploy: ["Command", "Env", "Procedures"],
					Document: [
						"Auth",
						"Command",
						"Journal",
						"Models",
						"Offers",
						"Procedures",
					],
					Journal: ["Command", "Env", "Offers", "Pages", "Procedures"],
					Order: [
						"Agent",
						"Auth",
						"Command",
						"Env",
						"Files",
						"Journal",
						"Memory",
						"Models",
						"Offers",
						"Pages",
						"Procedures",
						...(kind === "ssr" ? ["Purge"] : []),
						"Tool",
					],
					Command: [],
					Csp: [],
					Database: ["Env"],
					Models: ["Env"],
					Offers: ["Procedures"],
					Env: [],
					Erasure: [
						"Acceptance",
						"Auth",
						"Backup",
						"Command",
						"Files",
						"Journal",
						"Offers",
						"Order",
						"Procedures",
					],
					Files: ["Auth", "Env", "Journal", "Offers", "Procedures"],
					Pages: ["Paths"],
					Policies: ["Offers", "Procedures"],
					Paths: [],
					Procedures: ["Env"],
					...(kind === "ssr" ? { Purge: [] } : {}),
					Router: ["Trpc"],
					CommandRunner: [
						"Acceptance",
						"Agent",
						"Auth",
						"Backup",
						"Command",
						"Database",
						"Deploy",
						"Document",
						"Env",
						"Erasure",
						"Journal",
						"Memory",
						"Offers",
						"Order",
						"Tool",
						"Worker",
					],
					Mcp: ["Auth", "Offers", "Order", "Procedures"],
					Memory: ["Command", "Journal", "Models", "Procedures"],
					Tool: [
						"Agent",
						"Auth",
						"Command",
						"Files",
						"Journal",
						"Memory",
						"Models",
						"Offers",
						"Pages",
						"Procedures",
					],
					Trpc: [
						"Acceptance",
						"Agent",
						"Auth",
						"Backup",
						"Deploy",
						"Document",
						"Erasure",
						"Files",
						"Memory",
						"Order",
						"Policies",
						"Procedures",
						"Tool",
					],
					WebClient:
						kind === "ssr"
							? ["Csp", "Env", "Offers", "Procedures", "Trpc"]
							: ["Env", "Trpc"],
					...(kind === "ssr" ? { AdminClient: ["Env", "Trpc"] } : {}),
					Server: serverImports,
					Worker: [
						"Acceptance",
						"Agent",
						"Auth",
						"Backup",
						"Document",
						"Env",
						"Erasure",
						"Files",
						"Journal",
						"Memory",
						"Offers",
						"Order",
						"Policies",
						"Tool",
					],
				});
				const writes = Object.fromEntries(
					read.modules.flatMap((each) =>
						each.surfaces.map((s) => [s.name, s.writes]),
					),
				);
				expect(
					Object.keys(writes).filter((name) => writes[name] === undefined),
				).toEqual([]);
				expect(
					["agent.configure", "agent.retire", "agent.list"].map(
						(name) => writes[name],
					),
				).toEqual([["Agent"], ["Agent"], []]);
				expect(
					["GET /api/auth/*", "POST /api/auth/*"].map((name) => writes[name]),
				).toEqual(
					Array(2).fill([
						"account",
						"apiKey",
						"session",
						"user",
						"verification",
					]),
				);
				expect(
					[
						"order.fulfilStart",
						"order.triageStart",
						"document.ingestStart",
						"document.answerStart",
						"document.benchStart",
					].map((name) => writes[name]),
				).toEqual([
					["Order", "facts"],
					["facts"],
					["Document", "facts"],
					["facts"],
					["facts"],
				]);
				expect(
					[
						"order.smsSend",
						"order.smsOutbox",
						"POST /order/sms",
						"order.triageSend",
					].map((name) => writes[name]),
				).toEqual([["facts"], [], ["facts"], ["facts"]]);
				const offers = Object.fromEntries(
					read.modules.flatMap((each) =>
						each.surfaces.map((s) => [s.name, s.offers]),
					),
				);
				const signals = [
					["document", "Document", "answer"],
					["document", "Document", "bench"],
					["document", "Document", "ingest"],
					["order", "Order", "fulfil"],
					["order", "Order", "triage"],
				] as const;
				expect(
					signals.map(([key, , flow]) => [
						offers[`${key}.${flow}Signal`],
						writes[`${key}.${flow}Signal`],
					]),
				).toEqual(
					signals.map(([, module, flow]) => [
						`${module}.${flow}Signal`,
						["facts"],
					]),
				);
				expect(
					signals.map(([key, , flow]) => [
						offers[`${key}.${flow}Follow`],
						writes[`${key}.${flow}Follow`],
					]),
				).toEqual(
					signals.map(([, module, flow]) => [`${module}.${flow}Follow`, []]),
				);
				const reads = Object.fromEntries(
					read.modules.flatMap((each) =>
						each.surfaces.map((s) => [s.name, s.reads]),
					),
				);
				const flowReads = (module: string, entity: string, flow: string) => ({
					[`${module}.${flow}Follow`]: [entity],
					[`${module}.${flow}Signal`]: [entity],
					[`${module}.${flow}List`]: [entity],
					[`${module}.${flow}Start`]: [],
				});
				const auth = ["account", "apiKey", "session", "user", "verification"];
				expect(reads).toEqual({
					"GET /api/auth/*": auth,
					"POST /api/auth/*": auth,
					"GET /health": [],
					"auth.me": ["user"],
					"auth.answer": ["facts"],
					"auth.inbox": ["facts"],
					"auth.markRead": ["facts"],
					"auth.waiting": ["facts"],
					"auth.setRole": ["session", "user"],
					"GET /api/files/:sha256": [],
					"POST /api/files": [],
					"POST /auth/changeRole": ["session", "user"],
					"GET /ping": [],
					"acceptance.accept": ["Acceptance"],
					"acceptance.acceptancesList": ["acceptances"],
					"acceptance.owed": ["acceptances"],
					"acceptance.withdraw": ["Acceptance"],
					"erasure.erasePerson": [
						"Acceptance",
						"apiKey",
						"erasure_request",
						"note",
						"session",
						"user",
					],
					"erasure.ask": ["erasure_request"],
					"erasure.asked": ["erasure_request"],
					"erasure.cancel": ["erasure_request"],
					"erasure.requestsList": ["erasure_request"],
					...Object.fromEntries(
						["erasure.exported", "erasure.exportPerson"].map((name) => [
							name,
							[
								"Acceptance",
								"apiKey",
								"erasure_remainder",
								"erasure_request",
								"facts",
								"note",
								"session",
								"user",
							],
						]),
					),
					"agent.available": ["Agent", "agents"],
					"agent.configure": ["Agent"],
					"agent.follow": ["Agent"],
					"agent.get": ["Agent"],
					"agent.list": ["agents"],
					"agent.retire": ["Agent"],
					"agent.send": ["Agent"],
					"document.follow": ["Document"],
					"document.get": ["Document"],
					"document.list": ["Document", "documentIndex"],
					"document.replace": ["Document"],
					"document.withdraw": ["Document"],
					...flowReads("document", "Document", "answer"),
					"document.answerStart": ["Document"],
					...flowReads("document", "Document", "bench"),
					"document.benchStart": ["Document"],
					...flowReads("document", "Document", "ingest"),
					"document.ingestStart": ["Document"],
					"order.addNote": [],
					"order.follow": ["Order"],
					"order.get": ["Order"],
					"order.list": [],
					"order.totalsList": ["totals"],
					"order.selectList": ["select"],
					"POST /order/paid": [],
					"PUT /order/amend": [],
					"PATCH /order/touch": [],
					"DELETE /order/drop": [],
					"order.mark": [],
					"order.tick": [],
					"policies.read": [],
					"order.audit": [],
					"order.smsSend": [],
					"order.smsOutbox": ["facts"],
					"POST /order/sms": [],
					...(kind === "ssr"
						? {
								"GET /sitemap.xml": [],
								"GET /sitemaps/:file": [],
								"GET /robots.txt": [],
								"GET /rss.xml": [],
							}
						: {}),
					...flowReads("order", "Order", "fulfil"),
					"order.fulfilStart": ["Order"],
					...flowReads("order", "Order", "triage"),
					"order.triageStart": ["Agent", "Order"],
					"order.triageSend": ["Order"],
					"order.triageRun": ["Agent", "Order"],
					"order.triageStop": ["Order"],
					"order.triageResume": ["Order"],
					order_lookup: [],
					order_lookupAdmin: [],
					"tool.helperStart": ["Agent"],
					"tool.helperFollow": ["facts"],
					"tool.helperSignal": ["facts"],
					"tool.helperList": ["facts"],
					"tool.helperSend": ["facts"],
					"tool.helperRun": ["Agent", "facts"],
					"tool.helperStop": ["facts"],
					"tool.helperResume": ["facts"],
					"POST /mcp": [],
				});
				const access = Object.fromEntries(
					read.modules.flatMap((each) =>
						each.surfaces.map((s) => [s.name, s.access]),
					),
				);
				expect(
					[
						"order_lookup",
						"order_lookupAdmin",
						"POST /order/paid",
						"POST /order/sms",
						"PUT /order/amend",
						"PATCH /order/touch",
						"order.mark",
						"order.audit",
					].map((name) => access[name]),
				).toEqual([
					"signed-in",
					"signed-in",
					"signed-in",
					"anyone",
					"anyone",
					"signed-in",
					"signed-in",
					"signed-in",
				]);
				expect(
					Object.fromEntries(
						read.modules.flatMap((each) =>
							each.surfaces
								.filter((s) => s.binding === "mcp")
								.map((s) => [s.name, s.approval]),
						),
					),
				).toEqual({ order_lookup: true, order_lookupAdmin: true });
				expect(
					[
						...["configure", "retire", "list", "get", "follow"].map(
							(name) => `agent.${name}`,
						),
						"auth.answer",
						"auth.inbox",
						"auth.markRead",
						"auth.waiting",
					].map((name) => access[name]),
				).toEqual(Array(9).fill("signed-in"));
				expect(
					Object.fromEntries(
						read.modules.flatMap((each) =>
							(each.services ?? []).map((s) => [
								`${s.module}.${s.name}`,
								s.admits,
							]),
						),
					),
				).toEqual({
					...Object.fromEntries(
						["configure", "follow", "get", "list", "retire"].map((name) => [
							`Agent.${name}`,
							kind === "ssr" ? "signed-in" : "role:admin",
						]),
					),
					"Acceptance.accept": "signed-in",
					"Acceptance.acceptancesList": "role:admin",
					"Acceptance.owed": "signed-in",
					"Acceptance.rebuild": "role:admin",
					"Acceptance.withdraw": "signed-in",
					"Erasure.ask": "signed-in",
					"Erasure.asked": "signed-in",
					"Erasure.cancel": "signed-in",
					"Erasure.due": "no one",
					"Erasure.eraseAgain": "no one",
					"Erasure.erasePerson": "role:admin",
					"Erasure.eraseRequested": "no one",
					"Erasure.eraseRestored": "no one",
					"Erasure.exportPerson": "role:admin",
					"Erasure.exported": "signed-in",
					"Erasure.keep": "no one",
					"Erasure.requestsList": "role:admin",
					"Agent.available": "listed callers",
					"Agent.rebuild": "role:admin",
					"Agent.send": "listed callers",
					"Agent.talk": "listed callers",
					"Auth.answer": "signed-in",
					"Auth.endAccess": "anyone",
					"Auth.inbox": "signed-in",
					"Auth.issueKey": "owner",
					"Auth.listKeys": "owner or role:admin",
					"Auth.markActive": "signed-in",
					"Auth.markRead": "signed-in",
					"Auth.me": "signed-in",
					"Auth.provision": "anyone",
					"Auth.revokeKey": "owner or role:admin",
					"Auth.sendMail": "anyone",
					"Auth.setRole": "role:admin",
					"Auth.users": "role:admin",
					"Auth.waiting": "signed-in",
					"Backup.list": "no one",
					"Backup.restore": "no one",
					"Backup.round": "no one",
					"Backup.take": "no one",
					"Deploy.live": "no one",
					"Deploy.logs": "no one",
					"Deploy.missing": "no one",
					"Deploy.prepare": "no one",
					"Deploy.shell": "no one",
					"Document.add": "signed-in",
					"Document.answerFollow": "starter or role:admin",
					"Document.answerList": "starter or role:admin",
					"Document.answerSignal": "custom rule",
					"Document.answerStart": "owner or role:admin",
					"Document.benchFollow": "starter or role:admin",
					"Document.benchList": "starter or role:admin",
					"Document.benchSignal": "custom rule",
					"Document.benchStart": "owner or role:admin",
					"Document.follow": "owner or role:admin",
					"Document.get": "owner or role:admin",
					"Document.ingestFollow": "starter or role:admin",
					"Document.ingestList": "starter or role:admin",
					"Document.ingestSignal": "custom rule",
					"Document.list": "owner or role:admin",
					"Document.query": "owner or role:admin",
					"Document.rebuild": "role:admin",
					"Document.replace": "owner or role:admin",
					"Document.search": "owner or role:admin",
					"Document.withdraw": "owner or role:admin",
					"Files.held": "signed-in",
					"Files.open": "signed-in",
					"Files.upload": "signed-in",
					"Journal.health": "anyone",
					"Journal.signal": "custom rule",
					"Memory.rebuild": "role:admin",
					"Order.addNote": "role:admin",
					"Order.amend": "anyone",
					"Order.audit": "role:auditor",
					"Order.drop": "anyone",
					...(kind === "ssr"
						? {
								"Order.entries": "anyone",
								"Order.feed": "anyone",
								"Order.robots": "anyone",
								"Order.sitemap": "anyone",
								"Order.sitemapFile": "anyone",
							}
						: {}),
					"Order.follow": "owner or role:admin",
					"Order.fulfilFollow": "starter or role:admin",
					"Order.fulfilList": "starter or role:admin",
					"Order.fulfilSignal": "custom rule",
					"Order.fulfilStart": "anyone",
					"Order.get": "owner or role:admin",
					"Order.hello": "anyone",
					"Order.list": "anyone",
					"Order.lookupAdmin": "role:admin",
					"Order.make": "anyone",
					"Order.mark": "anyone",
					"Order.notedTake": "anyone",
					"Order.paid": "anyone",
					"Order.ping": "anyone",
					"Order.rebuild": "role:admin",
					"Order.refund": "anyone",
					"Order.selectList": "role:admin",
					"Order.smsOutbox": "signed-in",
					"Order.smsReceive": "anyone",
					"Order.smsSend": "signed-in",
					"Order.tick": "anyone",
					"Order.totalsList": "role:admin",
					"Order.touch": "role:auditor",
					"Order.triageFollow": "starter or role:admin",
					"Order.triageList": "starter or role:admin",
					"Order.triageResume": "role:admin",
					"Order.triageRun": "role:admin",
					"Order.triageSend": "starter",
					"Order.triageSignal": "custom rule",
					"Order.wikiSearchPages": "signed-in",
					"Policies.read": "anyone",
					"Order.triageStart": "custom rule",
					"Order.triageStop": "role:admin",
					"Tool.helperFollow": "starter or role:admin",
					"Tool.helperList": "starter or role:admin",
					"Tool.helperResume": "role:admin",
					"Tool.helperRun": "role:admin",
					"Tool.helperSend": "starter",
					"Tool.helperSignal": "custom rule",
					"Tool.helperStart": "listed callers",
					"Tool.helperStop": "role:admin",
					"Tool.inspect": "role:reviewer",
				});
				expect(
					services
						.filter(
							(each) =>
								each.admits === "anyone" &&
								(each.steps ?? []).some((step) => step.kind === "caller") &&
								!(each.steps ?? []).some((step) => step.kind === "rule"),
						)
						.map((each) => each.id),
				).toEqual([]);
				const triage = read.modules
					.flatMap((each) => each.flows ?? [])
					.find((each) => each.name === "Order.triage");
				expect(triage).toMatchObject({
					asks: [{ name: "turn-*", turns: 4 }],
					offers: [
						"Order.get",
						"Order.refund",
						"Order.wikiSearchPages",
						"Tool.inspect",
						"access",
						"delegate",
						"navigate",
					],
					models: kind === "ssr" ? ["default"] : ["default", "fast"],
					starts: ["Order.triage"],
					actsFor: "sender",
					memory: { meaning: true },
				});
				expect(triage?.approval).toEqual({
					"Order.refund": true,
					"Order.wikiSearchPages": true,
					"Tool.inspect": true,
					access: true,
					delegate: true,
				});
				expect(
					flowReachFacts(
						triage as Parameters<typeof flowReachFacts>[0],
						flowReach(read as unknown as Manifest).get("Order.triage"),
					),
				).toEqual([
					[
						"runs at an agent's id",
						"started by Order.triageRun (role:admin); sent messages by Agent.send (listed callers); the inbox of agent:<id>",
					],
					[
						"runs as conversations",
						"started by Order.triageStart (custom rule); sent messages by Order.triageSend (starter); the inbox of flow:Order.triage:<id>",
					],
					["stopped by", "Order.triageStop sending end (role:admin)"],
					["resumed by", "Order.triageResume sending retry (role:admin)"],
					["signalled by", "Order.triageSignal (custom rule)"],
					["replies", "a message to its sender's inbox"],
				]);
				expect(
					read.modules
						.find((each) => each.name === "Order")
						?.commands?.map((each) => [each.name, each.offers]),
				).toEqual([
					["order.hello", "Order.hello"],
					["order.list", "Order.list"],
					["order.rebuild", "Order.rebuild"],
				]);
				expect(
					read.modules
						.find((each) => each.name === "Auth")
						?.commands?.map((each) => [
							each.name,
							each.offers,
							each.needs ?? [],
						]),
				).toEqual([
					["auth.issueKey", "Auth.issueKey", []],
					["auth.listKeys", "Auth.listKeys", []],
					["auth.provision", "Auth.provision", []],
					["auth.revokeKey", "Auth.revokeKey", []],
					["auth.setRole", "Auth.setRole", []],
					["auth.users", "Auth.users", []],
				]);
				const answer = read.modules
					.flatMap((each) => each.flows ?? [])
					.find((each) => each.name === "Document.answer");
				expect(answer).toMatchObject({
					asks: [{ name: "answer", turns: 4 }],
					offers: ["Document.search"],
					models: kind === "ssr" ? ["default"] : ["default", "fast"],
					reads: ["document_chunk", "document_index", "user"],
				});
				const capsOf = (name: string) =>
					read.modules
						.flatMap((each) => each.flows ?? [])
						.find((each) => each.name === name)?.limits;
				for (const [name, caps] of [
					["Order.triage", ["BUDGET", "MOST_A_DAY", "TURNS"]],
					["Document.answer", ["BUDGET", "MOST_A_DAY", "QUESTION"]],
					["Document.ingest", ["MOST_A_DAY", "TEXT", "TITLE"]],
					["Document.bench", ["MOST_A_DAY", "QUERIES", "QUERY"]],
				] as const)
					expect(Object.keys(capsOf(name) ?? {})).toEqual(
						expect.arrayContaining([...caps]),
					);
				expect(capsOf("Order.fulfil")).toBeUndefined();
				expect(read.limits).toEqual({
					ACCOUNT_REQUESTS: 600,
					ADDRESSES: 100000,
					ADDRESS_REQUESTS: 600,
					ADDRESS_SIGNALS: 600,
					ADDRESS_STARTS: 60,
					ADDRESS_WINDOW: "1 hour",
					FROM_ENTITY: 256,
					FROM_PAGE: 200,
					FOLLOW_TIME: "5 minutes",
					FILE_TYPES:
						'["image/png", "image/jpeg", "image/webp", "application/pdf"] as const',
					MAX_ASK_FILE_BYTES: "10 * 1024 * 1024",
					MAX_FILE_BYTES: "10 * 1024 * 1024",
					MAX_PARAM_LENGTH: 5000,
					MAX_SIGNAL_BYTES: "64 * 1024",
					MOST_FOLLOWS: 50,
					MOST_MESSAGE_FILES: 10,
					REQUEST_TIMEOUT: 120000,
					REQUEST_WINDOW: "1 minute",
					STEP_TIMEOUT: "10 minutes",
				});
				const build = readFileSync(
					join(root, "node_modules/@psytogen/cli/package.json"),
					"utf8",
				).match(/"psytogenBuild": "([0-9a-f]{12})/)?.[1];
				expect(read.psytogen).toEqual(
					Object.fromEntries(
						RELEASE_FILES.map((file) => [
							`@psytogen/${file.slice("psytogen-".length, -".tgz".length)}`,
							`0.0.0+${build}`,
						]),
					),
				);
			},
			KIND_MS,
		);

		step(
			"psytogen check --format json reads the corpus's tables as handed; facts without seq is one deviation; settings stating no reader are refused, and --reader none names none",
			() => {
				const checked = pnpm(
					"psytogen",
					"check",
					"--format",
					"json",
					"--out",
					"check.json",
				);
				expect(checked.status, checked.output).toBe(0);
				const reading = JSON.parse(
					readFileSync(join(root, "check.json"), "utf8"),
				) as {
					reading: {
						tableReads?: { file: string; table: string; handed?: true }[];
					};
				};
				rmSync(join(root, "check.json"));
				const retrieval = "backend/src/modules/Document/retrieval.ts";
				expect(
					(reading.reading.tableReads ?? []).filter(
						(each) => each.file === retrieval,
					),
				).toEqual([
					{ file: retrieval, table: "document_chunk", handed: true },
					{ file: retrieval, table: "document_index", handed: true },
				]);

				const whole = readFileSync(schemaFile, "utf8");
				writeFileSync(schemaFile, whole.replace(/^ {2}seq +Int\n/m, ""));
				const dropped = pnpm("psytogen", "check");
				writeFileSync(schemaFile, whole);
				expect(dropped.status, dropped.output).toBe(1);
				expect(dropped.output.split("\n")).toContain("deviations: 1");
				expect(dropped.output).toContain(
					"table-shape-missing backend/prisma/schema.prisma: facts.seq: integer expected, none found",
				);

				const declaration = join(server, "psytogen.ts");
				const declared = readFileSync(declaration, "utf8");
				const readerless = declared.replace('\treader: "fastify-trpc",\n', "");
				expect(readerless).not.toBe(declared);
				writeFileSync(declaration, readerless);
				const refusal =
					'psytogen: backend/psytogen.ts: its settings state no reader, and backend/package.json lists fastify among its dependencies; state reader: "fastify-trpc" or "none" there, or give --reader';
				for (const args of [
					["check"],
					["map"],
					["diff", ":worktree", ":worktree"],
				]) {
					const refused = pnpm("psytogen", ...args);
					expect(refused.status, refused.output).toBe(2);
					expect(refused.output, args.join(" ")).toContain(
						args[0] === "diff"
							? refusal.replace("psytogen: ", "psytogen: :worktree: ")
							: refusal,
					);
				}
				const none = pnpm("psytogen", "check", "--reader", "none");
				writeFileSync(declaration, declared);
				expect(none.status, none.output).toBe(0);
				const noneLines = none.output.split("\n");
				const first = noneLines.indexOf(
					"reader: none · imports and layers checked, no other code read",
				);
				expect(first, none.output).toBeGreaterThanOrEqual(0);
				expect(noneLines[first + 1]).toBe("deviations: 0");
			},
			KIND_MS,
		);

		step(
			"a flow is handed its dependencies by its module's deps.ts: a field given there typechecks, and one missing is one error at deps.ts",
			() => {
				const depsFile = join(server, "src/modules/Order/deps.ts");
				const fulfilFile = join(server, "src/modules/Order/flows/fulfil.ts");
				const depsText = readFileSync(depsFile, "utf8");
				const fulfilText = readFileSync(fulfilFile, "utf8");
				const at = (text: string, anchor: string, line: string) => {
					const mark = `// psytogen:${anchor}\n`;
					expect(text.split(mark), anchor).toHaveLength(2);
					const [before, after] = text.split(mark) as [string, string];
					const indent = /[\t ]*$/.exec(before)?.[0] ?? "";
					return `${before}${line}\n${indent}${mark}${after}`;
				};
				let withField = at(
					depsText,
					"deps-imports",
					'import { type EmbeddingModel, scriptedEmbedder } from "@psytogen/flow";',
				);
				withField = at(withField, "deps", "readonly embedder: EmbeddingModel;");
				withField = at(
					withField,
					"deps-values",
					"embedder: scriptedEmbedder(8),",
				);
				withField = at(
					withField,
					"test-deps",
					"embedder: scriptedEmbedder(8),",
				);
				const step = 'yield* wait("pause", deps.pause);\n';
				expect(fulfilText.split(step)).toHaveLength(2);
				writeFileSync(depsFile, withField);
				writeFileSync(
					fulfilFile,
					fulfilText.replace(
						step,
						`yield* deps.embedder.embed({ values: [input.id] });\n\t\t\t\t${step}`,
					),
				);
				const handed = pnpm("typecheck");
				const value =
					"\tembedder: scriptedEmbedder(8),\n\t// psytogen:deps-values\n";
				expect(withField.split(value)).toHaveLength(2);
				writeFileSync(
					depsFile,
					withField.replace(value, "\t// psytogen:deps-values\n"),
				);
				const unhanded = pnpm("typecheck");
				writeFileSync(depsFile, depsText);
				writeFileSync(fulfilFile, fulfilText);
				expect(handed.status, handed.output).toBe(0);
				expect(unhanded.status, unhanded.output).not.toBe(0);
				const errors = unhanded.output
					.split("\n")
					.filter((line) => line.includes("error TS"));
				expect(errors, unhanded.output).toHaveLength(1);
				expect(errors[0]).toMatch(
					/^backend\/src\/modules\/Order\/deps\.ts\(\d+,\d+\): error TS2741: Property 'embedder' is missing/,
				);
			},
			KIND_MS,
		);

		step(
			"the command runner: a command's code is the process's, a name no module lists exit 2, and each refused address, short or blank secret and secret better-auth reads past the checks one line, no secret printed",
			() => {
				const unset = pnpm("command", "order.hello");
				expect(unset.status, unset.output).toBe(1);
				expect(unset.output).toMatch(
					/^DATABASE_URL\b[^.\n]* not set\. Set (it|each) in \.env \(\.env\.example names (it|each)\)\. To run on development values instead, set NODE_ENV=development in the shell, as pnpm dev does; \.env does not set it\.$/m,
				);
				expect(unset.output).not.toContain("    at ");
				expect(unset.output).not.toContain("node:internal");
				const refusedAddress = run(root, "pnpm", ["command", "order.hello"], {
					...env,
					DATABASE_URL: "postgres://u@127.0.0.1:1/db?password=held&sslmode=x",
				});
				expect(refusedAddress.status, refusedAddress.output).toBe(1);
				expect(refusedAddress.output).toContain(
					"database: DATABASE_URL is refused: the connection string holds a password in its query",
				);
				expect(refusedAddress.output).not.toContain("held");
				expect(refusedAddress.output).not.toContain("    at ");
				const start = (over: NodeJS.ProcessEnv) =>
					run(root, process.execPath, ["backend/src/wiring/server/index.ts"], {
						...env,
						NODE_ENV: "production",
						BETTER_AUTH_SECRET: "a-fake-secret-for-the-start-0123456789",
						BETTER_AUTH_URL: "https://example.test",
						AUTH_MAIL: "resend",
						RESEND_API_KEY: "re_an_obviously_fake_key",
						MAIL_FROM: "shop@example.test",
						GOOGLE_GENERATIVE_AI_API_KEY: "a-fake-key",
						SITE_ORIGIN: "https://example.test",
						DATABASE_URL: UNREACHED,
						...over,
					});
				const refusedStart = start({
					DATABASE_URL: "postgres://u:123/held@127.0.0.1:1/db",
				});
				expect(refusedStart.status, refusedStart.output).toBe(1);
				expect(refusedStart.output).toBe(
					"database: DATABASE_URL is refused: the connection string holds an @ after its host; give the password before the host, as postgres://<user>:<password>@<host>/<database>, percent-escaped\n",
				);
				const short = start({
					BETTER_AUTH_SECRET: "a-fake-short-secret",
				});
				expect(short.status, short.output).toBe(1);
				expect(short.output).toBe(
					'auth: BETTER_AUTH_SECRET is shorter than 32 characters and NODE_ENV is "production": only NODE_ENV=development, as pnpm dev sets it, takes it; next: set a new one, from openssl rand -base64 32\n',
				);
				const spaces = start({
					NODE_ENV: "development",
					BETTER_AUTH_SECRET: "   ",
				});
				expect(spaces.status, spaces.output).toBe(1);
				expect(spaces.output).toBe(
					"auth: BETTER_AUTH_SECRET holds spaces alone, which the project reads as none and better-auth reads as a secret by itself; next: unset it, or set one from openssl rand -base64 32\n",
				);
				const command = (...args: string[]) =>
					run(root, "pnpm", ["command", ...args], {
						...env,
						DATABASE_URL: UNREACHED,
					});
				const hello = command("order.hello", '{"id":"a"}');
				expect(hello.status, hello.output).toBe(0);
				expect(hello.output).toContain('{"id":"a"}');
				expect(hello.output).toContain(
					"command: using the database unreached on 127.0.0.1:1",
				);
				expect(hello.output).not.toContain(":postgres@");
				const nope = command("order.nope");
				expect(nope.status, nope.output).toBe(2);
				expect(nope.output).toContain(
					'command: no command "order.nope"; the commands are acceptance.rebuild, agent.configure, agent.list, agent.rebuild, auth.issueKey, auth.listKeys, auth.provision, auth.revokeKey, auth.setRole, auth.users, backup.list, backup.restore, backup.take, deploy.live, deploy.logs, deploy.missing, deploy.prepare, deploy.shell, document.rebuild, erasure.eraseAgain, journal.signal, memory.rebuild, order.hello, order.list, order.rebuild',
				);
				const usage = command("auth.provision");
				expect(usage.status, usage.output).toBe(2);
				expect(usage.output).toContain(
					"user <email> [<role>] makes a user, its password read from standard input; role <email> <role> shows the account holding the email, and role <email> <role> <id> gives that account the role",
				);
				const badRole = command(
					"auth.provision",
					"user",
					"ada@example.test",
					"nobodyRole",
				);
				expect(badRole.status, badRole.output).toBe(2);
				const refused = badRole.output
					.split("\n")
					.filter((line) => line.startsWith("auth.provision:"));
				expect(refused).toEqual([
					expect.stringContaining(
						"the third argument is not a role of roles.ts's (admin, auditor, reviewer); user <email> [<role>] makes a user, its password read from standard input",
					),
				]);
				expect(refused.join("\n")).not.toContain("nobodyRole");
				const envFile = join(root, ".env");
				const unchecked = [
					[
						`BETTER_AUTH_SECRETS=1:${held}`,
						"auth: BETTER_AUTH_SECRETS is set, which better-auth reads as a secret by itself, past the checks BETTER_AUTH_SECRET is held to; next: unset it and set BETTER_AUTH_SECRET alone",
					],
					[
						`AUTH_SECRET=${held}`,
						"auth: AUTH_SECRET is set, which better-auth reads as a secret by itself, past the checks BETTER_AUTH_SECRET is held to; next: unset it and set BETTER_AUTH_SECRET alone",
					],
				] as const;
				for (const [line, refusal] of unchecked) {
					try {
						writeFileSync(envFile, `${line}\n`);
						const ran = command("auth.provision", "user", "ada@example.test");
						expect(ran.status, ran.output).toBe(1);
						expect(ran.output).toContain(`auth.provision: ${refusal}`);
						expect(ran.output).not.toContain(held);
						const role = command(
							"auth.provision",
							"role",
							"ada@example.test",
							"admin",
						);
						expect(role.status, role.output).toBe(1);
						expect(role.output).toContain("auth.provision: ");
						expect(role.output).not.toContain("BETTER_AUTH");
						expect(role.output).not.toContain(held);
						expect(role.output).not.toContain(":postgres@");
					} finally {
						rmSync(envFile, { force: true });
					}
				}
				try {
					writeFileSync(envFile, "NODE_ENV=development\n");
					const fromFile = pnpm("command", "order.hello");
					expect(fromFile.status, fromFile.output).toBe(1);
					expect(fromFile.output).toMatch(
						/^DATABASE_URL\b[^.\n]* not set\. Set (it|each) in \.env \(\.env\.example names (it|each)\)\. To run on development values instead, set NODE_ENV=development in the shell, as pnpm dev does; \.env does not set it\.$/m,
					);
				} finally {
					rmSync(envFile, { force: true });
				}
				const unnamed = command("order.rebuild", '{"name":"totals"}');
				expect(unnamed.status, unnamed.output).toBe(1);
				expect(unnamed.output).toContain(
					"rebuild: rebuilding a read model is for an admin; next: run it as an admin",
				);
				const refusedRole = command(
					"auth.setRole",
					'{"email":"ada@example.test","role":"admin"}',
				);
				expect(refusedRole.status, refusedRole.output).toBe(1);
				expect(refusedRole.output).toContain(
					"setRole: giving a user a role is for an admin; next: ask an admin to give it",
				);
				const listed = command("order.list", '{"id":"x"}');
				expect(listed.status, listed.output).toBe(0);
				expect(listed.output).toContain('{"id":"x"}');
				const noId = command("order.list", '{"id":"x"}', "--as");
				expect(noId.status, noId.output).toBe(2);
				expect(noId.output).toContain(
					"command: --as takes the id of the user the command acts as",
				);
				const twice = command("order.list", "--as", "a", "--as=b");
				expect(twice.status, twice.output).toBe(2);
				expect(twice.output).toContain(
					"command: --as is given twice; name one user",
				);
				const unreadUser = command(
					"order.list",
					'{"id":"x"}',
					"--as",
					"someone",
				);
				expect(unreadUser.status, unreadUser.output).toBe(1);
				expect(unreadUser.output).toContain("command: --as someone: ");
				expect(unreadUser.output).not.toContain("    at ");
				expect(unreadUser.output).not.toContain(":postgres@");
			},
			KIND_MS,
		);

		step(
			"the server's app loads the mapper's declare entry alone",
			() => {
				const loaded = run(
					join(root, "backend"),
					process.execPath,
					["--input-type=module", "--eval", LOADED],
					env,
				);
				expect(loaded.status, loaded.output).toBe(0);
				expect(loaded.output.split("\n")).toEqual(["@psytogen/mapper/declare"]);
			},
			KIND_MS,
		);

		step(
			"the bodies the templates wrote keep the engine's rules",
			() => {
				const bodiesFile = join(
					root,
					"backend/src/modules/Order/bodies.test.ts",
				);
				writeFileSync(bodiesFile, BODIES);
				const bodies = spawnSync(
					"pnpm",
					["exec", "vitest", "run", "backend/src/modules/Order/bodies.test.ts"],
					{
						cwd: root,
						env,
						encoding: "utf8",
						timeout: CAPS_RUN_MS,
						killSignal: "SIGKILL",
					},
				);
				rmSync(bodiesFile);
				if (bodies.error !== undefined)
					spawnSync("pkill", ["-KILL", "-f", root]);
				const bodiesOutput = `${bodies.stdout}${bodies.stderr}`;
				expect(bodies.error, bodiesOutput).toBeUndefined();
				expect(bodies.status, bodiesOutput).toBe(0);
				expect(bodiesOutput).toContain("Tests  10 passed (10)");
			},
			KIND_MS,
		);

		step(
			"a refusal cuts a long id on every kind of surface",
			() => {
				const refusalsFile = "backend/src/modules/Order/refusals.test.ts";
				writeFileSync(join(root, refusalsFile), REFUSALS);
				const ran = pnpm("exec", "vitest", "run", refusalsFile);
				rmSync(join(root, refusalsFile));
				expect(ran.status, ran.output).toBe(0);
				expect(ran.output).toContain("Tests  5 passed (5)");
			},
			KIND_MS,
		);

		step(
			"a person holding one role is refused the other role's service and admitted to its own",
			() => {
				const rolesFile = "backend/src/modules/Order/roles.test.ts";
				writeFileSync(join(root, rolesFile), ROLES_HELD);
				const ran = pnpm("exec", "vitest", "run", rolesFile);
				rmSync(join(root, rolesFile));
				expect(ran.status, ran.output).toBe(0);
				expect(ran.output).toContain("Tests  1 passed (1)");
			},
			KIND_MS,
		);

		step(
			"two modules' flows at one bare id write nothing into each other's history",
			() => {
				const collisionFile = "backend/src/modules/Order/collision.test.ts";
				writeFileSync(join(root, collisionFile), COLLISION);
				const collision = pnpm("exec", "vitest", "run", collisionFile);
				expect(collision.status, collision.output).toBe(0);
				expect(collision.output).toContain("Tests  2 passed (2)");
			},
			KIND_MS,
		);

		if (kind === "ssr")
			test(
				"with every cap of limits.ts at its least, then every cap off, and then every cap that takes a number large, the typecheck and every unit test pass",
				() => {
					const env = environment(join(scratch, `${kind}-tmp`));
					const root = join(scratch, kind);
					let killed = false;
					const pnpm = (...args: string[]) => {
						const result = spawnSync("pnpm", args, {
							cwd: root,
							env,
							encoding: "utf8",
							timeout: CAPS_RUN_MS,
							killSignal: "SIGKILL",
						});
						if (result.error !== undefined) killed = true;
						return {
							status: result.status,
							output: `${result.stdout}${result.stderr}`,
						};
					};
					rmSync(join(root, "backend/src/modules/Order/collision.test.ts"), {
						force: true,
					});
					const file = join(root, LIMITS);
					const written = readFileSync(file, "utf8");
					try {
						for (const which of [0, 1, 2] as const) {
							writeFileSync(file, capsAt(written, which));
							const typecheck = pnpm("typecheck");
							expect(typecheck.status, typecheck.output).toBe(0);
							const unit = pnpm("test:unit");
							expect(unit.status, unit.output).toBe(0);
							expectAllPassed(unit.output, root);
						}
					} finally {
						writeFileSync(file, written);
						if (killed) spawnSync("pkill", ["-KILL", "-f", root]);
					}
				},
				CAPS_MS,
			);

		if (kind === "ssr")
			test(
				"with the modules' rules an admin's alone, the agents' role renamed, a chat ending reworded, the cache headers changed and SITE_ORIGIN a URL, the typecheck and every unit test pass",
				() => {
					const env = environment(join(scratch, `${kind}-tmp`));
					const root = join(scratch, kind);
					let killed = false;
					const pnpm = (...args: string[]) => {
						const result = spawnSync("pnpm", args, {
							cwd: root,
							env,
							encoding: "utf8",
							timeout: CAPS_RUN_MS,
							killSignal: "SIGKILL",
						});
						if (result.error !== undefined) killed = true;
						return {
							status: result.status,
							output: `${result.stdout}${result.stderr}`,
						};
					};
					rmSync(join(root, "backend/src/modules/Order/collision.test.ts"), {
						force: true,
					});
					const written = new Map<string, string>();
					try {
						for (const [path, from, to] of CHOICES) {
							const file = join(root, path);
							const text = readFileSync(file, "utf8");
							if (!written.has(file)) written.set(file, text);
							expect(text.split(from), `${path}: ${from}`).toHaveLength(2);
							writeFileSync(file, text.replace(from, to));
						}
						const typecheck = pnpm("typecheck");
						expect(typecheck.status, typecheck.output).toBe(0);
						const unit = pnpm("test:unit");
						expect(unit.status, unit.output).toBe(0);
						expectAllPassed(unit.output, root);
					} finally {
						for (const [file, text] of written) writeFileSync(file, text);
						if (killed) spawnSync("pkill", ["-KILL", "-f", root]);
					}
				},
				CHOICES_MS,
			);

		if (kind === "spa")
			test("its schema, its first migration or the later one of the form that added it, and the module Journal hold every table the engine requires", () => {
				const server = join(scratch, kind, "backend");
				const read = (path: string) => readFileSync(join(server, path), "utf8");
				const schema = read("prisma/schema.prisma");
				const first = read(
					"prisma/migrations/00000000000000_psytogen/migration.sql",
				);
				const owned = /\ttables: \[([^\]]*)\],\n/.exec(
					read("src/modules/Journal/module.ts"),
				)?.[1];
				const migrations = readdirSync(join(server, "prisma/migrations"));
				for (const { name, added } of Object.values(requiredTables)) {
					expect(schema, name).toContain(`@@map("${name}")`);
					expect(
						added === undefined
							? first
							: read(
									`prisma/migrations/${migrations.find((each) => each.startsWith(String(added).padStart(14, "0")))}/migration.sql`,
								),
						name,
					).toContain(`CREATE TABLE IF NOT EXISTS ${name} (`);
					expect(
						owned?.split(/,\s*/).map((each) => each.trim()),
						name,
					).toContain(`"${name}"`);
				}
			});

		test(
			"its own integrated tests pass, on a database of its own on the pgvector service",
			async () => {
				const root = join(scratch, kind);
				const env = environment(join(scratch, `${kind}-tmp`));
				for (const name of [
					"person.erased",
					"person.exported",
					"request.erased",
					"terms.owed",
				])
					cpSync(
						new URL(`./project/${name}.ts`, import.meta.url),
						join(root, `backend/test/integrated/${name}.test.ts`),
					);
				expectIntegratedPassed(
					await integrated(root, env, ["test:integrated"]),
					integratedFilesIn(root),
				);
			},
			INTEGRATED_RUN_MS + 30_000,
		);

		if (kind === "spa")
			test(
				"its migrations deployed on a database of its own, Prisma's diff from that database to its schema drops no index and changes nothing of facts",
				async () => {
					const ran = await integrated(
						join(scratch, kind, "backend"),
						environment(join(scratch, `${kind}-tmp`)),
						[
							"exec",
							"sh",
							"-c",
							"prisma migrate deploy && prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script",
						],
					);
					expect(ran.status, ran.output).toBe(0);
					expect(ran.output).toContain(
						"All migrations have been successfully applied.",
					);
					expect(ran.output).not.toMatch(/DROP INDEX/);
					expect(ran.output).not.toMatch(/ALTER TABLE "facts"/);
				},
				INTEGRATED_RUN_MS + 30_000,
			);

		if (kind === "spa")
			test(
				"a migration that fails is told, undone and marked, so that the corrected one is applied; one made whole whose answer is lost is applied already; and db:migrate writes an engineer's own in that form, leaving none where nothing is asked",
				async () => {
					const root = join(scratch, kind);
					const server = join(root, "backend");
					const migrations = join(server, "prisma/migrations");
					const before = readdirSync(migrations);
					const env = environment(join(scratch, `${kind}-tmp`));
					const [name, table] = [
						"29990101000000_kept",
						'CREATE TABLE "kept" ();',
					];
					const write = (sql: string) => {
						mkdirSync(join(migrations, name), { recursive: true });
						writeFileSync(
							join(migrations, name, "migration.sql"),
							framedMigration(name, sql),
						);
					};
					const added = () =>
						readdirSync(migrations).filter((each) => !before.includes(each));
					const remove = () => {
						for (const each of added())
							rmSync(join(migrations, each), { recursive: true });
					};
					const deploy = (url: string) =>
						runBeside(server, ["db:deploy"], { ...env, DATABASE_URL: url });
					try {
						await withTestDatabase(async (url) => {
							const plan = (...options: string[]) =>
								run(root, "pnpm", ["psytogen", "plan", ...options], {
									...env,
									DATABASE_URL: url,
								});
							expect((await deploy(url)).status).toBe(0);
							write(`${table}\nALTER TABLE "nowhere" ADD n int;`);
							expect((await deploy(url)).status).not.toBe(0);
							const why = plan("--why-failed", "--mark-undone");
							expect(why.output).toContain(
								'relation "nowhere" does not exist (42P01)',
							);
							expect(why.output).toContain("it is now marked rolled back");
							write(table);
							await answerCut(url, name, async (through) => {
								const cut = await deploy(through);
								expect(cut.status, cut.output).not.toBe(0);
							});
							const again = await deploy(url);
							expect(again.output).toContain("No pending migrations to apply.");
							expect(plan("--why-failed").status).toBe(0);
						}, generatedServer());
						remove();
						await withTestDatabase(async (url) => {
							const dbMigrate = (...args: string[]) =>
								run(server, "pnpm", ["db:migrate", ...args], {
									...env,
									DATABASE_URL: url,
								});
							const drafted = dbMigrate("--create-only", "--name", "mine");
							expect(drafted.status, drafted.output).toBe(0);
							expect(drafted.output).toContain("written, not applied: ");
							expect(drafted.output).not.toContain("migrate dev");
							const [mine] = added();
							const file = join(migrations, `${mine}`, "migration.sql");
							expect(readFileSync(file, "utf8")).toBe(
								framedMigration(`${mine}`, "-- This is an empty migration."),
							);
							const applied = dbMigrate();
							expect(applied.status, applied.output).toBe(0);
							expect(applied.output).toContain(
								`Applying migration \`${mine}\``,
							);
							expect(added()).toEqual([mine]);
						}, generatedServer());
					} finally {
						remove();
					}
				},
				INTEGRATED_RUN_MS + 30_000,
			);

		if (kind === "spa")
			test(
				"psytogen view's users and agents reads run the project's own auth.users and agent.list as --by's user on its database made read-only: an admin's pages hold each user's id, role and join alone, newest first, and each agent's nine keys, never its persona; nobody and a user of no role are refused in the project's words; a write on that database is refused",
				async () => {
					const root = join(scratch, kind);
					const env: NodeJS.ProcessEnv = {
						...environment(join(scratch, `${kind}-tmp`)),
						BETTER_AUTH_SECRET: "a-fake-secret-for-the-users-read-0123456789",
						BETTER_AUTH_URL: "https://example.test",
						GOOGLE_GENERATIVE_AI_API_KEY: "a-fake-key",
						SITE_ORIGIN: "https://example.test",
					};
					await withTestDatabase(async (url) => {
						const writable = { ...env, DATABASE_URL: url };
						const deployed = spawnSync(
							"pnpm",
							["exec", "prisma", "migrate", "deploy"],
							{
								cwd: join(root, "backend"),
								env: writable,
								encoding: "utf8",
								timeout: CAPS_RUN_MS,
								killSignal: "SIGKILL",
							},
						);
						expect(deployed.status, deployed.stderr).toBe(0);
						const provision = (email: string, ...role: string[]) => {
							const made = spawnSync(
								"pnpm",
								[
									"--silent",
									"command",
									"auth.provision",
									"user",
									email,
									...role,
								],
								{
									cwd: root,
									env: writable,
									input: "a fake password for the users read\n",
									encoding: "utf8",
									timeout: CAPS_RUN_MS,
									killSignal: "SIGKILL",
								},
							);
							expect(made.status, made.stderr).toBe(0);
							const id = /, id (\S+),/.exec(made.stdout)?.[1];
							expect(id, made.stdout).toBeDefined();
							return id ?? "";
						};
						const ada = provision("ada@example.test", "admin");
						const bob = provision("bob@example.test");
						const shell: Record<string, string> = {};
						for (const [key, value] of Object.entries(env))
							if (value !== undefined) shell[key] = value;
						const run: ProjectRunner = (argv, over) =>
							runnerAt(root)(argv, {
								...shell,
								NODE_ENV: "production",
								...over,
							});
						const listed = async (by?: string) => {
							const answer = await projectReads({
								run,
								url,
								by,
								commands: () => ["auth.users"],
							}).users?.([], new URLSearchParams());
							expect(answer?.kind).toBe("json");
							return answer?.kind === "json" ? answer.text : "";
						};
						const page = await listed(`user:${ada}`);
						expect(page).not.toContain("example.test");
						const read = JSON.parse(page) as {
							state: string;
							read: { rows: Record<string, unknown>[]; as: string };
						};
						expect(read.state, page).toBe("read");
						expect(read.read.as).toBe(`user:${ada}`);
						expect(
							read.read.rows.map((row) => Object.keys(row).sort()),
						).toEqual([
							["id", "joined", "role"],
							["id", "joined", "role"],
						]);
						expect(read.read.rows.map(({ id, role }) => [id, role])).toEqual([
							[bob, null],
							[ada, "admin"],
						]);
						const refusal =
							"exit 1: users: listing the users is for an admin; next: ask an admin";
						expect(await listed()).toContain(
							`auth.users as nobody, ${refusal}`,
						);
						expect(await listed(`user:${bob}`)).toContain(
							`auth.users as user:${bob}, ${refusal}`,
						);
						const promoted = await run(
							[
								"auth.setRole",
								"--as",
								ada,
								JSON.stringify({
									email: "bob@example.test",
									id: bob,
									role: "admin",
								}),
							],
							{ DATABASE_URL: readOnly(url) },
						);
						expect(promoted.code, promoted.err).toBe(1);
						expect(promoted.err).toContain("read-only transaction");
						expect(await listed(`user:${ada}`)).toBe(page);
						await Effect.runPromise(
							Effect.scoped(
								Effect.gen(function* () {
									const { sql } = yield* postgresStore(url);
									const state = {
										id: "support",
										persona: "a persona never listed",
										model: "fast",
										tools: ["get"],
										delegates: [],
										responsibilities: "refunds, never listed",
										role: null,
										callers: ["signed-in"],
										retired: false,
										by: ada,
									};
									yield* sql`INSERT INTO agents (id, seq, state, persona, model, "by", retired) VALUES ('Agent:support', 1, ${sql.json(state)}, ${state.persona}, 'fast', ${ada}, false)`;
								}),
							),
						);
						const agents = async (by?: string) => {
							const answer = await projectReads({
								run,
								url,
								by,
								commands: () => ["agent.list"],
							}).agents?.([], new URLSearchParams());
							return answer?.kind === "json" ? answer.text : "";
						};
						const listing = await agents(`user:${ada}`);
						expect(listing).not.toContain("never listed");
						expect(JSON.parse(listing)).toEqual({
							state: "read",
							read: {
								rows: [
									{
										id: "support",
										standing: "usable",
										model: "fast",
										role: null,
										tools: ["get"],
										delegates: [],
										callers: ["signed-in"],
										by: ada,
										seq: 1,
									},
								],
								next: null,
								as: `user:${ada}`,
							},
						});
						for (const by of [undefined, `user:${bob}`])
							expect(await agents(by)).toContain(
								"the agents are for a person holding the role admin",
							);
						const rebuilt = await run(
							[
								"agent.rebuild",
								"--as",
								ada,
								JSON.stringify({ name: "agents" }),
							],
							{ DATABASE_URL: readOnly(url) },
						);
						expect(rebuilt.code, rebuilt.err).toBe(1);
						expect(rebuilt.err).toContain("read-only transaction");
						expect(await agents(`user:${ada}`)).toBe(listing);
					}, generatedServer());
				},
				INTEGRATED_RUN_MS + 30_000,
			);

		if (kind === "spa")
			test(
				"under each read form of the corpus, its readers' tests pass, in memory and on pgvector",
				async () => {
					const root = join(scratch, kind);
					const env = environment(join(scratch, `${kind}-tmp`));
					const file = join(root, "backend/src/modules/Document/rule.ts");
					const written = readFileSync(file, "utf8");
					const roles = join(root, "backend/src/providers/procedures/roles.ts");
					const named = readFileSync(roles, "utf8");
					expect(written).toBe(
						corpusRule({
							module: "Document",
							read: "owner",
							write: "signed-in",
						}),
					);
					const memory = [
						"backend/src/modules/Document/reads.test.ts",
						"backend/src/modules/Document/retrieval.test.ts",
						"backend/src/modules/Document/flows/answer.test.ts",
						"backend/src/modules/Document/flows/bench.test.ts",
					];
					try {
						writeFileSync(
							roles,
							named.replace(
								"// psytogen:roles",
								'export const STAFF = "staff";\n// psytogen:roles',
							),
						);
						for (const form of FORMS) {
							writeFileSync(
								file,
								corpusRule({
									module: "Document",
									read: form,
									write: "signed-in",
								}),
							);
							const unit = spawnSync(
								"pnpm",
								["exec", "vitest", "run", ...memory],
								{
									cwd: root,
									env,
									encoding: "utf8",
									timeout: CAPS_RUN_MS,
									killSignal: "SIGKILL",
								},
							);
							const unitOutput = `${unit.stdout}${unit.stderr}`;
							expect(unit.status, `${form}: ${unitOutput}`).toBe(0);
							expect(unitOutput, form).toContain(
								`Test Files  ${memory.length} passed (${memory.length})`,
							);
							expect(unitOutput, form).not.toContain("skipped");
							expectIntegratedPassed(
								await integrated(root, env, [
									...["exec", "vitest", "run", "--config"],
									...["vitest.integrated.config.ts"],
									"backend/test/integrated/Document.reads.test.ts",
								]),
								1,
							);
						}
					} finally {
						writeFileSync(file, written);
						writeFileSync(roles, named);
					}
				},
				FORMS.length * (CAPS_RUN_MS + INTEGRATED_RUN_MS),
			);
	});
}

describe("a generated spa project without auth, installed", () => {
	const kind = "noauth";
	test(
		"new --no-auth and every add and form it takes: it installs, then typecheck, test:unit, lint and psytogen check exit 0, every check line as EXPECTED holds it, and the eval of its reaction runs and passes",
		() => {
			const temporary = join(scratch, `${kind}-tmp`);
			mkdirSync(temporary, { recursive: true });
			const env = environment(temporary);
			const root = join(scratch, kind);
			for (const args of commands(kind)) {
				const cwd = args[0] === "new" ? scratch : root;
				const { status, output } = run(
					cwd,
					process.execPath,
					[CLI, ...args],
					env,
				);
				expect([args.join(" "), status], output).toEqual([args.join(" "), 0]);
			}
			const pnpm = (...args: string[]) => run(root, "pnpm", args, env);
			const install = pnpm("install", "--prefer-offline");
			expect(install.status, install.output).toBe(0);
			const typecheck = pnpm("typecheck");
			expect(typecheck.status, typecheck.output).toBe(0);
			expectHistories(root, ["fulfil"], env);
			const unit = pnpm("test:unit");
			expect(unit.status, unit.output).toBe(0);
			expectAllPassed(unit.output, root);
			expectLintClean(pnpm("lint"));
			expectCheckLines(pnpm("psytogen", "check"), kind);
			const reaction = pnpm("evals", "noted");
			expect(reaction.status, reaction.output).toBe(0);
			expect(reaction.output).toContain("Tests  1 passed (1)");
		},
		KIND_MS,
	);

	test("test:live with no key writes one line and exits 1, calling nothing", () => {
		expectLiveRefused(
			join(scratch, kind),
			environment(join(scratch, `${kind}-tmp`)),
		);
	});

	test("a refused address is one line and the process exits 1", () => {
		const root = join(scratch, kind);
		const held = "held";
		const ran = run(
			root,
			process.execPath,
			["backend/src/wiring/server/index.ts"],
			{
				...environment(join(scratch, `${kind}-tmp`)),
				NODE_ENV: "production",
				GOOGLE_GENERATIVE_AI_API_KEY: "a-fake-key",
				DATABASE_URL: `postgres://u@127.0.0.1:1/db?password=${held}&sslmode=x`,
			},
		);
		expect(ran.status, ran.output).toBe(1);
		expect(ran.output).toBe(
			"database: DATABASE_URL is refused: the connection string holds a password in its query; give it before the host, as postgres://<user>:<password>@<host>/<database>, percent-escaped\n",
		);
		expect(ran.output).not.toContain(held);
	});

	test(
		"its own integrated tests pass, on a database of its own on the pgvector service",
		async () => {
			const root = join(scratch, kind);
			const env = environment(join(scratch, `${kind}-tmp`));
			expectIntegratedPassed(
				await integrated(root, env, ["test:integrated"]),
				integratedFilesIn(root),
			);
		},
		INTEGRATED_RUN_MS + 30_000,
	);
});

describe("a generated project with auth and no flow, then its GDPR support, installed", () => {
	const kind = "noflow";
	test(
		"new, a module, a table and a surface offering its add, an entity's read model kept inline, no flow: it installs, typechecks and passes its unit tests; then add gdpr, whose flow brings the worker: typecheck, test:unit, lint and psytogen check exit 0, and its own integrated tests pass",
		async () => {
			const temporary = join(scratch, `${kind}-tmp`);
			mkdirSync(temporary, { recursive: true });
			const env = environment(temporary);
			const root = join(scratch, kind);
			const psytogen = (...args: string[]) => {
				const cwd = args[0] === "new" ? scratch : root;
				const { status, output } = run(
					cwd,
					process.execPath,
					[CLI, ...args],
					env,
				);
				expect([args.join(" "), status], output).toEqual([args.join(" "), 0]);
			};
			for (const args of [
				["new", "demo", "--dir", kind, "--psytogen", RELEASE],
				["add", "module", "Order"],
				["add", "entity", "Order"],
				["add", "table", "Order.note"],
				[
					"add",
					"surface",
					"Order.addNote",
					"--binding",
					"trpc",
					"--kind",
					"mutation",
				],
				[
					...["add", "read-model", "Order.totals"],
					...["--from", "Order", "--kept", "inline"],
				],
			])
				psytogen(...args);
			const worker = join(root, "backend/src/wiring/worker/worker.ts");
			expect(existsSync(worker)).toBe(false);
			const pnpm = (...args: string[]) => run(root, "pnpm", args, env);
			const install = pnpm("install", "--prefer-offline");
			expect(install.status, install.output).toBe(0);
			for (const gate of ["typecheck", "test:unit"]) {
				const { status, output } = pnpm(gate);
				expect(status, output).toBe(0);
			}
			psytogen("add", "gdpr");
			expect(existsSync(worker)).toBe(true);
			const again = pnpm("install", "--prefer-offline");
			expect(again.status, again.output).toBe(0);
			const typecheck = pnpm("typecheck");
			expect(typecheck.status, typecheck.output).toBe(0);
			const unit = pnpm("test:unit");
			expect(unit.status, unit.output).toBe(0);
			expectAllPassed(unit.output, root);
			expectLintClean(pnpm("lint"));
			const check = pnpm("psytogen", "check");
			expect(check.status, check.output).toBe(0);
			expect(
				check.output
					.split("\n")
					.filter(
						(line) =>
							line !== "" &&
							!line.startsWith("$ ") &&
							!/^coverage(, opted-out files not counted)?: (\d+)\/\2 = 1\.0000$/.test(
								line,
							),
					),
				check.output,
			).toEqual([
				"reader: fastify-trpc",
				"deviations: 0",
				"unresolved: 0",
				"unread text: 0",
				"undeclared in unmanaged code: 0",
				"access unread: 0",
				"imports into unmanaged code: 0",
				"excused writes: 0",
				"writes from unmanaged code: 0",
				"callers written in code: 0",
				"files taking the database client: 0",
				"read models unwritten: 0",
				"fact versions unrecorded: 0",
			]);
			expect(check.output).toMatch(
				/^coverage: (\d+)\/\1 = 1\.0000\ncoverage, opted-out files not counted: \1\/\1 = 1\.0000$/m,
			);
			expectIntegratedPassed(
				await integrated(root, env, ["test:integrated"]),
				integratedFilesIn(root),
			);
		},
		KIND_MS + INTEGRATED_RUN_MS,
	);
});

describe("a generated project with no server, installed", () => {
	const kind = "noserver";
	test(
		"new --no-server and every add it takes: it installs, then typecheck, test:unit, lint and psytogen check exit 0, no deviation, no unread text; a command offering a service runs with no database",
		() => {
			const temporary = join(scratch, `${kind}-tmp`);
			mkdirSync(temporary, { recursive: true });
			const env = environment(temporary);
			const root = join(scratch, kind);
			for (const args of [
				["new", "demo", "--dir", kind, "--no-server", "--psytogen", RELEASE],
				["add", "ways-of-working"],
				["add", "module", "Tool"],
				["add", "service", "Tool.inspect"],
				["add", "gateway", "Tool.rates", "--reaches", "a rates API"],
				["add", "port", "Tool.payments"],
				["add", "adapter", "Tool.payments.card"],
				["add", "template", "Tool.welcome"],
				["add", "surface", "Tool.hello", "--binding", "command"],
				[
					...["add", "surface", "Tool.check", "--binding", "command"],
					...["--offers", "inspect"],
				],
			]) {
				const cwd = args[0] === "new" ? scratch : root;
				const { status, output } = run(
					cwd,
					process.execPath,
					[CLI, ...args],
					env,
				);
				expect([args.join(" "), status], output).toEqual([args.join(" "), 0]);
			}
			const pnpm = (...args: string[]) => run(root, "pnpm", args, env);
			const install = pnpm("install", "--prefer-offline");
			expect(install.status, install.output).toBe(0);
			const typecheck = pnpm("typecheck");
			expect(typecheck.status, typecheck.output).toBe(0);
			const unit = pnpm("test:unit");
			expect(unit.status, unit.output).toBe(0);
			expectAllPassed(unit.output, root);
			expectLintClean(pnpm("lint"));
			const check = pnpm("psytogen", "check");
			expect(check.status, check.output).toBe(0);
			expect(
				check.output
					.split("\n")
					.filter(
						(line) =>
							line !== "" &&
							!line.startsWith("$ ") &&
							!/^coverage(, opted-out files not counted)?: (\d+)\/\2 = 1\.0000$/.test(
								line,
							),
					),
				check.output,
			).toEqual([
				"reader: fastify-trpc",
				"deviations: 0",
				"unresolved: 0",
				"unread text: 0",
				"undeclared in unmanaged code: 0",
				"access unread: 0",
				"imports into unmanaged code: 0",
				"excused writes: 0",
				"writes from unmanaged code: 0",
				"callers written in code: 0",
				"files taking the database client: 0",
				"read models unwritten: 0",
			]);
			expect(check.output).toMatch(
				/^coverage: (\d+)\/\1 = 1\.0000\ncoverage, opted-out files not counted: \1\/\1 = 1\.0000$/m,
			);
			expect(
				run(
					root,
					process.execPath,
					[
						"backend/src/wiring/command-runner/main.ts",
						"tool.check",
						'{"id":"x"}',
					],
					env,
				),
			).toEqual({ status: 0, output: '{"id":"x"}\n' });
		},
		KIND_MS,
	);
});

describe("the copies in the projects every add writes", () => {
	const twice = (comment: string, indent: string) =>
		[
			`/** ${comment} */`,
			"export function twice(n: number): number {",
			`${indent}// ${comment}`,
			`${indent}return n * 2;`,
			"}",
		].join("\n");

	test("a statement of three lines of code or more, the same text in two files of one project's src, its comments and spacing aside, is one copy; an import, a re-export, a shorter statement, a test and a file outside src are none", () => {
		const a = join(scratch, "copies", "a");
		const b = join(scratch, "copies", "b");
		const write = (root: string, path: string, lines: string[]) => {
			mkdirSync(join(root, path, ".."), { recursive: true });
			writeFileSync(join(root, path), `${lines.join("\n")}\n`);
		};
		const shared = [
			"import {\n\tfirst,\n\tsecond,\n} from './z.ts';",
			"export {\n\tfirst,\n\tsecond,\n} from './z.ts';",
			"export * from './z.ts';",
			"const short = {\n\tn: 1 };",
			"afterAll(() => {\n\tdone();\n});",
		];
		write(a, "backend/src/one.ts", [...shared, twice("doubled", "\t")]);
		write(a, "backend/src/deep/two.ts", [...shared, twice("twice n", "    ")]);
		write(a, "clients/web/src/page.tsx", [twice("on the page", "\t")]);
		for (const path of [
			"backend/src/one.test.ts",
			"clients/web/src/page.test.tsx",
			"backend/test/three.ts",
		])
			write(a, path, [twice("left out", "\t")]);
		const call = shared[4] as string;
		const thrice = "export const thrice = (n: number) =>\n\tn *\n\t3;";
		write(b, "backend/src/one.ts", [call, thrice]);
		write(b, "backend/src/deep/two.ts", [call]);
		write(b, "backend/src/four.ts", [thrice]);
		write(b, "backend/src/five.ts", [twice("doubled", "\t")]);

		const copies = copiesIn([a, b]);
		expect(copies.map(({ name, files }) => ({ name, files }))).toEqual([
			{
				name: "afterAll()",
				files: ["backend/src/deep/two.ts", "backend/src/one.ts"],
			},
			{ name: "thrice", files: ["backend/src/four.ts", "backend/src/one.ts"] },
			{
				name: "twice",
				files: [
					"backend/src/deep/two.ts",
					"backend/src/one.ts",
					"clients/web/src/page.tsx",
				],
			},
		]);

		const at = { "afterAll()": 2, thrice: 2, twice: 3 };
		expect(copyProblems(copies, at, [])).toEqual([]);
		expect(copyProblems(copies, { thrice: 3, twice: 2, gone: 2 }, [])).toEqual([
			"a new copy: afterAll(), the same text in backend/src/deep/two.ts, backend/src/one.ts. Write it once, where each file that uses it may import it, and import it from there; or, if each of its places writes its own on purpose, name it in OWN in packages/cli/test/copies.ts with the reason.",
			"gone: no longer copied; remove its line from CEILING in packages/cli/test/copies.ts.",
			"thrice: the same text in 2 files, its ceiling 3; lower it to 2 in CEILING in packages/cli/test/copies.ts.",
			"twice: the same text in 3 files, at most 2: backend/src/deep/two.ts, backend/src/one.ts, clients/web/src/page.tsx. Import it from where it lives; never copy it.",
		]);
		const own = [
			{ name: "twice", at: /^backend\/src\//, why: "each server file's own" },
			{ name: "stale", at: /^backend\/src\//, why: "named, held by none" },
		];
		expect(copyProblems(copies, { "afterAll()": 2, thrice: 2 }, own)).toEqual([
			"a new copy: twice, the same text in clients/web/src/page.tsx, beside its places' own in backend/src/deep/two.ts, backend/src/one.ts. Write it once, where each file that uses it may import it, and import it from there; or, if each of its places writes its own on purpose, name it in OWN in packages/cli/test/copies.ts with the reason.",
			"stale: named in OWN, but none of its places holds a copy of it; remove its entry from OWN in packages/cli/test/copies.ts.",
		]);
	});

	test("an exported declaration and a private copy of it in another file are one copy", () => {
		const root = join(scratch, "copies", "exported");
		for (const [path, text] of [
			["backend/src/one.ts", twice("doubled", "\t")],
			["backend/src/two.ts", twice("doubled", "\t").replace("export ", "")],
		] as const) {
			mkdirSync(join(root, path, ".."), { recursive: true });
			writeFileSync(join(root, path), `${text}\n`);
		}
		expect(
			copiesIn([root]).map(({ name, files }) => ({ name, files })),
		).toEqual([
			{ name: "twice", files: ["backend/src/one.ts", "backend/src/two.ts"] },
		]);
	});

	test("the statements written the same into two files of the spa or the ssr project are each at most their ceiling, and each place's own is named with its reason", () => {
		const roots = (["spa", "ssr"] as const).map((kind) => join(scratch, kind));
		for (const root of roots)
			expect(
				existsSync(join(root, "backend/src")),
				`${root}: written by its kind's first test`,
			).toBe(true);
		const problems = copyProblems(copiesIn(roots));
		expect(problems, problems.join("\n")).toEqual([]);
	});
});

describe("a generated project at the longest name new takes", () => {
	for (const kind of ["spa", "ssr"] as const) {
		test(
			`new and every add of the recipe under a name of 205 characters: the project's lint finds nothing to fix and no warning`,
			() => {
				const name = "a".repeat(205);
				const dir = `long-${kind}`;
				const temporary = join(scratch, `${dir}-tmp`);
				mkdirSync(temporary, { recursive: true });
				const env = environment(temporary);
				const root = join(scratch, dir);
				for (const given of commands(kind)) {
					const args =
						given[0] === "new"
							? ["new", name, "--dir", dir, ...given.slice(4)]
							: given;
					if (given[0] === "new")
						expect(given.slice(0, 4)).toEqual(["new", "demo", "--dir", kind]);
					const cwd = given[0] === "new" ? scratch : root;
					const { status, output } = run(
						cwd,
						process.execPath,
						[CLI, ...args],
						env,
					);
					expect([args.join(" "), status], output).toEqual([args.join(" "), 0]);
				}
				expectLintClean(
					run(
						root,
						join(REPO, "node_modules/.bin/biome"),
						["check", ".", "--error-on-warnings"],
						env,
					),
				);
			},
			LONG_NAME_MS,
		);
	}
});

describe("a generated project with no client, its shell under NODE_ENV=development with no DATABASE_URL", () => {
	test(
		"its integrated run, under NODE_ENV=test, refuses before any file, the reason on stderr, exit 1",
		() => {
			const temporary = join(scratch, "bare-tmp");
			mkdirSync(temporary, { recursive: true });
			const env = environment(temporary);
			const made = run(
				scratch,
				process.execPath,
				[CLI, "new", "demo", "--dir", "bare", "--psytogen", RELEASE],
				env,
			);
			expect(made.status, made.output).toBe(0);
			const root = join(scratch, "bare");
			const install = run(root, "pnpm", ["install", "--prefer-offline"], env);
			expect(install.status, install.output).toBe(0);
			const development: NodeJS.ProcessEnv = {
				...env,
				NODE_ENV: "development",
			};
			delete development.DATABASE_URL;
			const refused = run(root, "pnpm", ["test:integrated"], development);
			expect(refused.status, refused.output).toBe(1);
			expect(refused.output).toContain(
				"DATABASE_URL is not set. Set it in .env (.env.example names it).\n",
			);
			const held: NodeJS.ProcessEnv = {
				...env,
				NODE_ENV: "development",
				DATABASE_URL:
					"postgres://postgres:postgres@127.0.0.1:1/db?pwd=held-of5f&options=held-of5f",
			};
			const integratedRefused = run(root, "pnpm", ["test:integrated"], held);
			expect(integratedRefused.status, integratedRefused.output).not.toBe(0);
			expect(integratedRefused.output).toContain(
				"database: DATABASE_URL is refused",
			);
			expect(integratedRefused.output).not.toContain("held-of5f");
			const deploy = run(
				root,
				"pnpm",
				["--filter", "./backend", "db:deploy"],
				held,
			);
			expect(deploy.status, deploy.output).not.toBe(0);
			expect(deploy.output).toContain("database: DATABASE_URL is refused");
			expect(deploy.output).not.toContain("held-of5f");
		},
		KIND_MS,
	);
});
