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
import { afterEach, expect, test, vi } from "vitest";
import { addEntity } from "./add-entity.js";
import { addFlow } from "./add-flow.js";
import { addModule } from "./add-module.js";
import {
	type AddTableOptions,
	addTable,
	tableOptionsProblem,
} from "./add-table.js";
import { fixtureTree } from "./fixtures.support.js";
import { newProject } from "./new-project.js";
import { prismaModel, tableShape } from "./prisma.js";

vi.setConfig({ testTimeout: 30_000 });

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const FIXTURE = join(import.meta.dirname, "..", "fixtures", "add-table");

const MODULE = "backend/src/modules/Order";
const MODULE_TS = `${MODULE}/module.ts`;
const RULE = `${MODULE}/rule.ts`;
const SCHEMA = "backend/prisma/schema.prisma";
const PSYTOGEN = "backend/psytogen.ts";

const NOW = new Date("2026-11-04T12:00:00Z");

const migration = (table: string) =>
	`backend/prisma/migrations/20261104120000_${table}/migration.sql`;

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
	const dir = mkdtempSync(join(tmpdir(), "psytogen-add-table-"));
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

const files = (name: string, auth: boolean) => {
	const Name = `${name.slice(0, 1).toUpperCase()}${name.slice(1)}`;
	const table = name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
	return [
		`${MODULE}/tables/${name}.ts`,
		`${MODULE}/services/add${Name}.ts`,
		...(auth ? [`${MODULE}/services/add${Name}.test.ts`] : []),
		`backend/test/integrated/Order.${name}.test.ts`,
		migration(table),
	].sort();
};

const authRule = [
	"",
	"export const mayAddNote = rule(hasRole(ADMIN));",
	"",
	"export const ADD_NOTE_REFUSED = {",
	'\treason: "adding a row to the table note is for an admin",',
	'\tnext: "run it as an admin",',
	"};",
];

const FIXTURE_PATHS = [
	SCHEMA,
	migration("note"),
	migration("ledger_entry_archive"),
	MODULE_TS,
	RULE,
	`${MODULE}/tables/note.ts`,
	`${MODULE}/tables/ledgerEntryArchive.ts`,
	`${MODULE}/services/addNote.ts`,
	`${MODULE}/services/addNote.test.ts`,
	`${MODULE}/services/addLedgerEntryArchive.ts`,
	`${MODULE}/services/addLedgerEntryArchive.test.ts`,
	"backend/test/integrated/Order.note.test.ts",
	"backend/test/integrated/Order.ledgerEntryArchive.test.ts",
].sort();

test("note writes the five files and inserts the model, the table and the rule, and again writes nothing", () => {
	const dir = project();
	const result = addTable(dir, { module: "Order", name: "note", now: NOW });
	expect(result.written).toEqual(files("note", true));
	expect(result.skipped).toEqual([]);
	expect(
		result.insertions.map(({ file, anchor, outcome }) => [
			file,
			anchor,
			outcome,
		]),
	).toEqual([
		[SCHEMA, "models", "inserted"],
		[MODULE_TS, "module-tables", "inserted"],
		[RULE, "role-imports", "present"],
		[RULE, "rule-imports", "present"],
		[RULE, "rule-imports", "present"],
		[RULE, "rules", "inserted"],
	]);
	expect(result.insertions[0]?.lines).toEqual([
		...prismaModel("Note", tableShape("note")),
		"",
	]);
	expect(result.insertions[1]?.lines).toEqual(['"note",']);
	expect(result.insertions[5]?.lines).toEqual(authRule);
	const before = tree(dir);
	const again = addTable(dir, { module: "Order", name: "note", now: NOW });
	expect(again.written).toEqual([]);
	expect(
		again.insertions.every((insertion) => insertion.outcome === "present"),
	).toBe(true);
	expect(tree(dir)).toEqual(before);
});

test("note and ledgerEntryArchive equal the fixture", () => {
	const dir = project();
	addTable(dir, { module: "Order", name: "note", now: NOW });
	addTable(dir, {
		module: "Order",
		name: "ledgerEntryArchive",
		now: NOW,
	});
	const expected = fixtureTree(FIXTURE, dir);
	expect(Object.keys(expected)).toEqual(FIXTURE_PATHS);
	for (const path of FIXTURE_PATHS) {
		expect(read(dir, path), path).toBe(expected[path]);
	}
});

test("without auth the rule admits anyone, and there is no service test and no ADMIN", () => {
	const dir = project({ noAuth: true });
	const result = addTable(dir, { module: "Order", name: "note", now: NOW });
	expect(result.written).toEqual(files("note", false));
	expect(read(dir, RULE)).toContain("export const mayAddNote = rule(anyone);");
	expect(read(dir, RULE)).not.toContain("ADMIN");
	expect(
		existsSync(join(dir, ...`${MODULE}/services/addNote.test.ts`.split("/"))),
	).toBe(false);
	const integrated = read(dir, "backend/test/integrated/Order.note.test.ts");
	expect(integrated).not.toContain("ADMIN");
	expect(integrated).not.toContain("ADD_NOTE_REFUSED");
});

