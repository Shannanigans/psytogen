import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Redacted } from "effect";
import { afterEach, describe, expect, test, vi } from "vitest";
import { DATABASE_URL, readConfig } from "../../src/providers/env/env.ts";
import { extensionsIn, requireExtensions } from "../setup.ts";

const made: string[] = [];
afterEach(() => {
	vi.restoreAllMocks();
	for (const dir of made.splice(0)) rmSync(dir, { recursive: true });
});

function migrations(sql: Record<string, string>): URL {
	const dir = mkdtempSync(join(tmpdir(), "migrations-"));
	made.push(dir);
	for (const [name, text] of Object.entries(sql)) {
		mkdirSync(join(dir, name));
		writeFileSync(join(dir, name, "migration.sql"), text);
	}
	return pathToFileURL(`${dir}/`);
}

const NONE = "psytogen_no_such_extension";

describe("extensionsIn", () => {
	test("each CREATE EXTENSION, IF NOT EXISTS or not, in any case: a bare name lower-cased, a quoted one as written; a comment's passed over", () => {
		expect(
			extensionsIn(
				[
					"CREATE EXTENSION IF NOT EXISTS vector;",
					'create extension "Pg_Trgm";',
					"-- CREATE EXTENSION commented;",
					"/* CREATE EXTENSION blocked; */",
					"Create Extension HSTORE SCHEMA public;",
				].join("\n"),
			),
		).toEqual(["vector", "Pg_Trgm", "hstore"]);
	});
});

describe("requireExtensions", () => {
	test("an extension no server offers: refused before any file, one line naming it, on stderr too", async () => {
		const written: string[] = [];
		vi.spyOn(process.stderr, "write").mockImplementation((text) => {
			written.push(String(text));
			return true;
		});
		const line = `the integrated run needs the Postgres extension "${NONE}", which this server does not offer; compose.yaml names an image that has it (docker compose up -d --wait)`;
		const root = migrations({
			"00000000000000_psytogen": "CREATE TABLE early (id text);\n",
			"20260101000000_none": `CREATE EXTENSION IF NOT EXISTS "${NONE}";\n`,
		});
		await expect(
			requireExtensions(readConfig(DATABASE_URL), root),
		).rejects.toThrow(line);
		expect(written).toEqual([`${line}\n`]);
	});

	test("plpgsql, which every Postgres offers, passes; migrations creating none ask nothing", async () => {
		const offered = migrations({
			"00000000000000_psytogen": "CREATE EXTENSION IF NOT EXISTS plpgsql;\n",
		});
		expect(await requireExtensions(readConfig(DATABASE_URL), offered)).toEqual([
			"plpgsql",
		]);
		const none = migrations({ "00000000000000_psytogen": "SELECT 1;\n" });
		expect(
			await requireExtensions(Redacted.make("postgres://nowhere:1/none"), none),
		).toEqual([]);
	});
});
