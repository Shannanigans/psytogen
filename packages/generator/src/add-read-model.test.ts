import {
	existsSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { commandBullet } from "./add-command.js";
import { addEntity, samplesFile, samplesOf } from "./add-entity.js";
import { addFlow } from "./add-flow.js";
import { addModule } from "./add-module.js";
import {
	type AddReadModelOptions,
	addReadModel,
	READ_MODEL_KINDS,
	readModelBullet,
	readModelFiles,
	readModelOptionsProblem,
} from "./add-read-model.js";
import { fixtureTree } from "./fixtures.support.js";
import { newProject } from "./new-project.js";
import { readModelMigration, readModelModel } from "./prisma.js";
import { readTemplates, templateDirectory } from "./templates.js";
import { framed } from "./write.js";

vi.setConfig({ testTimeout: 30_000 });

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const FIXTURE = join(import.meta.dirname, "..", "fixtures", "add-read-model");

const MODULE = "backend/src/modules/Order";
const DECLARATIONS = `${MODULE}/readModels.ts`;
const MODULE_TS = `${MODULE}/module.ts`;
const REGISTRATION = `${MODULE}/registration.ts`;
const COMPOSITION = "backend/src/wiring/worker/registrations.ts";
const WORKER = "backend/src/wiring/worker/worker.ts";
const PSYTOGEN = "backend/psytogen.ts";
const SCHEMA = "backend/prisma/schema.prisma";
const REBUILD = "backend/src/modules/Journal/rebuild.ts";
const ERASED = [
	"backend/test/erased.ts",
	"backend/test/integrated/Order.erased.test.ts",
];
const RULE = `${MODULE}/rule.ts`;
const SERVICE = `${MODULE}/services/rebuild.ts`;
const SERVICE_TEST = `${MODULE}/services/rebuild.test.ts`;
const ROUTER = `${MODULE}/router.ts`;
const REPOSITORY = `${MODULE}/repository.ts`;
const HELD = [
	{
		file: REPOSITORY,
		anchor: "repository",
		lines: [
			"",
			"export interface Held extends Loaded {",
			"\treadonly id: string;",
			"}",
		],
	},
	{
		file: REPOSITORY,
		anchor: "repository",
		lines: [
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
	},
];
const COMMAND = [
	`${MODULE}/commands/index.ts`,
	`${MODULE}/commands/rebuild.test.ts`,
	`${MODULE}/commands/rebuild.ts`,
	"backend/src/providers/command/command.ts",
	"backend/src/providers/command/module.ts",
	"backend/src/wiring/command-runner/commands.test.ts",
	"backend/src/wiring/command-runner/commands.ts",
	"backend/src/wiring/command-runner/main.ts",
	"backend/src/wiring/command-runner/module.ts",
	"package.json",
];
const SAMPLES = samplesOf("Order");

const lateInline = (name: string) =>
	`run pnpm command order.rebuild '{"name":"${name}"}' --as <an admin's user id> after db:deploy on a database that already holds Order's facts: an inline read model folds only the facts appended after it, and the rebuild folds each entity's row from all of its facts`;

const NOW = new Date("2026-11-04T12:00:00Z");

const migration = (table: string) =>
	`backend/prisma/migrations/20261104120000_${table}/migration.sql`;

const BULLET = [
	"- Read models: each in `backend/src/modules/<Module>/readModels/`, written by `psytogen add",
	"  read-model <Module>.<name> --from <Entity> --kept inline|after|on-read|snapshot`, declared in",
	"  the module's `readModels.ts`. A stored one's table is its model in",
	"  `backend/prisma/schema.prisma`; a column added there is mapped in `row`. Deploy the code first,",
	"  then rebuild it through its module's service `rebuild`, which the command `pnpm command",
	'  <key>.rebuild \'{"name":"<name>"}\'` offers. No foreign key joins a read model\'s row to a',
	"  table outside the read model.",
	"  Detail: `pnpm psytogen project-read-models --help`.",
];

const read = (dir: string, path: string) =>
	readFileSync(join(dir, ...path.split("/")), "utf8");

function tree(dir: string): Record<string, string> {
	const out: [string, string][] = [];
	const walk = (prefix: string) => {
		for (const entry of readdirSync(join(dir, prefix), {
			withFileTypes: true,
		})) {
			const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
			if (entry.isDirectory()) walk(path);
			else out.push([path, read(dir, path)]);
		}
	};
	walk("");
	out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
	return Object.fromEntries(out);
}

function project(options: { noAuth?: boolean; flow?: boolean } = {}): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-add-read-model-"));
	made.push(dir);
	newProject(dir, {
		name: "demo",
		mapper: "link:/m",
		flow: "link:/f",
		runtime: "link:/r",
		cli: "link:/c",
		...(options.noAuth === true ? { auth: false } : {}),
	});
	addModule(dir, { name: "Order" });
	addEntity(dir, { name: "Order" });
	if (options.flow !== false) {
		addFlow(dir, {
			module: "Order",
			name: "fulfil",
			flow: "link:/f",
			runtime: "link:/r",
		});
	}
	return dir;
}

const of = (
	name: string,
	kept: string,
	extra: Partial<AddReadModelOptions> = {},
): AddReadModelOptions => ({
	module: "Order",
	name,
	from: "Order",
	kept: [kept],
	now: NOW,
	...extra,
});

const declaration = (name: string, kept: string, table: string) => [
	`export const ${name}ReadModel = psytogen.defineReadModel({`,
	`\tname: "${name}",`,
	'\tmodule: "Order",',
	'\tfrom: ["Order"],',
	`\tkept: ["${kept}"],`,
	`\ttables: [${kept === "on-read" ? "" : `"${table}"`}],`,
	...(kept === "on-read" ? [] : [`\trebuild: "${REGISTRATION}",`]),
	"});",
];

const RULE_NAMED = [
	["role-imports", "ADMIN,"] as const,
	["rule-imports", "hasRole,"] as const,
	["rule-imports", "rule,"] as const,
].map(([anchor, name]) => ({ file: RULE, anchor, lines: [name] }));

const named = (insertion: object) =>
	(RULE_NAMED as readonly object[]).includes(insertion);

function insertionsOf(
	name: string,
	kept: string,
	table: string,
	outcomes: string[],
) {
	const Name = `${name.slice(0, 1).toUpperCase()}${name.slice(1)}`;
	const source = `./readModels/${name}.ts`;
	const stored = kept !== "on-read";
	const names =
		kept === "inline"
			? [`project${Name}`, `rebuild${Name}`]
			: kept === "after"
				? [`follow${Name}`, `rebuild${Name}`]
				: [`rebuild${Name}`];
	const oneLine = `import { ${names.join(", ")} } from "${source}";`;
	const imported =
		oneLine.length <= 80
			? [oneLine]
			: [
					"import {",
					...names.map((each) => `\t${each},`),
					`} from "${source}";`,
				];
	const planned = [
		{
			file: DECLARATIONS,
			anchor: "read-model-declarations",
			lines: declaration(name, kept, table),
		},
		...(stored
			? [
					{ file: MODULE_TS, anchor: "module-tables", lines: [`"${table}",`] },
					{
						file: REGISTRATION,
						anchor: "derived-tables",
						lines: [`"${table}",`],
					},
					{
						file: SCHEMA,
						anchor: "models",
						lines: readModelModel(Name, table),
					},
					...HELD,
				]
			: []),
		...(stored
			? [
					{
						file: REGISTRATION,
						anchor: "registration-imports",
						lines: imported,
					},
				]
			: []),
		...(kept === "inline"
			? [
					{
						file: REGISTRATION,
						anchor: "projections",
						lines: [`project${Name},`],
					},
				]
			: []),
		...(kept === "after"
			? [
					{
						file: REGISTRATION,
						anchor: "followers",
						lines: [`follow${Name},`],
					},
				]
			: []),
		...(stored
			? [
					{
						file: REGISTRATION,
						anchor: "rebuilds",
						lines: [
							`${name}: {`,
							`\t...rebuild${Name},`,
							'\tclear(sql: PostgresStore["sql"], ids) {',
							`\t\treturn sql\`DELETE FROM "${table}" WHERE \${sql.in("id", ids)}\`;`,
							"\t},",
							"},",
						],
					},
					{
						file: REGISTRATION,
						anchor: "registration-imports",
						lines: [
							'import { type PostgresStore, repository } from "@psytogen/flow";',
						],
					},
					{
						file: REGISTRATION,
						anchor: "registration-imports",
						lines: ['import { rebuildIn } from "../Journal/rebuild.ts";'],
					},
					{
						file: REGISTRATION,
						anchor: "repositories",
						lines: [
							"",
							"export const rebuildOf = repository((name: string) =>",
							"\trebuildIn(rebuilds, name),",
							");",
						],
					},
					...RULE_NAMED,
					{
						file: RULE,
						anchor: "rules",
						lines: [
							"",
							"export const mayRebuild = rule(hasRole(ADMIN));",
							"",
							"export const REBUILD_REFUSED = {",
							'\treason: "rebuilding a read model is for an admin",',
							'\tnext: "run it as an admin",',
							"};",
						],
					},
					{
						file: COMPOSITION,
						anchor: "registration-imports",
						lines: [
							'import { registration as orderRegistration } from "../../modules/Order/registration.ts";',
						],
					},
					{
						file: COMPOSITION,
						anchor: "registrations",
						lines: ["orderRegistration,"],
					},
				]
			: []),
		...(kept === "inline" || kept === "after" ? listInsertionsOf(name) : []),
		{ file: "CLAUDE.md", anchor: "runtime", lines: BULLET },
		...(stored ? commandInsertions : []),
	];
	const own = planned.filter((each) => !named(each));
	expect(outcomes.length).toBeLessThanOrEqual(own.length);
	return planned.map((insertion) => ({
		...insertion,
		outcome: named(insertion)
			? "present"
			: outcomes[Math.min(own.indexOf(insertion), outcomes.length - 1)],
	}));
}

function listInsertionsOf(name: string) {
	const listing = `${name}List`;
	const alias = `order${name.slice(0, 1).toUpperCase()}${name.slice(1)}List`;
	return [
		{
			file: RULE,
			anchor: "rules",
			lines: [
				"",
				"export const mayListAll = rule(hasRole(ADMIN));",
				"",
				"export const LIST_ALL_REFUSED = {",
				'\treason: "listing every row of a read model is for an admin",',
				'\tnext: "call it as an admin",',
				"};",
			],
		},
		{ file: ROUTER, anchor: "builder-imports", lines: ["protectedProcedure,"] },
		{ file: ROUTER, anchor: "offer-imports", lines: ["serve,"] },
		{
			file: ROUTER,
			anchor: "imports",
			lines: [
				`import { ${listing} as ${alias} } from "./services/${listing}.ts";`,
			],
		},
		{
			file: ROUTER,
			anchor: "procedures",
			lines: [
				`${listing}: protectedProcedure`,
				`\t.input(${alias}.input)`,
				`\t.query(serve(${alias})),`,
			],
		},
		{
			file: `${MODULE}/surfaces.ts`,
			anchor: "surfaces",
			lines: [
				`export const ${listing}Surface = defineSurface({`,
				`\tname: "order.${listing}",`,
				'\tmodule: "Order",',
				"});",
			],
		},
	];
}

const commandInsertions = [
	...["backend/src/providers/command", "backend/src/wiring/command-runner"].map(
		(path) => ({
			file: PSYTOGEN,
			anchor: "modulePaths",
			lines: [`"${path}",`],
		}),
	),
	{
		file: "backend/src/wiring/command-runner/commands.ts",
		anchor: "registry-imports",
		lines: [
			'import { COMMANDS as orderCommands } from "../../modules/Order/commands/index.ts";',
		],
	},
	{
		file: "backend/src/wiring/command-runner/commands.ts",
		anchor: "registries",
		lines: ["...orderCommands,"],
	},
	{
		file: `${MODULE}/commands/index.ts`,
		anchor: "command-imports",
		lines: ['import { command as rebuildCommand } from "./rebuild.ts";'],
	},
	{
		file: `${MODULE}/commands/index.ts`,
		anchor: "command-entries",
		lines: ["rebuildCommand,"],
	},
	{ file: "CLAUDE.md", anchor: "runtime", lines: commandBullet() },
];

const all = (count: number, outcome: string) =>
	Array(count).fill(outcome) as string[];

const files = (name: string, table?: string, auth = true, listed = false) =>
	[
		DECLARATIONS,
		`${MODULE}/readModels/${name}.test.ts`,
		`${MODULE}/readModels/${name}.ts`,
		...(listed
			? [
					`${MODULE}/services/${name}List.ts`,
					...(auth ? [`${MODULE}/services/${name}List.test.ts`] : []),
				]
			: []),
		...(table === undefined
			? []
			: [
					migration(table),
					REBUILD,
					...ERASED,
					SERVICE,
					...(auth ? [SERVICE_TEST] : []),
					...COMMAND,
					`backend/test/integrated/Order.${name}.rebuild.test.ts`,
					`backend/test/integrated/Order.${name}.test.ts`,
				]),
	].sort();

describe("addReadModel: what a read model writes, skips and inserts", () => {
	test("a first inline read model writes its files, skips the module's registration.ts its flow wrote, makes its insertions, the composition's two present", () => {
		const dir = project();
		expect(addReadModel(dir, of("orderSummary", "inline"))).toEqual({
			written: files("orderSummary", "order_summary", true, true),
			skipped: [REGISTRATION],
			insertions: insertionsOf("orderSummary", "inline", "order_summary", [
				...all(13, "inserted"),
				...all(2, "present"),
				"inserted",
				...all(2, "present"),
				"inserted",
			]),
			byHand: [
				"run pnpm --filter ./backend db:generate, then pnpm --filter ./backend db:deploy, for the model OrderSummary written into backend/prisma/schema.prisma: the client gains its type, and its table order_summary is created from the migration written beside it",
				lateInline("orderSummary"),
			],
		});
	});

	test("a first after read model: its files written, the registration skipped, its insertions, its follower", () => {
		const dir = project();
		expect(addReadModel(dir, of("orderFeed", "after"))).toEqual({
			written: files("orderFeed", "order_feed", true, true),
			skipped: [REGISTRATION],
			insertions: insertionsOf("orderFeed", "after", "order_feed", [
				...all(13, "inserted"),
				...all(2, "present"),
				"inserted",
				...all(2, "present"),
				"inserted",
			]),
			byHand: [
				"run pnpm --filter ./backend db:generate, then pnpm --filter ./backend db:deploy, for the model OrderFeed written into backend/prisma/schema.prisma: the client gains its type, and its table order_feed is created from the migration written beside it",
			],
		});
	});

	test("a first snapshot read model: its files written, the registration skipped, its insertions", () => {
		const dir = project();
		expect(addReadModel(dir, of("orderSnapshot", "snapshot"))).toEqual({
			written: files("orderSnapshot", "order_snapshot"),
			skipped: [REGISTRATION],
			insertions: insertionsOf("orderSnapshot", "snapshot", "order_snapshot", [
				...all(12, "inserted"),
				...all(2, "present"),
				"inserted",
			]),
			byHand: [
				"run pnpm --filter ./backend db:generate, then pnpm --filter ./backend db:deploy, for the model OrderSnapshot written into backend/prisma/schema.prisma: the client gains its type, and its table order_snapshot is created from the migration written beside it",
			],
		});
	});

	test("a first on-read read model: its files written, none skipped, its insertions; no table, no settings", () => {
		const dir = project();
		const before = read(dir, PSYTOGEN);
		expect(addReadModel(dir, of("orderTotal", "on-read"))).toEqual({
			written: files("orderTotal"),
			skipped: [],
			insertions: insertionsOf("orderTotal", "on-read", "", ["inserted"]),
			byHand: [],
		});
		expect(read(dir, PSYTOGEN)).toBe(before);
		expect(read(dir, MODULE_TS)).not.toContain('"order_total"');
	});

	test("one of each kind leaves files byte-equal to fixtures/add-read-model/", () => {
		const dir = project();
		addReadModel(dir, of("orderSummary", "inline"));
		addReadModel(dir, of("orderFeed", "after"));
		addReadModel(dir, of("orderSnapshot", "snapshot"));
		addReadModel(dir, of("orderTotal", "on-read"));
		const expected = fixtureTree(FIXTURE, dir);
		expect(Object.keys(expected)).toEqual([
			"CLAUDE.md",
			migration("order_feed"),
			migration("order_snapshot"),
			migration("order_summary"),
			SCHEMA,
			PSYTOGEN,
			REBUILD,
			MODULE_TS,
			DECLARATIONS,
			`${MODULE}/readModels/orderFeed.test.ts`,
			`${MODULE}/readModels/orderFeed.ts`,
			`${MODULE}/readModels/orderSnapshot.test.ts`,
			`${MODULE}/readModels/orderSnapshot.ts`,
			`${MODULE}/readModels/orderSummary.test.ts`,
			`${MODULE}/readModels/orderSummary.ts`,
			`${MODULE}/readModels/orderTotal.test.ts`,
			`${MODULE}/readModels/orderTotal.ts`,
			REGISTRATION,
			ROUTER,
			RULE,
			`${MODULE}/services/orderFeedList.test.ts`,
			`${MODULE}/services/orderFeedList.ts`,
			`${MODULE}/services/orderSummaryList.test.ts`,
			`${MODULE}/services/orderSummaryList.ts`,
			SERVICE_TEST,
			SERVICE,
			`${MODULE}/surfaces.ts`,
			COMPOSITION,
			"backend/test/integrated/Order.orderFeed.rebuild.test.ts",
			"backend/test/integrated/Order.orderFeed.test.ts",
			"backend/test/integrated/Order.orderSnapshot.rebuild.test.ts",
			"backend/test/integrated/Order.orderSnapshot.test.ts",
			"backend/test/integrated/Order.orderSummary.rebuild.test.ts",
			"backend/test/integrated/Order.orderSummary.test.ts",
		]);
		for (const [path, text] of Object.entries(expected)) {
			expect(read(dir, path), path).toBe(text);
		}
	});

	test("a second read model of the module skips the skeleton; the bullet is present", () => {
		const dir = project();
		addReadModel(dir, of("orderSummary", "inline"));
		const result = addReadModel(dir, of("orderFeed", "after"));
		const first = [
			DECLARATIONS,
			REBUILD,
			...ERASED,
			SERVICE,
			SERVICE_TEST,
			...COMMAND,
		];
		expect(result.written).toEqual(
			files("orderFeed", "order_feed", true, true).filter(
				(f) => !first.includes(f),
			),
		);
		expect(result.skipped).toEqual(
			[...first, REGISTRATION].filter((f) => f !== "package.json").sort(),
		);
		const i = "inserted";
		const p = "present";
		expect(result.insertions).toEqual(
			insertionsOf("orderFeed", "after", "order_feed", [
				...all(4, i),
				...all(2, p),
				...all(3, i),
				...all(9, p),
				...all(3, i),
				p,
			]),
		);
		const briefing = read(dir, "CLAUDE.md").split("\n");
		expect(briefing.filter((line) => line === BULLET[0])).toHaveLength(1);
		expect(read(dir, PSYTOGEN)).not.toContain("append:");
	});

	test("the same command again writes nothing, finds every insertion present, changes no byte", () => {
		const dir = project();
		addReadModel(dir, of("orderSummary", "inline"));
		const before = tree(dir);
		expect(addReadModel(dir, of("orderSummary", "inline"))).toEqual({
			written: [],
			skipped: [
				...files("orderSummary", "order_summary", true, true).filter(
					(f) => f !== migration("order_summary") && f !== "package.json",
				),
				REGISTRATION,
			].sort(),
			insertions: insertionsOf("orderSummary", "inline", "order_summary", [
				"present",
			]),
			byHand: [],
		});
		expect(tree(dir)).toEqual(before);
	});

	test("a module written before its samples: samples.ts written as add entity writes it, listed as written; again, in neither list", () => {
		for (const kept of READ_MODEL_KINDS) {
			const dir = project();
			rmSync(join(dir, ...SAMPLES.split("/")));
			const first = addReadModel(dir, of("orderSummary", kept));
			expect(first.written, kept).toContain(SAMPLES);
			expect(first.skipped, kept).not.toContain(SAMPLES);
			expect(read(dir, SAMPLES), kept).toBe(samplesFile("Order")[SAMPLES]);
			const again = addReadModel(dir, of("orderSummary", kept));
			expect([...again.written, ...again.skipped], kept).not.toContain(SAMPLES);
		}
	});

	test("a module holding samples.ts the engineer changed: the file is left byte for byte and in neither list", () => {
		for (const kept of READ_MODEL_KINDS) {
			const dir = project();
			const mine = "// the engineer's samples\n";
			writeFileSync(join(dir, ...SAMPLES.split("/")), mine);
			const result = addReadModel(dir, of("orderSummary", kept));
			expect([...result.written, ...result.skipped], kept).not.toContain(
				SAMPLES,
			);
			expect(read(dir, SAMPLES), kept).toBe(mine);
		}
	});

	test("the default table is the name in snake case; --tables names another", () => {
		const dir = project();
		addReadModel(dir, of("orderSummary", "inline"));
		addReadModel(dir, of("orderLines2", "after", { tables: "lines" }));
		expect(read(dir, MODULE_TS)).toContain(
			'\ttables: [\n\t\t"order_summary",\n\t\t"lines",\n\t\t// psytogen:module-tables\n\t],\n',
		);
		expect(read(dir, DECLARATIONS)).toContain(
			declaration("orderLines2", "after", "lines").join("\n"),
		);
		expect(read(dir, `${MODULE}/readModels/orderLines2.ts`)).toContain(
			`sql\`INSERT INTO "lines" \${sql.insert(columns)} `,
		);
		expect(read(dir, SCHEMA)).toContain(
			readModelModel("OrderLines2", "lines").join("\n"),
		);
	});

	test("without auth, better-auth's names are tables like any other", () => {
		const dir = project({ noAuth: true });
		const result = addReadModel(
			dir,
			of("people", "inline", { tables: "user" }),
		);
		expect(result.written).toEqual(files("people", "user", false, true));
		expect(read(dir, PSYTOGEN)).not.toContain("append:");
	});
});

describe("addReadModel: a table named by a word SQL reserves", () => {
	for (const kept of ["inline", "after", "snapshot"]) {
		test(`${kept}: every statement in every file written or inserted into names the table "select" quoted, never bare`, () => {
			const dir = project();
			const result = addReadModel(dir, of("select", kept));
			const touched = new Set([
				...result.written,
				...result.insertions
					.filter((i) => i.outcome === "inserted")
					.map((i) => i.file),
			]);
			expect(touched).toContain(`${MODULE}/readModels/select.ts`);
			expect(touched).toContain(REGISTRATION);
			for (const file of touched) {
				const text = read(dir, file);
				expect(text, file).not.toMatch(/\b(INTO|FROM|JOIN|UPDATE)\s+select\b/);
				expect(text, file).not.toMatch(/\bselect\.seq\b/);
			}
			expect(read(dir, `${MODULE}/readModels/select.ts`)).toContain(
				'INSERT INTO "select" ',
			);
			expect(read(dir, REGISTRATION)).toContain('DELETE FROM "select" WHERE');
		});
	}
});

describe("addReadModel: the model and its migration", () => {
	test("a stored read model writes its model above // psytogen:models, as prisma format prints it, and its migration, stamped by the clock, as Prisma renders the model", () => {
		const dir = project();
		addReadModel(dir, of("orderSummary", "inline"));
		expect(read(dir, SCHEMA)).toContain(
			`}\n\n${readModelModel("OrderSummary", "order_summary").join("\n")}\n// psytogen:models\n`,
		);
		expect(read(dir, migration("order_summary"))).toContain(
			'END $$;\n\n-- CreateTable\nCREATE TABLE "order_summary" (\n    "id" TEXT NOT NULL,\n    "seq" INTEGER NOT NULL,\n    "state" JSONB NOT NULL,\n\n    CONSTRAINT "order_summary_pkey" PRIMARY KEY ("id")\n);\n\nCOMMIT;\n',
		);
		expect(read(dir, migration("order_summary"))).toBe(
			framed(migration("order_summary"), readModelMigration("order_summary")),
		);
	});

	test("the same read model again, a column added to its model by hand, at a later clock: the model present, no migration written, no byte changed", () => {
		const dir = project();
		addReadModel(dir, of("orderSummary", "inline"));
		const path = join(dir, ...SCHEMA.split("/"));
		writeFileSync(
			path,
			readFileSync(path, "utf8").replace(
				'  state Json\n\n  @@map("order_summary")',
				'  state Json\n  total Int  @default(0)\n\n  @@map("order_summary")',
			),
		);
		const before = tree(dir);
		const result = addReadModel(
			dir,
			of("orderSummary", "inline", { now: new Date("2026-11-05T09:30:00Z") }),
		);
		expect(result.written).toEqual([]);
		expect(result.insertions.find((i) => i.anchor === "models")?.outcome).toBe(
			"present",
		);
		expect(tree(dir)).toEqual(before);
	});

	test("a read model named as a model the schema already holds: refused, the tree unchanged", () => {
		const dir = project();
		const before = tree(dir);
		expect(() => addReadModel(dir, of("fact", "after"))).toThrow(
			'the read model name "fact" is refused: backend/prisma/schema.prisma already holds the model Fact',
		);
		expect(tree(dir)).toEqual(before);
	});

	test("a listed read model whose list's name the module holds, as the flow Order.fulfil's fulfilList: refused, the tree unchanged", () => {
		const dir = project();
		const before = tree(dir);
		for (const kept of ["inline", "after"]) {
			expect(() => addReadModel(dir, of("fulfil", kept))).toThrow(
				'the read model name "fulfil" is refused: backend/src/modules/Order/services/fulfilList.ts already holds fulfilList, the service listing it',
			);
		}
		expect(tree(dir)).toEqual(before);
	});

	test("a table a model of the schema already maps, from another module's read model: refused, the tree unchanged", () => {
		const dir = project();
		addModule(dir, { name: "Customer" });
		addEntity(dir, { name: "Customer" });
		addReadModel(dir, of("orderSummary", "inline"));
		const before = tree(dir);
		expect(() =>
			addReadModel(dir, {
				...of("customerTotals", "inline", { tables: "order_summary" }),
				module: "Customer",
				from: "Customer",
			}),
		).toThrow(
			'the table "order_summary" is refused: a model of backend/prisma/schema.prisma already maps it',
		);
		expect(tree(dir)).toEqual(before);
	});

	test("a schema without its anchor: refused, naming it, nothing written; an on-read read model, which plans no model, is written", () => {
		const dir = project();
		const path = join(dir, ...SCHEMA.split("/"));
		writeFileSync(
			path,
			readFileSync(path, "utf8").replace("// psytogen:models\n", ""),
		);
		const before = tree(dir);
		expect(() => addReadModel(dir, of("orderSummary", "inline"))).toThrow(
			"add read-model is refused, nothing written: backend/prisma/schema.prisma holds no single // psytogen:models",
		);
		expect(tree(dir)).toEqual(before);
		expect(addReadModel(dir, of("orderTotal", "on-read")).written).toEqual(
			files("orderTotal"),
		);
	});
});

const entryOf = (name: string, table: string) =>
	[
		`\t${name}: {`,
		`\t\t...rebuild${name.slice(0, 1).toUpperCase()}${name.slice(1)},`,
		'\t\tclear(sql: PostgresStore["sql"], ids) {',
		`\t\t\treturn sql\`DELETE FROM "${table}" WHERE \${sql.in("id", ids)}\`;`,
		"\t\t},",
		"\t},",
	].join("\n");

describe("addReadModel: the rebuild", () => {
	test("a stored read model's rebuild: the journal's rebuild.ts and the module's service rebuild written while absent, as the templates are; its import and entry by its name at its registration's anchors, rebuildOf and mayRebuild once, its declaration's rebuild naming that file, the command rebuild offering the service; a second skips them and inserts its entry beside the first", () => {
		const dir = project();
		const set = readTemplates(templateDirectory("read-model"));
		const first = addReadModel(dir, of("orderSummary", "inline"));
		for (const file of [
			REBUILD,
			SERVICE,
			SERVICE_TEST,
			`${MODULE}/commands/rebuild.ts`,
			"backend/test/integrated/Order.orderSummary.rebuild.test.ts",
		]) {
			expect(first.written).toContain(file);
		}
		expect(read(dir, REBUILD)).toBe(set["provider/rebuild.ts"]);
		expect(read(dir, SERVICE)).toBe(set["service/rebuild.ts"]);
		expect(read(dir, SERVICE_TEST)).toBe(set["service/rebuild.test.ts"]);
		expect(read(dir, `${MODULE}/commands/rebuild.ts`)).toContain(
			"perform(io, orderRebuild, (input, calling, store) =>",
		);
		const summary =
			'import {\n\tprojectOrderSummary,\n\trebuildOrderSummary,\n} from "./readModels/orderSummary.ts";';
		expect(read(dir, REGISTRATION)).toContain(
			`${summary}\n// psytogen:registration-imports\n`,
		);
		expect(read(dir, REGISTRATION)).toContain(
			`${entryOf("orderSummary", "order_summary")}\n\t// psytogen:rebuilds\n`,
		);
		expect(read(dir, REGISTRATION)).toContain(
			"export const rebuildOf = repository((name: string) =>\n\trebuildIn(rebuilds, name),\n);\n// psytogen:repositories\n",
		);
		expect(read(dir, RULE)).toContain(
			"export const mayRebuild = rule(hasRole(ADMIN));\n",
		);
		expect(read(dir, DECLARATIONS)).toContain(
			'\ttables: ["order_summary"],\n\trebuild: "backend/src/modules/Order/registration.ts",\n});\n',
		);
		const second = addReadModel(dir, of("orderFeed", "after"));
		for (const file of [REBUILD, SERVICE, SERVICE_TEST]) {
			expect(second.skipped).toContain(file);
		}
		expect(second.written).toContain(
			"backend/test/integrated/Order.orderFeed.rebuild.test.ts",
		);
		expect(
			second.insertions
				.filter((i) => i.file === REGISTRATION)
				.map((i) => [i.anchor, i.outcome]),
		).toEqual([
			["derived-tables", "inserted"],
			["registration-imports", "inserted"],
			["followers", "inserted"],
			["rebuilds", "inserted"],
			["registration-imports", "present"],
			["registration-imports", "present"],
			["repositories", "present"],
		]);
		const text = read(dir, REGISTRATION);
		expect(text).toContain(
			`import { followOrderFeed, rebuildOrderFeed } from "./readModels/orderFeed.ts";\n${summary}\n// psytogen:registration-imports\n`,
		);
		expect(text).toContain(
			`${entryOf("orderSummary", "order_summary")}\n${entryOf("orderFeed", "order_feed")}\n\t// psytogen:rebuilds\n`,
		);
		expect(read(dir, REBUILD)).toBe(set["provider/rebuild.ts"]);
	});

	test("a project whose backend/psytogen.ts lacks // psytogen:modulePaths, where its command rebuild's runner goes, is refused before anything is written (checkRebuildCommand, as add agent and add corpus ask it)", () => {
		const dir = project();
		const path = join(dir, "backend", "psytogen.ts");
		writeFileSync(
			path,
			readFileSync(path, "utf8").replace("// psytogen:modulePaths\n", ""),
		);
		const before = tree(dir);
		expect(() => addReadModel(dir, of("orderSummary", "inline"))).toThrow(
			"// psytogen:modulePaths",
		);
		expect(tree(dir)).toEqual(before);
	});

	test("an on-read read model declares no rebuild and writes no entry, file, service or command", () => {
		const other = project();
		const registered = read(other, REGISTRATION);
		const result = addReadModel(other, of("orderTotal", "on-read"));
		expect(read(other, DECLARATIONS)).not.toContain("rebuild:");
		expect(result.insertions.map((i) => i.file)).not.toContain(REBUILD);
		expect(result.insertions.map((i) => i.file)).not.toContain(REGISTRATION);
		for (const file of [REBUILD, SERVICE, ...COMMAND.slice(0, -1)]) {
			expect(existsSync(join(other, ...file.split("/"))), file).toBe(false);
		}
		expect(result.written.some((f) => f.includes(".rebuild."))).toBe(false);
		expect(read(other, REGISTRATION)).toBe(registered);
	});
});

describe("addReadModel: a project with no composition", () => {
	test("a project written before, holding no backend/src/wiring/worker/registrations.ts: refused by the anchor rule, naming the composition's two anchors, nothing written", () => {
		const dir = project();
		rmSync(join(dir, ...COMPOSITION.split("/")));
		const before = tree(dir);
		expect(() => addReadModel(dir, of("orderSummary", "inline"))).toThrow(
			"add read-model is refused, nothing written: backend/src/wiring/worker/registrations.ts holds no single // psytogen:registration-imports; backend/src/wiring/worker/registrations.ts holds no single // psytogen:registrations",
		);
		expect(tree(dir)).toEqual(before);
	});

	test("a module without its new anchor: refused, naming it, nothing written; a declaration without its settings anchor is no refusal", () => {
		const dir = project();
		const moduleText = read(dir, MODULE_TS).replace(
			"\ttables: [\n\t\t// psytogen:module-tables\n\t],\n",
			"\ttables: [],\n",
		);
		writeFileSync(join(dir, ...MODULE_TS.split("/")), moduleText);
		const psytogenText = read(dir, PSYTOGEN).replace(
			"\t// psytogen:settings\n",
			"",
		);
		writeFileSync(join(dir, ...PSYTOGEN.split("/")), psytogenText);
		const before = tree(dir);
		expect(() => addReadModel(dir, of("orderSummary", "inline"))).toThrow(
			`add read-model is refused, nothing written: ${MODULE_TS} holds no single // psytogen:module-tables`,
		);
		expect(tree(dir)).toEqual(before);
	});

	test("an on-read read model on that worker: nothing to add by hand", () => {
		const dir = project();
		writeFileSync(
			join(dir, ...WORKER.split("/")),
			read(dir, WORKER).replace(
				"keepReadModels(store, registrations)",
				"store",
			),
		);
		expect(addReadModel(dir, of("orderTotal", "on-read")).byHand).toEqual([]);
	});
});

describe("addReadModel: refused before anything is written", () => {
	const ENTITY_ABSENT =
		'the entity "Customer" is not declared in backend/src/modules/Order/entities.ts: a read model derives from its module\'s own entity';
	const NO_WORKER =
		"add read-model needs the flow worker, which keeps a read model's facts: add a flow first (psytogen add flow <Module>.<name>)";
	const cases: [string, AddReadModelOptions, string, { flow?: boolean }?][] = [
		[
			"a bad module name",
			of("orderSummary", "inline", { module: "order" }),
			'the module name "order" must start with an upper-case letter',
		],
		[
			"a name starting upper-case",
			of("OrderSummary", "inline"),
			'the read model name "OrderSummary" must start with a lower-case letter and hold only letters and digits',
		],
		[
			"a name holding a dash",
			of("order-summary", "inline"),
			'the read model name "order-summary" must start with a lower-case letter and hold only letters and digits',
		],
		[
			"a name of 2 characters, where no formatter runs",
			of("or", "after"),
			'the read model name "or" is shorter than 3 characters (a read model name is 3 to 18): a line generated across several with it would fit the project\'s 80 columns as one, which its lint refuses; run pnpm install first and the name is taken',
		],
		[
			"a name of 19 characters, where no formatter runs",
			of("orderSummaryByCusto", "inline"),
			'the read model name "orderSummaryByCusto" is longer than 18 characters (a read model name is 3 to 18): a line generated with it would pass the project\'s 80 columns, which its lint refuses; run pnpm install first and the name is taken',
		],
		[
			"a module not added",
			of("orderSummary", "inline", { module: "Invoice" }),
			'the module "Invoice" is not in this project: no backend/src/modules/Invoice/module.ts (add it with psytogen add module Invoice)',
		],
		[
			"--from absent",
			{ module: "Order", name: "orderSummary", kept: ["inline"] },
			"add read-model needs --from <Entity>: the entity whose facts the read model derives from",
		],
		[
			"the entity absent",
			of("orderSummary", "inline", { from: "Customer" }),
			ENTITY_ABSENT,
		],
		[
			"--kept absent",
			{ module: "Order", name: "orderSummary", from: "Order" },
			"add read-model needs --kept inline, after, on-read or snapshot",
		],
		[
			"--kept not one of the four",
			of("orderSummary", "later"),
			'--kept must be inline, after, on-read or snapshot; got "later"',
		],
		[
			"--kept twice",
			of("orderSummary", "inline", { kept: ["inline", "after"] }),
			"one --kept per command; a second way of keeping a read model is a hand edit of its kept",
		],
		[
			"--tables with on-read",
			of("orderTotal", "on-read", { tables: "order_total" }),
			"--tables does not apply to --kept on-read: an on-read read model keeps no table",
		],
		[
			"--tables holding a comma",
			of("orderSummary", "inline", { tables: "a,b" }),
			"--tables names one table: one table per read model from this command",
		],
		[
			"a table name with an upper-case letter",
			of("orderSummary", "inline", { tables: "Order_summary" }),
			'the table name "Order_summary" must start with a lower-case letter or "_" and hold only lower-case letters, digits and "_"',
		],
		[
			"a table name starting with a digit",
			of("orderSummary", "inline", { tables: "1summary" }),
			'the table name "1summary" must start with a lower-case letter or "_" and hold only lower-case letters, digits and "_"',
		],
		[
			"a table name over 58 characters",
			of("orderSummary", "inline", { tables: "t".repeat(59) }),
			`the table name "${"t".repeat(59)}" is longer than 58 characters: its primary key's name, ${"t".repeat(59)}_pkey, would pass Postgres's identifier limit of 63`,
		],
		[
			"a default table name over 63 characters: its name of 64 is refused first, by the name's cap",
			of(`o${"x".repeat(63)}`, "inline"),
			`the read model name "o${"x".repeat(63)}" is longer than 18 characters`,
		],
		[
			"the store's own table",
			of("facts", "inline"),
			'the table name "facts" is the store\'s own table',
		],
		...(["user", "session", "account", "verification"] as const).map(
			(table): [string, AddReadModelOptions, string] => [
				`better-auth's ${table}, with auth`,
				of("orderSummary", "inline", { tables: table }),
				`the table name "${table}" is better-auth's: with auth, user, session, account and verification are its tables`,
			],
		),
		...READ_MODEL_KINDS.filter((kept) => kept !== "inline").map(
			(kept): [string, AddReadModelOptions, string, { flow: boolean }] => [
				`no flow worker, kept ${kept}`,
				of("orderSummary", kept),
				NO_WORKER,
				{ flow: false },
			],
		),
	];
	for (const [label, options, says, setup] of cases) {
		test(`${label}: refused, the tree unchanged`, () => {
			const dir = project(setup ?? {});
			const before = tree(dir);
			expect(() => addReadModel(dir, options)).toThrow(says);
			expect(tree(dir)).toEqual(before);
			expect(existsSync(join(dir, ...DECLARATIONS.split("/")))).toBe(false);
		});
	}

	test("no backend/psytogen.ts: refused, the tree unchanged", () => {
		const dir = project();
		rmSync(join(dir, ...PSYTOGEN.split("/")));
		const before = tree(dir);
		expect(() => addReadModel(dir, of("orderSummary", "inline"))).toThrow(
			"add read-model needs backend/psytogen.ts under the root, as psytogen new writes it",
		);
		expect(tree(dir)).toEqual(before);
	});

	test("a table another read model of the module keeps: refused, the tree unchanged", () => {
		const dir = project();
		addReadModel(dir, of("orderSummary", "inline"));
		const before = tree(dir);
		expect(() =>
			addReadModel(dir, of("orderFeed", "after", { tables: "order_summary" })),
		).toThrow(
			'the table "order_summary" is already kept in backend/src/modules/Order/readModels.ts by another read model',
		);
		expect(tree(dir)).toEqual(before);
		expect(existsSync(join(dir, MODULE, "readModels", "orderFeed.ts"))).toBe(
			false,
		);
	});

	test("a name another module holds as a read model, or its own in another case: refused naming the module and the name held, the tree unchanged; its own module's command again changes nothing", () => {
		const dir = project();
		addModule(dir, { name: "Tool" });
		addEntity(dir, { name: "Tool" });
		addReadModel(dir, of("summary", "on-read"));
		const before = tree(dir);
		const held =
			'the module Order already has a read model "summary" (backend/src/modules/Order/readModels.ts); choose another name';
		for (const name of ["summary", "sumMary"]) {
			expect(() =>
				addReadModel(dir, {
					...of(name, "on-read"),
					module: "Tool",
					from: "Tool",
				}),
			).toThrow(held);
		}
		expect(() => addReadModel(dir, of("sUMMARY", "on-read"))).toThrow(held);
		expect(tree(dir)).toEqual(before);
		addReadModel(dir, of("summary", "on-read"));
		expect(tree(dir)).toEqual(before);
	});

	test("the same name with another --kept: refused naming both, the tree unchanged", () => {
		const dir = project();
		addReadModel(dir, of("orderSummary", "inline"));
		const before = tree(dir);
		expect(() => addReadModel(dir, of("orderSummary", "after"))).toThrow(
			new Error(
				'the read model name "orderSummary" is refused: backend/src/modules/Order/readModels.ts declares orderSummaryReadModel with the kept ["inline"], not ["after"]',
			),
		);
		expect(tree(dir)).toEqual(before);
	});

	test("the same name with another --tables: refused naming both, the tree unchanged", () => {
		const dir = project();
		addReadModel(dir, of("orderSummary", "inline"));
		const before = tree(dir);
		expect(() =>
			addReadModel(dir, of("orderSummary", "inline", { tables: "summaries" })),
		).toThrow(
			new Error(
				'the read model name "orderSummary" is refused: backend/src/modules/Order/readModels.ts declares orderSummaryReadModel with the table "order_summary", not "summaries"',
			),
		);
		expect(tree(dir)).toEqual(before);
	});

	test("a declaration the engineer reformatted (one line, a comment, a child table listed after the root): the same command again writes nothing", () => {
		const dir = project();
		addReadModel(dir, of("orderSummary", "inline"));
		const path = join(dir, ...DECLARATIONS.split("/"));
		const text = readFileSync(path, "utf8");
		const edited = text.replace(
			/export const orderSummaryReadModel = psytogen\.defineReadModel\(\{[^}]*\}\);/,
			'// mine\nexport const orderSummaryReadModel = psytogen.defineReadModel({ name: "orderSummary", module: "Order", from: ["Order"], kept: ["inline"], tables: ["order_summary", "order_lines"], rebuild: "backend/src/modules/Order/registration.ts" });',
		);
		expect(edited).not.toBe(text);
		writeFileSync(path, edited);
		const before = tree(dir);
		const again = addReadModel(dir, of("orderSummary", "inline"));
		expect(again.written).toEqual([]);
		expect(again.insertions.every((i) => i.outcome === "present")).toBe(true);
		expect(tree(dir)).toEqual(before);
	});

	test("a declaration's kept changed by hand to two ways: refused naming both, the tree unchanged", () => {
		const dir = project();
		addReadModel(dir, of("orderSummary", "inline"));
		const path = join(dir, ...DECLARATIONS.split("/"));
		writeFileSync(
			path,
			readFileSync(path, "utf8").replace(
				'kept: ["inline"],',
				'kept: ["inline", "snapshot"],',
			),
		);
		const before = tree(dir);
		expect(() => addReadModel(dir, of("orderSummary", "inline"))).toThrow(
			'declares orderSummaryReadModel with the kept ["inline", "snapshot"], not ["inline"]',
		);
		expect(tree(dir)).toEqual(before);
	});

	test("readModelOptionsProblem answers undefined for each kind as the command takes it", () => {
		for (const kept of READ_MODEL_KINDS) {
			expect(readModelOptionsProblem(of("orderSummary", kept))).toBeUndefined();
		}
		expect(
			readModelOptionsProblem(of("orderSummary", "after", { tables: "_x1" })),
		).toBeUndefined();
	});

	test("a name of 3 characters, the shortest, is accepted and written under each kind", () => {
		for (const kept of READ_MODEL_KINDS) {
			expect(readModelOptionsProblem(of("ord", kept))).toBeUndefined();
			const dir = project();
			addReadModel(dir, of("ord", kept));
			expect(existsSync(join(dir, MODULE, "readModels", "ord.ts")), kept).toBe(
				true,
			);
		}
	});

	test("a name of 18 characters, the longest, is accepted and written under each kind", () => {
		for (const kept of READ_MODEL_KINDS) {
			expect(
				readModelOptionsProblem(of("orderSummaryByCust", kept)),
			).toBeUndefined();
			const dir = project();
			addReadModel(dir, of("orderSummaryByCust", kept));
			expect(
				existsSync(join(dir, MODULE, "readModels", "orderSummaryByCust.ts")),
				kept,
			).toBe(true);
		}
	});
});

