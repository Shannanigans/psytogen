import { execFileSync } from "node:child_process";
import {
	cpSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	THEME_PROPERTIES,
	type WorktreeRow,
} from "@psytogen/observatory/model";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { childrenRunning } from "./against.js";
import {
	OBSERVATORY_PAGE,
	OBSERVATORY_THEMES,
	startView,
} from "./view-reads.js";
import type { ViewServer } from "./view-server.js";
import { locationOf, worktreesOf } from "./worktrees.js";

const CLEAN = fileURLToPath(new URL("../fixtures/clean/", import.meta.url));

const git = (cwd: string, ...args: string[]) =>
	execFileSync(
		"git",
		["-c", "user.name=t", "-c", "user.email=t@t", "-C", cwd, ...args],
		{ encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
	).trim();

const HOSTILE = "-x \u001b[31m a..b\nc \u202egnp.exe";

const SECRETS = ["alice", "s3cr", "bob", "hunter2", "carol", "pw9", "qpass"];

test("the porcelain is read by its NUL-ended fields: a path holding a newline or a space is one worktree, a bare, a locked, a prunable and a detached entry each as git says", () => {
	const z = (...entries: string[][]) =>
		entries.map((fields) => `${fields.join("\0")}\0\0`).join("");
	const head = "a".repeat(40);
	expect(
		worktreesOf(
			z(
				["worktree /r/bare", "bare"],
				["worktree /r/a b\nc", `HEAD ${head}`, "branch refs/heads/-x y"],
				["worktree /r/l", `HEAD ${head}`, "detached", "locked why\nnot"],
				[
					"worktree /r/p",
					`HEAD ${head}`,
					"branch refs/heads/p",
					"prunable gone",
				],
			),
		),
	).toEqual([
		{
			path: "/r/bare",
			head: null,
			branch: null,
			bare: true,
			locked: false,
			prunable: false,
		},
		{
			path: "/r/a b\nc",
			head,
			branch: "-x y",
			bare: false,
			locked: false,
			prunable: false,
		},
		{
			path: "/r/l",
			head,
			branch: null,
			bare: false,
			locked: true,
			prunable: false,
		},
		{
			path: "/r/p",
			head,
			branch: "p",
			bare: false,
			locked: false,
			prunable: true,
		},
	]);
});

test("a database is named by host, port and name as the driver reads them, the query's host, port and dbname over the address's: never its user or its password", () => {
	const named = locationOf(
		"postgres://alice:s3cr%40t@db.example:5433/demo_refunds?password=qpass&host=/var/run",
	);
	expect(named).toEqual({
		named: "located",
		host: "/var/run",
		port: "5433",
		name: "demo_refunds",
	});
	expect(locationOf("postgres:///demo?host=/var/run/postgresql")).toEqual({
		named: "located",
		host: "/var/run/postgresql",
		port: "5432",
		name: "demo",
	});
	expect(
		locationOf(
			"postgres://u:pw@db.example:5433/one?host=db2&port=6543&dbname=two",
		),
	).toEqual({ named: "located", host: "db2", port: "6543", name: "two" });
	expect(
		locationOf("postgres://h/one?dbname=two&dbname=three&host=a&host=b"),
	).toEqual({ named: "located", host: "b", port: "5432", name: "three" });
	expect(locationOf("postgres://u@[::1]/")).toEqual({
		named: "located",
		host: "::1",
		port: "5432",
		name: "",
	});
	expect(locationOf(undefined)).toEqual({ named: "none" });
	expect(locationOf("not a url")).toEqual({ named: "not a URL" });
});

describe("the worktrees read and ?worktree= on every read of the map", () => {
	let dir: string;
	let repo: string;
	let view: ViewServer;
	const trees: Record<string, string> = {};
	const ask = (path: string) =>
		fetch(`http://127.0.0.1:${view.port}/api/clean/${path}`, {
			headers: { cookie: `psytogen-view-${view.port}=${view.token}` },
		});
	const rows = async (): Promise<WorktreeRow[]> =>
		(await (await ask("worktrees")).json()) as WorktreeRow[];
	const idOf = async (name: string) =>
		(await rows()).find((r) => r.name === name)?.id ?? "none";
	const files = (root: string): string[] =>
		readdirSync(root, { recursive: true, withFileTypes: true })
			.filter((e) => e.isFile() && e.name !== ".git")
			.map((e) => {
				const at = join(e.parentPath, e.name);
				const { mtimeMs, size } = statSync(at);
				return `${at} ${mtimeMs} ${size}`;
			})
			.sort();
	const states = () =>
		Object.values(trees).map((t) => [
			files(t),
			git(t, "status", "--porcelain", "--ignored"),
		]);

	beforeAll(async () => {
		dir = mkdtempSync(join(tmpdir(), "psytogen-worktrees-"));
		repo = join(dir, "project");
		cpSync(CLEAN, repo, { recursive: true });
		git(repo, "init", "-q", "-b", "main");
		git(repo, "add", "-A");
		git(repo, "commit", "-qm", "one");
		writeFileSync(
			join(repo, ".env"),
			"DATABASE_URL=postgres://carol:pw9@localhost:5432/demo\n",
		);
		const add = (name: string, ...how: string[]) => {
			trees[name] = join(dir, name);
			git(repo, "worktree", "add", "-q", ...how, trees[name]);
		};
		add("wt-a", "-b", "refunds");
		writeFileSync(
			join(trees["wt-a"] ?? "", ".env"),
			"DATABASE_URL=postgres://alice:s3cr%40t@db.example:5433/demo_refunds?password=qpass\n",
		);
		git(
			repo,
			"worktree",
			"lock",
			"--reason",
			"an agent's",
			trees["wt-a"] ?? "",
		);
		add(HOSTILE, "-b", "review/412");
		writeFileSync(
			join(trees[HOSTILE] ?? "", ".env"),
			"DATABASE_URL=postgres://bob:hunter2@localhost:5432/demo\n",
		);
		add("wt-detached", "--detach");
		execFileSync("mkfifo", [join(trees["wt-detached"] ?? "", ".env")]);
		add("wt-throws", "-b", "throws");
		writeFileSync(
			join(trees["wt-throws"] ?? "", "psytogen.ts"),
			`import { writeFileSync } from "node:fs";\nwriteFileSync("written.txt", "x");\nthrow new Error(${JSON.stringify(`${dir}/x.ts at /Users/someone/secret/key.txt`)});\n`,
		);
		git(repo, "worktree", "add", "-q", "-b", "gone", join(dir, "wt-gone"));
		rmSync(join(dir, "wt-gone"), { recursive: true, force: true });
		mkdirSync(join(dir, "home"));
		view = await startView({
			root: repo,
			options: {},
			page: OBSERVATORY_PAGE,
			home: join(dir, "home"),
			psytogen: OBSERVATORY_THEMES,
			properties: THEME_PROPERTIES,
			port: 0,
			watch: () => ({ close: () => undefined }),
		});
	}, 60_000);

	afterAll(async () => {
		await view?.close();
		rmSync(dir, { recursive: true, force: true });
	});

	test("the list names each worktree by its directory's last name and branch, a hostile name drawn with its control characters as \ufffd and its direction character as it is, for the page to mark, a shared database marked on both, a pipe for a .env passed over, no path, user or password in its bytes", async () => {
		const answer = await ask("worktrees");
		const text = await answer.text();
		for (const word of [dir, "/Users/", "/private/", ...SECRETS])
			expect(text).not.toContain(word);
		const listed = await rows();
		const of = (name: string) => listed.find((r) => r.name === name);
		expect(
			listed.map((r) => [r.name, r.branch, r.checkout, r.locked]).sort(),
		).toEqual(
			[
				["project", "main", "here", false],
				["wt-a", "refunds", "elsewhere", true],
				[
					"-x \ufffd[31m a..b\ufffdc \u202egnp.exe",
					"review/412",
					"elsewhere",
					false,
				],
				["wt-detached", null, "elsewhere", false],
				["wt-throws", "throws", "elsewhere", false],
				["wt-gone", "gone", "gone", false],
			].sort(),
		);
		expect(listed[0]?.name).toBe("project");
		expect(of("project")?.database).toMatchObject({
			named: "located",
			host: "localhost",
			name: "demo",
			shared: ["review/412"],
		});
		expect(of("wt-a")?.database).toEqual({
			named: "located",
			host: "db.example",
			port: "5433",
			name: "demo_refunds",
			shared: [],
		});
		expect(of("wt-detached")).toMatchObject({
			head: expect.stringMatching(/^[0-9a-f]{7}$/),
			database: { named: "none" },
		});
		expect(new Set(listed.map((r) => r.id)).size).toBe(listed.length);
	});

	test("?worktree= takes only an id the server lists at that moment, matched whole: a path, a name, a branch, a part of an id, a gone worktree or two of them 404, and a read whose shape or query is wrong 404 before any worktree is mapped; a read that takes no worktree reads none", async () => {
		const id = await idOf("wt-a");
		const gone = await idOf("wt-gone");
		let most = 0;
		const counting = setInterval(() => {
			most = Math.max(most, childrenRunning());
		}, 2);
		const refused = await Promise.all(
			[
				`map/bands/more?worktree=${id}`,
				`map/nowhere?worktree=${id}`,
				`flows/more?worktree=${id}`,
				`check/more?worktree=${id}`,
				`coverage/more?worktree=${id}`,
				`changes/bands/curved/more?worktree=${id}`,
				`nothing?worktree=${id}`,
				`map/bands?worktree=${id}&worktree=${id}`,
				...(id.toUpperCase() === id
					? []
					: [`map/bands?worktree=${id.toUpperCase()}`]),
				`worktrees/more?worktree=${id}`,
			].map(async (path) => [path, (await ask(path)).status]),
		);
		clearInterval(counting);
		expect([most, refused.filter(([, status]) => status !== 404)]).toEqual([
			0,
			[],
		]);
		for (const plain of ["themes", "worktrees", "offers"])
			expect(
				await (await ask(`${plain}?worktree=${id}&worktree=x`)).text(),
			).toBe(await (await ask(plain)).text());
		for (const given of [
			"",
			"..",
			"../wt-a",
			trees["wt-a"] ?? "",
			"wt-a",
			"refunds",
			id.slice(0, 8),
			`${id}x`,
			`${id.slice(0, 15)}${id.endsWith("0") ? "1" : "0"}`,
			"0".repeat(16),
			gone,
		])
			expect([
				given,
				(await ask(`map/bands?worktree=${encodeURIComponent(given)}`)).status,
			]).toEqual([given, 404]);
		expect((await ask(`worktrees/more`)).status).toBe(404);
	});

	test("a chosen worktree is mapped in one child at a time whatever the reads, every read of the map answered from it, one that does not map a failed read in one line naming no path, and nothing written into any worktree, by the server or by a declaration's relative write, nor a worktree made", async () => {
		const before = states();
		const listedBefore = git(repo, "worktree", "list", "--porcelain");
		const at = Object.fromEntries(
			await Promise.all(
				["project", "wt-a", "wt-detached", "wt-throws"].map(
					async (name) => [name, await idOf(name)] as const,
				),
			),
		);
		let most = 0;
		const counting = setInterval(() => {
			most = Math.max(most, childrenRunning());
		}, 2);
		const answers = await Promise.all([
			ask(`map/bands?worktree=${at["wt-a"]}`),
			ask(`check?worktree=${at["wt-detached"]}`),
			ask(`flows?worktree=${at["wt-throws"]}`),
			ask(`coverage?worktree=${at["wt-a"]}`),
			ask(`changes/bands?worktree=${at["wt-detached"]}`),
			ask(`map/bands?worktree=${at.project}`),
		]);
		clearInterval(counting);
		expect([most, answers.map((a) => a.status)]).toEqual([
			1,
			[200, 200, 200, 200, 200, 200],
		]);
		const failed = (await answers[2]?.json()) as {
			state: string;
			line: string;
		};
		expect(Object.keys(failed).sort()).toEqual(["line", "state"]);
		expect(failed.state).toBe("failed");
		expect(failed.line).toMatch(/^wt-throws: /);
		expect(failed.line).not.toContain("\n");
		expect(failed.line).not.toMatch(/\/[^\s/]+\/[^\s/]+/);
		const placed = (await answers[0]?.json()) as { placement?: unknown };
		expect(placed.placement).toBeDefined();
		expect(states()).toEqual(before);
		expect(git(repo, "worktree", "list", "--porcelain")).toBe(listedBefore);
		expect(
			readFileSync(join(trees["wt-throws"] ?? "", "psytogen.ts"), "utf8"),
		).toContain("throw");
	}, 120_000);
});
