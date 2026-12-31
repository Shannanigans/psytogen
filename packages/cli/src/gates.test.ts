import { spawnSync } from "node:child_process";
import {
	chmodSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";

const REPO = fileURLToPath(new URL("../../../", import.meta.url));
const SCRIPT = join(REPO, "scripts", "gates.sh");
const WORKFLOW = join(REPO, ".github", "workflows", "gates.yml");

const COMMANDS = [
	"pnpm install --frozen-lockfile",
	"pnpm check",
	"pnpm test:integrated",
	"pnpm test:generated",
	"pnpm parity",
	"pnpm evals",
];

const script = () => readFileSync(SCRIPT, "utf8");
const workflow = () => readFileSync(WORKFLOW, "utf8");

const valuesOf = (text: string, key: string): string[] =>
	[...text.matchAll(new RegExp(`^\\s*(?:-\\s+)?${key}:\\s*(.*)$`, "gm"))].map(
		(match) => (match[1] ?? "").trim(),
	);

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

function runScript(given: { chrome?: string; fail?: string }) {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-gates-"));
	made.push(dir);
	const log = join(dir, "pnpm.log");
	const pnpm = join(dir, "pnpm");
	writeFileSync(
		pnpm,
		[
			"#!/bin/sh",
			'printf \'%s\\t%s\\t%s\\n\' "$(pwd -P)" "$PSYTOGEN_CHROME" "pnpm $*" >> "$PNPM_LOG"',
			'if [ "pnpm $*" = "$PNPM_FAIL" ]; then exit 7; fi',
			"",
		].join("\n"),
	);
	chmodSync(pnpm, 0o755);
	const env: Record<string, string> = {
		PATH: `${dir}:${process.env.PATH ?? ""}`,
		PNPM_LOG: log,
	};
	if (given.chrome !== undefined) env.PSYTOGEN_CHROME = given.chrome;
	if (given.fail !== undefined) env.PNPM_FAIL = given.fail;
	const result = spawnSync("sh", [SCRIPT], {
		cwd: dir,
		env,
		encoding: "utf8",
	});
	let calls: string[][] = [];
	try {
		calls = readFileSync(log, "utf8")
			.split("\n")
			.filter((line) => line !== "")
			.map((line) => line.split("\t"));
	} catch {}
	return {
		status: result.status,
		stdout: result.stdout,
		stderr: result.stderr,
		calls,
	};
}

describe("scripts/gates.sh, which pnpm gates runs", () => {
	test("the root package.json's gates script runs it with sh", () => {
		const root = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8"));
		expect(root.scripts.gates).toBe("sh scripts/gates.sh");
	});

	test("it is POSIX sh under set -eu and runs the six commands in order, each through gate", () => {
		const lines = script().split("\n");
		expect(lines[0]).toBe("#!/bin/sh");
		expect(lines).toContain("set -eu");
		expect(
			lines
				.filter((line) => line.startsWith("gate "))
				.map((line) => line.slice("gate ".length)),
		).toEqual(COMMANDS);
	});

	test("it never accepts an eval, never runs the live contract and pipes nothing, so each gate's own exit code is the one read", () => {
		const text = script();
		expect(text).not.toContain("--accept");
		expect(text).not.toContain("test:live");
		for (const line of text.split("\n")) {
			expect(
				line,
				"a pipe hides the exit code of the command before it",
			).not.toContain("|");
		}
	});

	test("every command passing: each runs from the repository root under its gates: line, given the caller's PSYTOGEN_CHROME, then gates: passed · 6 commands, exit 0", () => {
		const run = runScript({ chrome: "/a/chrome" });
		expect(run.stderr).toBe("");
		expect(run.stdout).toBe(
			[
				"gates: PSYTOGEN_CHROME=/a/chrome",
				...COMMANDS.map((command) => `gates: ${command}`),
				"gates: passed · 6 commands",
				"",
			].join("\n"),
		);
		expect(run.status).toBe(0);
		expect(run.calls).toEqual(
			COMMANDS.map((command) => [realpathSync(REPO), "/a/chrome", command]),
		);
	});

	test("a command failing stops it there: gates: failed at <command> (exit <n>) on stderr, that exit code, and nothing after it runs", () => {
		const run = runScript({
			chrome: "/a/chrome",
			fail: "pnpm test:integrated",
		});
		expect(run.stdout).toBe(
			[
				"gates: PSYTOGEN_CHROME=/a/chrome",
				...COMMANDS.slice(0, 3).map((command) => `gates: ${command}`),
				"",
			].join("\n"),
		);
		expect(run.stderr).toBe("gates: failed at pnpm test:integrated (exit 7)\n");
		expect(run.status).toBe(7);
		expect(run.calls.map((call) => call[2])).toEqual(COMMANDS.slice(0, 3));
	});

	test("PSYTOGEN_CHROME unset: its first line names the Chrome it found, which every command is given, or says the browser tests will be skipped", () => {
		const run = runScript({});
		expect(run.status).toBe(0);
		const first = run.stdout.split("\n")[0] ?? "";
		const found = /^gates: PSYTOGEN_CHROME=(.+)$/.exec(first)?.[1];
		if (found === undefined) {
			expect(first).toBe(
				"gates: no Chrome found; the browser tests will be skipped",
			);
		}
		expect(run.calls.map((call) => call[1])).toEqual(
			COMMANDS.map(() => found ?? ""),
		);
	});
});

describe(".github/workflows/gates.yml, which runs pnpm gates on demand", () => {
	test("on demand alone, one job on ubuntu-24.04 that reads the repository's contents alone, a newer run on the same ref cancelling an older one", () => {
		const text = workflow();
		expect(text).toContain("on:\n  workflow_dispatch:\n\npermissions:");
		expect(valuesOf(text, "runs-on")).toEqual(["ubuntu-24.04"]);
		expect(text).toContain("permissions:\n  contents: read\n");
		expect(valuesOf(text, "group")).toEqual([
			`\${{ github.workflow }}-\${{ github.ref }}`,
		]);
		expect(valuesOf(text, "cancel-in-progress")).toEqual(["true"]);
	});

	test("its commands are the compose file's two databases and its object store started, then pnpm gates, and nothing else", () => {
		expect(valuesOf(workflow(), "run")).toEqual([
			"docker compose up -d --wait db pgvector storage",
			"pnpm gates",
		]);
	});

	test("each action is pinned by a full commit SHA, its tag in a comment: the checkout, pnpm's setup, then Node's", () => {
		const uses = valuesOf(workflow(), "uses");
		for (const value of uses) {
			expect(value).toMatch(/^[\w-]+\/[\w-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
		}
		expect(uses.map((value) => value.split("@")[0])).toEqual([
			"actions/checkout",
			"pnpm/action-setup",
			"actions/setup-node",
		]);
	});

	test("it states no Node or pnpm version of its own: Node from .node-version, pnpm from packageManager, pnpm's store cached by Node's setup", () => {
		const text = workflow();
		expect(valuesOf(text, "node-version-file")).toEqual([".node-version"]);
		expect(valuesOf(text, "cache")).toEqual(["pnpm"]);
		expect(valuesOf(text, "node-version")).toEqual([]);
		expect(valuesOf(text, "version")).toEqual([]);
		expect(text).not.toContain("pnpm@");
	});

	test("it holds no secret and sets no environment", () => {
		const text = workflow();
		expect(text).not.toContain("secrets.");
		expect(valuesOf(text, "env")).toEqual([]);
	});

	test("its time limit is a whole number of five minutes, at least 30", () => {
		const [limit, ...more] = valuesOf(workflow(), "timeout-minutes");
		expect(more).toEqual([]);
		const minutes = Number(limit);
		expect(minutes).toBeGreaterThanOrEqual(30);
		expect(minutes % 5).toBe(0);
	});
});
