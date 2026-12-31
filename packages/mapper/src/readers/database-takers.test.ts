import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { describeDatabaseTaker } from "../check-output.js";
import type { Manifest } from "../manifest.js";
import { readTree } from "../tree.js";
import { readDatabaseTakers } from "./database-takers.js";

const roots: string[] = [];
afterEach(() => {
	for (const root of roots.splice(0))
		rmSync(root, { recursive: true, force: true });
});

function read(files: Record<string, string>): string[] {
	const root = mkdtempSync(join(tmpdir(), "psytogen-takers-"));
	roots.push(root);
	for (const [path, text] of Object.entries(files)) {
		const at = join(root, "backend", path);
		mkdirSync(dirname(at), { recursive: true });
		writeFileSync(at, text);
	}
	const manifest: Manifest = {
		version: 3,
		service: { name: "demo", path: "backend" },
		layers: [],
		clients: [],
		stores: [],
		modules: [],
		unmanaged: { modules: [], files: [] },
	};
	const tree = readTree(root, { external: ["backend/generated"] });
	return readDatabaseTakers({
		root,
		service: "backend",
		tree,
		manifest,
		options: {},
	}).map((t) =>
		`${t.file}: ${describeDatabaseTaker(t)}`.replaceAll("backend/", ""),
	);
}

const HOOKS = "src/wiring/server/hooks.ts";
const CLIENT = "src/providers/database/client.ts";

test("a file taking the project's client, a driver, or a store of its own is read, handed one by its type, re-exporting it or loading it among them", () => {
	const hook = (text: string) => read({ [HOOKS]: text });
	expect(
		hook(
			'import { prismaClient as p } from "../../providers/database/client.ts";',
		),
	).toEqual([`${HOOKS}: prismaClient of ${CLIENT}`]);
	expect(hook('import type pg from "pg";')).toEqual([`${HOOKS}: pg`]);
	expect(
		hook(
			'import type { PrismaClient } from "../../../generated/prisma/client.ts";',
		),
	).toEqual([`${HOOKS}: PrismaClient of generated/prisma/client.ts`]);
	expect(
		hook(
			'import { postgresStore, type Store } from "@psytogen/flow";\nimport { openStore } from "../../providers/offers/offers.ts";',
		),
	).toEqual([
		`${HOOKS}: openStore of src/providers/offers/offers.ts; postgresStore of @psytogen/flow`,
	]);
	expect(
		hook('export { databasePool } from "../../providers/database/client.ts";'),
	).toEqual([`${HOOKS}: databasePool of ${CLIENT}`]);
	expect(
		hook(
			'export const go = async () => [await import("../../providers/database/client.ts"), await import("pg")];',
		),
	).toEqual([`${HOOKS}: everything of ${CLIENT}; pg`]);
});

test("a name of the engine, the generated client or the offers that is no client is none, and so is a test", () => {
	expect(
		read({
			[HOOKS]:
				'import type { Prisma } from "../../../generated/prisma/client.ts";\nimport { JournalStore } from "@psytogen/flow";\nimport { handle } from "../../providers/offers/offers.ts";\nimport boss from "pg-boss";',
			"src/wiring/server/hooks.test.ts": 'import pg from "pg";',
		}),
	).toEqual([]);
});

test("a generated file is left out for what it is generated taking, and read for anything else", () => {
	const INDEX = "src/wiring/server/index.ts";
	const taking = (names: string) =>
		read({
			[INDEX]: `import { ${names} } from "../../providers/database/client.ts";`,
		});
	expect(taking("databasePool, prismaClient")).toEqual([]);
	expect(taking("databasePool, prismaClient, other")).toEqual([
		`${INDEX}: other of ${CLIENT}`,
	]);
	expect(read({ [INDEX]: 'import pg from "pg";' })).toEqual([`${INDEX}: pg`]);
});
