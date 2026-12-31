import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { place } from "@psytogen/mapper";
import { afterAll, expect } from "vitest";
import { RELEASE_FILES } from "./generate.js";
import { run } from "./run.js";

export const REPO = fileURLToPath(new URL("../../../", import.meta.url));

let release: string | undefined;
afterAll(() => {
	if (release !== undefined) rmSync(release, { recursive: true, force: true });
});

export function releaseDirectory(): string {
	if (release !== undefined) return release;
	const directory = mkdtempSync(join(tmpdir(), "psytogen-release-"));
	const packed = spawnSync(
		process.execPath,
		[join(REPO, "scripts", "pack.mjs"), "0.0.0", directory],
		{ encoding: "utf8", timeout: 30_000 },
	);
	if (packed.status !== 0) {
		rmSync(directory, { recursive: true, force: true });
		throw new Error(
			`scripts/pack.mjs exited ${packed.status}: ${packed.stderr}${packed.stdout}`,
		);
	}
	release = directory;
	return directory;
}

export const VENDOR = RELEASE_FILES.map((file) => `${place("vendor")}/${file}`);

export function bytesUnder(dir: string): [string, string][] {
	const out: [string, string][] = [];
	const walk = (at: string, prefix: string) => {
		for (const entry of readdirSync(at, { withFileTypes: true })) {
			const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
			if (entry.isDirectory()) walk(join(at, entry.name), path);
			else if (entry.isFile())
				out.push([path, readFileSync(join(at, entry.name)).toString("base64")]);
		}
	};
	walk(dir, "");
	return out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

export function withRelease(argv: readonly string[]): string[] {
	return argv[0] === "new" &&
		!argv.includes("--psytogen") &&
		!argv.includes("--help") &&
		!argv.includes("-h")
		? [...argv, "--psytogen", releaseDirectory()]
		: [...argv];
}
export const OPEN = ["$", "{"].join("");
export const CLEAN = "packages/cli/fixtures/clean";
export const DEVIATING = "packages/cli/fixtures/deviating";
export const REF_SHAPED = "packages/mapper/fixtures/reader/ref-shaped";
export const WRITES = "packages/mapper/fixtures/writes";
export const REF_UNREAD = ["unread text: 0"];

export const REF_DEVIATIONS = [
	"deviations: 3",
	'  relation-noted backend/prisma/schema.prisma: table "Product" relates to "Customer" by a /// relation: note, which only a read model\'s table may hold; state the relation with @relation',
	...["home", "item"].map(
		(page) =>
			`  undeclared-page backend/src/providers/pages/pages.ts: ${page} is sighted as a page but not declared`,
	),
];
export const REF_ACCESS = [
	"access unread: 1",
	"  client/src: item (page): put its route under AuthRequiredRoute or under no guard",
];
export const LEDGERS =
	'export const ledgers = { kind: "readmodel", name: "Ledgers", module: "Books", from: ["Entry"], kept: ["after"], tables: ["Ledger"] };\n';
export const READ_BY = "reader: fastify-trpc";
export const READ_BY_NONE =
	"reader: none · imports and layers checked, no other code read";
export const READER_OPTIONS = [
	"--service",
	"backend",
	"--include",
	"backend/src/**/*.ts",
	"--reader",
	"fastify-trpc",
];

export async function psytogenIn(cwd: string, ...argv: string[]) {
	let stdout = "";
	let stderr = "";
	const code = await run(withRelease(argv), {
		stdout: { write: (text: string) => (stdout += text) },
		stderr: { write: (text: string) => (stderr += text) },
		cwd,
	});
	return { code, stdout, stderr };
}

export const psytogen = (...argv: string[]) => psytogenIn(REPO, ...argv);

export function oneLine(stderr: string): void {
	expect(stderr.endsWith("\n")).toBe(true);
	expect(stderr.trimEnd().split("\n")).toHaveLength(1);
}

export function tally(text: string) {
	const literal = (part: string) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const [first = "", ...rest] = text.split("\n");
	const pattern = [
		first.split("N").map(literal).join("\\d+"),
		...rest.map(literal),
	].join("\n");
	return expect.stringMatching(new RegExp(`^${pattern}$`));
}
