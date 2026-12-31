import {
	cpSync,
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
	LIVE,
	LIVE_CONFIG,
	MODELS_FILE,
	MODELS_PROVIDER,
	modelsBullet,
	modelsFiles,
	NAMES_FILE,
	PAGES_DEPS,
} from "./add-agent-type.js";
import { commandBullet } from "./add-command.js";
import {
	type AddCorpusOptions,
	addCorpus,
	CORPUS_KEY_MAX,
	corpusBullet,
	corpusLimits,
	corpusNameProblem,
	corpusRule,
	corpusRuleOf,
	DEFAULT_DIMS,
	DIMS_MAX,
	DIMS_MIN,
	dimsProblem,
	heldRead,
	heldWrite,
	READ_RULES,
	WRITE_RULES,
} from "./add-corpus.js";
import { addEntity, entityFiles, takesCreate } from "./add-entity.js";
import {
	addEval,
	EVALS_CONFIG,
	evalBullet,
	evalDeclaration,
	evalFiles,
} from "./add-eval.js";
import {
	addFlow,
	addFlowOf,
	entityReads,
	type FlowShape,
	flowBullet,
	flowFiles,
	planFlowOf,
} from "./add-flow.js";
import { MEANING_BY_HAND } from "./add-memory.js";
import { addModule, COMPOSER, moduleFiles } from "./add-module.js";
import { addReadModel } from "./add-read-model.js";
import { declaration } from "./add-surface.js";
import { EMBEDDER_FILE } from "./embedder.js";
import { BRIEFING_ANCHOR, ENV_FILE, newProject } from "./new-project.js";
import { SCHEMA_FILE } from "./prisma.js";
import { HOOKS, ROLES } from "./roles.js";
import { readTemplates, substitute, templateDirectory } from "./templates.js";
import { framed, insertLine, sortImports } from "./write.js";

vi.setConfig({ testTimeout: 30_000 });

function inOrder(text: string, written: string): boolean {
	const lines = text.split("\n");
	let at = 0;
	for (const line of written.split("\n")) {
		while (at < lines.length && lines[at] !== line) at++;
		if (at === lines.length) return false;
		at++;
	}
	return true;
}

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const NOW = new Date("2026-11-04T12:00:00Z");

const M = "backend/src/modules/Document";
const I = "backend/test/integrated";
const INDEX_MIGRATION =
	"backend/prisma/migrations/20261104120000_document_index/migration.sql";
const CHUNK_MIGRATION =
	"backend/prisma/migrations/20261104120001_document_chunk/migration.sql";

const LIMITS = "backend/src/modules/Journal/limits.ts";

const INGESTED = "backend/test/Document.ingested.ts";
const SCRIPTED = "backend/test/Document.scripted.ts";

const ANCHOR = "\t// psytogen:limits:flows\n";

const entries = () =>
	["ingest", "answer", "bench"]
		.flatMap((name) => corpusLimits("Document", name))
		.map((line) => `\t${line}\n`)
		.join("");

const LIMITS_IMPORT = 'import { atMost, FLOWS } from "../Journal/limits.ts";\n';

const VALUES = {
	Module: "Document",
	key: "document",
	readModel: "documentIndex",
	index: "document_index",
	chunk: "document_chunk",
	dims: "768",
	retryAnswer: "role:admin",
	roleOf: "../../Auth/repository.ts",
	read: "owner",
	write: "signed-in",
};

function targets(auth: boolean): Record<string, string> {
	return {
		"module/facts.ts": `${M}/facts.ts`,
		"module/state.ts": `${M}/state.ts`,
		"module/decide.ts": `${M}/decide.ts`,
		"module/core.test.ts": `${M}/core.test.ts`,
		"module/samples.ts": `${M}/samples.ts`,
		"module/split.ts": `${M}/split.ts`,
		"module/retrieval.ts": `${M}/retrieval.ts`,
		"module/retrieval.test.ts": `${M}/retrieval.test.ts`,
		"module/scope.ts": `${M}/scope.ts`,
		"models/embed.ts": EMBEDDER_FILE,
		"module/services/search.ts": `${M}/services/search.ts`,
		"module/services/query.ts": `${M}/services/query.ts`,
		"module/services/get.ts": `${M}/services/get.ts`,
		"module/services/list.ts": `${M}/services/list.ts`,
		"module/services/replace.ts": `${M}/services/replace.ts`,
		"module/services/withdraw.ts": `${M}/services/withdraw.ts`,
		"module/services/answerStart.ts": `${M}/services/answerStart.ts`,
		"module/services/benchStart.ts": `${M}/services/benchStart.ts`,
		"module/readModels/index.ts": `${M}/readModels/documentIndex.ts`,
		"module/readModels/index.test.ts": `${M}/readModels/documentIndex.test.ts`,
		[auth ? "module/auth/entity.test.ts" : "module/entity.test.ts"]:
			`${M}/entity.test.ts`,
		...(auth ? {} : { "module/access.ts": `${M}/access.ts` }),
		...(auth
			? {
					"module/auth/reads.test.ts": `${M}/reads.test.ts`,
					"test/auth/reads.test.ts": `${I}/Document.reads.test.ts`,
					"module/auth/writes.test.ts": `${M}/writes.test.ts`,
				}
			: {}),
		"flows/ingest.ts": `${M}/flows/ingest.ts`,
		"flows/ingest.test.ts": `${M}/flows/ingest.test.ts`,
		[auth ? "start/auth/ingest.start.test.ts" : "start/ingest.start.test.ts"]:
			`${M}/ingest.start.test.ts`,
		"test/ingest.kill.test.ts": `${I}/Document.ingest.kill.test.ts`,
		"test/ingest.worker.ts": `${I}/Document.ingest.worker.ts`,
		"test/ingested.ts": INGESTED,
		"test/scripted.ts": SCRIPTED,
		"test/index.test.ts": `${I}/Document.index.test.ts`,
		"test/erased.test.ts": `${I}/Document.erased.test.ts`,
		"live/embedding.test.ts": `${LIVE}/Models.embedding.test.ts`,
		...(auth
			? { "test/auth/starts.test.ts": `${I}/Document.starts.test.ts` }
			: {}),
		"prisma/migration.sql": CHUNK_MIGRATION,
		"flows/answer.ts": `${M}/flows/answer.ts`,
		"flows/answer.tools.ts": `${M}/flows/answer.tools.ts`,
		"flows/answer.test.ts": `${M}/flows/answer.test.ts`,
		"flows/bench.ts": `${M}/flows/bench.ts`,
		"flows/bench.test.ts": `${M}/flows/bench.test.ts`,
		[auth ? "start/auth/answer.start.test.ts" : "start/answer.start.test.ts"]:
			`${M}/answer.start.test.ts`,
		[auth ? "start/auth/bench.start.test.ts" : "start/bench.start.test.ts"]:
			`${M}/bench.start.test.ts`,
		"evals/bench/bench.eval.ts": `${M}/evals/bench/bench.eval.ts`,
		"evals/bench/bench.corpus.json": `${M}/evals/bench/bench.corpus.json`,
		"evals/bench/bench.qrels.json": `${M}/evals/bench/bench.qrels.json`,
		"evals/answer/answer.eval.ts": `${M}/evals/answer/answer.eval.ts`,
	};
}

const COMMAND = [
	`${M}/commands/index.ts`,
	`${M}/commands/rebuild.test.ts`,
	`${M}/commands/rebuild.ts`,
	"backend/src/providers/command/command.ts",
	"backend/src/providers/command/module.ts",
	"backend/src/wiring/command-runner/commands.test.ts",
	"backend/src/wiring/command-runner/commands.ts",
	"backend/src/wiring/command-runner/main.ts",
	"backend/src/wiring/command-runner/module.ts",
	"package.json",
];

const WRITTEN = [
	`${M}/module.ts`,
	`${M}/entities.ts`,
	`${M}/router.ts`,
	`${M}/facts.ts`,
	`${M}/state.ts`,
	`${M}/decide.ts`,
	`${M}/core.test.ts`,
	`${M}/samples.ts`,
	`${M}/repository.ts`,
	`${M}/split.ts`,
	`${M}/retrieval.ts`,
	`${M}/retrieval.test.ts`,
	EMBEDDER_FILE,
	`${M}/services/search.ts`,
	`${M}/services/add.ts`,
	`${M}/services/query.ts`,
	`${M}/services/list.ts`,
	`${M}/services/replace.ts`,
	`${M}/services/withdraw.ts`,
	`${M}/services/answerStart.ts`,
	`${M}/services/benchStart.ts`,
	`${M}/readModels/documentIndex.ts`,
	`${M}/readModels/documentIndex.test.ts`,
	`${M}/flows/biome.json`,
	`${M}/flows/ingest.ts`,
	`${M}/flows/ingest.test.ts`,
	`${M}/ingest.start.test.ts`,
	`${M}/entity.test.ts`,
	`${M}/flows.ts`,
	`${M}/facts.test.ts`,
	`${M}/registration.ts`,
	`${M}/deps.ts`,
	`${M}/rule.ts`,
	`${M}/scope.ts`,
	`${M}/services/get.ts`,
	`${M}/services/follow.ts`,
	`${M}/services/ingestSignal.ts`,
	`${M}/services/answerSignal.ts`,
	`${M}/services/benchSignal.ts`,
	`${M}/services/ingestFollow.ts`,
	`${M}/services/answerFollow.ts`,
	`${M}/services/benchFollow.ts`,
	`${M}/services/ingestList.ts`,
	`${M}/services/answerList.ts`,
	`${M}/services/benchList.ts`,
	"backend/src/providers/pages/module.ts",
	"backend/src/providers/pages/pages.ts",
	"backend/src/providers/pages/urls.ts",
	"backend/src/providers/pages/declared.ts",
	"backend/src/providers/pages/navigate.ts",
	"backend/src/providers/pages/navigate.test.ts",
	`${M}/reads.test.ts`,
	`${M}/writes.test.ts`,
	`${M}/surfaces.ts`,
	`${M}/readModels.ts`,
	`${M}/flows/answer.ts`,
	`${M}/flows/answer.tools.ts`,
	`${M}/flows/answer.test.ts`,
	`${M}/flows/bench.ts`,
	`${M}/flows/bench.test.ts`,
	`${M}/answer.start.test.ts`,
	`${M}/bench.start.test.ts`,
	`${MODELS_PROVIDER}/adapters/embedding/google/index.ts`,
	`${MODELS_PROVIDER}/ports/embedding.ts`,
	`${LIVE}/Models.embedding.google.test.ts`,
	...Object.keys(modelsFiles()).filter(
		(path) => ![`${LIVE}/models.test.ts`, LIVE_CONFIG].includes(path),
	),
	`${LIVE}/models.test.ts`,
	LIVE_CONFIG,
	`${LIVE}/Models.embedding.test.ts`,
	`${M}/evals.ts`,
	`${M}/evals/bench/bench.eval.ts`,
	`${M}/evals/bench/bench.corpus.json`,
	`${M}/evals/bench/bench.qrels.json`,
	`${M}/evals/answer/answer.eval.ts`,
	`${I}/Document.ingest.kill.test.ts`,
	`${I}/Document.ingest.worker.ts`,
	INGESTED,
	SCRIPTED,
	`${I}/Document.index.test.ts`,
	`${I}/Document.erased.test.ts`,
	"backend/test/erased.ts",
	`${I}/Document.starts.test.ts`,
	`${I}/Document.reads.test.ts`,
	`${I}/schema.test.ts`,
	"backend/src/modules/Journal/procedures.test.ts",
	"backend/src/modules/Journal/follow.ts",
	"backend/src/modules/Journal/from.ts",
	"backend/src/modules/Journal/from.test.ts",
	"backend/src/modules/Journal/limits.ts",
	"backend/src/modules/Journal/services/signal.ts",
	"backend/src/wiring/server/address.test.ts",
	"backend/src/wiring/worker/worker.test.ts",
	"backend/src/wiring/worker/worker.ts",
	"backend/src/modules/Journal/rebuild.ts",
	`${M}/services/rebuild.ts`,
	`${M}/services/rebuild.test.ts`,
	...COMMAND,
	INDEX_MIGRATION,
	CHUNK_MIGRATION,
	"compose.yaml",
	".env.example",
].sort();

