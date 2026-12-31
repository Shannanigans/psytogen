import { spawn, spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { COMPOSE_DATABASE } from "../../../flow/test/database.js";
import { packRelease } from "../release.js";

const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const CLI = join(REPO, "packages/cli/dist/main.js");
const DATABASE = process.env.DATABASE_URL ?? COMPOSE_DATABASE;

const RUN_MS = 60_000;
const INSTALL_MS = 100_000;
const COMMAND_MS = 30_000;
const CASE_MS = 120_000;

const FLOW = "backend/src/modules/Order/flows/fulfil.ts";
const FLOW_KILL = "backend/test/integrated/Order.fulfil.kill.test.ts";
const AGENT_TYPE_STARTS = "backend/test/integrated/Order.triage.starts.test.ts";
const AGENT_TYPE_READS =
	"backend/test/integrated/Order.triage.orderGet.test.ts";
const LIMITS = "backend/src/modules/Journal/limits.ts";

const COMMANDS: readonly (readonly string[])[] = [
	["new", "demo", "--dir", "kill"],
	["add", "module", "Order"],
	["add", "entity", "Order"],
	["add", "flow", "Order.fulfil"],
	["add", "agent"],
	["add", "agent-type", "Order.triage"],
	[
		"add",
		"surface",
		"Order.get",
		"--binding",
		"agent",
		"--flow",
		"Order.triage",
	],
];

const running = new Set<number>();

function killGroup(pid: number): void {
	try {
		process.kill(-pid, "SIGKILL");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
	}
}

process.once("exit", () => {
	for (const pid of running) {
		try {
			process.kill(-pid, "SIGKILL");
		} catch {}
	}
});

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
): { status: number | null; output: string } {
	const result = spawnSync(command, args, {
		cwd,
		env,
		encoding: "utf8",
		timeout: ms,
	});
	return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

function bounded(
	cwd: string,
	command: string,
	args: readonly string[],
	env: NodeJS.ProcessEnv,
	ms: number,
): Promise<{ status: number | null; output: string }> {
	return new Promise((resolve, reject) => {
		const child = spawn(command, args, {
			cwd,
			env,
			detached: true,
			stdio: ["ignore", "pipe", "pipe"],
		});
		child.once("error", reject);
		const pid = child.pid;
		if (pid === undefined) return;
		running.add(pid);
		let output = "";
		child.stdout.setEncoding("utf8");
		child.stderr.setEncoding("utf8");
		child.stdout.on("data", (chunk: string) => {
			output += chunk;
		});
		child.stderr.on("data", (chunk: string) => {
			output += chunk;
		});
		let late = false;
		const timer = setTimeout(() => {
			late = true;
			killGroup(pid);
		}, ms);
		child.once("close", (code) => {
			clearTimeout(timer);
			running.delete(pid);
			resolve({ status: late ? null : code, output });
		});
	});
}

const sleep = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

function replaceOnce(root: string, path: string, from: string, to: string) {
	const text = readFileSync(join(root, path), "utf8");
	expect(text.split(from), `${path}: ${from}`).toHaveLength(2);
	writeFileSync(join(root, path), text.replace(from, to));
}

describe("a generated project's kill tests, on the compose database", () => {
	let scratch = "";
	let root = "";
	let env: NodeJS.ProcessEnv = {};

	const vitest = (...files: string[]) =>
		bounded(
			root,
			"pnpm",
			[
				...["exec", "vitest", "run"],
				...["--config", "vitest.integrated.config.ts", ...files],
			],
			{ ...env, DATABASE_URL: DATABASE },
			RUN_MS,
		);

	async function workersLeft(): Promise<string[]> {
		const name = basename(scratch);
		const end = Date.now() + 2000;
		for (;;) {
			const listed = spawnSync("ps", ["-axww", "-o", "command="], {
				encoding: "utf8",
			});
			expect(listed.status, listed.stderr).toBe(0);
			const found = listed.stdout
				.split("\n")
				.filter(
					(line) =>
						line.includes(name) && line.includes("backend/test/integrated/"),
				);
			if (found.length === 0 || Date.now() > end) return found;
			await sleep(100);
		}
	}

	beforeAll(async () => {
		scratch = mkdtempSync(join(tmpdir(), "psytogen-generated-kill-"));
		const temporary = join(scratch, "tmp");
		mkdirSync(temporary, { recursive: true });
		env = environment(temporary);
		root = join(scratch, "kill");
		const release = packRelease(join(scratch, "release"));
		for (const args of COMMANDS) {
			const cwd = args[0] === "new" ? scratch : root;
			const { status, output } = run(
				cwd,
				process.execPath,
				[CLI, ...args, ...(args[0] === "new" ? ["--psytogen", release] : [])],
				env,
				COMMAND_MS,
			);
			expect([args.join(" "), status], output).toEqual([args.join(" "), 0]);
		}
		const install = await bounded(
			root,
			"pnpm",
			["install", "--prefer-offline"],
			env,
			INSTALL_MS,
		);
		expect(install.status, install.output).toBe(0);
	}, CASE_MS);

	afterAll(() => {
		if (scratch !== "") rmSync(scratch, { recursive: true, force: true });
	}, 60_000);

	test(
		"as generated, the flow's kill test passes",
		async () => {
			const { status, output } = await vitest(FLOW_KILL);
			expect(status, output).toBe(0);
			expect(output).toContain("Test Files  1 passed (1)");
			expect(await workersLeft()).toEqual([]);
		},
		CASE_MS,
	);

	test(
		"as generated, the test of the module's get offered to the agent type passes on Postgres: each call run at once with the role the user table holds, and one agent used by two people answering each by their own rule",
		async () => {
			const { status, output } = await vitest(AGENT_TYPE_READS);
			expect(status, output).toBe(0);
			expect(output).toContain("Tests  2 passed (2)");
		},
		CASE_MS,
	);

	test(
		"as generated, the agent type's starts test passes; with its cap raised by one in limits.ts, and at 0, it passes still; with the store it is served reading no flow's day's cap its three tests of the cap fail, its test of the callers passing",
		async () => {
			const passed = await vitest(AGENT_TYPE_STARTS);
			expect(passed.status, passed.output).toBe(0);
			expect(passed.output).toContain("Tests  4 passed (4)");
			replaceOnce(root, LIMITS, "MOST_A_DAY: 20,", "MOST_A_DAY: 21,");
			const raised = await vitest(AGENT_TYPE_STARTS);
			expect(raised.status, raised.output).toBe(0);
			expect(raised.output).toContain("Tests  4 passed (4)");
			replaceOnce(root, LIMITS, "MOST_A_DAY: 21,", "MOST_A_DAY: 0,");
			const none = await vitest(AGENT_TYPE_STARTS);
			replaceOnce(root, LIMITS, "MOST_A_DAY: 0,", "MOST_A_DAY: 20,");
			expect(none.status, none.output).toBe(0);
			expect(none.output).toContain("Tests  4 passed (4)");
			const starts = readFileSync(join(root, AGENT_TYPE_STARTS), "utf8");
			expect(starts.split("capped(store, limits)")).toHaveLength(4);
			writeFileSync(
				join(root, AGENT_TYPE_STARTS),
				starts.replaceAll(
					"capped(store, limits)",
					"capped(store, { ...limits, FLOWS: {} })",
				),
			);
			const failed = await vitest(AGENT_TYPE_STARTS);
			writeFileSync(join(root, AGENT_TYPE_STARTS), starts);
			expect(failed.status, failed.output).toBe(1);
			expect(failed.output).toContain("Tests  3 failed | 1 passed (4)");
		},
		CASE_MS,
	);

	test(
		"the flow given a wait for a person and no signal for it: its kill test fails at its bound, naming SIGNALS, and leaves no worker",
		async () => {
			replaceOnce(root, FLOW, "\t\t(input) =>", "\t\t(input, { waitFor }) =>");
			replaceOnce(
				root,
				FLOW,
				'yield* wait("pause", deps.pause);\n',
				'yield* wait("pause", deps.pause);\n\t\t\t\tyield* waitFor("approve", { within: "7 days" });\n',
			);
			replaceOnce(
				root,
				FLOW,
				"waits: { retry: {",
				'waits: { approve: { answer: "signed-in" }, retry: {',
			);
			replaceOnce(
				root,
				FLOW_KILL,
				"const SIGN_MS = 30_000;",
				"const SIGN_MS = 15_000;",
			);
			const { status, output } = await vitest(FLOW_KILL);
			expect(status, output).toBe(1);
			expect(output).toContain(
				"the second worker did not stop within 15000 ms: Order.fulfil still waits; next: list each signal a person sends it in SIGNALS",
			);
			expect(output).toContain("Tests  1 failed (1)");
			expect(await workersLeft()).toEqual([]);
		},
		CASE_MS,
	);

	test(
		"the same flow with its signal listed in SIGNALS: its kill test passes",
		async () => {
			replaceOnce(
				root,
				FLOW_KILL,
				"unknown]> = [];",
				'unknown]> = [["approve", null]];',
			);
			replaceOnce(
				root,
				FLOW_KILL,
				"const SIGN_MS = 15_000;",
				"const SIGN_MS = 30_000;",
			);
			const { status, output } = await vitest(FLOW_KILL);
			expect(status, output).toBe(0);
			expect(output).toContain("Tests  1 passed (1)");
			expect(await workersLeft()).toEqual([]);
		},
		CASE_MS,
	);

	test(
		"the same flow given a guard that pauses after that wait, its verdict listed after the wait's signal: its kill test passes",
		async () => {
			replaceOnce(
				root,
				FLOW,
				"step, wait }",
				"step, wait, GuardVerdict, guard, pause }",
			);
			replaceOnce(
				root,
				FLOW,
				'yield* waitFor("approve", { within: "7 days" });\n',
				'yield* waitFor("approve", { within: "7 days" });\n\t\t\t\tyield* guard("review", Effect.succeed(pause("ship it?")));\n',
			);
			replaceOnce(
				root,
				FLOW,
				'waits: { approve: { answer: "signed-in" }, retry: {',
				'waits: { approve: { answer: "signed-in" }, review: { answer: "signed-in", payload: GuardVerdict }, retry: {',
			);
			replaceOnce(
				root,
				FLOW_KILL,
				'unknown]> = [["approve", null]];',
				'unknown]> = [["approve", null], ["review", { pass: true }]];',
			);
			replaceOnce(
				root,
				FLOW_KILL,
				'expect(journal.filter((k) => k === "step_completed")).toHaveLength(1);',
				'expect(journal.filter((k) => k === "step_completed")).toHaveLength(2);',
			);
			const { status, output } = await vitest(FLOW_KILL);
			expect(status, output).toBe(0);
			expect(output).toContain("Tests  1 passed (1)");
			expect(await workersLeft()).toEqual([]);
		},
		CASE_MS,
	);
});
