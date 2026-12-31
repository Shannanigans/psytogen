import { spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, test } from "vitest";
import { recipe } from "../recipe.js";
import { packRelease } from "../release.js";

const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const CLI = join(REPO, "packages/cli/dist/main.js");
const RUN_MS = 300_000;

const scratch = mkdtempSync(join(tmpdir(), "psytogen-hand-edited-it-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }), 60_000);
const RELEASE = packRelease(join(scratch, "release"));

function environment(temporary: string): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = {};
	for (const [key, value] of Object.entries(process.env)) {
		if (key.startsWith("VITEST") || key === "NODE_ENV") continue;
		env[key] = value;
	}
	env.TMPDIR = temporary;
	return env;
}

function run(
	cwd: string,
	command: string,
	args: readonly string[],
	env: NodeJS.ProcessEnv,
): { status: number | null; output: string } {
	const result = spawnSync(command, args, {
		cwd,
		env,
		encoding: "utf8",
		timeout: 240_000,
		killSignal: "SIGKILL",
	});
	return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

const ADDS: readonly (readonly string[])[] = recipe("ssr", RELEASE)
	.slice(1)
	.filter(
		(args) =>
			!(args[1] === "client" && args[2] === "web") && args[1] !== "corpus",
	);

const LONG = "AVeryLongModuleNameIndeed";

const MORE: readonly (readonly string[])[] = [
	["add", "flow", "Order.ship"],
	["add", "agent-type", "Order.assist"],
	["add", "module", LONG],
	["add", "entity", LONG],
	["add", "flow", `${LONG}.track`],
];

function sources(dir: string, prefix = ""): string[] {
	const out: string[] = [];
	for (const entry of readdirSync(join(dir, prefix), { withFileTypes: true })) {
		const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
		if (entry.name === "node_modules" || path === "backend/generated") continue;
		if (entry.isDirectory()) out.push(...sources(dir, path));
		else if (/\.tsx?$/.test(entry.name)) out.push(path);
	}
	return out.sort();
}

function twice(text: string, pattern: RegExp): string[] {
	const seen = new Map<string, number>();
	for (const match of text.matchAll(pattern)) {
		const key = match[1] as string;
		seen.set(key, (seen.get(key) ?? 0) + 1);
	}
	return [...seen].filter(([, count]) => count > 1).map(([key]) => key);
}

describe("a generated project the engineer edited, installed", () => {
	test(
		"edited, at line width 120 and formatted: every add again, a new flow, a new agent type and a module of 25 with a flow, each exit 0; no edit lost, no key twice; typecheck, lint and psytogen check exit 0",
		() => {
			const temporary = join(scratch, "tmp");
			mkdirSync(temporary, { recursive: true });
			const env = environment(temporary);
			const root = join(scratch, "ssr");
			const psytogen = (args: readonly string[]) =>
				run(
					args[0] === "new" ? scratch : root,
					process.execPath,
					[CLI, ...args],
					env,
				);
			const made = psytogen([
				...[
					"new",
					"demo",
					"--dir",
					"ssr",
					"--client",
					"web",
					"--kind",
					"ssr",
					"--base",
					"/",
				],
				...["--psytogen", RELEASE],
			]);
			expect(made.status, made.output).toBe(0);
			for (const args of ADDS) {
				const { status, output } = psytogen(args);
				expect([args.join(" "), status], output).toEqual([args.join(" "), 0]);
			}

			const early = psytogen(["add", "module", LONG]);
			expect(early.status, early.output).toBe(2);
			expect(early.output).toBe(
				`psytogen: the module name "${LONG}" is longer than 16 characters: its entity's decide.ts would pass the project's 80 columns, which its lint refuses; run pnpm install first and the name is taken\n`,
			);

			const pnpm = (...args: string[]) => run(root, "pnpm", args, env);
			const install = pnpm("install", "--prefer-offline");
			expect(install.status, install.output).toBe(0);

			const at = (path: string) => join(root, ...path.split("/"));
			const read = (path: string) => readFileSync(at(path), "utf8");
			const edit = (path: string, from: string | RegExp, to: string) => {
				const text = read(path);
				const edited = text.replace(from, to);
				expect(edited, `${path}: ${String(from)}`).not.toBe(text);
				writeFileSync(at(path), edited);
			};
			const ORDER = "backend/src/modules/Order";
			const ROUTER = `${ORDER}/router.ts`;
			const SURFACES = `${ORDER}/surfaces.ts`;
			const MODULE = `${ORDER}/module.ts`;
			const FOLLOW = `${ORDER}/services/fulfilFollow.ts`;
			const procedures = read(ROUTER).match(/^\t[A-Za-z]\w*: .*$/gm) ?? [];
			expect(
				procedures.map((line) => line.slice(1, line.indexOf(":"))),
			).toEqual([
				...["fulfilStart", "fulfilFollow", "get", "follow"],
				...["fulfilSignal", "fulfilList"],
				...[
					"triageStart",
					"triageFollow",
					"triageSignal",
					"triageList",
					"triageSend",
					"triageRun",
					"triageStop",
					"triageResume",
					"list",
				],
				...["mark", "tick", "audit", "totalsList", "selectList"],
				...["smsSend", "smsOutbox", "addNote"],
			]);
			edit(ROUTER, /^(\t[A-Za-z]\w*: .*)$/gm, "$1 // mine");
			edit(
				FOLLOW,
				"\t\tEffect.gen(function* () {\n",
				'\t\tEffect.gen(function* () {\n\t\t\tif ((yield* Caller).user === undefined) return yield* refuse("no", "sign in"); // mine\n',
			);
			edit(
				SURFACES,
				/(export const fulfilStartSurface = defineSurface\(\{\n(?:\t.*\n)*?)\tmodule: "Order",/,
				'$1\tmodule: "Order",\n\t// kept by hand',
			);
			edit(MODULE, "\tpages: [],", '\tpages: ["chat"],');
			const biome = JSON.parse(read("biome.json")) as {
				formatter: Record<string, unknown>;
			};
			biome.formatter.lineWidth = 120;
			writeFileSync(at("biome.json"), `${JSON.stringify(biome, null, "\t")}\n`);
			const formatted = pnpm("exec", "biome", "format", "--write", ".");
			expect(formatted.status, formatted.output).toBe(0);
			expect(formatted.output).toMatch(/Fixed [1-9]\d* files?/);

			const kept: [string, string[]][] = [
				[
					ROUTER,
					read(ROUTER)
						.split("\n")
						.filter((line) => line.includes("// mine")),
				],
				[
					FOLLOW,
					read(FOLLOW)
						.split("\n")
						.filter((line) => line.includes("// mine")),
				],
				[
					SURFACES,
					read(SURFACES)
						.split("\n")
						.filter((line) => line.includes("// kept by hand")),
				],
				[
					MODULE,
					read(MODULE)
						.split("\n")
						.filter((line) => line.includes('pages: ["chat"]')),
				],
			];
			expect(kept.map(([, lines]) => lines.length)).toEqual([
				procedures.length,
				1,
				1,
				1,
			]);

			for (const args of [...ADDS, ...MORE]) {
				const { status, output } = psytogen(args);
				expect([args.join(" "), status], output).toEqual([args.join(" "), 0]);
				expect(output, args.join(" ")).not.toContain("not formatted");
			}

			for (const [path, lines] of kept) {
				const now = read(path).split("\n");
				for (const line of lines)
					expect(now, `${path}: ${line}`).toContain(line);
			}
			for (const path of sources(root)) {
				expect(twice(read(path), /^export const (\w+)/gm), path).toEqual([]);
			}
			for (const path of [
				ROUTER,
				`backend/src/modules/${LONG}/router.ts`,
				"backend/src/wiring/trpc/appRouter.ts",
			]) {
				expect(twice(read(path), /^\t(\w+):/gm), path).toEqual([]);
			}
			expect(
				twice(read("backend/psytogen.ts"), /"(backend\/src\/modules\/\w+)"/g),
			).toEqual([]);
			expect(
				twice(
					read("backend/src/wiring/worker/registrations.ts"),
					/^\t(\w+Registration),$/gm,
				),
			).toEqual([]);
			for (const module of ["Order", LONG]) {
				const registration = read(
					`backend/src/modules/${module}/registration.ts`,
				);
				expect(
					twice(registration, /import \{ definition as (\w+) \}/g),
					module,
				).toEqual([]);
			}
			expect(read(ROUTER)).toContain("shipStart:");
			expect(read(ROUTER)).toContain("assistStart:");
			expect(read(`backend/src/modules/${LONG}/router.ts`)).toContain(
				"trackStart:",
			);

			const typecheck = pnpm("typecheck");
			expect(typecheck.status, typecheck.output).toBe(0);
			expect(typecheck.output).not.toContain("error TS");
			const lint = pnpm("lint");
			expect(lint.status, lint.output).toBe(0);
			expect(lint.output).toMatch(
				/Checked \d+ files in \d+m?s\. No fixes applied\./,
			);
			expect(lint.output).not.toMatch(/Found \d+ (error|warning)/);
			const check = pnpm("psytogen", "check");
			expect(check.status, check.output).toBe(0);
			for (const line of ["deviations: 0", "unresolved: 0", "unread text: 0"]) {
				expect(check.output.split("\n"), line).toContain(line);
			}
			const mapped = pnpm(
				"psytogen",
				"map",
				"--format",
				"json",
				"--out",
				"map.json",
			);
			expect(mapped.status, mapped.output).toBe(0);
			const surfaces = (
				JSON.parse(read("map.json")) as {
					modules: {
						surfaces: { name: string; reads?: string[]; writes?: string[] }[];
					}[];
				}
			).modules.flatMap((each) => each.surfaces);
			rmSync(at("map.json"));
			const of = (name: string) => surfaces.find((each) => each.name === name);
			expect(
				["order.get", "order.follow"].map((name) => of(name)?.reads),
			).toEqual([["Order"], ["Order"]]);
			for (const name of [
				"GET /sitemap.xml",
				"GET /sitemaps/:file",
				"GET /robots.txt",
				"GET /rss.xml",
			]) {
				expect(of(name), name).toBeDefined();
				expect([of(name)?.reads, of(name)?.writes], name).toEqual([[], []]);
			}
		},
		RUN_MS,
	);
});
