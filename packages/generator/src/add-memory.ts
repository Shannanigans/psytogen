import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { place } from "@psytogen/mapper";
import { entityFiles, samplesOf } from "./add-entity.js";
import { type FlowInsertion, readInsertions } from "./add-flow.js";
import {
	composerKeyTaken,
	MODULES,
	markedByAddModule,
	moduleFiles,
	moduleInsertions,
} from "./add-module.js";
import {
	ERASED,
	REBUILD,
	readModelFiles,
	readModelHeldElsewhere,
	rebuildEntry,
	rebuildInsertions,
	rebuildService,
} from "./add-read-model.js";
import { embedderDims } from "./embedder.js";
import {
	alignModels,
	EXTERNAL_TABLES_ANCHOR,
	MODELS_ANCHOR,
	migrationStamp,
	PRISMA_CONFIG,
	SCHEMA_FILE,
} from "./prisma.js";
import { factsInsertions, registrationOf } from "./registration.js";
import {
	importLines,
	readTemplates,
	substitute,
	templateDirectory,
} from "./templates.js";
import {
	by,
	checkAnchors,
	holdsOnce,
	insertAtAnchor,
	type KeyReader,
	linesOf,
	listed,
	type PlannedInsertion,
	readerOf,
	type Served,
	shownOf,
	wantedOf,
	writeTree,
} from "./write.js";

export const MEMORY_MODULE = "Memory";

const DIRECTORY = `${MODULES}/${MEMORY_MODULE}`;

export const MODULE_PATH = DIRECTORY;

export const MEMORY_FILE = `${DIRECTORY}/memory.ts`;

const READ_MODELS = `${DIRECTORY}/readModels.ts`;

const REGISTRATION = registrationOf(MEMORY_MODULE);

const MODEL = { model: "Memory", table: "memory" } as const;

const memorySet = (): Record<string, string> =>
	readTemplates(templateDirectory("memory"));

export function memoryFiles(now: Date | undefined): Record<string, string> {
	const set = memorySet();
	const files: Record<string, string> = Object.fromEntries(
		Object.entries({
			...moduleFiles(MEMORY_MODULE),
			...entityFiles(MEMORY_MODULE),
		}).filter(([path]) => path !== samplesOf(MEMORY_MODULE)),
	);
	const stored = readModelFiles({
		module: MEMORY_MODULE,
		name: "memory",
		entity: MEMORY_MODULE,
		kept: "inline",
		table: MODEL.table,
	});
	for (const path of [READ_MODELS, ERASED, REBUILD]) {
		files[path] = stored[path] as string;
	}
	for (const [path, text] of Object.entries(set)) {
		const [part, ...rest] = path.split("/");
		const within = rest.join("/");
		if (part === "module") files[`${DIRECTORY}/${within}`] = text;
		if (part === "test") files[`${place("integrated")}/${within}`] = text;
	}
	Object.assign(files, rebuildService(MEMORY_MODULE, true));
	if (now !== undefined) {
		files[place("migration", { migration: `${migrationStamp(now)}_memory` })] =
			set["prisma/migration.sql"] as string;
	}
	return files;
}

function memoryModel(): string[] {
	const schema = memorySet()["prisma/schema.prisma"] as string;
	return [...linesOf(schema.replace(/\n$/, "")), ""];
}

export function memoryModelHeld(reader: KeyReader): boolean {
	return reader.models(SCHEMA_FILE).some((model) => model.name === MODEL.model);
}

export function memoryProblem(
	root: string,
	reader: KeyReader,
): string | undefined {
	const moduleText = reader.text(`${DIRECTORY}/module.ts`);
	const own = reader.text(MEMORY_FILE) !== undefined;
	if (moduleText !== undefined && (!own || !markedByAddModule(moduleText))) {
		return `${DIRECTORY}/module.ts is there, and add agent-type did not write it (no ${MEMORY_FILE}); an agent type's memory is the module ${MEMORY_MODULE}: rename that module`;
	}
	const taken = composerKeyTaken(reader, MEMORY_MODULE);
	if (taken !== undefined) return taken;
	const elsewhere = readModelHeldElsewhere(
		root,
		reader,
		MEMORY_MODULE,
		"memory",
	);
	if (elsewhere !== undefined) {
		return `${elsewhere}, the name an agent type's memory takes; rename that read model`;
	}
	const schema = reader.models(SCHEMA_FILE);
	if (
		schema.some((model) => model.name === MODEL.model) &&
		reader.declaration(READ_MODELS, "memoryReadModel") === undefined
	) {
		return `${SCHEMA_FILE} already holds the model ${MODEL.model}`;
	}
	if (
		schema.some(
			(model) => model.name !== MODEL.model && model.table === MODEL.table,
		)
	) {
		return `a model of ${SCHEMA_FILE} already maps the table ${MODEL.table}`;
	}
	return undefined;
}

