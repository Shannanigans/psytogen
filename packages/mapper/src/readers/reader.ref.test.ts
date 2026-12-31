import { execFileSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { readService } from "./fastify-trpc.js";

const REF = process.env.PSYTOGEN_REF_PROJECT ?? "";
const present = REF !== "" && existsSync(REF) && statSync(REF).isDirectory();

function status(dir: string): string {
	return execFileSync("git", ["status", "--short"], {
		cwd: dir,
		encoding: "utf8",
	});
}

describe.skipIf(!present)("the reference project, read only", () => {
	test("every kind is found, the counts are printed, and nothing there changes", () => {
		const before = status(REF);
		const reading = readService(REF);
		const after = status(REF);

		const count = (binding: string) =>
			reading.sightings.filter((s) => s.binding === binding).length;
		const counts = {
			trpc: count("trpc"),
			http: count("http"),
			mcp: count("mcp"),
			tables: reading.tables.length,
			pages: reading.pages.length,
			unresolved: reading.unresolved.length,
		};
		console.log(
			[
				`reference project counts: ${JSON.stringify(counts)}`,
				"unresolved:",
				...reading.unresolved.map((u) => `  ${u.file}: ${u.text}`),
				`git status --short before: ${JSON.stringify(before)}, after: ${JSON.stringify(after)}`,
			].join("\n"),
		);

		expect(after).toBe(before);
		expect(counts.trpc).toBeGreaterThan(0);
		expect(counts.http).toBeGreaterThan(0);
		expect(counts.mcp).toBeGreaterThan(0);
		expect(counts.tables).toBeGreaterThan(0);
		expect(counts.pages).toBeGreaterThan(0);
	});
});
