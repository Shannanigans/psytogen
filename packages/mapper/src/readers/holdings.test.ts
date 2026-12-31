import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { readService } from "./fastify-trpc.js";

const roots: string[] = [];
afterEach(() => {
	for (const each of roots.splice(0))
		rmSync(each, { recursive: true, force: true });
});

const FILE = "backend/src/modules/Erasure/holdings.ts";
const FUNCTIONS = `import { repository, stageStatement } from "@psytogen/flow";
export const drop = repository((id: string) => stageStatement((sql) => sql\`DELETE FROM "note" WHERE by = \${id}\`));
export const blank = repository((id: string) => stageStatement((sql) => sql\`UPDATE "visit" SET by = NULL WHERE by = \${id}\`));
export const log = repository((id: string) => stageStatement((sql) => sql\`INSERT INTO "visit" (id, by) VALUES (\${id}, \${id})\`));
export const lost = repository((id: string) => stageStatement((sql) => sql\`DELETE FROM "visit" WHERE by = \${id}\`, sql.unsafe("x")));
export const look = repository((id: string) => id);
`;
const IMPORT =
	'import { blank, drop, log, look, lost } from "../Order/repository.ts";\n';

function read(text: string | undefined) {
	const root = mkdtempSync(join(tmpdir(), "psytogen-holdings-"));
	roots.push(root);
	const files = {
		"backend/prisma/schema.prisma": ["note", "visit"]
			.map(
				(table) =>
					`model ${table} {\n  id String @id\n  by String?\n\n  @@map("${table}")\n}`,
			)
			.join("\n"),
		"backend/src/wiring/server/app.ts": "export function buildApp() {}",
		"backend/src/modules/Order/repository.ts": FUNCTIONS,
		...(text === undefined ? {} : { [FILE]: text }),
	};
	for (const [path, written] of Object.entries(files)) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), written);
	}
	const { holdings, schema, unresolved } = readService(root);
	return {
		holdings,
		heldBy: Object.fromEntries(
			(schema?.models ?? []).map((m) => [m.table, m.heldBy]),
		),
		lines: unresolved.filter((u) => u.form === "holdings"),
	};
}

test("a table is held by the entry whose erase deletes or updates its rows, whatever the entry's name; one an erase only inserts into, or only a read reaches, is not", () => {
	expect(
		read(
			`${IMPORT}export const holdings = { visits: { erase: log, read: blank }, notes: { erase: drop, read: look } } satisfies object;`,
		),
	).toEqual({
		holdings: FILE,
		heldBy: { note: "notes", visit: undefined },
		lines: [],
	});
	expect(
		read(
			`${IMPORT}export const holdings = { visits: { erase: blank, read: look } };`,
		).heldBy,
	).toEqual({ note: undefined, visit: "visits" });
});

test("an eraser that stops at what is not read is one line naming its entry, and its file is not given, so no table is told of; what is read is held", () => {
	expect(
		read(
			`${IMPORT}export const holdings = { visits: { erase: lost, read: look }, notes: { erase: drop, read: look } };`,
		),
	).toMatchObject({
		holdings: undefined,
		heldBy: { note: "notes" },
		lines: [
			{
				file: FILE,
				form: "holdings",
				text: "holdings: the erase of visits, lost, is not read whole, so no table is checked",
			},
		],
	});
});

test("a registry outside its form is one line, and is not read: a spread, a computed key, one built by a call or elsewhere, an entry with no read, an eraser written in place, none", () => {
	const entry = "notes: { erase: drop, read: look }";
	for (const [text, said] of [
		[`${IMPORT}export const holdings = { ${entry}, ...more };`, undefined],
		[
			`${IMPORT}export const holdings = { ["no" + "te"]: { erase: drop, read: look } };`,
			undefined,
		],
		[`${IMPORT}export const holdings = made({ ${entry} });`, undefined],
		[`${IMPORT}export const holdings = { notes: { erase: drop } };`, undefined],
		[
			`${IMPORT}export const holdings = { notes: { erase: () => null, read: look } };`,
			undefined,
		],
		['export { holdings } from "./others.ts";', "no const holdings"],
	] as const) {
		const { holdings, heldBy, lines } = read(text);
		expect(holdings, text).toBeUndefined();
		expect(heldBy, text).toEqual({ note: undefined, visit: undefined });
		expect(lines, text).toEqual([
			{
				file: FILE,
				form: "holdings",
				text: `holdings: ${said ?? text.slice(text.indexOf("= ") + 2, -1)}`,
			},
		]);
	}
});

test("a project with no registry has no line and holds no table", () => {
	expect(read(undefined)).toEqual({
		holdings: undefined,
		heldBy: { note: undefined, visit: undefined },
		lines: [],
	});
});