export function memoryInsertions(
	repository: string | undefined,
): (Omit<FlowInsertion, "outcome"> & PlannedInsertion)[] {
	const projected: Served = {
		anchor: "projections",
		key: by.element("projectMemory"),
	};
	return [
		...moduleInsertions(MEMORY_MODULE).map((insertion) => ({
			...insertion,
			lines: [...insertion.lines],
		})),
		{
			file: `${DIRECTORY}/module.ts`,
			anchor: "module-tables",
			lines: [`"${MODEL.table}",`],
			key: by.element(MODEL.table),
		},
		...readInsertions(
			MEMORY_MODULE,
			repository ?? entityFiles(MEMORY_MODULE)[`${DIRECTORY}/repository.ts`],
			["Held", "next"],
		),
		{
			file: READ_MODELS,
			anchor: "read-model-declarations",
			lines: [
				"export const memoryReadModel = psytogen.defineReadModel({",
				'\tname: "memory",',
				`\tmodule: "${MEMORY_MODULE}",`,
				`\tfrom: ["${MEMORY_MODULE}"],`,
				'\tkept: ["inline"],',
				`\ttables: ["${MODEL.table}"],`,
				`\trebuild: "${REGISTRATION}",`,
				"});",
			],
			key: by.declared("memoryReadModel"),
		},
		{
			file: SCHEMA_FILE,
			anchor: MODELS_ANCHOR,
			lines: memoryModel(),
			key: by.model(MODEL.model),
		},
		{
			file: REGISTRATION,
			anchor: "derived-tables",
			lines: [`"${MODEL.table}",`],
			key: by.element(MODEL.table),
		},
		{
			file: REGISTRATION,
			anchor: "registration-imports",
			lines: [
				'import { projectMemory, rebuildMemory } from "./readModels/memory.ts";',
			],
			key: by.imported(
				["projectMemory", "rebuildMemory"],
				"./readModels/memory.ts",
			),
			usedBy: [projected, rebuildEntry("memory")],
		},
		{
			file: REGISTRATION,
			anchor: "projections",
			lines: ["projectMemory,"],
			key: projected.key,
		},
		...rebuildInsertions(REGISTRATION, "memory", MODEL.table),
		...factsInsertions(MEMORY_MODULE),
	];
}

export const MEMORY_BY_HAND = `run pnpm --filter ./backend db:generate, then pnpm --filter ./backend db:deploy, for the model ${MODEL.model} written into ${SCHEMA_FILE}: the client gains its type, and its table ${MODEL.table}, an agent type's memory, is created from the migration written beside it`;

const INDEX = { model: "MeaningIndex", table: "meaning_index" } as const;

const CHUNK = { model: "MeaningChunk", table: "meaning_chunk" } as const;

export const MEANING_FILE = `${DIRECTORY}/meaning.ts`;

const MEANING_IMPORT = "../../Memory/meaning.ts";

const MEMORY_MARK = "// psytogen:memory";

export const MEANING_BY_HAND = `run pnpm --filter ./backend db:generate, then pnpm --filter ./backend db:deploy, for the models ${INDEX.model} and ${CHUNK.model} written into ${SCHEMA_FILE}: their tables ${INDEX.table} and ${CHUNK.table}, what memory searches by meaning, are created from the two migrations written beside it (the second written by hand, the chunk table external to Prisma's migrations)`;

function flowsOf(
	root: string,
	read: (path: string) => string | undefined,
): string[] {
	return listed(root, MODULES).flatMap((module) => {
		const flows = `${MODULES}/${module}/flows`;
		return existsSync(join(root, flows))
			? readdirSync(join(root, flows))
					.filter(
						(name) =>
							name.endsWith(".ts") &&
							!name.endsWith(".test.ts") &&
							!name.endsWith(".tools.ts"),
					)
					.sort()
					.map((name) => `${flows}/${name}`)
					.filter((file) => holdsOnce(read(file), MEMORY_MARK))
			: [];
	});
}

