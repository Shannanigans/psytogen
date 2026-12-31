import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Redacted } from "effect";
import { afterEach, describe, expect, test } from "vitest";
import {
	type Database,
	migrationProblems,
	migrationsIn,
	unapplied,
} from "./migrations.ts";

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) rmSync(dir, { recursive: true });
});

function migrations(names: readonly string[]): URL {
	const dir = mkdtempSync(join(tmpdir(), "migrations-"));
	made.push(dir);
	for (const name of names) {
		mkdirSync(join(dir, name));
		writeFileSync(join(dir, name, "migration.sql"), "SELECT 1;\n");
	}
	writeFileSync(join(dir, "migration_lock.toml"), "");
	mkdirSync(join(dir, "00000000000009_empty"));
	return pathToFileURL(`${dir}/`);
}

function database(applied: readonly string[], error?: unknown): Database {
	return {
		query: async () => {
			if (error !== undefined) throw error;
			return { rows: applied.map((name) => ({ migration_name: name })) };
		},
		end: async () => {},
	};
}

const AT = Redacted.make("postgres://postgres:secret@localhost:25284/demo");
const NAMES = ["00000000000000_psytogen", "00000000000001_auth"];

describe("unapplied", () => {
	test("the names not applied, in name order; none when each is", () => {
		expect(unapplied(["b", "a", "c"], ["b"])).toEqual(["a", "c"]);
		expect(unapplied(["a", "b"], ["b", "a", "z"])).toEqual([]);
		expect(unapplied(["a"], [])).toEqual(["a"]);
	});
});

describe("migrationsIn", () => {
	test("each directory holding migration.sql, by name; a file or a directory without one is none", () => {
		expect(migrationsIn(migrations([...NAMES].reverse()))).toEqual(NAMES);
	});
});

describe("migrationProblems", () => {
	test("none when every migration is applied", async () => {
		const root = migrations(NAMES);
		expect(await migrationProblems(database(NAMES), AT, root)).toEqual([]);
	});

	test("a line for each migration not applied, then db:deploy; with no _prisma_migrations, every one", async () => {
		const root = migrations(NAMES);
		expect(
			await migrationProblems(database([NAMES[0] as string]), AT, root),
		).toEqual([
			"database: migration 00000000000001_auth is not applied",
			"database: run pnpm --filter ./backend db:deploy",
		]);
		const none = Object.assign(new Error("no table"), { code: "42P01" });
		expect(await migrationProblems(database([], none), AT, root)).toEqual([
			"database: migration 00000000000000_psytogen is not applied",
			"database: migration 00000000000001_auth is not applied",
			"database: run pnpm --filter ./backend db:deploy",
		]);
	});

	test("a database it cannot reach: one line naming it, its host and its port, never the password, then compose", async () => {
		const refused = Object.assign(
			new Error("connect ECONNREFUSED 127.0.0.1:25284"),
			{ code: "ECONNREFUSED" },
		);
		const lines = await migrationProblems(
			database([], refused),
			AT,
			migrations(NAMES),
		);
		expect(lines).toEqual([
			"database: cannot reach the database demo on localhost:25284: connect ECONNREFUSED 127.0.0.1:25284",
			"database: run docker compose up -d --wait",
		]);
		expect(lines.join("\n")).not.toContain("secret");
	});

	test("an address whose password's unescaped / ended its host: named by nothing of it", async () => {
		const refused = Object.assign(new Error("getaddrinfo ENOTFOUND postgres"), {
			code: "ENOTFOUND",
		});
		const lines = await migrationProblems(
			database([], refused),
			Redacted.make("postgres://postgres:123/held@localhost:25284/demo"),
			migrations(NAMES),
		);
		expect(lines).toEqual([
			"database: cannot reach the database DATABASE_URL names: getaddrinfo ENOTFOUND postgres",
			"database: run docker compose up -d --wait",
		]);
	});
});