describe("the name where the project's formatter runs", () => {
	test("formatted: a name of 2 and one of 30 are taken and written under each kind; the pattern and the table's 58 still refused", () => {
		for (const name of ["or", "orderSummaryByCustomerAndRegion"]) {
			for (const kept of READ_MODEL_KINDS) {
				const given = of(name, kept, { formatted: true });
				expect(readModelOptionsProblem(given), `${name} ${kept}`).toBe(
					undefined,
				);
				const dir = project();
				addReadModel(dir, given);
				expect(
					existsSync(join(dir, MODULE, "readModels", `${name}.ts`)),
					`${name} ${kept}`,
				).toBe(true);
			}
		}
		expect(
			readModelOptionsProblem(of("Or", "after", { formatted: true })),
		).toContain("must start with a lower-case letter");
		const long = `o${"x".repeat(63)}`;
		expect(
			readModelOptionsProblem(of(long, "after", { formatted: true })),
		).toBe(
			`the table name "${long}" is longer than 58 characters: its primary key's name, ${long}_pkey, would pass Postgres's identifier limit of 63`,
		);
	});
});

describe("readModelFiles and the bullet", () => {
	test("each kind's files: the skeleton, the read model and its test, substituted, no placeholder left", () => {
		const set = readTemplates(templateDirectory("read-model"));
		for (const kept of READ_MODEL_KINDS) {
			const written = readModelFiles({
				module: "Order",
				name: "orderSummary",
				entity: "Order",
				kept,
				table: "order_summary",
			});
			expect(Object.keys(written).sort(), kept).toEqual(
				kept === "on-read"
					? files("orderSummary")
					: [
							...files("orderSummary", "order_summary").filter(
								(f) =>
									f !== migration("order_summary") &&
									f !== SERVICE &&
									f !== SERVICE_TEST &&
									!COMMAND.includes(f),
							),
							REGISTRATION,
						].sort(),
			);
			expect(written[DECLARATIONS]).toBe(set["module/readModels.ts"]);
			expect(written[REGISTRATION]).toBe(
				kept === "on-read"
					? undefined
					: readTemplates(templateDirectory("flow"))["module/registration.ts"],
			);
			for (const text of Object.values(written)) {
				expect(text, kept).not.toContain("{{");
			}
		}
	});

	test("the stored kinds write the table's name in the SQL text, never a hole, every column of the typed row forward only and no CREATE TABLE; on-read none; each folds through its module's repository, a stored kind by its next over its Held, on-read computed from what load reads and reading nothing itself", () => {
		for (const kept of ["inline", "after", "snapshot"] as const) {
			const text = readModelFiles({
				module: "Order",
				name: "orderSummary",
				entity: "Order",
				kept,
				table: "order_summary",
			})[`${MODULE}/readModels/orderSummary.ts`] as string;
			expect(text, kept).not.toContain("CREATE TABLE");
			expect(text, kept).toContain(
				"export type Row = Prisma.OrderSummaryUncheckedCreateInput;",
			);
			expect(text, kept).toContain("export function row(held: Held): Row {");
			expect(text, kept).toContain(
				"const columns = { ...values, state: sql.json(values.state) };",
			);
			expect(text, kept).toContain(
				`sql\`INSERT INTO "order_summary" \${sql.insert(columns)} ON CONFLICT (id) DO UPDATE SET \${sql.update(columns, ["id"])} WHERE "order_summary".seq < EXCLUDED.seq\``,
			);
			expect(text, kept).not.toMatch(/store\.sql`|store\.sql</);
			expect(text, kept).toMatch(
				/import \{ type Held, (type Loaded, )?next \} from "\.\.\/repository\.ts";/,
			);
			expect(text, kept).not.toMatch(/^export (function next|interface Held)/m);
		}
		const onRead = readModelFiles({
			module: "Order",
			name: "orderTotal",
			entity: "Order",
			kept: "on-read",
			table: "order_total",
		})[`${MODULE}/readModels/orderTotal.ts`] as string;
		expect(onRead).toContain(
			"export function readOrderTotal({ state }: Loaded): State {",
		);
		expect(onRead).toContain('import type { Loaded } from "../repository.ts";');
		expect(
			onRead.split("\n").filter((line) => /^import (?!type )/.test(line)),
		).toEqual([]);
	});

	test("readModelBullet is the fixture's bullet, before the commands bullet its rebuild's command adds, its last line the Detail: line naming the topic project-read-models", () => {
		expect(readModelBullet()).toEqual(BULLET);
		expect(BULLET.at(-1)).toBe(
			"  Detail: `pnpm psytogen project-read-models --help`.",
		);
		expect(read(FIXTURE, "CLAUDE.md")).toContain(
			`${BULLET.join("\n")}\n${commandBullet().join("\n")}\n<!-- psytogen:runtime -->\n`,
		);
	});
});

describe("addReadModel: the module registers with the journal", () => {
	test("a stored read model on a module with no flow writes its lines in the registration add entity wrote, and the module's command rebuild", () => {
		const dir = project();
		addModule(dir, { name: "Billing" });
		addEntity(dir, { name: "Billing" });
		addReadModel(dir, {
			module: "Billing",
			name: "dues",
			from: "Billing",
			kept: ["after"],
			now: NOW,
		});
		const registration = read(
			dir,
			"backend/src/modules/Billing/registration.ts",
		);
		expect(registration).toContain(
			'import { type PostgresStore, repository } from "@psytogen/flow";\nimport type { Rebuild, Registration } from "@psytogen/runtime";\nimport { rebuildIn } from "../Journal/rebuild.ts";\nimport * as facts from "./facts.ts";\nimport { followDues, rebuildDues } from "./readModels/dues.ts";\n// psytogen:registration-imports\n',
		);
		expect(registration).toContain(
			'\tfollowers: [\n\t\tfollowDues,\n\t\t// psytogen:followers\n\t],\n\trebuilds,\n\ttables: [\n\t\t"dues",\n\t\t// psytogen:derived-tables\n\t],\n',
		);
		expect(registration).toContain(
			'\t\t\treturn sql`DELETE FROM "dues" WHERE $' + '{sql.in("id", ids)}`;\n',
		);
		expect(read(dir, "backend/src/modules/Billing/readModels.ts")).toContain(
			'\trebuild: "backend/src/modules/Billing/registration.ts",\n',
		);
		expect(read(dir, "backend/src/wiring/worker/registrations.ts")).toContain(
			'import { registration as billingRegistration } from "../../modules/Billing/registration.ts";\nimport { registration as orderRegistration } from "../../modules/Order/registration.ts";\n',
		);
		expect(
			read(dir, "backend/src/modules/Billing/commands/index.ts"),
		).toContain('import { command as rebuildCommand } from "./rebuild.ts";\n');
	});

	test("a name its module's registration already imports from another file is refused, nothing written: the read model Project.totals after the flow Project.totals", () => {
		const dir = project();
		addModule(dir, { name: "Project" });
		addEntity(dir, { name: "Project" });
		addFlow(dir, {
			module: "Project",
			name: "totals",
			flow: "link:/f",
			runtime: "link:/r",
		});
		const before = tree(dir);
		expect(() =>
			addReadModel(dir, {
				module: "Project",
				name: "totals",
				from: "Project",
				kept: ["inline"],
				now: NOW,
			}),
		).toThrow(
			'the read model name "totals" is refused: "projectTotals" in backend/src/modules/Project/registration.ts is taken by ./flows/totals.ts',
		);
		expect(tree(dir)).toEqual(before);
	});
});
