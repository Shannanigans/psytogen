import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RETRY } from "@psytogen/flow";
import { type RequiredTable, requiredTables } from "@psytogen/flow/schema";
import {
	newProject,
	projectFiles,
	tableOptionsProblem,
} from "@psytogen/generator";
import { check, MESSAGE_KIND } from "@psytogen/mapper";
import { afterEach, describe, expect, test, vi } from "vitest";
import { mapperDirectory } from "./diff.js";
import { runPipeline } from "./pipeline.js";

const SEAM = vi.hoisted(
	(): RequiredTable => ({
		name: "seam",
		columns: [
			{ name: "id", type: "text", nullable: false },
			{ name: "due", type: "timestamptz", nullable: true },
			{
				name: "moved",
				type: "integer",
				nullable: false,
				default: "0",
				added: 2,
			},
		],
		primaryKey: ["id"],
		unique: [],
		indexes: [{ name: "seam_due", columns: ["due"] }],
	}),
);

vi.mock("@psytogen/flow/schema", async (original) => {
	const actual = await original<typeof import("@psytogen/flow/schema")>();
	return {
		...actual,
		requiredTables: { ...actual.requiredTables, seam: SEAM },
	};
});

vi.setConfig({ testTimeout: 30_000 });

const SCHEMA = "backend/prisma/schema.prisma";
const OPTIONS = {
	name: "demo",
	mapper: `link:${mapperDirectory()}`,
	flow: "link:/unused/by/the/pipeline",
	runtime: "link:/r",
	cli: "link:/unused/by/the/pipeline",
};

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

function generated(): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-engine-tables-"));
	made.push(dir);
	newProject(dir, OPTIONS);
	mkdirSync(join(dir, "node_modules", "@psytogen"), { recursive: true });
	symlinkSync(
		mapperDirectory(),
		join(dir, "node_modules", "@psytogen", "mapper"),
		"dir",
	);
	return dir;
}

const withoutModel = (dir: string, model: string) => {
	const text = readFileSync(join(dir, SCHEMA), "utf8");
	const cut = text.replace(new RegExp(`model ${model} \\{[^}]*\\}\\n`), "");
	expect(cut).not.toBe(text);
	writeFileSync(join(dir, SCHEMA), cut);
};

describe("a second table on the engine's list, given by this test alone", () => {
	test("new writes its model, its first form into the first migration, its later column into its form's migration, and Journal owning it", () => {
		const files = projectFiles(OPTIONS);
		expect(files[SCHEMA]).toContain(
			[
				"// The seam table @psytogen/flow requires (its `requiredTables`), rendered by",
				"// `psytogen new`. Add to it if you",
				"// must; never drop or change what is here: `psytogen check` compares this",
				"// model with the engine's shape, and the worker verifies the table at start.",
				"model Seam {",
				"  id    String    @id",
				"  due   DateTime? @db.Timestamptz",
				"  moved Int       @default(0)",
				"",
				'  @@index([due], map: "seam_due")',
				'  @@map("seam")',
				"}",
				"",
				"// psytogen:models",
			].join("\n"),
		);
		const first =
			files["backend/prisma/migrations/00000000000000_psytogen/migration.sql"];
		expect(first).toContain(
			"CREATE TABLE IF NOT EXISTS seam (\n\tid text PRIMARY KEY,\n\tdue timestamptz\n);\n\nCREATE INDEX IF NOT EXISTS seam_due ON seam (due);\n",
		);
		expect(
			files[
				"backend/prisma/migrations/00000000000002_version_seam_moved/migration.sql"
			],
		).toBe(
			"-- The columns @psytogen/flow's shape added in its form 2, as its own setup adds them (`ddl`).\nALTER TABLE facts ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;\n\nALTER TABLE seam ADD COLUMN IF NOT EXISTS moved integer NOT NULL DEFAULT 0;\n",
		);
		expect(files["backend/src/modules/Journal/module.ts"]).toContain(
			'\ttables: [\n\t\t"facts",\n\t\t"instances",\n\t\t"open_requests",\n\t\t"person_streams",\n\t\t"person_marks",\n\t\t"model_costs",\n\t\t"seam",\n\t],\n',
		);
		expect(tableOptionsProblem({ module: "Order", name: "seam" })).toBe(
			'the table name "seam" is the store\'s own table',
		);
	});

	test("check compares it, its model removed reported as the facts model's is, and the map draws it Journal's", async () => {
		const dir = generated();
		const clean = await runPipeline(dir);
		expect(clean.output.report.deviations).toEqual([]);
		expect(
			clean.manifest.modules.find((m) => m.name === "Journal")?.tables,
		).toEqual([
			"facts",
			"instances",
			"open_requests",
			"person_streams",
			"person_marks",
			"model_costs",
			"seam",
		]);
		expect(
			clean.manifest.stores.flatMap((s) => s.tables.map((t) => t.name)),
		).toContain("seam");
		const whole = readFileSync(join(dir, SCHEMA), "utf8");
		withoutModel(dir, "Fact");
		const facts = (await runPipeline(dir)).output.report.deviations;
		writeFileSync(join(dir, SCHEMA), whole);
		withoutModel(dir, "Seam");
		const seam = (await runPipeline(dir)).output.report.deviations;
		expect(seam).toContainEqual({
			kind: "table-shape-missing",
			table: "seam",
			expected: "the table",
			file: SCHEMA,
		});
		expect(JSON.stringify(seam)).toBe(
			JSON.stringify(facts).replaceAll('"facts"', '"seam"'),
		);
	});
});

test("the checker's reserved wait and a party's message, which it cannot import, are the engine's", () => {
	const file = "modules/Order/flows/pack.ts";
	const { deviations } = check({
		manifest: {
			version: 3,
			service: { name: "demo", path: "" },
			layers: [{ name: "features", kind: "layer", mayImport: [] }],
			clients: [],
			stores: [],
			modules: [
				{
					name: "Order",
					path: "modules/Order",
					layer: "features",
					kind: "module",
					tables: [],
					entities: [],
					pages: [],
					surfaces: [],
				},
			],
			unmanaged: { modules: [], files: [] },
		},
		tree: { root: "", files: [], external: [] },
		sightings: [],
		flows: [{ name: "Order.pack", file, waits: {}, opens: [RETRY] }],
	});
	expect(deviations).toContainEqual({
		kind: "wait-reserved",
		flow: "Order.pack",
		wait: RETRY,
		file,
	});
	expect(
		requiredTables.facts.indexes.find((i) => i.name === "facts_message_name")
			?.where,
	).toBe(`kind = '${MESSAGE_KIND}'::text`);
});
