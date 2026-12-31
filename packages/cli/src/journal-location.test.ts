import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Manifest } from "@psytogen/mapper";
import { afterEach, expect, test } from "vitest";
import { hasJournal, journalUrl, projectDatabase } from "./journal-location.js";

const manifestOf = (name: string): Manifest =>
	JSON.parse(
		readFileSync(
			new URL(`../../mapper/src/fixtures/manifests/${name}`, import.meta.url),
			"utf8",
		),
	) as Manifest;

const withFacts = (
	manifest: Manifest,
	kind: "stateful" | "derived" | "facts",
): Manifest => ({
	...manifest,
	stores: [
		{
			kind: "store",
			name: "db",
			engine: "postgres",
			tables: [
				{
					kind: "table",
					name: "facts",
					store: "db",
					derived: kind === "derived",
					...(kind === "stateful" ? { stateful: true as const } : {}),
					relations: [],
				},
			],
		},
	],
});

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

function rootWith(text?: string): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-env-"));
	made.push(dir);
	if (text !== undefined) writeFileSync(join(dir, ".env"), text);
	return dir;
}

test("hasJournal is the engine's facts table by its name among a store's tables, whatever its kind; tables of kind facts under other names are no journal", () => {
	const flows = manifestOf("flows.json");
	expect(hasJournal(flows)).toBe(false);
	for (const kind of ["stateful", "derived", "facts"] as const)
		expect(hasJournal(withFacts(flows, kind))).toBe(true);
	expect(hasJournal(manifestOf("truth-store.json"))).toBe(false);
});

test("projectDatabase reads DATABASE_URL from <root>/.env as parseEnv reads it (export, quotes, a comment, CRLF), setting nothing on process.env and reading no other key; a file absent, a directory, no key or an empty value: none; journalUrl takes the flag when it is set, else the first of the shell and the file holding more than spaces, so a shell empty or only spaces reads the file and a set flag keeps it out", async () => {
	const FILE_URL = "postgres://f:filesecret@db:5432/filed";
	const had = "DATABASE_URL" in process.env;
	const before = process.env.DATABASE_URL;
	for (const text of [
		`DATABASE_URL=${FILE_URL}\n`,
		`export DATABASE_URL="${FILE_URL}"\n`,
		`# the scratch one\r\nPSYTOGEN_ENV_PROBE=1\r\nDATABASE_URL='${FILE_URL}' # here\r\n`,
	])
		expect(projectDatabase(rootWith(text))).toBe(FILE_URL);
	const directory = rootWith();
	mkdirSync(join(directory, ".env"));
	for (const root of [
		rootWith(),
		directory,
		rootWith("OTHER=1\n"),
		rootWith("DATABASE_URL=\n"),
		rootWith('DATABASE_URL=""\n'),
		rootWith('DATABASE_URL="  "\n'),
	])
		expect(projectDatabase(root)).toBeUndefined();
	expect("DATABASE_URL" in process.env).toBe(had);
	expect(process.env.DATABASE_URL).toBe(before);
	expect("PSYTOGEN_ENV_PROBE" in process.env).toBe(false);
	const asked: string[] = [];
	const file = () => {
		asked.push("file");
		return FILE_URL;
	};
	expect(await journalUrl({ flag: "f", shell: "s", file })).toBe("f");
	expect(await journalUrl({ flag: undefined, shell: "s", file })).toBe("s");
	expect(await journalUrl({ flag: "", shell: "s", file })).toBeUndefined();
	expect(await journalUrl({ flag: "  ", shell: "s", file })).toBeUndefined();
	expect(asked).toEqual([]);
	expect(await journalUrl({ flag: undefined, shell: "", file })).toBe(FILE_URL);
	expect(await journalUrl({ flag: undefined, shell: "  ", file })).toBe(
		FILE_URL,
	);
	expect(asked).toEqual(["file", "file"]);
	expect(await journalUrl({ flag: undefined, shell: undefined, file })).toBe(
		FILE_URL,
	);
	expect(
		await journalUrl({
			flag: undefined,
			shell: undefined,
			file: async () => FILE_URL,
		}),
	).toBe(FILE_URL);
	for (const none of [() => undefined, () => "", async () => undefined])
		expect(
			await journalUrl({ flag: undefined, shell: undefined, file: none }),
		).toBeUndefined();
	expect(asked).toEqual(["file", "file", "file"]);
});
