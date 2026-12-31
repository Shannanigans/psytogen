import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, expect, test } from "vitest";

const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const SCRIPT = join(REPO, "scripts", "pack.mjs");
const TEMPLATES = join(REPO, "packages", "generator", "templates");
const VERSION = "9.9.9";

const PACK_MS = 30_000;
const INSTALL_MS = 100_000;
const COMMAND_MS = 30_000;
const CASE_MS = 200_000;

const PACKAGES = readdirSync(join(REPO, "packages"))
	.filter((dir) => existsSync(join(REPO, "packages", dir, "package.json")))
	.sort()
	.map((dir) => ({
		file: `file:vendor/psytogen/psytogen-${dir}.tgz`,
		name: (
			JSON.parse(
				readFileSync(join(REPO, "packages", dir, "package.json"), "utf8"),
			) as { name: string }
		).name,
	}));

const scratch = mkdtempSync(join(tmpdir(), "psytogen-packed-it-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }), 60_000);

function environment(temporary: string): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = {};
	for (const [key, value] of Object.entries(process.env)) {
		if (key.startsWith("VITEST") || key === "NODE_ENV" || key === "FORCE_COLOR")
			continue;
		env[key] = value;
	}
	env.TMPDIR = temporary;
	env.NO_COLOR = "1";
	return env;
}

function run(
	cwd: string,
	command: string,
	args: readonly string[],
	env: NodeJS.ProcessEnv,
	ms: number,
): { status: number | null; stdout: string; output: string } {
	const result = spawnSync(command, args, {
		cwd,
		env,
		encoding: "utf8",
		timeout: ms,
	});
	return {
		status: result.status,
		stdout: result.stdout,
		output: `${result.stdout}${result.stderr}`,
	};
}

function keysOf(lockfile: string, section: string): string[] {
	const lines = lockfile.split("\n");
	const start = lines.indexOf(`${section}:`);
	if (start === -1) return [];
	const keys: string[] = [];
	for (const line of lines.slice(start + 1)) {
		if (/^\S/.test(line)) break;
		if (/^ {2}\S/.test(line)) keys.push(line.trim());
	}
	return keys;
}

test(
	"installed from their tarballs alone, with the @psytogen scope at a dead address: the packed psytogen prints the version and writes both .gitignores, and the lockfile names each tarball",
	() => {
		const temporary = join(scratch, "tmp");
		mkdirSync(temporary, { recursive: true });
		const env = environment(temporary);
		const consumer = join(scratch, "consumer");

		const packed = run(
			scratch,
			process.execPath,
			[SCRIPT, VERSION, join(consumer, "vendor", "psytogen")],
			env,
			PACK_MS,
		);
		expect(packed.status, packed.output).toBe(0);

		const root = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8"));
		writeFileSync(
			join(consumer, "package.json"),
			`${JSON.stringify(
				{
					private: true,
					packageManager: root.packageManager,
					devDependencies: {
						"@psytogen/cli": VERSION,
					},
				},
				null,
				"\t",
			)}\n`,
		);
		writeFileSync(
			join(consumer, "pnpm-workspace.yaml"),
			[
				"overrides:",
				...PACKAGES.map(({ name, file }) => `  '${name}': ${file}`),
				"",
			].join("\n"),
		);
		writeFileSync(
			join(consumer, ".npmrc"),
			"@psytogen:registry=http://127.0.0.1:9/\n",
		);

		const install = run(
			consumer,
			"pnpm",
			["install", "--prefer-offline"],
			env,
			INSTALL_MS,
		);
		expect(install.status, install.output).toBe(0);

		const psytogen = join(consumer, "node_modules", ".bin", "psytogen");
		const version = run(consumer, psytogen, ["--version"], env, COMMAND_MS);
		expect(version.status, version.output).toBe(0);
		expect(version.stdout).toBe(`psytogen ${VERSION}\n`);

		const generator = join(
			realpathSync(join(consumer, "node_modules", "@psytogen", "cli")),
			"..",
			"generator",
			"package.json",
		);
		const installed = readFileSync(generator, "utf8");
		const build = (JSON.parse(installed) as { psytogenBuild: string })
			.psytogenBuild;
		expect(build).toMatch(/^[0-9a-f]{64}$/);
		writeFileSync(generator, installed.replace(build, "0".repeat(64)));
		const mixed = run(consumer, psytogen, ["--version"], env, COMMAND_MS);
		expect(mixed.status, mixed.output).toBe(2);
		expect(mixed.output).toBe(
			`psytogen: node_modules holds more than one build of Psytogen: @psytogen/generator ${VERSION} is not of the build of @psytogen/cli ${VERSION}; remove node_modules, then pnpm install\n`,
		);
		const check = run(consumer, psytogen, ["check", "."], env, COMMAND_MS);
		expect(check.status, check.output).toBe(2);
		expect(check.output).toBe(mixed.output);
		const help = run(consumer, psytogen, ["--help"], env, COMMAND_MS);
		expect(help.status, help.output).toBe(0);
		writeFileSync(generator, installed);
		const again = run(consumer, psytogen, ["--version"], env, COMMAND_MS);
		expect(again.status, again.output).toBe(0);

		const projects = join(scratch, "projects");
		mkdirSync(projects);
		const made = run(
			projects,
			psytogen,
			[
				...["new", "p", "--client", "web", "--kind", "ssr", "--base", "/"],
				...["--psytogen", join(consumer, "vendor", "psytogen")],
			],
			env,
			COMMAND_MS,
		);
		expect(made.status, made.output).toBe(0);
		expect(readFileSync(join(projects, "p", ".gitignore"))).toEqual(
			readFileSync(join(TEMPLATES, "project", ".gitignore")),
		);
		expect(
			readFileSync(join(projects, "p", "clients", "web", ".gitignore")),
		).toEqual(
			readFileSync(join(TEMPLATES, "clients", "ssr", "client", ".gitignore")),
		);

		const lockfile = readFileSync(join(consumer, "pnpm-lock.yaml"), "utf8");
		expect(keysOf(lockfile, "overrides").sort()).toEqual(
			PACKAGES.map(({ name, file }) => `'${name}': ${file}`).sort(),
		);
		const resolved = keysOf(lockfile, "packages").filter((key) =>
			key.startsWith("'@psytogen/"),
		);
		expect(resolved).toContain(
			"'@psytogen/cli@file:vendor/psytogen/psytogen-cli.tgz':",
		);
		for (const key of resolved)
			expect(PACKAGES.map(({ name, file }) => `'${name}@${file}':`)).toContain(
				key,
			);
		for (const line of lockfile.split("\n")) {
			expect(line).not.toContain("127.0.0.1");
			expect(line).not.toContain("registry.");
		}
	},
	CASE_MS,
);
