import { execFileSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type Answered,
	type Changes,
	coverageRead,
	failedAs,
	THEME_PROPERTIES,
} from "@psytogen/observatory/model";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { baseOf, mappedSide, reasonOf, refusedRef } from "./against.js";
import { runPipeline } from "./pipeline.js";
import {
	OBSERVATORY_PAGE,
	OBSERVATORY_THEMES,
	startView,
} from "./view-reads.js";
import type { ViewServer } from "./view-server.js";

type Answer = { mapped: number; changes: Answered<Changes> };

const CLEAN = fileURLToPath(new URL("../fixtures/clean/", import.meta.url));
const REPO = fileURLToPath(new URL("../../../", import.meta.url));

const git = (cwd: string, ...args: string[]) =>
	execFileSync(
		"git",
		["-c", "user.name=t", "-c", "user.email=t@t", "-C", cwd, ...args],
		{ encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
	).trim();

const trees = (repo: string) =>
	git(repo, "worktree", "list", "--porcelain")
		.split("\n")
		.filter((l) => l.startsWith("worktree ") && l.includes("psytogen-diff-"));

let dir: string;
let repo: string;

const committed = (text: string, message: string): string => {
	writeFileSync(join(repo, "psytogen.ts"), text);
	git(repo, "commit", "-qam", message);
	const commit = git(repo, "rev-parse", "HEAD");
	git(repo, "checkout", "-q", "HEAD~1", "--", "psytogen.ts");
	git(repo, "commit", "-qam", `${message}, undone`);
	return commit;
};

const viewOf = (against?: string) =>
	startView({
		root: repo,
		options: {},
		...(against === undefined ? {} : { against }),
		page: OBSERVATORY_PAGE,
		home: join(dir, "home"),
		psytogen: OBSERVATORY_THEMES,
		properties: THEME_PROPERTIES,
		port: 0,
		watch: () => ({ close: () => undefined }),
	});

const asker = (view: () => ViewServer) => (path: string) =>
	fetch(`http://127.0.0.1:${view().port}/api/clean/${path}`, {
		headers: { cookie: `psytogen-view-${view().port}=${view().token}` },
	});

beforeAll(() => {
	dir = mkdtempSync(join(tmpdir(), "psytogen-against-"));
	repo = join(dir, "project");
	mkdirSync(join(dir, "home"));
	cpSync(CLEAN, repo, { recursive: true });
	git(repo, "init", "-q", "-b", "main");
	git(repo, "add", "-A");
	git(repo, "commit", "-qm", "one");
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

test.each([
	["--upload-pack=touch x", "not an option"],
	["-oProxyCommand=x", "not an option"],
	["main\u0000x", "control character"],
	["main x", "control character"],
	["main\u001b[31m", "control character"],
	["", "got none"],
])(
	"a ref given to --against, %j, is refused in one line before git reads it",
	(ref, says) => {
		expect(refusedRef(ref)).toContain(says);
		expect(baseOf(repo, ref)).toMatchObject({ state: "failed" });
	},
);

test("a ref naming no single commit is refused in one line; the main branch and a detached HEAD are named by commit", () => {
	for (const ref of [
		"main..HEAD",
		"nothing",
		"@{-1}",
		"README.md",
		"HEAD:psytogen.ts",
		"HEAD^{tree}",
	])
		expect(baseOf(repo, ref)).toEqual(failedAs(`"${ref}" names no commit`));
	const head = git(repo, "rev-parse", "HEAD");
	expect(baseOf(repo, undefined)).toEqual({
		state: "read",
		read: { name: "main", commit: head, head: "main" },
	});
	git(repo, "checkout", "-q", "--detach");
	expect(baseOf(repo, undefined)).toMatchObject({
		read: { commit: head, head: null },
	});
	git(repo, "checkout", "-q", "main");
	const empty = join(dir, "empty");
	mkdirSync(empty);
	git(empty, "init", "-q", "-b", "main");
	expect(baseOf(empty, undefined)).toMatchObject({ state: "failed" });
});

test("a child's failure is one line, the root written . and any other absolute path …", () => {
	expect(
		reasonOf(
			`psytogen: diff: ${repo}/psytogen.ts: at /Users/someone/secret/key.txt\n    at x (/a/b/c.js:1:2)`,
			repo,
		),
	).toBe("./psytogen.ts: at …");
});

test("a commit whose declaration never returns is stopped at the bound, answered in one line, and leaves no worktree", async () => {
	const commit = committed("while (true) {}\n", "loops");
	const mapped = await mappedSide(repo, commit, {}, 2_000);
	expect(mapped).toEqual(failedAs("took longer than 2 s"));
	expect(trees(repo)).toEqual([]);
}, 30_000);

test("a file the commit's declaration writes by a relative path lands in the child's own directory, which is removed, never in the tree; what it prints is not read as the side", async () => {
	const told = join(dir, "cwd.txt");
	const commit = committed(
		`${readFileSync(join(CLEAN, "psytogen.ts"), "utf8")}\nimport { writeFileSync } from "node:fs";\nwriteFileSync("written.txt", "x");\nwriteFileSync(${JSON.stringify(told)}, process.cwd());\nconsole.log("a word on stdout");\nconsole.error("a word on stderr");\n`,
		"writes",
	);
	const mapped = await mappedSide(repo, commit, {});
	expect(mapped).toMatchObject({ state: "read" });
	const cwd = readFileSync(told, "utf8");
	expect([
		existsSync(join(repo, "written.txt")),
		cwd.startsWith(repo),
		existsSync(cwd),
	]).toEqual([false, false, false]);
	expect(trees(repo)).toEqual([]);
}, 60_000);

describe("the changes and coverage reads", () => {
	let view: ViewServer;
	let failing: ViewServer;
	const asked = asker(() => view);
	const askedFailing = asker(() => failing);

	beforeAll(async () => {
		view = await viewOf();
		const thrown = committed(
			`${readFileSync(join(CLEAN, "psytogen.ts"), "utf8")}\nthrow new Error(${JSON.stringify(`${repo}/x.ts at /Users/someone/secret/key.txt`)});\n`,
			"throws",
		);
		failing = await viewOf(thrown);
	}, 60_000);

	afterAll(async () => {
		await view?.close();
		await failing?.close();
	});

	test("no request names a ref: a further part is 404 and the query is not read; changes alone answers the changes as changes/<arrangement> sends them; the read leaves no worktree", async () => {
		const plain = (await (await asked("changes/bands")).json()) as Answer;
		expect(plain.changes).toMatchObject({
			state: "read",
			read: { name: "main", lines: [] },
		});
		expect(await (await asked("changes")).json()).toEqual(plain.changes);
		for (const path of [
			"changes/main",
			"changes/bands/rounded/main",
			"changes/--upload-pack=x",
			"coverage/main",
		])
			expect((await asked(path)).status).toBe(404);
		const queried = (await (
			await asked("changes/bands?against=--upload-pack%3Dtouch%20x&ref=HEAD~1")
		).json()) as Answer;
		expect(queried.changes).toEqual(plain.changes);
		const two = await Promise.all([asked("coverage"), asked("changes/rings")]);
		expect(two.map((a) => a.status)).toEqual([200, 200]);
		expect(trees(repo)).toEqual([]);
	}, 60_000);

	test("a base that does not map is answered in one line beside the tree's own map, never a 500, the line naming no absolute path", async () => {
		const changes = await askedFailing("changes/bands");
		const coverage = await askedFailing("coverage");
		expect([changes.status, coverage.status]).toEqual([200, 200]);
		const answer = (await changes.json()) as Answer & {
			placement?: unknown;
		};
		const { against } = (await coverage.json()) as {
			against: Answered<unknown>;
		};
		expect(answer.placement).toBeDefined();
		expect(answer.changes.state).toBe("failed");
		expect(against).toEqual(answer.changes);
		expect(await (await askedFailing("changes")).json()).toEqual(
			answer.changes,
		);
		const line = answer.changes.state === "failed" ? answer.changes.line : "";
		expect(line).toMatch(/^the [0-9a-f]{40} side: /);
		expect(line).not.toContain("\n");
		expect(line).not.toMatch(/\/[^\s/]+\/[^\s/]+/);
		expect(trees(repo)).toEqual([]);
	}, 60_000);
});

test("the coverage overlay's figures are check's on Psytogen's own map", async () => {
	const { manifest, output } = await runPipeline(REPO, {
		service: "packages/cli",
	});
	const read = coverageRead(manifest, output, failedAs(""));
	expect([read.managed, read.total, read.optedOut]).toEqual([
		output.coverage.managed,
		output.coverage.total,
		output.coverage.optedOut,
	]);
	expect(read.optOuts.map((o) => o.file).sort()).toEqual(
		Object.keys(manifest.optOuts ?? {}).sort(),
	);
	expect(read.modules).toEqual(
		output.coverage.modules.map((m) => expect.objectContaining(m)),
	);
}, 60_000);