export function memoryMeaning(
	root: string,
	read: (path: string) => string | undefined,
	reader: KeyReader,
	now: Date,
):
	| {
			files: Record<string, string>;
			insertions: PlannedInsertion[];
			migrated: boolean;
	  }
	| undefined {
	const dims = embedderDims(read);
	if (dims === undefined || read(MEMORY_FILE) === undefined) return undefined;
	const values = { dims: String(dims) };
	const set = memorySet();
	const of = (path: string) =>
		substitute(set[`meaning/${path}`] as string, values);
	const migrated = !reader
		.models(SCHEMA_FILE)
		.some((model) => model.name === INDEX.model);
	const files: Record<string, string> = {
		[MEANING_FILE]: of("module/meaning.ts"),
		[`${DIRECTORY}/readModels/meaningIndex.ts`]: of(
			"module/readModels/meaningIndex.ts",
		),
		[`${place("integrated")}/Memory.meaning.test.ts`]: of(
			"test/Memory.meaning.test.ts",
		),
		...(migrated
			? {
					[place("migration", {
						migration: `${migrationStamp(now)}_${INDEX.table}`,
					})]: of("prisma/index.sql"),
					[place("migration", {
						migration: `${migrationStamp(new Date(now.getTime() + 1000))}_${CHUNK.table}`,
					})]: of("prisma/chunk.sql"),
				}
			: {}),
	};
	const projected: Served = {
		anchor: "projections",
		key: by.element("projectMeaningIndex"),
	};
	const given: Served = { anchor: "memory", key: by.property("meaning") };
	const insertions: PlannedInsertion[] = [
		{
			file: READ_MODELS,
			anchor: "read-model-declarations",
			lines: [
				"export const meaningIndexReadModel = psytogen.defineReadModel({",
				'\tname: "meaningIndex",',
				`\tmodule: "${MEMORY_MODULE}",`,
				`\tfrom: ["${MEMORY_MODULE}"],`,
				'\tkept: ["inline"],',
				`\ttables: ["${INDEX.table}", "${CHUNK.table}"],`,
				`\trebuild: "${REGISTRATION}",`,
				"});",
			],
			key: by.declared("meaningIndexReadModel"),
		},
		...[INDEX.table, CHUNK.table].map((table) => ({
			file: `${DIRECTORY}/module.ts`,
			anchor: "module-tables",
			lines: [`"${table}",`],
			key: by.element(table),
		})),
		{
			file: SCHEMA_FILE,
			anchor: MODELS_ANCHOR,
			lines: [
				...alignModels(linesOf(of("prisma/schema.prisma").replace(/\n$/, ""))),
				"",
			],
			key: by.model(INDEX.model, CHUNK.model),
		},
		{
			file: PRISMA_CONFIG,
			anchor: EXTERNAL_TABLES_ANCHOR,
			lines: [`"public.${CHUNK.table}",`],
			key: by.element(`public.${CHUNK.table}`),
		},
		{
			file: REGISTRATION,
			anchor: "derived-tables",
			lines: [`"${INDEX.table}",`],
			key: by.element(INDEX.table),
		},
		{
			file: REGISTRATION,
			anchor: "registration-imports",
			lines: importLines(
				["projectMeaningIndex", "rebuildMeaningIndex"],
				"./readModels/meaningIndex.ts",
			),
			key: by.imported(
				["projectMeaningIndex", "rebuildMeaningIndex"],
				"./readModels/meaningIndex.ts",
			),
			usedBy: [projected, rebuildEntry("meaningIndex")],
		},
		{
			file: REGISTRATION,
			anchor: "projections",
			lines: ["projectMeaningIndex,"],
			key: projected.key,
		},
		...rebuildInsertions(REGISTRATION, "meaningIndex", INDEX.table),
		...flowsOf(root, read).flatMap((file): PlannedInsertion[] => [
			{
				file,
				anchor: "imports",
				lines: [`import { meaning } from "${MEANING_IMPORT}";`],
				key: by.imported(["meaning"], MEANING_IMPORT),
				usedBy: [given],
			},
			{ file, anchor: given.anchor, lines: ["meaning,"], key: given.key },
		]),
	];
	return { files, insertions, migrated };
}

export function withMemoryMeaning<
	T extends {
		written: string[];
		insertions: FlowInsertion[];
		byHand?: string[] | undefined;
	},
>(command: string, root: string, result: T, now: Date): T {
	const reader = readerOf(command, root);
	const planned = memoryMeaning(root, (path) => reader.text(path), reader, now);
	if (planned === undefined) return result;
	const wanted = wantedOf(reader, planned.insertions);
	checkAnchors(command, root, planned.files, wanted);
	const written = writeTree(root, planned.files).written;
	return {
		...result,
		written: [...result.written, ...written],
		insertions: [
			...result.insertions,
			...wanted.map((i) => {
				const { lines, ...shown } = shownOf(i);
				return {
					...shown,
					lines: typeof lines === "string" ? [lines] : [...lines],
					outcome: insertAtAnchor(
						join(root, ...i.file.split("/")),
						i.anchor,
						i.lines,
						i.key,
					),
				};
			}),
		],
		...(planned.migrated
			? { byHand: [...(result.byHand ?? []), MEANING_BY_HAND] }
			: {}),
	};
}
