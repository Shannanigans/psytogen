import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import {
	copyFileSync,
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readlinkSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, expect, test } from "vitest";

const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const CLI = join(REPO, "packages/cli/dist/main.js");

const made: string[] = [];
const children: ChildProcess[] = [];
afterEach(() => {
	for (const child of children.splice(0))
		if (child.exitCode === null && child.signalCode === null)
			child.kill("SIGKILL");
	for (const dir of made.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

function scratch(prefix: string): string {
	const dir = mkdtempSync(join(tmpdir(), prefix));
	made.push(dir);
	return dir;
}

function git(cwd: string, ...args: string[]): string {
	return execFileSync(
		"git",
		[
			"-c",
			"user.name=test",
			"-c",
			"user.email=test@example.invalid",
			"-c",
			"commit.gpgsign=false",
			"-c",
			"init.defaultBranch=main",
			"-C",
			cwd,
			...args,
		],
		{ encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 26 },
	);
}

const leftIn = (dir: string): string[] =>
	readdirSync(dir).filter((name) => name.startsWith("psytogen-diff-"));

function worktreesIn(repo: string, dir: string): string[] {
	const inside = `${realpathSync(dir)}/`;
	return git(repo, "worktree", "list", "--porcelain")
		.split("\n")
		.filter((line) => line.startsWith("worktree "))
		.map((line) => line.slice("worktree ".length))
		.filter((path) => path.startsWith(inside));
}

async function psytogen(
	cwd: string,
	tmp: string,
	...args: string[]
): Promise<{ code: number | null; stdout: string; stderr: string }> {
	const child = spawn(process.execPath, [CLI, ...args], {
		cwd,
		env: { ...process.env, TMPDIR: tmp },
		stdio: ["ignore", "pipe", "pipe"],
	});
	children.push(child);
	let stdout = "";
	let stderr = "";
	child.stdout.on("data", (chunk) => {
		stdout += String(chunk);
	});
	child.stderr.on("data", (chunk) => {
		stderr += String(chunk);
	});
	const code = await new Promise<number | null>((done) =>
		child.on("close", (exit) => done(exit)),
	);
	return { code, stdout, stderr };
}

function copyOfTheTree(into: string): void {
	const files = git(REPO, "ls-files", "-co", "--exclude-standard", "-z")
		.split("\0")
		.filter((file) => file !== "");
	for (const file of files) {
		const from = join(REPO, file);
		if (!existsSync(from)) continue;
		const to = join(into, file);
		mkdirSync(dirname(to), { recursive: true });
		if (lstatSync(from).isSymbolicLink()) symlinkSync(readlinkSync(from), to);
		else copyFileSync(from, to);
	}
	git(into, "init", "-q");
	git(into, "add", "-A");
	git(into, "commit", "-q", "-m", "the tree under test");
}

let copied: string | undefined;
afterAll(() => {
	if (copied !== undefined)
		rmSync(dirname(copied), { recursive: true, force: true });
});
function theCopy(): string {
	if (copied !== undefined) return copied;
	const copy = join(mkdtempSync(join(tmpdir(), "psytogen-self-")), "psytogen");
	copied = copy;
	mkdirSync(copy);
	copyOfTheTree(copy);
	mkdirSync(join(copy, "node_modules/@psytogen"), { recursive: true });
	symlinkSync(
		join(REPO, "packages/mapper"),
		join(copy, "node_modules/@psytogen/mapper"),
		"dir",
	);
	symlinkSync(
		join(REPO, "packages/mapper/dist"),
		join(copy, "packages/mapper/dist"),
		"dir",
	);
	return copy;
}

test("diff HEAD HEAD and diff HEAD :worktree on a copy of Psytogen's own tree: exit 0, no difference; the copy's worktree list one line before and after, no worktree of the run's in this repository's list, no psytogen-diff-* left", {
	timeout: 180_000,
}, async () => {
	const copy = theCopy();
	const before = git(copy, "worktree", "list");
	expect(before.trimEnd().split("\n")).toHaveLength(1);
	const tmp = scratch("psytogen-self-tmp-");
	const same = await psytogen(
		copy,
		tmp,
		"diff",
		"HEAD",
		"HEAD",
		"--service",
		"packages/cli",
		"--format",
		"text",
	);
	expect([same.code, same.stderr]).toEqual([0, ""]);
	expect(same.stdout).toBe(
		[
			"differences: 0 · added 0 · removed 0 · changed 0",
			"sightings: added 0 · removed 0 · deviations 0 → 0",
			"",
		].join("\n"),
	);
	expect(leftIn(tmp)).toEqual([]);
	const worktree = await psytogen(
		copy,
		tmp,
		"diff",
		"HEAD",
		":worktree",
		"--service",
		"packages/cli",
		"--format",
		"json",
	);
	expect([worktree.code, worktree.stderr]).toEqual([0, ""]);
	const json = JSON.parse(worktree.stdout);
	expect(json.differences).toEqual([]);
	expect(json.sightingDifferences).toEqual([]);
	expect(json.a.check.report.deviations).toEqual([]);
	expect([json.a.check.options.reader, json.b.check.options.reader]).toEqual([
		"fastify-trpc",
		"fastify-trpc",
	]);
	expect(leftIn(tmp)).toEqual([]);
	expect(git(copy, "worktree", "list")).toBe(before);
	expect(worktreesIn(REPO, tmp)).toEqual([]);
});

test("SIGINT while a side of the copy is checked out and mapped, a stretch in which Node turns no event loop: heard once the stretch returns, the worktree and its directory removed, exit 130", {
	timeout: 180_000,
}, async () => {
	const copy = theCopy();
	const tmp = scratch("psytogen-self-tmp-");
	const child = spawn(
		process.execPath,
		[
			CLI,
			"diff",
			"HEAD",
			"HEAD",
			"--service",
			"packages/cli",
			"--format",
			"text",
		],
		{
			cwd: copy,
			env: { ...process.env, TMPDIR: tmp },
			stdio: ["ignore", "pipe", "pipe"],
		},
	);
	children.push(child);
	let stdout = "";
	child.stdout.on("data", (chunk) => {
		stdout += String(chunk);
	});
	child.stderr.resume();
	const exited = new Promise<[number | null, string | null]>((done) =>
		child.on("exit", (code, sig) => done([code, sig])),
	);
	const checkedOut = () =>
		leftIn(tmp).some((name) => existsSync(join(tmp, name, "tree")));
	const end = Date.now() + 30_000;
	while (!checkedOut() && Date.now() < end)
		await new Promise((done) => setTimeout(done, 10));
	expect(checkedOut()).toBe(true);
	child.kill("SIGINT");
	expect(await exited).toEqual([130, null]);
	expect(stdout).toBe("");
	expect(leftIn(tmp)).toEqual([]);
	expect(git(copy, "worktree", "list").trimEnd().split("\n")).toHaveLength(1);
});

test("a side's error on a root reached through a symbolic link reads ./… with no part of the real path, a commit's and :worktree's alike", {
	timeout: 180_000,
}, async () => {
	const real = scratch("psytogen-real-");
	const link = join(scratch("psytogen-link-"), "tmp");
	symlinkSync(real, link, "dir");
	const repo = join(link, "repo");
	mkdirSync(repo);
	git(repo, "init", "-q");
	writeFileSync(
		join(repo, "psytogen.ts"),
		'import "./missing.ts";\n\nexport const service = { name: "linked", path: "" };\n',
	);
	git(repo, "add", "-A");
	git(repo, "commit", "-q", "-m", "one");
	for (const [refA, refB] of [
		["HEAD", "HEAD"],
		[":worktree", "HEAD"],
	] as const) {
		const result = await psytogen(link, link, "diff", refA, refB, repo);
		expect(result.code).toBe(2);
		expect(result.stderr).toBe(
			`psytogen: ${refA}: Cannot find module './missing.ts' imported from ./psytogen.ts\n`,
		);
	}
	expect(git(repo, "worktree", "list").trimEnd().split("\n")).toHaveLength(1);
	expect(leftIn(link)).toEqual([]);
});

const HANGING = `import { writeFileSync } from "node:fs";

writeFileSync(String(process.env.PSYTOGEN_DIFF_LOADING), "");
await new Promise((done) => setTimeout(done, 600_000));

export const service = { name: "hanging", path: "" };
`;

for (const [signal, expected] of [
	["SIGINT", 130],
	["SIGTERM", 143],
	["SIGHUP", 129],
] as const) {
	test(`${signal} while a side loads: the worktree and every directory the run made removed, exit ${expected}`, {
		timeout: 180_000,
	}, async () => {
		const dir = scratch("psytogen-signal-");
		const repo = join(dir, "repo");
		mkdirSync(repo);
		git(repo, "init", "-q");
		writeFileSync(join(repo, "psytogen.ts"), HANGING);
		git(repo, "add", "-A");
		git(repo, "commit", "-q", "-m", "hanging");
		const tmp = scratch("psytogen-signal-tmp-");
		const loading = join(dir, "loading");
		const child = spawn(process.execPath, [CLI, "diff", "HEAD", "HEAD"], {
			cwd: repo,
			env: { ...process.env, TMPDIR: tmp, PSYTOGEN_DIFF_LOADING: loading },
			stdio: ["ignore", "pipe", "pipe"],
		});
		children.push(child);
		let stderr = "";
		child.stderr.on("data", (chunk) => {
			stderr += String(chunk);
		});
		child.stdout.resume();
		const exited = new Promise<[number | null, string | null]>((done) =>
			child.on("exit", (code, sig) => done([code, sig])),
		);
		const end = Date.now() + 30_000;
		while (!existsSync(loading) && Date.now() < end)
			await new Promise((done) => setTimeout(done, 20));
		expect([existsSync(loading), stderr]).toEqual([true, ""]);
		expect(git(repo, "worktree", "list").trimEnd().split("\n")).toHaveLength(2);
		expect(leftIn(tmp)).toHaveLength(1);
		child.kill(signal);
		expect(await exited).toEqual([expected, null]);
		expect(git(repo, "worktree", "list").trimEnd().split("\n")).toHaveLength(1);
		expect(leftIn(tmp)).toEqual([]);
	});
}