const DB_LINES = [
	"run pnpm --filter ./backend db:generate, for the models DocumentIndex and DocumentChunk written into backend/prisma/schema.prisma: the client gains their types",
	"run pnpm --filter ./backend db:deploy: their tables document_index and document_chunk are created from the two migrations written beside it (the second written by hand, the chunk table external to Prisma's migrations)",
	"the integrated run needs pgvector from now on: every test applies every migration",
];
const EVAL_LINES = ["bench", "answer"].map(
	(flow) =>
		`run pnpm psytogen eval Document.${flow} --accept after pnpm install, and commit backend/src/modules/Document/evals/${flow}/${flow}.json: the eval holds a change written to fail, and pnpm evals fails a cell that does not pass while no result is committed`,
);
const IMAGE_LINE =
	"run docker compose up -d --wait to recreate the database on pgvector/pgvector:pg17-trixie (its data directory is kept)";
const IMAGE_BY_HAND =
	"change by hand in compose.yaml: image: pgvector/pgvector:pg17-trixie (the corpus's index needs pgvector)";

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

const PROVIDER: readonly string[] = [NAMES_FILE, MODELS_FILE];

const read = (dir: string, path: string) =>
	readFileSync(join(dir, ...path.split("/")), "utf8");

const timesIn = (held: readonly string[], block: readonly string[]) =>
	held.filter((_, at) => block.every((line, i) => held[at + i] === line.trim()))
		.length;

const write = (dir: string, path: string, text: string) =>
	writeFileSync(join(dir, ...path.split("/")), text);

function project({ auth = true } = {}): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-add-corpus-"));
	made.push(dir);
	newProject(dir, {
		name: "demo",
		mapper: "link:/m",
		flow: "link:/f",
		runtime: "link:/r",
		cli: "link:/c",
		auth,
	});
	return dir;
}

const corpus = (dir: string, options: Partial<AddCorpusOptions> = {}) =>
	addCorpus(dir, {
		module: "Document",
		read: existsSync(join(dir, HOOKS)) ? "owner" : "anyone",
		write: existsSync(join(dir, HOOKS)) ? "signed-in" : "anyone",
		flow: "link:/f",
		runtime: "link:/r",
		model: "link:/model",
		now: NOW,
		...options,
	});

function refusal(dir: string, options: Partial<AddCorpusOptions> = {}) {
	const before = tree(dir);
	let message: string | undefined;
	try {
		corpus(dir, options);
	} catch (error) {
		message = (error as Error).message;
	}
	expect(tree(dir)).toEqual(before);
	if (message === undefined) throw new Error("addCorpus did not refuse");
	return message;
}

function rendered(from: string, values: Record<string, string>): string {
	const text = substitute(
		readTemplates(templateDirectory("corpus"))[from] as string,
		values,
	);
	return from.endsWith(".ts") ? sortImports(text) : text;
}

const at = (insertion: { file: string; anchor: string }) => [
	insertion.file,
	insertion.anchor,
];