test("each refusal leaves the tree byte-equal", () => {
	expect(
		tableOptionsProblem({ module: "Order", name: "note" }),
	).toBeUndefined();
	expect(
		tableOptionsProblem({ module: "Order", name: "ledgerEntryArchive" }),
	).toBeUndefined();
	expect(
		tableOptionsProblem({
			module: "Order",
			name: "ab",
			formatted: true,
		}),
	).toBeUndefined();
	expect(
		tableOptionsProblem({
			module: "Order",
			name: "a".repeat(30),
			formatted: true,
		}),
	).toBeUndefined();
	const wide = "aBaBaBaBaBaBaBaBaB";
	expect(wide).toHaveLength(18);
	expect(
		tableOptionsProblem({ module: "Order", name: wide, formatted: true }),
	).toBeUndefined();
	expect(
		tableOptionsProblem({
			module: "Order",
			name: "n".repeat(59),
			formatted: true,
		}),
	).toContain("longer than 58");

	const of = (
		name: string,
		extra: Partial<AddTableOptions> = {},
	): AddTableOptions => ({
		module: "Order",
		name,
		now: NOW,
		...extra,
	});
	const cases: {
		label: string;
		options: AddTableOptions;
		says: string;
		setup?: { noAuth?: boolean; flow?: boolean };
		prepare?: (dir: string) => void;
	}[] = [
		{
			label: "a bad module name",
			options: of("note", { module: "order" }),
			says: 'the module name "order" must start with an upper-case letter',
		},
		{
			label: "a name starting upper-case",
			options: of("Note"),
			says: 'the name "Note" must start with a lower-case letter and hold only letters and digits',
		},
		{
			label: "a name holding a dash",
			options: of("a-note"),
			says: 'the name "a-note" must start with a lower-case letter and hold only letters and digits',
		},
		{
			label: "a name of 2 characters",
			options: of("ab"),
			says: 'the name "ab" is shorter than 3 characters (a name is 3 to 18)',
		},
		{
			label: "a name of 19 characters",
			options: of(`n${"o".repeat(18)}`),
			says: `the name "n${"o".repeat(18)}" is longer than 18 characters (a name is 3 to 18)`,
		},
		{
			label: "a table over 24 characters",
			options: of(wide),
			says: "is longer than 24 characters",
		},
		{
			label: "the store's own table",
			options: of("facts"),
			says: 'the table name "facts" is the store\'s own table',
		},
		{
			label: "better-auth's user, with auth",
			options: of("user"),
			says: 'the table name "user" is better-auth\'s',
		},
		{
			label: "no backend/psytogen.ts",
			options: of("note"),
			says: "add table needs backend/psytogen.ts under the root, as psytogen new writes it",
			prepare: (dir) => rmSync(join(dir, ...PSYTOGEN.split("/"))),
		},
		{
			label: "a module not added",
			options: of("note", { module: "Invoice" }),
			says: 'the module "Invoice" is not in this project: no backend/src/modules/Invoice/module.ts (add it with psytogen add module Invoice)',
		},
		{
			label: "no rule.ts",
			options: of("note"),
			says: `add table needs ${RULE}, where who may add a row is asked`,
			prepare: (dir) => rmSync(join(dir, ...RULE.split("/"))),
		},
		{
			label: "the model held but the table file absent",
			options: of("note"),
			says: `the name "note" is refused: ${SCHEMA} already holds the model Note and ${MODULE}/tables/note.ts is absent`,
			prepare: (dir) => {
				const path = join(dir, ...SCHEMA.split("/"));
				writeFileSync(
					path,
					read(dir, SCHEMA).replace(
						"// psytogen:models\n",
						'// psytogen:models\n\nmodel Note {\n  id   String @id\n\n  @@map("elsewhere")\n}\n',
					),
				);
			},
		},
		{
			label: "a model mapping the table",
			options: of("note"),
			says: `the table "note" is refused: a model of ${SCHEMA} already maps it`,
			prepare: (dir) => {
				const path = join(dir, ...SCHEMA.split("/"));
				writeFileSync(
					path,
					read(dir, SCHEMA).replace(
						"// psytogen:models\n",
						'// psytogen:models\n\nmodel Elsewhere {\n  id   String @id\n\n  @@map("note")\n}\n',
					),
				);
			},
		},
	];
	for (const { label, options, says, setup, prepare } of cases) {
		const dir = project(setup ?? {});
		prepare?.(dir);
		const before = tree(dir);
		expect(() => addTable(dir, options), label).toThrow(says);
		expect(tree(dir), label).toEqual(before);
	}
});