describe("addCorpus", () => {
	test("a project with auth: the module, its ingestion, the worker, the answer, the bench, their evals, the read model, the two migrations, the starts test, the two reads tests and the writes test at their places, the module's three as add module writes them, the models provider as add agent-type writes it, the pages' module as add flow writes it; the files written (the module's repository as add entity writes it, its follow service as add flow writes it and its own get, each flow's signal and follow services, its services add, answerStart and benchStart, its read, write and follow rules written from --read and --write and the scope its read rule gives a search, the journal's tests among them, the corpus's own samples.ts, and .env.example given the model's key), the evals config new wrote skipped; the image line, then the db and integrated lines, then the two evals' accepts", () => {
		const dir = project();
		const result = corpus(dir);
		for (const [from, to] of Object.entries(targets(true))) {
			expect(read(dir, to), to).toBe(framed(to, rendered(from, VALUES)));
		}
		const module = { ...moduleFiles("Document"), ...entityFiles("Document") };
		expect(read(dir, `${M}/entities.ts`)).toBe(module[`${M}/entities.ts`]);
		for (const file of [`${M}/module.ts`, `${M}/router.ts`]) {
			expect(inOrder(read(dir, file), module[file] as string), file).toBe(true);
		}
		expect(read(dir, INDEX_MIGRATION)).toBe(
			framed(INDEX_MIGRATION, rendered("prisma/index.sql", VALUES)),
		);
		for (const [path, text] of Object.entries(modelsFiles())) {
			expect(read(dir, path), path).toBe(text);
		}
		expect(existsSync(join(dir, M, "models.ts"))).toBe(false);
		expect(result.written).toEqual(WRITTEN);
		expect(result.skipped).toEqual([EVALS_CONFIG]);
		expect(result.byHand).toEqual([IMAGE_LINE, ...DB_LINES, ...EVAL_LINES]);
		expect(read(dir, ".env.example")).toMatch(
			/\n# The name the server's worker records on each step; unset, server-<pid>\.\n# WORKER=\n# Google's key, asked for while a model or the embedder is bound to Google's\.\n# Unset, the development model and embedder answer under NODE_ENV=development,\n# as pnpm dev sets it, saying so; anywhere else a process refuses without it\.\n# GOOGLE_GENERATIVE_AI_API_KEY=\n# xAI's key, asked for in the same way while a model is bound to xAI's\.\n# XAI_API_KEY=\n$/,
		);
		expect(result.dependencies).toEqual(["@psytogen/model@link:/model"]);
		const server = JSON.parse(read(dir, "backend/package.json"));
		expect(read(dir, `${M}/rule.ts`)).toContain(
			"export const mayRebuild = rule(hasRole(ADMIN));\n",
		);
		expect(server.dependencies["@psytogen/model"]).toBe("link:/model");
		const schema = read(dir, "backend/prisma/schema.prisma");
		expect(schema).toContain(
			'model DocumentIndex {\n  id     String          @id\n  seq    Int\n  state  Json\n  by     String?\n  stage  String\n  title  String\n  model  String?\n  chunks DocumentChunk[]\n\n  @@index([by, id])\n  @@map("document_index")\n}\n',
		);
		expect(schema).toContain(
			'model DocumentChunk {\n  document_id String\n  chunk       Int\n  text        String\n  tsv         Unsupported("tsvector")?\n  embedding   Unsupported("halfvec(768)")\n  document    DocumentIndex               @relation(fields: [document_id], references: [id], onDelete: Cascade)\n\n  @@id([document_id, chunk])\n  @@map("document_chunk")\n}\n\n// psytogen:models',
		);
		expect(schema).not.toContain("postgresqlExtensions");
		const config = read(dir, "backend/prisma.config.ts");
		expect(config).toContain(
			'\texperimental: { externalTables: true },\n\ttables: {\n\t\texternal: [\n\t\t\t"public.document_chunk",\n\t\t\t// psytogen:external-tables\n\t\t],\n\t},\n\t// psytogen:prisma-config\n',
		);
		expect(read(dir, EMBEDDER_FILE)).toContain("export const DIMS = 768;\n");
		expect(read(dir, CHUNK_MIGRATION)).toContain(
			'CREATE INDEX "document_chunk_embedding_hnsw" ON "document_chunk" USING hnsw ("embedding" halfvec_cosine_ops);',
		);
	});

	test("each insertion once, in order: the module's three, the ingestion's as add flow makes them and, after its name's import, the ingestion's entry in the journal's limits.ts, the answer's and the bench's not made before (the agent type's deps lines after the answer's registry line), each with its entry after its name's import, the answer's models provider registered and default in its two lists, the evals' as add eval makes them, the read model's ten and the facts' two, then the models, prisma.config.ts's block and its table and the models and retrieval bullets: 133, each inserted but default's two, present in the provider the command writes", () => {
		const dir = project();
		const { insertions } = corpus(dir);
		const sibling = project();
		addModule(sibling, { name: "Document" });
		addEntity(sibling, { name: "Document" });
		const ingestRun = addFlow(sibling, {
			module: "Document",
			name: "ingest",
			flow: "link:/f",
			runtime: "link:/r",
		}).insertions;
		const ruleFile = `${M}/rule.ts`;
		const flowed = ingestRun
			.map(at)
			.map(([file, anchor]) =>
				file === ruleFile && anchor === "imports"
					? [file, "role-imports"]
					: [file as string, anchor as string],
			);
		const fresh = (name: string) =>
			addFlow(sibling, {
				module: "Document",
				name,
				flow: "link:/f",
				runtime: "link:/r",
			}).insertions.filter((each) => each.outcome === "inserted");
		const answerRun = fresh("answer");
		const answered = answerRun
			.map(at)
			.filter(([file, anchor]) => !(file === ruleFile && anchor === "rules"));
		const benchRun = fresh("bench");
		const benched = benchRun.map(at);
		const nameAt = (
			run: readonly { lines: readonly string[] }[],
			name: string,
		) =>
			run.findIndex(
				(each) =>
					each.lines[0] ===
					`import { ${name}Follow as document${name.slice(0, 1).toUpperCase()}${name.slice(1)}Follow } from "./services/${name}Follow.ts";`,
			);
		const ingestName = nameAt(ingestRun, "ingest");
		const answerName = nameAt(answerRun, "answer");
		const benchName = nameAt(benchRun, "bench");
		expect(benchName).toBeGreaterThan(0);
		const entry = [LIMITS, "limits:flows"];
		const evaluated = ["bench", "answer"].flatMap((flow) =>
			addEval(sibling, { module: "Document", flow })
				.insertions.filter((each) => each.outcome === "inserted")
				.map(at),
		);
		const registryOf = (pairs: string[][]) =>
			pairs.findIndex(
				([file, anchor]) =>
					file === `${M}/registration.ts` && anchor === "flows",
			);
		const registry = registryOf(flowed);
		expect(registry).toBeGreaterThan(0);
		expect(ingestName).toBeGreaterThan(registry);
		const answerRegistry = registryOf(answered);
		expect(answerRegistry).toBeGreaterThan(0);
		expect(answerName).toBeGreaterThan(answerRegistry);
		expect(evaluated).toHaveLength(3);
		const expected = [
			["backend/psytogen.ts", "modulePaths"],
			[COMPOSER, "routers"],
			[COMPOSER, "router-imports"],
			...flowed.slice(0, registry + 1),
			...flowed.slice(registry + 1, ingestName + 1),
			entry,
			...flowed.slice(ingestName + 1),
			...answered.slice(0, answerRegistry + 1),
			...AGENT_TYPE_DEPS.map(({ anchor }) => [`${M}/deps.ts`, anchor]),
			...answered.slice(answerRegistry + 1, answerName + 1),
			entry,
			...answered.slice(answerName + 1),
			[ENV_FILE, "config"],
			[ENV_FILE, "config"],
			["backend/psytogen.ts", "modulePaths"],
			["backend/src/wiring/server/index.ts", "start-imports"],
			["backend/src/wiring/server/index.ts", "start"],
			[NAMES_FILE, "model-names"],
			[MODELS_FILE, "model-adapters"],
			...benched.slice(0, benchName + 1),
			entry,
			...benched.slice(benchName + 1),
			...evaluated,
			[`${M}/readModels.ts`, "read-model-declarations"],
			[`${M}/module.ts`, "module-tables"],
			[`${M}/module.ts`, "module-tables"],
			[`${M}/registration.ts`, "derived-tables"],
			[`${M}/registration.ts`, "registration-imports"],
			[`${M}/registration.ts`, "projections"],
			[`${M}/registration.ts`, "rebuilds"],
			[`${M}/registration.ts`, "registration-imports"],
			[`${M}/registration.ts`, "registration-imports"],
			[`${M}/registration.ts`, "repositories"],
			[`${M}/registration.ts`, "registration-imports"],
			[`${M}/registration.ts`, "facts"],
			[`${M}/repository.ts`, "repository"],
			[`${M}/repository.ts`, "repository"],
			["backend/prisma/schema.prisma", "models"],
			["backend/prisma.config.ts", "prisma-config"],
			["backend/prisma.config.ts", "external-tables"],
			...["list", "replace", "withdraw"].flatMap(() => [
				[`${M}/router.ts`, "imports"],
				[`${M}/router.ts`, "procedures"],
				[`${M}/surfaces.ts`, "surfaces"],
			]),
			["CLAUDE.md", BRIEFING_ANCHOR],
			["CLAUDE.md", BRIEFING_ANCHOR],
			["backend/psytogen.ts", "modulePaths"],
			["backend/psytogen.ts", "modulePaths"],
			["backend/src/wiring/command-runner/commands.ts", "registry-imports"],
			["backend/src/wiring/command-runner/commands.ts", "registries"],
			[`${M}/commands/index.ts`, "command-imports"],
			[`${M}/commands/index.ts`, "command-entries"],
			["CLAUDE.md", BRIEFING_ANCHOR],
		];
		expect(insertions.map(at)).toEqual(expected);
		expect(
			insertions.map((each) =>
				PROVIDER.includes(each.file) ? "default" : each.outcome,
			),
		).toEqual(
			expected.map(([file]) =>
				PROVIDER.includes(file as string)
					? "default"
					: file === `${M}/rule.ts`
						? "present"
						: "inserted",
			),
		);
		expect(
			insertions
				.filter((each) => PROVIDER.includes(each.file))
				.map((each) => each.outcome),
		).toEqual(["present", "present"]);
		expect(
			insertions.filter((each) => each.lines[0] === LIMITS_IMPORT.trimEnd()),
		).toEqual([]);
		expect(
			insertions
				.filter((each) => each.file === LIMITS)
				.map((each) => each.lines),
		).toEqual(
			["ingest", "answer", "bench"].map((name) =>
				corpusLimits("Document", name),
			),
		);
		const tail = insertions.slice(-35, -17).map((each) => each.lines);
		const lines = tail.slice(0, 17);
		expect(lines[0]).toEqual([
			"export const documentIndexReadModel = psytogen.defineReadModel({",
			'\tname: "documentIndex",',
			'\tmodule: "Document",',
			'\tfrom: ["Document"],',
			'\tkept: ["inline"],',
			'\ttables: ["document_index", "document_chunk"],',
			'\trebuild: "backend/src/modules/Document/registration.ts",',
			"});",
		]);
		expect(lines.slice(1, 6)).toEqual([
			['"document_index",'],
			['"document_chunk",'],
			['"document_index",'],
			[
				"import {",
				"\tprojectDocumentIndex,",
				"\trebuildDocumentIndex,",
				'} from "./readModels/documentIndex.ts";',
			],
			["projectDocumentIndex,"],
		]);
		expect(lines[6]).toEqual([
			"documentIndex: {",
			"\t...rebuildDocumentIndex,",
			'\tclear(sql: PostgresStore["sql"], ids) {',
			`\t\treturn sql\`DELETE FROM document_index WHERE \${sql.in("id", ids)}\`;`,
			"\t},",
			"},",
		]);
		expect(lines[7]).toEqual([
			'import { type PostgresStore, repository } from "@psytogen/flow";',
		]);
		expect(lines[8]).toEqual([
			'import { rebuildIn } from "../Journal/rebuild.ts";',
		]);
		expect(lines.slice(10, 12)).toEqual([
			['import * as facts from "./facts.ts";'],
			["facts,"],
		]);
		expect(lines.slice(12, 14).map((each) => each[1])).toEqual([
			"export interface Held extends Loaded {",
			"export function next(held: Held | undefined, fact: Stored): Held | undefined {",
		]);
		expect(lines.slice(16)).toEqual([['"public.document_chunk",']]);
		expect(
			insertions.slice(-18, -9).map((each) => each.lines[0]?.split(":")[0]),
		).toEqual([
			'import { list as documentList } from "./services/list.ts";',
			"list",
			"export const listSurface = defineSurface({",
			'import { replace as documentReplace } from "./services/replace.ts";',
			"replace",
			"export const replaceSurface = defineSurface({",
			'import { withdraw as documentWithdraw } from "./services/withdraw.ts";',
			"withdraw",
			"export const withdrawSurface = defineSurface({",
		]);
		expect(insertions.at(-9)?.lines).toEqual(modelsBullet());
		expect(insertions.at(-8)?.lines).toEqual(corpusBullet());
		const deps = read(dir, `${M}/deps.ts`)
			.split("\n")
			.map((line) => line.trim());
		for (const { lines: each } of AGENT_TYPE_DEPS) {
			expect(timesIn(deps, each), each.join(" ")).toBe(1);
		}
	});

	test("a second run writes nothing: every file skipped, no migration stamped again, every insertion present, the tree byte-equal", () => {
		const dir = project();
		corpus(dir);
		const before = tree(dir);
		const again = corpus(dir, { now: new Date("2026-11-05T09:00:00Z") });
		expect(again.written).toEqual([]);
		expect(again.skipped).toEqual(
			[
				...WRITTEN.filter(
					(path) =>
						path !== "compose.yaml" &&
						path !== ".env.example" &&
						path !== "package.json" &&
						path !== INDEX_MIGRATION &&
						path !== CHUNK_MIGRATION,
				),
				EVALS_CONFIG,
			].sort(),
		);
		expect(new Set(again.insertions.map((each) => each.outcome))).toEqual(
			new Set(["present"]),
		);
		expect(again.dependencies).toBeUndefined();
		expect(again.byHand).toEqual(EVAL_LINES);
		expect(tree(dir)).toEqual(before);
	});

	test("the journal's limits.ts holds the corpus's three entries directly above its anchor, the ingestion's, the answer's, then the bench's, each the lines corpusLimits answers one tab in, and the router imports none of it; the same on a project already holding a flow", () => {
		const template = readTemplates(templateDirectory("flow-provider"))[
			"limits.ts"
		] as string;
		expect(template.split(ANCHOR)).toHaveLength(2);
		for (const withFlow of [false, true]) {
			const dir = project();
			if (withFlow) {
				addModule(dir, { name: "Order" });
				addEntity(dir, { name: "Order" });
				addFlow(dir, {
					module: "Order",
					name: "fulfil",
					flow: "link:/f",
					runtime: "link:/r",
				});
				expect(read(dir, LIMITS)).toBe(template);
			}
			corpus(dir);
			expect(read(dir, LIMITS), String(withFlow)).toBe(
				template.replace(ANCHOR, `${entries()}${ANCHOR}`),
			);
			expect(read(dir, `${M}/router.ts`)).not.toContain(LIMITS_IMPORT);
		}
	});

	test("a limits.ts holding no // psytogen:limits:flows, and one holding it twice: refused in one line naming the file and the anchor, no byte moved", () => {
		for (const times of [0, 2]) {
			const dir = project();
			addModule(dir, { name: "Order" });
			addEntity(dir, { name: "Order" });
			addFlow(dir, {
				module: "Order",
				name: "fulfil",
				flow: "link:/f",
				runtime: "link:/r",
			});
			const text = read(dir, LIMITS);
			expect(text.split(ANCHOR)).toHaveLength(2);
			write(dir, LIMITS, text.replace(ANCHOR, ANCHOR.repeat(times)));
			expect(refusal(dir)).toBe(
				`add corpus is refused, nothing written: ${LIMITS} holds no single // psytogen:limits:flows`,
			);
		}
	});

	test("a corpus whose flows are on disk and whose entries are not: the command run again inserts no entry, the tree byte-equal", () => {
		const dir = project();
		corpus(dir);
		const limits = read(dir, LIMITS);
		expect(limits.split(entries())).toHaveLength(2);
		write(dir, LIMITS, limits.replace(entries(), ""));
		const before = tree(dir);
		const again = corpus(dir, { now: new Date("2026-11-05T09:00:00Z") });
		expect(again.insertions.filter((each) => each.file === LIMITS)).toEqual([]);
		expect(
			again.insertions.filter((each) => each.outcome !== "present"),
		).toEqual([]);
		expect(tree(dir)).toEqual(before);
	});

	test("without auth: the retry answered anyone, the public builder, the tests' no-auth copies", () => {
		const dir = project({ auth: false });
		corpus(dir);
		for (const [from, to] of Object.entries(targets(false))) {
			expect(read(dir, to), to).toBe(
				framed(
					to,
					rendered(from, {
						...VALUES,
						retryAnswer: "anyone",
						roleOf: "../access.ts",
					}),
				),
			);
		}
		expect(read(dir, `${M}/flows/ingest.ts`)).toContain(
			'waits: { retry: { answer: "anyone" } }',
		);
		const router = read(dir, `${M}/router.ts`);
		expect(router).toContain("ingestStart: publicProcedure\n");
		expect(router).not.toContain("protectedProcedure");
		expect(existsSync(join(dir, I, "Document.starts.test.ts"))).toBe(false);
	});

	test("--read: the form written as the module's READ, each form the command takes; refused, nothing written, when absent (naming the forms, no default), a form it does not take, a role name add surface refuses, and on a project without auth any form but anyone", () => {
		for (const form of [
			"anyone",
			"signed-in",
			"role:staff",
			"owner",
			"agents",
		]) {
			const dir = project();
			corpus(dir, { read: form });
			const rule = read(dir, `${M}/rule.ts`);
			expect(rule, form).toBe(
				corpusRule({ module: "Document", read: form, write: VALUES.write }),
			);
			expect(rule, form).toContain(
				`export const mayRead = rule<Read>(${corpusRuleOf(form, READ_RULES)});\n`,
			);
			expect(heldRead(rule, read(dir, ROLES)), form).toBe(form);
		}
		const dir = project();
		expect(refusal(dir, { read: undefined })).toBe(
			"add corpus is refused, nothing written: add corpus needs --read <form>, who may read the corpus's documents: anyone, signed-in, role:<name>, owner or agents; there is no default",
		);
		expect(refusal(dir, { read: undefined, write: undefined })).toBe(
			"add corpus is refused, nothing written: add corpus needs --read <form>, who may read the corpus's documents: anyone, signed-in, role:<name>, owner or agents; there is no default; and --write <form>, who may add documents to the corpus: anyone, signed-in or role:<name>; there is no default",
		);
		expect(refusal(dir, { read: "everyone" })).toBe(
			'add corpus is refused, nothing written: --read must be anyone, signed-in, role:<name>, owner or agents; got "everyone"',
		);
		expect(refusal(dir, { read: "role:Staff" })).toBe(
			'add corpus is refused, nothing written: the role name "Staff" must start with a lower-case letter and hold only letters and digits',
		);
		const bare = project({ auth: false });
		for (const form of ["signed-in", "role:staff", "owner", "agents"]) {
			expect(refusal(bare, { read: form }), form).toBe(
				`add corpus is refused, nothing written: --read ${form} needs sessions, and this project was written with --no-auth: its corpus is read by anyone (--read anyone)`,
			);
		}
		corpus(bare, { read: "anyone" });
		expect(read(bare, `${M}/rule.ts`)).toBe(
			rendered("module/rule.ts", {
				...VALUES,
				read: "anyone",
				write: "anyone",
			}),
		);
	});

	test("--write: the form written as the module's WRITE, each form the command takes; refused, nothing written, when absent (naming the forms, no default), owner and agents (saying why each is no form of adding), a form it does not take, a role name add surface refuses, and on a project without auth any form but anyone", () => {
		for (const form of ["anyone", "signed-in", "role:editor", "role:admin"]) {
			const dir = project();
			corpus(dir, { write: form });
			const rule = read(dir, `${M}/rule.ts`);
			expect(rule, form).toBe(
				corpusRule({ module: "Document", read: VALUES.read, write: form }),
			);
			expect(rule, form).toContain(
				`export const mayWrite = rule(${corpusRuleOf(form, WRITE_RULES)});\n`,
			);
			expect(rule, form).toContain(
				{
					"role:editor":
						"export const mayChange = rule<Read>(\n\tanyOf(hasRole(ADMIN), allOf(hasRole(EDITOR), isOwner)),\n);\n",
					"role:admin":
						"export const mayChange = rule<Read>(hasRole(ADMIN));\n",
				}[form] ??
					"export const mayChange = rule<Read>(anyOf(hasRole(ADMIN), isOwner));\n",
			);
			expect(heldWrite(rule, read(dir, ROLES)), form).toBe(form);
			expect(read(dir, `${M}/router.ts`), form).toContain(
				"\t.mutation(serve(documentAdd)),\n",
			);
		}
		const dir = project();
		expect(refusal(dir, { write: undefined })).toBe(
			"add corpus is refused, nothing written: add corpus needs --write <form>, who may add documents to the corpus: anyone, signed-in or role:<name>; there is no default",
		);
		expect(refusal(dir, { write: "owner" })).toBe(
			"add corpus is refused, nothing written: --write owner is not a form of adding: every document is the person's who adds it, so it would admit whoever signed-in admits; to let each person add documents only they read, give --write signed-in --read owner",
		);
		expect(refusal(dir, { write: "agents" })).toBe(
			"add corpus is refused, nothing written: --write agents is not a form of adding: no tool of an agent adds a document, and an agent's tool acts for the person it talks with; give who may add documents: anyone, signed-in or role:<name>",
		);
		expect(refusal(dir, { write: "everyone" })).toBe(
			'add corpus is refused, nothing written: --write must be anyone, signed-in or role:<name>; got "everyone"',
		);
		expect(refusal(dir, { write: "role:Editor" })).toBe(
			'add corpus is refused, nothing written: the role name "Editor" must start with a lower-case letter and hold only letters and digits',
		);
		const bare = project({ auth: false });
		for (const form of ["signed-in", "role:editor"]) {
			expect(refusal(bare, { write: form }), form).toBe(
				`add corpus is refused, nothing written: --write ${form} needs sessions, and this project was written with --no-auth: documents are added by anyone (--write anyone)`,
			);
		}
	});

	test("--write on a module holding its rules: left out, the rule kept and nothing written; the same form, nothing written; another form, or a rule of the project's own holding no WRITE, refused naming it, nothing written", () => {
		const dir = project();
		corpus(dir);
		const before = tree(dir);
		expect(corpus(dir, { write: undefined }).written).toEqual([]);
		expect(corpus(dir, { write: "signed-in" }).written).toEqual([]);
		expect(tree(dir)).toEqual(before);
		expect(refusal(dir, { write: "role:editor" })).toBe(
			`add corpus is refused, nothing written: ${M}/rule.ts adds documents as signed-in, and --write role:editor names another form; the file is the project's and is never rewritten: change its mayWrite by hand, or run add corpus without --write`,
		);
		write(
			dir,
			`${M}/rule.ts`,
			read(dir, `${M}/rule.ts`).replace(
				"export const mayWrite = rule(signedIn);\n",
				"export const mayWrite = rule(anyOf(signedIn));\n",
			),
		);
		expect(refusal(dir, { write: "signed-in" })).toBe(
			`add corpus is refused, nothing written: ${M}/rule.ts adds documents by a rule of its own, and --write signed-in names another form; the file is the project's and is never rewritten: change its mayWrite by hand, or run add corpus without --write`,
		);
		expect(corpus(dir, { write: undefined }).written).toEqual([]);
	});

	test("--read on a module holding its rule: left out, the rule kept and nothing written; the same form, nothing written; another form, or a rule of the project's own holding no READ, refused naming it, nothing written", () => {
		const dir = project();
		corpus(dir, { read: "owner" });
		const before = tree(dir);
		expect(corpus(dir, { read: undefined }).written).toEqual([]);
		expect(corpus(dir, { read: "owner" }).written).toEqual([]);
		expect(tree(dir)).toEqual(before);
		expect(refusal(dir, { read: "anyone" })).toBe(
			`add corpus is refused, nothing written: ${M}/rule.ts reads the corpus as owner, and --read anyone names another form; the file is the project's and is never rewritten: change its mayRead by hand, or run add corpus without --read`,
		);
		write(
			dir,
			`${M}/rule.ts`,
			read(dir, `${M}/rule.ts`).replace(
				"export const mayRead = rule<Read>(anyOf(hasRole(ADMIN), isOwner));\n",
				"export const mayRead = rule<Read>(anyOf(isOwner, hasRole(ADMIN)));\n",
			),
		);
		expect(refusal(dir, { read: "owner" })).toBe(
			`add corpus is refused, nothing written: ${M}/rule.ts reads the corpus by a rule of its own, and --read owner names another form; the file is the project's and is never rewritten: change its mayRead by hand, or run add corpus without --read`,
		);
		expect(corpus(dir, { read: undefined }).written).toEqual([]);
	});

	test("--dims 1536: the model's halfvec, the migration's and DIMS", () => {
		const dir = project();
		corpus(dir, { dims: 1536 });
		expect(read(dir, "backend/prisma/schema.prisma")).toContain(
			'  embedding   Unsupported("halfvec(1536)")\n  document    DocumentIndex                @relation(',
		);
		expect(read(dir, CHUNK_MIGRATION)).toContain(
			'    "embedding" halfvec(1536) NOT NULL,\n',
		);
		expect(read(dir, EMBEDDER_FILE)).toContain("export const DIMS = 1536;\n");
	});

	test("one embedder for the project: a second corpus takes its DIMS, and one naming another --dims is refused, nothing written", () => {
		const dir = project();
		corpus(dir, { dims: 1536 });
		const second = corpus(dir, { module: "HelpDesk", dims: undefined });
		expect(second.written).not.toContain(EMBEDDER_FILE);
		expect(
			read(
				dir,
				"backend/prisma/migrations/20261104120001_help_desk_chunk/migration.sql",
			),
		).toContain('    "embedding" halfvec(1536) NOT NULL,\n');
		expect(() => corpus(dir, { module: "Faq", dims: 768 })).toThrow(
			`add corpus is refused, nothing written: the project's embedder, ${EMBEDDER_FILE}, holds 1536 values (its DIMS), and --dims 768 names another; one embedder serves every corpus and memory: leave --dims out, or change DIMS and every chunk table's halfvec by hand first`,
		);
		expect(existsSync(join(dir, "backend/src/modules/Faq"))).toBe(false);
	});

	test("refused, nothing written: a module add module wrote (its facts.ts without the four kinds)", () => {
		const dir = project();
		addModule(dir, { name: "Document" });
		addEntity(dir, { name: "Document" });
		expect(refusal(dir)).toBe(
			"add corpus is refused, nothing written: backend/src/modules/Document/facts.ts is there without the facts DocumentReceived, DocumentSplit, DocumentEmbedded and DocumentIndexed (as add corpus writes it)",
		);
	});

	test("refused, nothing written: a module.ts add corpus did not write (Journal's, and a corpus's without its mark, // psytogen:module-tables), a bad module name, no backend/psytogen.ts; a corpus's module.ts edited elsewhere is the corpus's, and the same corpus again writes nothing", () => {
		const dir = project();
		expect(refusal(dir, { module: "Journal" })).toBe(
			"add corpus is refused, nothing written: backend/src/modules/Journal/module.ts is there, and add corpus did not write it",
		);
		corpus(dir);
		write(
			dir,
			`${M}/module.ts`,
			read(dir, `${M}/module.ts`).replace('\tlayer: "modules",\n', ""),
		);
		const edited = tree(dir);
		expect(corpus(dir).written).toEqual([]);
		expect(tree(dir)).toEqual(edited);
		write(
			dir,
			`${M}/module.ts`,
			read(dir, `${M}/module.ts`).replace(
				"\t\t// psytogen:module-tables\n",
				"",
			),
		);
		expect(refusal(dir)).toBe(
			"add corpus is refused, nothing written: backend/src/modules/Document/module.ts is there, and add corpus did not write it",
		);
		expect(refusal(dir, { module: "document" })).toBe(
			'the module name "document" must start with an upper-case letter and hold only letters and digits',
		);
		const bare = mkdtempSync(join(tmpdir(), "psytogen-add-corpus-"));
		made.push(bare);
		expect(refusal(bare)).toBe(
			"add corpus needs backend/psytogen.ts under the root, as psytogen new writes it",
		);
	});

	test("refused, nothing written, whatever the formatter: a module whose key in snake case passes 42 characters, naming <m>_chunk_embedding_hnsw and Postgres's 63", () => {
		expect(CORPUS_KEY_MAX).toBe(42);
		const fits = `D${"x".repeat(41)}`;
		expect(corpusNameProblem(fits, { formatted: true })).toBeUndefined();
		const long = `D${"x".repeat(42)}`;
		const snake = `d${"x".repeat(42)}`;
		const says = `the module name "${long}" is refused for a corpus: its key in snake case, "${snake}", is longer than 42 characters, so its index's name, ${snake}_chunk_embedding_hnsw, would pass Postgres's identifier limit of 63`;
		expect(`${snake}_chunk_embedding_hnsw`).toHaveLength(64);
		expect(corpusNameProblem(long, { formatted: true })).toBe(says);
		expect(refusal(project(), { module: long, formatted: true })).toBe(says);
		expect(refusal(project(), { module: long })).toBe(
			`the module name "${long}" is longer than 16 characters: its entity's decide.ts would pass the project's 80 columns, which its lint refuses; run pnpm install first and the name is taken`,
		);
	});

	test("refused, nothing written: the read model's declaration with no retrieval.ts is another's", () => {
		const dir = project();
		corpus(dir);
		rmSync(join(dir, ...`${M}/retrieval.ts`.split("/")));
		expect(refusal(dir)).toBe(
			`add corpus is refused, nothing written: ${M}/readModels.ts already holds documentIndexReadModel, and there is no ${M}/retrieval.ts; add corpus did not write it`,
		);
	});

	test("refused, nothing written: a prisma.config.ts written earlier, holding no // psytogen:prisma-config", () => {
		const dir = project();
		const config = "backend/prisma.config.ts";
		write(
			dir,
			config,
			read(dir, config).replace("\t// psytogen:prisma-config\n", ""),
		);
		expect(refusal(dir)).toBe(
			"add corpus is refused, nothing written: backend/prisma.config.ts holds no single // psytogen:prisma-config",
		);
	});

	test("two corpora in two modules each declare a read model of their module's name, which the map holds once; a corpus whose name another module's read model holds is refused, nothing written", () => {
		const dir = project();
		corpus(dir);
		corpus(dir, { module: "Note" });
		const note = "backend/src/modules/Note";
		expect(read(dir, `${M}/readModels.ts`)).toContain(
			'\tname: "documentIndex",\n',
		);
		expect(read(dir, `${note}/readModels.ts`)).toContain(
			'\tname: "noteIndex",\n',
		);
		expect(read(dir, `${note}/registration.ts`)).toContain(
			"\t\tprojectNoteIndex,\n",
		);
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addReadModel(dir, {
			module: "Order",
			name: "helpIndex",
			from: "Order",
			kept: ["on-read"],
		});
		expect(refusal(dir, { module: "Help" })).toBe(
			'add corpus is refused, nothing written: the module Order already has a read model "helpIndex" (backend/src/modules/Order/readModels.ts), the name this corpus\'s read model takes; rename that read model, or add the corpus under another module name',
		);
	});

	test("refused, nothing written: the model DocumentIndex or DocumentChunk held otherwise, another model mapping either table", () => {
		const schema = "backend/prisma/schema.prisma";
		for (const [model, line] of [
			[
				'model DocumentIndex {\n  id String @id\n\n  @@map("other")\n}\n',
				"add corpus is refused, nothing written: backend/prisma/schema.prisma already holds the model DocumentIndex",
			],
			[
				'model DocumentChunk {\n  id String @id\n\n  @@map("other")\n}\n',
				"add corpus is refused, nothing written: backend/prisma/schema.prisma already holds the model DocumentChunk",
			],
			[
				'model Chunks {\n  id String @id\n\n  @@map("document_chunk")\n}\n',
				"add corpus is refused, nothing written: a model of backend/prisma/schema.prisma already maps the table document_chunk",
			],
			[
				'model Documents {\n  id String @id\n\n  @@map("document_index")\n}\n',
				"add corpus is refused, nothing written: a model of backend/prisma/schema.prisma already maps the table document_index",
			],
		] as const) {
			const dir = project();
			write(dir, schema, `${read(dir, schema)}\n${model}`);
			expect(refusal(dir)).toBe(line);
		}
	});

	test("the image: compose.yaml's postgres:17.6 line rewritten to pgvector's and counted in written; another image left alone and the line given to change by hand; a file already on pgvector's image left alone with nothing said", () => {
		const dir = project();
		const compose = read(dir, "compose.yaml");
		const result = corpus(dir);
		expect(read(dir, "compose.yaml")).toBe(
			compose.replace(
				"    image: postgres:17.6\n",
				"    image: pgvector/pgvector:pg17-trixie\n",
			),
		);
		expect(result.written).toContain("compose.yaml");
		expect(result.byHand).toContain(IMAGE_LINE);
		const other = project();
		const own = compose.replace("postgres:17.6", "postgres:16.4");
		write(other, "compose.yaml", own);
		const left = corpus(other);
		expect(read(other, "compose.yaml")).toBe(own);
		expect(left.written).not.toContain("compose.yaml");
		expect(left.byHand).toEqual([IMAGE_BY_HAND, ...DB_LINES, ...EVAL_LINES]);
		const already = project();
		write(
			already,
			"compose.yaml",
			compose.replace("postgres:17.6", "pgvector/pgvector:pg17-trixie"),
		);
		const done = corpus(already);
		expect(done.written).not.toContain("compose.yaml");
		expect(done.byHand).toEqual([...DB_LINES, ...EVAL_LINES]);
	});

	test("dimsProblem: a whole number from 128 to 3,072, 768 by default; addCorpus refuses another, nothing written", () => {
		expect([DIMS_MIN, DEFAULT_DIMS, DIMS_MAX]).toEqual([128, 768, 3072]);
		for (const dims of ["128", "768", "3072", 1536]) {
			expect(dimsProblem(dims), String(dims)).toBeUndefined();
		}
		for (const dims of ["127", "3073", "768.5", "1e3", "-1", "", 0, 768.5]) {
			expect(dimsProblem(dims), String(dims)).toBe(
				`--dims must be a whole number from 128 to 3072 (the embedding's outputDimensionality); got "${dims}"`,
			);
		}
		expect(refusal(project(), { dims: 127 })).toBe(
			`--dims must be a whole number from 128 to 3072 (the embedding's outputDimensionality); got "127"`,
		);
	});

	test("the corpus's module is written with samples.ts of its own, the corpus set's, holding no sampleCreate; its core, read model, retrieval and entity tests and its integrated index test import it, and no test file under backend/ states the receive command", () => {
		const dir = project();
		const result = corpus(dir);
		const samples = `${M}/samples.ts`;
		expect(
			result.written.filter((path) => path.endsWith("/samples.ts")),
		).toEqual([samples]);
		expect(read(dir, samples)).toBe(rendered("module/samples.ts", VALUES));
		expect(read(dir, samples)).not.toContain("sampleCreate");
		for (const path of [
			`${M}/core.test.ts`,
			`${M}/readModels/documentIndex.test.ts`,
			`${M}/retrieval.test.ts`,
			`${M}/entity.test.ts`,
			`${I}/Document.index.test.ts`,
		]) {
			expect(read(dir, path), path).toContain('/samples.ts";\n');
		}
		const tests = Object.entries(tree(dir)).filter(
			([path]) => path.startsWith("backend/") && path.endsWith(".test.ts"),
		);
		expect(tests.length).toBeGreaterThan(0);
		for (const [path, text] of tests) {
			expect(text, path).not.toContain('type: "receive"');
		}
	});

	test("ingestedAsAdmin, which adds a document as an admin whatever the write rule says, and scriptedCorpus and replaceGateway, which put a double in place of the embedding, are defined or called in a file under backend/test and named only by tests and evals, with and without auth: no other file the command writes reaches them, so neither rule is bypassed and no gateway replaced outside a test", () => {
		for (const auth of [true, false]) {
			const dir = project({ auth });
			corpus(dir);
			for (const name of [
				"ingestedAsAdmin",
				"scriptedCorpus",
				"replaceGateway",
			]) {
				const naming = Object.entries(tree(dir))
					.filter(([, text]) => text.includes(name))
					.map(([path]) => path);
				expect(naming, `${auth} ${name}`).toContain(
					name === "ingestedAsAdmin" ? INGESTED : SCRIPTED,
				);
				for (const path of naming) {
					expect(
						path.endsWith(".test.ts") ||
							path.endsWith(".eval.ts") ||
							path.startsWith("backend/test/"),
						`${name} ${path}`,
					).toBe(true);
				}
			}
		}
	});

	test("the module's get rewritten by hand without its service, the service's import cut and entity.test.ts deleted: the same corpus again keeps the get as found, writes no entity.test.ts, and says so once, after its own lines", () => {
		const dir = project();
		corpus(dir);
		const router = `${M}/router.ts`;
		const entityTest = `${M}/entity.test.ts`;
		const edit = (path: string, from: string, to: string) => {
			const text = read(dir, path);
			expect(text, path).toContain(from);
			write(dir, path, text.replace(from, to));
		};
		edit(
			router,
			entityReads("Document", "protectedProcedure")
				.get.map((line) => `\t${line}\n`)
				.join(""),
			"\tget: protectedProcedure\n\t\t.input(z.object({ id: z.string() }))\n\t\t.query(({ input }) => ({ id: input.id })),\n",
		);
		edit(
			router,
			'import { get as documentGet } from "./services/get.ts";\n',
			"",
		);
		rmSync(join(dir, ...entityTest.split("/")));
		edit(
			"compose.yaml",
			"image: pgvector/pgvector:pg17-trixie",
			"image: postgres:16.4",
		);
		const again = corpus(dir, { now: new Date("2026-11-05T09:00:00Z") });
		expect(again.byHand).toEqual([
			IMAGE_BY_HAND,
			...EVAL_LINES,
			`kept: ${router} holds a get add corpus did not write, so ${entityTest}, the test of the get and the follow it writes, is not written; remove the key and run add corpus again to have both`,
		]);
		expect(again.written).not.toContain(entityTest);
		expect(again.skipped).not.toContain(entityTest);
		expect(existsSync(join(dir, ...entityTest.split("/")))).toBe(false);
	});

	test("planFlowOf over a pending module plans as on the written one and refuses as there; writes nothing; addFlowOf on the written one applies that plan; with the flow's file there, its key is its own", () => {
		const shape: FlowShape = {
			command: "add flow",
			files: flowFiles,
			imports: [],
		};
		const options = {
			module: "Document",
			name: "ingest",
			flow: "link:/f",
			runtime: "link:/r",
		};
		const written = project();
		addModule(written, { name: "Document" });
		addEntity(written, { name: "Document" });
		const pending = project();
		const module: Record<string, string> = {
			...moduleFiles("Document"),
			...entityFiles("Document"),
			[`${M}/rule.ts`]: read(written, `${M}/rule.ts`),
			[`${M}/registration.ts`]: read(written, `${M}/registration.ts`),
		};
		const registrations = "backend/src/wiring/worker/registrations.ts";
		writeFileSync(join(pending, registrations), read(written, registrations));
		const before = [tree(written), tree(pending)];
		const plan = planFlowOf(written, options, shape);
		expect(planFlowOf(pending, options, shape, module)).toEqual(plan);
		expect(() => planFlowOf(pending, options, shape)).toThrow(
			'the module "Document" is not in this project: no backend/src/modules/Document/module.ts (add it with psytogen add module Document)',
		);
		const router = `${M}/router.ts`;
		const odd = (module[router] as string).replace(
			"\t// psytogen:procedures",
			"\tingestStart: router({}),\n\t// psytogen:procedures",
		);
		const line =
			'the flow name "ingest" is refused: backend/src/modules/Document/router.ts already holds ingestStart, and there is no flows/ingest.ts; add flow did not write it';
		expect(() =>
			planFlowOf(pending, options, shape, { ...module, [router]: odd }),
		).toThrow(line);
		expect([tree(written), tree(pending)]).toEqual(before);
		const result = addFlowOf(written, options, shape);
		expect(result.written).toEqual(
			[
				".env.example",
				...Object.keys(plan.files).filter(
					(path) => !(path in (before[0] ?? {})),
				),
			].sort(),
		);
		expect(result.insertions.map(at)).toEqual(plan.planned.map(at));
		write(written, router, odd);
		const again = planFlowOf(written, options, shape);
		expect(
			again.planned.filter(
				(insertion) =>
					insertion.file === router && insertion.anchor === "procedures",
			).length,
		).toBe(6);
	});

	test("the answer and the bench: their files at their places, no kill test; their start, and the ingestion's, taking their input within its bounds and passing no count of a day, the ingestion's offering the module's service add, their follow and signal in the router and declared, each declared in flows.ts and registered handed deps", () => {
		const dir = project();
		corpus(dir);
		for (const name of ["answer", "bench"]) {
			for (const [from, to] of Object.entries(targets(true))) {
				if (!from.includes(`${name}.`)) continue;
				expect(read(dir, to), to).toBe(framed(to, rendered(from, VALUES)));
			}
			expect(existsSync(join(dir, I, `Document.${name}.kill.test.ts`))).toBe(
				false,
			);
			expect(existsSync(join(dir, I, `Document.${name}.worker.ts`))).toBe(
				false,
			);
		}
		const lines = (path: string) =>
			read(dir, path)
				.split("\n")
				.map((line) => line.trim());
		const holds = (held: string[], block: readonly string[]) =>
			held.join("\n").includes(block.map((line) => line.trim()).join("\n"));
		const router = lines(`${M}/router.ts`);
		const offering = (procedure: string, alias: string) => [
			`${procedure}: protectedProcedure`,
			`\t.input(${alias}.input)`,
			`\t.mutation(serve(${alias})),`,
		];
		for (const [procedure, alias, service] of [
			["ingestStart", "documentAdd", "add"],
			["answerStart", "documentAnswerStart", "answerStart"],
			["benchStart", "documentBenchStart", "benchStart"],
		] as const) {
			expect(holds(router, offering(procedure, alias))).toBe(true);
			expect(router).toContain(
				`import { ${service} as ${alias} } from "./services/${service}.ts";`,
			);
		}
		expect(router).not.toContain("start<");
		expect(router).not.toContain("../Journal/limits.ts");
		for (const service of ["answerStart", "benchStart"]) {
			expect(read(dir, `${M}/services/${service}.ts`)).toContain(
				"atMost(Schema.",
			);
		}
		const surfaces = lines(`${M}/surfaces.ts`);
		const flows = lines(`${M}/flows.ts`);
		const registration = lines(`${M}/registration.ts`);
		for (const name of ["answer", "bench"]) {
			const flow = `${name}Flow`;
			const following = `document${name.slice(0, 1).toUpperCase()}${name.slice(1)}Follow`;
			expect(
				holds(router, [
					`${name}Follow: protectedProcedure`,
					`.input(${following}.input)`,
					`.subscription(serveStream(${following})),`,
				]),
			).toBe(true);
			expect(router).toContain(
				`.mutation(serve(document${name.slice(0, 1).toUpperCase()}${name.slice(1)}Signal)),`,
			);
			expect(router).toContain(
				`import { ${name}Follow as ${following} } from "./services/${name}Follow.ts";`,
			);
			for (const procedure of ["Start", "Follow", "Signal"]) {
				expect(
					holds(
						surfaces,
						declaration(`${name}${procedure}`, {
							surface: `document.${name}${procedure}`,
							module: "Document",
							binding: "trpc",
						}),
					),
					`${name}${procedure}`,
				).toBe(true);
			}
			expect(
				holds(flows, [
					`export const ${flow} = defineFlow({`,
					`name: "Document.${name}",`,
					'module: "Document",',
					"});",
				]),
			).toBe(true);
			const alias = `document${name.slice(0, 1).toUpperCase()}${name.slice(1)}`;
			expect(registration).toContain(
				`import { definition as ${alias} } from "./flows/${name}.ts";`,
			);
			expect(registration).toContain(`${alias}(deps),`);
		}
		for (const name of ["ingest", "answer", "bench"]) {
			expect(read(dir, `${M}/flows/${name}.ts`), name).toContain(
				'waits: { retry: { answer: "role:admin" } }',
			);
		}
	});

	test("the two evals and their declarations in evals.ts as add eval writes them, its skeleton on the module's first eval; the evals config while absent; the evals bullet once", () => {
		const dir = project();
		const config = read(dir, EVALS_CONFIG);
		const result = corpus(dir);
		for (const [from, to] of Object.entries(targets(true))) {
			if (!from.startsWith("evals/")) continue;
			expect(read(dir, to), to).toBe(framed(to, rendered(from, VALUES)));
		}
		const skeleton = evalFiles("Document", "bench")[`${M}/evals.ts`] as string;
		const once = insertLine(
			skeleton,
			"evals",
			evalDeclaration("Document", "bench"),
		);
		if (once.outcome !== "inserted") throw new Error(once.outcome);
		const twice = insertLine(
			once.text,
			"evals",
			evalDeclaration("Document", "answer"),
		);
		if (twice.outcome !== "inserted") throw new Error(twice.outcome);
		expect(read(dir, `${M}/evals.ts`)).toBe(twice.text);
		expect(result.skipped).toContain(EVALS_CONFIG);
		expect(read(dir, EVALS_CONFIG)).toBe(config);
		const briefing = read(dir, "CLAUDE.md");
		expect(briefing.split(evalBullet()[0] as string)).toHaveLength(2);
		const bare = project();
		rmSync(join(bare, EVALS_CONFIG));
		const written = corpus(bare);
		expect(written.written).toContain(EVALS_CONFIG);
		expect(read(bare, EVALS_CONFIG)).toBe(config);
		const declared = written.insertions.filter(
			(each) => each.anchor === "evals",
		);
		expect(declared.map((each) => [each.file, each.lines])).toEqual([
			[`${M}/evals.ts`, evalDeclaration("Document", "bench")],
			[`${M}/evals.ts`, evalDeclaration("Document", "answer")],
		]);
	});

	test("the retrieval bullet once at the briefing's anchor, after add flow's bullet and the evals'; present on a second run; with no briefing, answered by hand", () => {
		expect(corpusBullet().join("\n")).toBe(
			[
				"- Retrieval: a corpus module, written once by `psytogen add corpus <Module>`: its ingestion",
				"  `flows/ingest.ts`, the read model `<key>Index`, `retrieval.ts` and the service `search`. The",
				"  chunk table's DDL is the hand-written migration `<stamp>_<m>_chunk`, kept out of Prisma's",
				"  migrations: add a column by your own migration. Its caps are in `Journal/limits.ts`. The",
				"  database needs pgvector, the image `compose.yaml` names.",
				"  Detail: `pnpm psytogen project-retrieval --help`.",
			].join("\n"),
		);
		const dir = project();
		const first = corpus(dir);
		const bullet = first.insertions.filter(
			(each) => each.anchor === BRIEFING_ANCHOR,
		);
		expect(bullet.at(-2)).toEqual({
			file: "CLAUDE.md",
			anchor: BRIEFING_ANCHOR,
			lines: corpusBullet(),
			outcome: "inserted",
		});
		const briefing = read(dir, "CLAUDE.md");
		expect(briefing).toContain(
			`${corpusBullet().join("\n")}\n${commandBullet().join("\n")}\n<!-- psytogen:runtime -->`,
		);
		expect(briefing.split(corpusBullet()[0] as string)).toHaveLength(2);
		const where = (lines: string[]) => briefing.indexOf(lines[0] as string);
		expect(where(flowBullet())).toBeLessThan(where(evalBullet()));
		expect(where(evalBullet())).toBeLessThan(where(corpusBullet()));
		const again = corpus(dir);
		expect(again.insertions.at(-8)).toMatchObject({
			lines: corpusBullet(),
			outcome: "present",
		});
		expect(read(dir, "CLAUDE.md")).toBe(briefing);
		const bare = project();
		rmSync(join(bare, "CLAUDE.md"));
		const unbriefed = corpus(bare);
		expect(unbriefed.insertions.at(-8)).toEqual({
			file: "CLAUDE.md",
			anchor: BRIEFING_ANCHOR,
			lines: corpusBullet(),
			outcome: "absent",
		});
		expect(existsSync(join(bare, "CLAUDE.md"))).toBe(false);
		expect(
			unbriefed.insertions
				.filter((each) => each.anchor === BRIEFING_ANCHOR)
				.every((each) => each.outcome === "absent"),
		).toBe(true);
	});

	test("the project's models provider while absent, as add agent-type writes it, registered once, and the agent type's deps.ts lines importing it once; a provider the engineer edited is kept; add agent-type <Module>.x after add corpus writes no models file and adds its pages alone", () => {
		const dir = project();
		const first = corpus(dir);
		for (const [path, text] of Object.entries(modelsFiles())) {
			expect(read(dir, path), path).toBe(text);
		}
		const registered = (text: string) =>
			text
				.split("\n")
				.filter((line) => line.trim() === `"${MODELS_PROVIDER}",`);
		expect(registered(read(dir, "backend/psytogen.ts"))).toHaveLength(1);
		expect(
			first.insertions
				.filter((each) => PROVIDER.includes(each.file))
				.map((each) => [each.anchor, each.lines, each.outcome]),
		).toEqual([
			["model-names", ['"default",'], "present"],
			["model-adapters", ["default: on(google, DEFAULT_MODEL),"], "present"],
		]);
		const kept = read(dir, NAMES_FILE).replace(
			'"default",\n',
			'"default",\n\t"other",\n',
		);
		write(dir, NAMES_FILE, kept);
		const again = corpus(dir);
		expect(again.skipped).toContain(NAMES_FILE);
		expect(read(dir, NAMES_FILE)).toBe(kept);
		addAgent(dir);
		expect(() =>
			addAgentType(dir, {
				module: "Document",
				name: "x",
				flow: "link:/f",
				runtime: "link:/r",
				model: "link:/model",
			}),
		).toThrow(
			`the agent type "Document.x" is refused, nothing written: its tests make the module's records by the create its samples send, which ${M}/decide.ts does not take`,
		);
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		const agentType = addAgentType(dir, {
			module: "Order",
			name: "x",
			flow: "link:/f",
			runtime: "link:/r",
			model: "link:/model",
		});
		const order = "backend/src/modules/Order";
		expect(agentType.written).toContain(`${order}/flows/x.ts`);
		expect(agentType.skipped).toContain(MODELS_FILE);
		expect(agentType.skipped).toContain(`${MODELS_PROVIDER}/module.ts`);
		expect(read(dir, NAMES_FILE)).toBe(kept);
		expect(existsSync(join(dir, order, "models.ts"))).toBe(false);
		expect(registered(read(dir, "backend/psytogen.ts"))).toHaveLength(1);
		const deps = read(dir, `${order}/deps.ts`)
			.split("\n")
			.map((line) => line.trim());
		for (const { lines } of [...AGENT_TYPE_DEPS, ...PAGES_DEPS]) {
			expect(timesIn(deps, lines), lines.join(" ")).toBe(1);
		}
	});

	test("a provider the engineer left without default: the corpus inserts it, the name its answer asks, once in each of the two lists, and a second run inserts nothing", () => {
		const dir = project();
		corpus(dir);
		const without = read(dir, MODELS_FILE).replace(
			"\tdefault: on(google, DEFAULT_MODEL),\n",
			"",
		);
		const unnamed = read(dir, NAMES_FILE).replace('\t"default",\n', "");
		expect(without + unnamed).not.toMatch(/\tdefault: |"default",/);
		write(dir, MODELS_FILE, without);
		write(dir, NAMES_FILE, unnamed);
		const again = corpus(dir);
		expect(
			again.insertions
				.filter((each) => PROVIDER.includes(each.file))
				.map((each) => each.outcome),
		).toEqual(["inserted", "inserted"]);
		for (const file of PROVIDER) {
			expect(read(dir, file), file).toBe(modelsFiles()[file]);
		}
		const third = corpus(dir);
		expect(
			third.insertions
				.filter((each) => PROVIDER.includes(each.file))
				.map((each) => each.outcome),
		).toEqual(["present", "present"]);
	});

	test("both orders end at one provider: on a project holding a flow and its agents, add agent-type then add corpus, and add corpus then add agent-type, leave the provider's files and the agents' configure.ts byte-equal, with and without --model; neither module holds a models file; add corpus inserts nothing into configure.ts", () => {
		for (const model of [undefined, "fast"]) {
			const order = (agentTypeFirst: boolean) => {
				const dir = project();
				addModule(dir, { name: "Order" });
				addEntity(dir, { name: "Order" });
				addFlow(dir, {
					module: "Order",
					name: "place",
					flow: "link:/f",
					runtime: "link:/r",
				});
				addAgent(dir);
				const agentType = () =>
					addAgentType(dir, {
						module: "Order",
						name: "assist",
						flow: "link:/f",
						runtime: "link:/r",
						model: "link:/model",
						...(model === undefined ? {} : { modelName: model }),
					});
				const agents = read(dir, AGENT_CONFIGURE);
				if (agentTypeFirst) agentType();
				corpus(dir);
				if (!agentTypeFirst) {
					expect(read(dir, AGENT_CONFIGURE)).toBe(agents);
					agentType();
				}
				expect(existsSync(join(dir, M, "models.ts"))).toBe(false);
				expect(
					existsSync(join(dir, "backend/src/modules/Order/models.ts")),
				).toBe(false);
				return Object.fromEntries(
					[...Object.keys(modelsFiles()), AGENT_CONFIGURE].map((path) => [
						path,
						read(dir, path),
					]),
				);
			};
			const agentTypeFirst = order(true);
			const corpusFirst = order(false);
			expect(corpusFirst, String(model)).toEqual(agentTypeFirst);
			expect(agentTypeFirst[AGENT_CONFIGURE]).toContain(
				"\n\tmodels: MODEL_NAMES,\n",
			);
			const names = agentTypeFirst[NAMES_FILE] as string;
			expect(names.includes('\t"fast",\n'), String(model)).toBe(
				model === "fast",
			);
		}
	});

	test("memory searches by meaning wherever the embedder and the module Memory both are, written the same whichever of add agent-type and add corpus runs second: the read model meaningIndex, its search and meaning.ts, its two tables in the module, the schema's two models and Prisma's external list once, its two migrations, the integrated test and the agent type's flow given meaning; an agent type with no corpus keeps recall by words, its compose unchanged", () => {
		const order = (agentTypeFirst: boolean) => {
			const dir = project();
			addModule(dir, { name: "Order" });
			addEntity(dir, { name: "Order" });
			addFlow(dir, {
				module: "Order",
				name: "place",
				flow: "link:/f",
				runtime: "link:/r",
			});
			addAgent(dir, { now: NOW });
			const agentType = () =>
				addAgentType(dir, {
					module: "Order",
					name: "assist",
					flow: "link:/f",
					runtime: "link:/r",
					model: "link:/model",
					now: NOW,
				});
			if (agentTypeFirst) {
				const compose = read(dir, "compose.yaml");
				const words = agentType();
				expect(words.written).not.toContain(
					"backend/src/modules/Memory/meaning.ts",
				);
				expect(read(dir, "compose.yaml")).toBe(compose);
				expect(
					read(dir, "backend/src/modules/Order/flows/assist.ts"),
				).not.toContain("meaning");
			}
			const corpusAdded = corpus(dir);
			const second = agentTypeFirst ? corpusAdded : agentType();
			expect(second.written).toContain("backend/src/modules/Memory/meaning.ts");
			expect(second.byHand).toContain(MEANING_BY_HAND);
			const schema = read(dir, SCHEMA_FILE);
			expect(schema.split("model MeaningIndex {")).toHaveLength(2);
			expect(schema).toContain('Unsupported("halfvec(768)")?');
			expect(
				read(dir, "backend/prisma.config.ts").split('"public.meaning_chunk",'),
			).toHaveLength(2);
			const migrations = Object.fromEntries(
				Object.entries(tree(dir, "backend/prisma/migrations")).filter(
					([path]) => /_(memory|meaning_index|meaning_chunk)\//.test(path),
				),
			);
			expect(Object.keys(migrations)).toHaveLength(3);
			return {
				...tree(dir, "backend/src/modules/Memory"),
				...migrations,
				flow: read(dir, "backend/src/modules/Order/flows/assist.ts"),
				test: read(dir, "backend/test/integrated/Memory.meaning.test.ts"),
			};
		};
		const agentTypeFirst = order(true);
		const corpusFirst = order(false);
		expect(corpusFirst).toEqual(agentTypeFirst);
		expect(agentTypeFirst.flow).toContain(
			'import { meaning } from "../../Memory/meaning.ts";\n',
		);
		expect(agentTypeFirst.flow).toContain(
			"\t\t\tkeep,\n\t\t\tmeaning,\n\t\t\tsummarise,\n",
		);
	});

	test("the Postgres proof backend/test/integrated/<Module>.index.test.ts, by the ingestion's plan: the chunk table's columns read by name before any document is ingested, embedding the halfvec of the embedder's DIMS, which --dims sets, as the migration's; the three indexes, the rebuild and the module's names", () => {
		const dir = project();
		const result = corpus(dir, { module: "HelpDesk", dims: 1536 });
		const path = `${I}/HelpDesk.index.test.ts`;
		expect(result.written).toContain(path);
		const proof = read(dir, path);
		expect(proof).toBe(
			rendered("test/index.test.ts", {
				...VALUES,
				Module: "HelpDesk",
				key: "helpDesk",
				readModel: "helpDeskIndex",
				index: "help_desk_index",
				chunk: "help_desk_chunk",
				dims: "1536",
			}),
		);
		const columns = proof.indexOf(
			"FROM pg_attribute a WHERE a.attrelid = 'help_desk_chunk'::regclass",
		);
		expect(columns).toBeGreaterThan(0);
		expect(columns).toBeLessThan(proof.indexOf("yield* ingestedAsAdmin("));
		expect(proof).toContain(
			[
				"\t\t\t\t\texpect(columns).toEqual([",
				'\t\t\t\t\t\t{ column: "document_id", type: "text" },',
				'\t\t\t\t\t\t{ column: "chunk", type: "integer" },',
				'\t\t\t\t\t\t{ column: "text", type: "text" },',
				'\t\t\t\t\t\t{ column: "tsv", type: "tsvector" },',
				`\t\t\t\t\t\t{ column: "embedding", type: \`halfvec(\${DIMS})\` },`,
				"\t\t\t\t\t]);",
			].join("\n"),
		);
		expect(proof).toContain(
			'import { DIMS, embed } from "../../src/providers/models/gateways/embed.ts";\n',
		);
		expect(read(dir, EMBEDDER_FILE)).toContain("export const DIMS = 1536;\n");
		expect(
			read(
				dir,
				"backend/prisma/migrations/20261104120001_help_desk_chunk/migration.sql",
			),
		).toContain('    "embedding" halfvec(1536) NOT NULL,\n');
		for (const name of [
			'"help_desk_chunk_embedding_hnsw",',
			'"help_desk_chunk_pkey",',
			'"help_desk_chunk_tsv_gin",',
			"FROM help_desk_chunk ORDER BY document_id, chunk`",
			"SELECT id, seq FROM help_desk_index ORDER BY id`",
			'const MODULE = "HelpDesk";',
		]) {
			expect(proof, name).toContain(name);
		}
		expect(proof.replaceAll("sampleDocument", "")).not.toContain("Document");
		expect(proof).not.toContain("document_index");
	});
});

describe("an add on a module whose decide takes no create says what does not fit", () => {
	const DIRECTORY = "backend/src/modules/Document";
	const SAMPLES = `${DIRECTORY}/samples.ts`;
	const unwritten = (command: string) =>
		`by hand: ${SAMPLES} is not written: ${DIRECTORY}/decide.ts takes no create command, which the samples ${command} writes send; the tests it wrote read sampleFacts from that file, so write the module's samples before pnpm typecheck (for a corpus's module, psytogen add corpus Document again writes its own)`;
	const unfit = `by hand: ${DIRECTORY}/services/make.ts, the service ${DIRECTORY}/flows/review.ts's first step runs, and ${DIRECTORY}/services/reviewStart.ts, which begins the flow, are written for a module whose decide takes a create command, which ${DIRECTORY}/decide.ts does not: rewrite them for the module's commands, and the flow's tests with them (${DIRECTORY}/flows/review.test.ts, backend/test/integrated/Document.review.kill.test.ts); pnpm typecheck fails until then`;
	const review = {
		module: "Document",
		name: "review",
		flow: "link:/f",
		runtime: "link:/r",
	};

	test("takesCreate reads the module's Command: true for add module's, false for a corpus's, undefined where decide.ts is absent or states its commands another way", () => {
		const dir = project();
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		corpus(dir);
		expect(takesCreate(dir, "Order")).toBe(true);
		expect(takesCreate(dir, "Document")).toBe(false);
		expect(takesCreate(dir, "Absent")).toBeUndefined();
		write(
			dir,
			`${DIRECTORY}/decide.ts`,
			'import type { Command } from "./commands.ts";\nexport type { Command };\n',
		);
		expect(takesCreate(dir, "Document")).toBeUndefined();
	});

	test("add flow writes the flow and says its first step and its tests are the module's to rewrite; the same flow again says nothing; on a module that takes create it says nothing; nor on one whose command is another and whose samples give it", () => {
		const dir = project();
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		corpus(dir);
		const result = addFlow(dir, review);
		expect(result.written).toContain(`${DIRECTORY}/flows/review.ts`);
		expect(result.byHand).toEqual([unfit]);
		expect(Object.hasOwn(addFlow(dir, review), "byHand")).toBe(false);
		const order = addFlow(dir, { ...review, module: "Order" });
		expect(Object.hasOwn(order, "byHand")).toBe(false);
		const ORDER = "backend/src/modules/Order";
		for (const file of ["decide.ts", "samples.ts"]) {
			const path = `${ORDER}/${file}`;
			write(dir, path, read(dir, path).replaceAll('"create"', '"open"'));
		}
		expect(takesCreate(dir, "Order")).toBe(false);
		const opened = addFlow(dir, { ...review, name: "ship", module: "Order" });
		expect(opened.written).toContain(`${ORDER}/flows/ship.ts`);
		expect(Object.hasOwn(opened, "byHand")).toBe(false);
	});

	test("on a corpus that holds no samples.ts, add flow and add read-model write none and say so; with the corpus's own there, neither lists it or says it", () => {
		for (const [command, run] of [
			["add flow", (dir: string) => addFlow(dir, review)],
			[
				"add read-model",
				(dir: string) =>
					addReadModel(dir, {
						module: "Document",
						name: "titles",
						from: "Document",
						kept: ["after"],
						now: NOW,
					}),
			],
		] as const) {
			const dir = project();
			corpus(dir);
			addAgent(dir, { now: NOW });
			const held = mkdtempSync(join(tmpdir(), "psytogen-add-corpus-"));
			made.push(held);
			cpSync(dir, held, { recursive: true });
			rmSync(join(dir, ...SAMPLES.split("/")));
			const result = run(dir);
			expect(existsSync(join(dir, ...SAMPLES.split("/"))), command).toBe(false);
			expect(result.written, command).not.toContain(SAMPLES);
			expect(result.byHand ?? [], command).toContain(unwritten(command));
			const kept = run(held);
			expect([...kept.written, ...kept.skipped], command).not.toContain(
				SAMPLES,
			);
			expect(
				(kept.byHand ?? []).filter((line) => line.includes("samples.ts")),
				command,
			).toEqual([]);
		}
	});
});
