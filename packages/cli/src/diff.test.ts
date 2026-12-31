import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	chmodSync,
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { hostname, tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type CheckOutput,
	type DatabaseTaker,
	type DiffOutput,
	diffManifests,
	diffReadings,
	type EntityFact,
	type EntryPoint,
	type FieldMarks,
	type Flow,
	type Manifest,
	type Painter,
	type PolicyVersion,
	type Retention,
	type StackEntry,
	type Step,
	serialiseDiffOutput,
	type Whose,
	type WrittenCaller,
} from "@psytogen/mapper";
import { changesOf, writtenIn } from "@psytogen/observatory/model";
import { afterAll, afterEach, describe, expect, test } from "vitest";
import { clean } from "./ansi.js";
import {
	changeLines,
	type DiffLine,
	diffLines,
	renderDiffText,
} from "./diff-text.js";
import { run } from "./run.js";

const callerTmpdir = process.env.TMPDIR;
const privateTmpdir = mkdtempSync(join(tmpdir(), "psytogen-tmp-"));
process.env.TMPDIR = privateTmpdir;
afterAll(() => {
	if (callerTmpdir === undefined) delete process.env.TMPDIR;
	else process.env.TMPDIR = callerTmpdir;
	rmSync(privateTmpdir, { recursive: true, force: true });
});

const PACK = fileURLToPath(
	new URL("../../../scripts/pack.mjs", import.meta.url),
);
let release: string | undefined;

function withRelease(argv: readonly string[]): string[] {
	if (
		argv[0] !== "new" ||
		argv.includes("--psytogen") ||
		argv.includes("--help") ||
		argv.includes("-h")
	)
		return [...argv];
	if (release === undefined) {
		const directory = mkdtempSync(join(tmpdir(), "psytogen-release-"));
		const packed = spawnSync(process.execPath, [PACK, "0.0.0", directory], {
			encoding: "utf8",
			timeout: 30_000,
		});
		if (packed.status !== 0)
			throw new Error(
				`scripts/pack.mjs exited ${packed.status}: ${packed.stderr}${packed.stdout}`,
			);
		release = directory;
	}
	return [...argv, "--psytogen", release];
}

const CLEAN = fileURLToPath(new URL("../fixtures/clean/", import.meta.url));
const EXPECTED = new URL("../fixtures/diff/expected.json", import.meta.url);
const EXPECTED_READER = new URL(
	"../fixtures/diff/expected-reader.txt",
	import.meta.url,
);
const EXPECTED_READER_JSON = new URL(
	"../fixtures/diff/expected-reader.json",
	import.meta.url,
);

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

function git(repo: string, ...args: string[]): string {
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
			repo,
			...args,
		],
		{ encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
	);
}

function repository(): { dir: string; repo: string } {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-diff-test-"));
	made.push(dir);
	const repo = join(dir, "repo");
	mkdirSync(repo);
	git(repo, "init", "-q");
	return { dir, repo };
}

function write(repo: string, path: string, text: string): void {
	mkdirSync(dirname(join(repo, path)), { recursive: true });
	writeFileSync(join(repo, path), text);
}

function commit(repo: string, message: string): string {
	git(repo, "add", ".");
	git(repo, "commit", "-q", "-m", message);
	return git(repo, "rev-parse", "HEAD").trim();
}

async function psytogen(cwd: string, ...argv: string[]) {
	let stdout = "";
	let stderr = "";
	const code = await run(withRelease(argv), {
		stdout: { write: (text: string) => (stdout += text) },
		stderr: { write: (text: string) => (stderr += text) },
		cwd,
	});
	return { code, stdout, stderr };
}

function files(repo: string, dir = repo): Record<string, string> {
	const out: Record<string, string> = {};
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			if (entry.name !== ".git") Object.assign(out, files(repo, path));
		} else {
			out[relative(repo, path)] = createHash("sha256")
				.update(readFileSync(path))
				.digest("hex");
		}
	}
	return out;
}

function readings(repo: string) {
	return {
		status: git(repo, "status", "--porcelain=v1", "--untracked-files=all"),
		head: git(repo, "rev-parse", "HEAD"),
		stash: git(repo, "stash", "list"),
		worktrees: git(repo, "worktree", "list", "--porcelain"),
		files: files(repo),
		temporary: readdirSync(tmpdir())
			.filter((n) => n.startsWith("psytogen-diff-"))
			.filter((n) => !n.startsWith("psytogen-diff-test-")),
	};
}

const PSYTOGEN_A = `// Commit A of the difference test: the clean fixture's declaration, with a
// second module, a client and a store. Plain values with a \`kind\`. Its
// tables are its schema's, read.

export const service = { name: "clean", path: "" };

export const modulePaths = ["modules/billing", "modules/orders"];

export const routes = { kind: "layer", name: "routes", mayImport: ["modules"] };

export const modules = { kind: "layer", name: "modules", mayImport: [] };

export const web = { kind: "client", name: "web", path: "web", layer: "routes", form: "spa" };

export const main = { kind: "store", name: "main", engine: "postgres" };
`;

const PSYTOGEN_B = PSYTOGEN_A.replace(
	'["modules/billing", "modules/orders"]',
	'["modules/orders"]',
);

const ENTITIES = `export const order = {
	kind: "entity",
	name: "Order",
	module: "Orders",
	history: true,
	tables: ["order_fact", "order_view"],
};
`;

const ORDERS = `// The Orders module: a plain value, importing nothing.

export const orders = {
	kind: "module",
	name: "Orders",
	path: "modules/orders",
	layer: "modules",
	pages: [],
	tables: ["order_view"],
};
`;

const READ_MODELS = `export const views = {
	kind: "readmodel",
	name: "views",
	module: "Orders",
	from: ["Order"],
	kept: ["after"],
	tables: ["order_view"],
};
`;

const SCHEMA_A = `datasource main {
  provider = "postgresql"
}

model OrderFact {
  id     String    @id
  viewId String
  view   OrderView @relation("view_facts", fields: [viewId], references: [id])

  @@map("order_fact")
}

model OrderView {
  id    String      @id
  facts OrderFact[] @relation("view_facts")

  @@map("order_view")
}
`;

const BILLING = `export const billing = {
	kind: "module",
	name: "Billing",
	path: "modules/billing",
	layer: "modules",
	pages: [],
	tables: [],
};
`;

const PAGES_A = `export const home = {
	kind: "page",
	name: "Home",
	client: "web",
	reads: [],
	tools: [],
};
`;

const PAGES_B = `${PAGES_A}
export const detail = {
	kind: "page",
	name: "orders.detail",
	client: "web",
	reads: [],
	tools: [],
};
`;

const PLACE = `
export const place = {
	kind: "surface",
	name: "orders.place",
	module: "Orders",
};
`;

const ROUTER: Readonly<Record<string, string>> = {
	"src/wiring/trpc/appRouter.ts": [
		'import { moduleRouter as ordersRouter } from "../../modules/orders/router.ts";',
		'import { router } from "../../providers/procedures/trpc.ts";',
		"export const appRouter = router({ orders: ordersRouter });",
		"",
	].join("\n"),
	"src/modules/orders/router.ts": [
		'import { serve } from "../../providers/offers/offers.ts";',
		'import { publicProcedure, router } from "../../providers/procedures/trpc.ts";',
		'import { list as ordersList } from "./services/list.ts";',
		"export const moduleRouter = router({",
		"\tlist: publicProcedure.input(ordersList.input).query(serve(ordersList)),",
		"});",
		"",
	].join("\n"),
	"src/modules/orders/services/list.ts": [
		'import { service } from "@psytogen/flow";',
		'import { Effect } from "effect";',
		"export const list = service({",
		'\tname: "list",',
		"\trun: () =>",
		"\t\tEffect.gen(function* () {",
		"\t\t\treturn [];",
		"\t\t}),",
		"});",
		"",
	].join("\n"),
	"src/providers/offers/offers.ts": "export const serve = (s) => s;\n",
	"src/providers/procedures/trpc.ts": [
		'import { initTRPC } from "@trpc/server";',
		"const t = initTRPC.create();",
		"export const router = t.router;",
		"export const publicProcedure = t.procedure;",
		"",
	].join("\n"),
};

const SCHEMA_B = `datasource main {
  provider = "postgresql"
}

model OrderFact {
  id     String      @id
  viewId String
  view   OrderView   @relation("view_facts", fields: [viewId], references: [id])
  views  OrderView[] @relation("fact_views")

  @@map("order_fact")
}

model OrderView {
  id     String      @id
  facts  OrderFact[] @relation("view_facts")
  factId String
  fact   OrderFact   @relation("fact_views", fields: [factId], references: [id])

  @@map("order_view")
}

model Invoice {
  id String @id
}
`;

function commitA(repo: string, under = ""): string {
	const at = join(repo, under);
	cpSync(CLEAN, at, { recursive: true });
	write(at, "psytogen.ts", PSYTOGEN_A);
	write(at, "modules/billing/module.ts", BILLING);
	write(at, "modules/orders/module.ts", ORDERS);
	write(at, "modules/orders/pages.ts", PAGES_A);
	write(at, "modules/orders/entities.ts", ENTITIES);
	write(at, "modules/orders/readModels.ts", READ_MODELS);
	write(at, "prisma/schema.prisma", SCHEMA_A);
	write(at, "src/README.md", "the service's source root\n");
	return commit(repo, "A");
}

function commitB(repo: string, under = ""): string {
	const at = join(repo, under);
	write(at, "psytogen.ts", PSYTOGEN_B);
	rmSync(join(at, "modules/billing"), { recursive: true });
	write(
		at,
		"modules/orders/surfaces.ts",
		`${readFileSync(join(at, "modules/orders/surfaces.ts"), "utf8")}${PLACE}`,
	);
	write(at, "modules/orders/pages.ts", PAGES_B);
	rmSync(join(at, "modules/orders/readModels.ts"));
	for (const [path, text] of Object.entries(ROUTER)) write(at, path, text);
	write(at, "prisma/schema.prisma", SCHEMA_B);
	return commit(repo, "B");
}

function parsed(stdout: string): DiffOutput {
	return JSON.parse(stdout) as DiffOutput;
}

describe("psytogen diff on two commits", () => {
	test("JSON: exactly the hand-written expected.json, both sides named, and one worktree listed after", async () => {
		const { dir, repo } = repository();
		const a = commitA(repo);
		const b = commitB(repo);
		const result = await psytogen(
			dir,
			"diff",
			a,
			"main",
			"repo",
			"--format",
			"json",
		);
		expect(result.stderr).toBe("");
		expect(result.code).toBe(0);
		const out = parsed(result.stdout);
		const expected = JSON.parse(readFileSync(EXPECTED, "utf8"));
		expect(out.differences).toEqual(expected);
		expect(out.a).toMatchObject({ ref: a, commit: a });
		expect(out.b).toMatchObject({ ref: "main", commit: b });
		expect(out.a.check?.reading).toBeNull();
		expect(out.b.check?.reading).toBeNull();
		expect(out.sightingDifferences).toEqual(
			diffReadings(out.a.check as CheckOutput, out.b.check as CheckOutput),
		);
		expect(result.stdout).toBe(serialiseDiffOutput(out));
		expect(result.stdout).not.toContain(dir);
		expect(git(repo, "worktree", "list").trimEnd().split("\n")).toHaveLength(1);
	}, 60_000);

	test("the caller's status, HEAD, stash and worktree list, its files and the temporary directory are identical before and after", async () => {
		const { dir, repo } = repository();
		const a = commitA(repo);
		commitB(repo);
		write(repo, "notes.txt", "untracked\n");
		write(repo, "README.md", "stashed\n");
		git(repo, "add", "README.md");
		git(repo, "stash", "push", "-q", "-m", "kept");
		write(repo, "modules/orders/pages.ts", `${PAGES_B}// edited, not staged\n`);
		const before = readings(repo);
		expect(before.stash).toContain("kept");
		expect(before.status).toContain(" M modules/orders/pages.ts");
		expect(before.status).toContain("?? notes.txt");
		const result = await psytogen(dir, "diff", a, "HEAD", "repo");
		expect(result.code).toBe(0);
		expect(readings(repo)).toStrictEqual(before);
		const read = await psytogen(
			dir,
			"diff",
			a,
			"HEAD",
			"repo",
			"--reader",
			"fastify-trpc",
			"--format",
			"text",
		);
		expect(read.stderr).toBe("");
		expect(read.code).toBe(0);
		expect(read.stdout).toContain(
			"+ sighted surface orders.list (trpc) src/modules/orders/router.ts",
		);
		const worktree = await psytogen(
			dir,
			"diff",
			a,
			":worktree",
			"repo",
			"--reader",
			"fastify-trpc",
		);
		expect(worktree.code).toBe(0);
		expect(readings(repo)).toStrictEqual(before);
		expect(existsSync(join(repo, ".git", "worktrees"))).toBe(false);
	}, 60_000);

	test("the repository's post-checkout hook runs on a plain worktree add, and never under diff", async () => {
		const { dir, repo } = repository();
		const a = commitA(repo);
		const b = commitB(repo);
		const marker = join(dir, "hook-ran");
		write(
			repo,
			".git/hooks/post-checkout",
			`#!/bin/sh\necho ran > "${marker}"\n`,
		);
		chmodSync(join(repo, ".git/hooks/post-checkout"), 0o755);
		const control = join(dir, "control");
		git(repo, "worktree", "add", "-q", "--detach", control, a);
		expect(existsSync(marker)).toBe(true);
		git(repo, "worktree", "remove", "--force", control);
		rmSync(marker);
		const result = await psytogen(dir, "diff", a, b, "repo");
		expect(result.code).toBe(0);
		expect(existsSync(marker)).toBe(false);
		expect(git(repo, "worktree", "list").trimEnd().split("\n")).toHaveLength(1);
	}, 60_000);

	test("text: one line per difference, then a count line", async () => {
		const { dir, repo } = repository();
		const a = commitA(repo);
		const b = commitB(repo);
		const result = await psytogen(
			dir,
			"diff",
			a,
			b,
			"repo",
			"--format",
			"text",
		);
		expect(result.code).toBe(0);
		expect(result.stdout).toBe(
			[
				'+ clients.web.pages["orders.detail"]',
				"- modules.Billing",
				"- modules.Orders.readModels",
				'+ modules.Orders.surfaces["orders.place"]',
				"differences: 4 · added 2 · removed 2 · changed 0",
				"+ deviation unmanaged-file src/modules/orders/router.ts: no declaration covers it",
				"+ deviation unmanaged-file src/modules/orders/services/list.ts: no declaration covers it",
				"+ deviation unmanaged-file src/providers/offers/offers.ts: no declaration covers it",
				"+ deviation unmanaged-file src/providers/procedures/trpc.ts: no declaration covers it",
				"+ deviation unmanaged-file src/wiring/trpc/appRouter.ts: no declaration covers it",
				"sightings: added 5 · removed 0 · deviations 0 → 5",
				"",
			].join("\n"),
		);
	}, 60_000);

	test("text on a TTY under COLORTERM truecolor: each line in its kind's tone, + blue, - red, the count and sightings lines dim; the codes taken out, the piped text; with --out, the plain bytes and nothing on stdout", async () => {
		const { dir, repo } = repository();
		const a = commitA(repo);
		const b = commitB(repo);
		const argv = ["diff", a, b, "repo", "--format", "text"];
		const piped = await psytogen(dir, ...argv);
		const onTty = async (...more: string[]) => {
			let stdout = "";
			let stderr = "";
			const code = await run([...argv, ...more], {
				stdout: { write: (text: string) => (stdout += text), isTTY: true },
				stderr: { write: (text: string) => (stderr += text) },
				cwd: dir,
				env: { COLORTERM: "truecolor" },
			});
			return { code, stdout, stderr };
		};
		const ESC = "\x1b[";
		const added = (text: string) => `${ESC}34m${text}${ESC}0m`;
		const removed = (text: string) => `${ESC}38;2;230;77;77m${text}${ESC}0m`;
		const label = (text: string) => `${ESC}2m${text}${ESC}0m`;
		const tty = await onTty();
		expect([tty.code, tty.stderr]).toEqual([0, ""]);
		expect(tty.stdout).toBe(
			[
				added('+ clients.web.pages["orders.detail"]'),
				removed("- modules.Billing"),
				removed("- modules.Orders.readModels"),
				added('+ modules.Orders.surfaces["orders.place"]'),
				label("differences: 4 · added 2 · removed 2 · changed 0"),
				added(
					"+ deviation unmanaged-file src/modules/orders/router.ts: no declaration covers it",
				),
				added(
					"+ deviation unmanaged-file src/modules/orders/services/list.ts: no declaration covers it",
				),
				added(
					"+ deviation unmanaged-file src/providers/offers/offers.ts: no declaration covers it",
				),
				added(
					"+ deviation unmanaged-file src/providers/procedures/trpc.ts: no declaration covers it",
				),
				added(
					"+ deviation unmanaged-file src/wiring/trpc/appRouter.ts: no declaration covers it",
				),
				label("sightings: added 5 · removed 0 · deviations 0 → 5"),
				"",
			].join("\n"),
		);
		expect(
			tty.stdout
				.split(ESC)
				.map((part, i) => (i === 0 ? part : part.slice(part.indexOf("m") + 1)))
				.join(""),
		).toBe(piped.stdout);
		const out = join(dir, "diff.txt");
		const written = await onTty("--out", out);
		expect([written.code, written.stdout, written.stderr]).toEqual([0, "", ""]);
		expect(readFileSync(out, "utf8")).toBe(piped.stdout);
	}, 60_000);

	test("text with --reader fastify-trpc: exactly the hand-written expected-reader.txt", async () => {
		const { dir, repo } = repository();
		const a = commitA(repo);
		const b = commitB(repo);
		const result = await psytogen(
			dir,
			"diff",
			a,
			b,
			"repo",
			"--reader",
			"fastify-trpc",
			"--format",
			"text",
		);
		expect(result.stderr).toBe("");
		expect(result.code).toBe(0);
		expect(result.stdout).toBe(readFileSync(EXPECTED_READER, "utf8"));
	}, 60_000);

	test("JSON with --reader fastify-trpc: a check on both sides, the reader's, and the differences with what the reader supplies on b (a code change, the declaration unchanged)", async () => {
		const { dir, repo } = repository();
		const a = commitA(repo);
		const b = commitB(repo);
		const result = await psytogen(
			dir,
			"diff",
			a,
			b,
			"repo",
			"--reader",
			"fastify-trpc",
			"--format",
			"json",
		);
		expect(result.stderr).toBe("");
		expect(result.code).toBe(0);
		const out = parsed(result.stdout);
		expect(out.differences).toEqual(
			JSON.parse(readFileSync(EXPECTED_READER_JSON, "utf8")),
		);
		expect(out.a.check?.options.reader).toBe("fastify-trpc");
		expect(out.b.check?.options.reader).toBe("fastify-trpc");
		expect(out.b.check?.reading?.tables.map((t) => t.name)).toEqual([
			"order_fact",
			"order_view",
			"Invoice",
		]);
		expect(out.sightingDifferences).toEqual([
			{
				kind: "added",
				what: "surface",
				key: "orders.list\u0000trpc",
				file: "modules/orders/surfaces.ts",
			},
			{
				kind: "added",
				what: "surface",
				key: "orders.list\u0000trpc",
				file: "src/modules/orders/router.ts",
			},
			{ kind: "added", what: "table", key: "Invoice" },
			{ kind: "removed", what: "table", key: "order_fact" },
			{ kind: "added", what: "table", key: "order_fact" },
			{
				kind: "removed",
				what: "deviation",
				key: "surface-not-found modules/orders/surfaces.ts: orders.list is declared but not sighted",
				file: "modules/orders/surfaces.ts",
			},
			{
				kind: "added",
				what: "deviation",
				key: "surface-not-found modules/orders/surfaces.ts: orders.place is declared but not sighted",
				file: "modules/orders/surfaces.ts",
			},
			{
				kind: "added",
				what: "deviation",
				key: 'table-unowned prisma/schema.prisma: table "Invoice" belongs to no module; list it in the tables of the module that owns it',
				file: "prisma/schema.prisma",
			},
			{
				kind: "added",
				what: "deviation",
				key: "unmanaged-file src/modules/orders/router.ts: no declaration covers it",
				file: "src/modules/orders/router.ts",
			},
			{
				kind: "added",
				what: "deviation",
				key: "unmanaged-file src/modules/orders/services/list.ts: no declaration covers it",
				file: "src/modules/orders/services/list.ts",
			},
			{
				kind: "added",
				what: "deviation",
				key: "unmanaged-file src/providers/offers/offers.ts: no declaration covers it",
				file: "src/providers/offers/offers.ts",
			},
			{
				kind: "added",
				what: "deviation",
				key: "unmanaged-file src/providers/procedures/trpc.ts: no declaration covers it",
				file: "src/providers/procedures/trpc.ts",
			},
			{
				kind: "added",
				what: "deviation",
				key: "unmanaged-file src/wiring/trpc/appRouter.ts: no declaration covers it",
				file: "src/wiring/trpc/appRouter.ts",
			},
		]);
		expect(result.stdout).not.toContain(dir);
	}, 60_000);

	test("html with --out: the observatory's page as one file, its data the map at the second ref and the changes from the first, and no eval", async () => {
		const { dir, repo } = repository();
		const a = commitA(repo);
		const b = commitB(repo);
		const out = join(dir, "out", "diff.html");
		mkdirSync(dirname(out));
		const result = await psytogen(
			dir,
			"diff",
			a,
			b,
			"repo",
			"--format",
			"html",
			"--out",
			out,
		);
		expect(result).toEqual({ code: 0, stdout: "", stderr: "" });
		const page = readFileSync(out, "utf8");
		const written = writtenIn(page);
		expect(written?.by).toBe("diff");
		expect(written?.reads.evals).toBeUndefined();
		const changes = written?.changed?.changes;
		expect(changes?.state === "read" && changes.read.name).toBe(a);
		expect(
			changes?.state === "read" && changes.read.lines.length,
		).toBeGreaterThan(0);
		expect(page).not.toContain(dir);
	}, 60_000);
});

describe("the sides", () => {
	test(":worktree reads the working tree in place: exactly the uncommitted change, still there and unstaged after", async () => {
		const { dir, repo } = repository();
		const a = commitA(repo);
		const surfaces = "modules/orders/surfaces.ts";
		write(
			repo,
			surfaces,
			`${readFileSync(join(repo, surfaces), "utf8")}${PLACE}`,
		);
		const before = readings(repo);
		const result = await psytogen(dir, "diff", a, ":worktree", "repo");
		expect(result.code).toBe(0);
		const out = parsed(result.stdout);
		expect(out.b).toMatchObject({ ref: ":worktree", commit: null });
		expect(out.differences.map((d) => [d.path, d.kind])).toEqual([
			[["modules", "Orders", "surfaces", "orders.place"], "added"],
		]);
		expect(readings(repo)).toStrictEqual(before);
		expect(git(repo, "status", "--porcelain=v1")).toBe(` M ${surfaces}\n`);
		expect(git(repo, "diff", "--cached", "--name-only")).toBe("");
	}, 60_000);

	test("a commit with no psytogen.ts is the empty map: against A, A's declarations are added", async () => {
		const { dir, repo } = repository();
		write(repo, "README.md", "before the declarations\n");
		const z = commit(repo, "Z");
		const a = commitA(repo);
		const result = await psytogen(dir, "diff", z, a, "repo");
		expect(result.code).toBe(0);
		const out = parsed(result.stdout);
		expect(out.a.manifest.modules).toEqual([]);
		expect(out.a.declared).toBe(false);
		const json = JSON.parse(result.stdout);
		expect("check" in json.a).toBe(false);
		expect(json.b.check).toBeDefined();
		expect("sightingDifferences" in json).toBe(false);
		expect(out.differences.map((d) => [d.path, d.kind])).toEqual([
			[["clients", "web"], "added"],
			[["layers", "modules"], "added"],
			[["layers", "routes"], "added"],
			[["modules", "Billing"], "added"],
			[["modules", "Orders"], "added"],
			[["stores", "main"], "added"],
		]);
	}, 60_000);

	test("a root below the repository's top is extracted at the same path in each commit", async () => {
		const { dir, repo } = repository();
		write(repo, "README.md", "the service is in app/\n");
		commit(repo, "Z");
		const a = commitA(repo, "app");
		const b = commitB(repo, "app");
		const result = await psytogen(dir, "diff", a, b, "repo/app");
		expect(result.code).toBe(0);
		expect(parsed(result.stdout).differences).toEqual(
			JSON.parse(readFileSync(EXPECTED, "utf8")),
		);
		const read = await psytogen(
			dir,
			"diff",
			a,
			b,
			"repo/app",
			"--reader",
			"fastify-trpc",
			"--format",
			"text",
		);
		expect(read.stderr).toBe("");
		expect(read.stdout).toBe(readFileSync(EXPECTED_READER, "utf8"));
	}, 60_000);

	test("a declaration file importing @psytogen/mapper extracts at a commit, through the temporary symlink", async () => {
		const { dir, repo } = repository();
		const declaration = `import { defineLayer } from "@psytogen/mapper";

export const service = { name: "linked", path: "" };

export const core = defineLayer({ name: "core", mayImport: [] });
`;
		write(repo, "psytogen.ts", declaration);
		const one = commit(repo, "one");
		write(
			repo,
			"psytogen.ts",
			`${declaration}\nexport const edge = defineLayer({ name: "edge", mayImport: ["core"] });\n`,
		);
		const two = commit(repo, "two");
		const result = await psytogen(dir, "diff", one, two, "repo");
		expect(result.stderr).toBe("");
		expect(result.code).toBe(0);
		const out = parsed(result.stdout);
		expect(out.a.manifest.layers.map((l) => l.name)).toEqual(["core"]);
		expect(out.differences).toEqual([
			{
				path: ["layers", "edge"],
				kind: "added",
				after: { kind: "layer", name: "edge", mayImport: ["core"] },
			},
		]);
		expect(git(repo, "worktree", "list").trimEnd().split("\n")).toHaveLength(1);
	}, 60_000);
});

describe("without --service, each side is searched", () => {
	const declaration = (dir: string, layers: string[]) =>
		[
			`export const service = { name: "s", path: "${dir}" };`,
			...layers.map(
				(l) =>
					`export const ${l} = { kind: "layer", name: "${l}", mayImport: [] };`,
			),
			"",
		].join("\n");

	test("a service in a directory under the root is found on both sides", async () => {
		const { dir, repo } = repository();
		write(repo, "svc/psytogen.ts", declaration("svc", ["core"]));
		const one = commit(repo, "one");
		write(repo, "svc/psytogen.ts", declaration("svc", ["core", "edge"]));
		const two = commit(repo, "two");
		const result = await psytogen(dir, "diff", one, two, "repo");
		expect(result.stderr).toBe("");
		expect(result.code).toBe(0);
		const out = parsed(result.stdout);
		expect(out.a.manifest.service).toEqual({ name: "s", path: "svc" });
		expect(out.differences.map((d) => [d.path, d.kind])).toEqual([
			[["layers", "edge"], "added"],
		]);
	}, 60_000);

	test("a side with no declaration is the empty map with the other side's service, marked declared: false: no service difference", async () => {
		const { dir, repo } = repository();
		write(repo, "README.md", "before\n");
		const z = commit(repo, "Z");
		write(repo, "svc/psytogen.ts", declaration("svc", ["core"]));
		const one = commit(repo, "one");
		const result = await psytogen(dir, "diff", z, one, "repo");
		expect(result.code).toBe(0);
		const out = parsed(result.stdout);
		expect(out.a.manifest.service).toEqual(out.b.manifest.service);
		expect(out.a.manifest.service.path).toBe("svc");
		expect(out.a.declared).toBe(false);
		expect("declared" in out.b).toBe(false);
		expect(JSON.parse(result.stdout).a.declared).toBe(false);
		expect(out.differences.some((d) => d.path[0] === "service")).toBe(false);
		const back = parsed((await psytogen(dir, "diff", one, z, "repo")).stdout);
		expect(back.b.declared).toBe(false);
		expect("declared" in back.a).toBe(false);
		expect(back.differences.some((d) => d.path[0] === "service")).toBe(false);
	}, 60_000);

	test("two sides that find different directories: exit 2 naming both", async () => {
		const { dir, repo } = repository();
		write(repo, "svc/psytogen.ts", declaration("svc", ["core"]));
		const one = commit(repo, "one");
		rmSync(join(repo, "svc"), { recursive: true });
		write(repo, "api/psytogen.ts", declaration("api", ["core"]));
		const two = commit(repo, "two");
		const result = await psytogen(dir, "diff", one, two, "repo");
		expect(result.code).toBe(2);
		expect(result.stdout).toBe("");
		expect(result.stderr).toBe(
			`psytogen: the two sides declare different services: ${one} at "svc", ${two} at "api"; name one with --service\n`,
		);
		expect(git(repo, "worktree", "list").trimEnd().split("\n")).toHaveLength(1);
	}, 60_000);

	test("neither side holds a declaration: exit 2, one line naming both refs, searched or at the service named", async () => {
		const { dir, repo } = repository();
		write(repo, "README.md", "no declaration\n");
		const z = commit(repo, "Z");
		const searched = await psytogen(dir, "diff", z, ":worktree", "repo");
		const named = await psytogen(
			dir,
			"diff",
			z,
			":worktree",
			"repo",
			"--service",
			"svc",
		);
		expect([searched, named].map((r) => [r.code, r.stdout, r.stderr])).toEqual([
			[
				2,
				"",
				`psytogen: neither ${z} nor :worktree holds a psytogen.ts at the root or in a directory directly under it; name the service with --service\n`,
			],
			[2, "", `psytogen: neither ${z} nor :worktree holds svc/psytogen.ts\n`],
		]);
		expect(git(repo, "worktree", "list").trimEnd().split("\n")).toHaveLength(1);
	}, 60_000);

	test("several candidates on a side: exit 2 naming the ref and each one", async () => {
		const { dir, repo } = repository();
		write(repo, "svc/psytogen.ts", declaration("svc", ["core"]));
		write(repo, "api/psytogen.ts", declaration("api", ["core"]));
		const one = commit(repo, "one");
		const result = await psytogen(dir, "diff", one, ":worktree", "repo");
		expect(result.code).toBe(2);
		expect(result.stderr).toBe(
			`psytogen: ${one}: several psytogen.ts under the root: api/psytogen.ts, svc/psytogen.ts; name one with --service\n`,
		);
	}, 60_000);
});

describe("a declaration change with the code unchanged", () => {
	const declaration = (facts: string[], exceptions?: string) =>
		[
			'export const service = { name: "ledger", path: "" };',
			'export const modulePaths = ["src"];',
			'export const core = { kind: "layer", name: "core", mayImport: [] };',
			'export const main = { kind: "store", name: "main", engine: "postgres" };',
			`export const entry = { kind: "entity", name: "Entry", module: "Ledger", history: true, tables: ${JSON.stringify(facts)} };`,
			...(["Ledger", "Note"].every((t) => facts.includes(t))
				? []
				: [
						`export const kept = { kind: "readmodel", name: "kept", module: "Ledger", from: ["Entry"], kept: ["after"], tables: ${JSON.stringify(["Ledger", "Note"].filter((t) => !facts.includes(t)))} };`,
					]),
			...(exceptions === undefined
				? []
				: [`export const settings = { exceptions: ${exceptions} };`]),
			"",
		].join("\n");
	const MODULE = `export const ledger = {
	kind: "module",
	name: "Ledger",
	path: "src",
	layer: "core",
	pages: [],
	tables: ["Ledger", "Note"],
};
`;
	const CLEAR = `import type { PostgresStore } from "@psytogen/flow";

export const clear = (sql: PostgresStore["sql"]) => sql\`DELETE FROM "Ledger"\`;
`;
	const MODELS = `datasource main {
  provider = "postgresql"
}

model Ledger {
  id String @id
}

model Note {
  id String @id
}
`;

	test("zero sighting differences but the deviation the change implies, and the two deviation counts", async () => {
		const { dir, repo } = repository();
		write(repo, "src/module.ts", MODULE);
		write(repo, "src/readModels/kept.ts", CLEAR);
		write(repo, "prisma/schema.prisma", MODELS);
		write(repo, "psytogen.ts", declaration([]));
		const one = commit(repo, "one");
		write(repo, "psytogen.ts", declaration(["Note"]));
		const two = commit(repo, "two");
		write(repo, "psytogen.ts", declaration(["Note", "Ledger"]));
		const three = commit(repo, "three");
		const text = async (x: string, y: string) => {
			const result = await psytogen(
				dir,
				"diff",
				x,
				y,
				"repo",
				"--reader",
				"fastify-trpc",
				"--format",
				"text",
			);
			expect(result.stderr).toBe("");
			expect(result.code).toBe(0);
			return result.stdout;
		};
		expect(await text(one, two)).toBe(
			[
				"+ modules.Ledger.entities.Entry.tables.Note",
				"- modules.Ledger.readModels.kept.tables.Note",
				"~ stores.main.tables.Note.derived: true -> false",
				"differences: 3 · added 1 · removed 1 · changed 1",
				"sightings: added 0 · removed 0 · deviations 0 → 0",
				"",
			].join("\n"),
		);
		expect(await text(two, three)).toBe(
			[
				"+ modules.Ledger.entities.Entry.tables.Ledger",
				"- modules.Ledger.readModels",
				"~ stores.main.tables.Ledger.derived: true -> false",
				"differences: 3 · added 1 · removed 1 · changed 1",
				"+ deviation facts-mutated src/readModels/kept.ts: Ledger is declared facts but the code calls delete on it",
				"sightings: added 1 · removed 0 · deviations 0 → 1",
				"",
			].join("\n"),
		);
	}, 60_000);

	test("an exception declared on the delete: the deviation removed and the excused write added, in the text and on the page", async () => {
		const { dir, repo } = repository();
		write(repo, "src/module.ts", MODULE);
		write(repo, "src/ledger.ts", CLEAR);
		write(repo, "prisma/schema.prisma", MODELS);
		write(repo, "psytogen.ts", declaration(["Ledger"]));
		const one = commit(repo, "one");
		const excused = declaration(
			["Ledger"],
			'[{ table: "Ledger", op: "delete", file: "src/ledger.ts", why: "a ledger is cleared on request" }]',
		);
		write(repo, "psytogen.ts", excused);
		const two = commit(repo, "two");
		const run = (format: string) =>
			psytogen(
				dir,
				"diff",
				one,
				two,
				"repo",
				"--reader",
				"fastify-trpc",
				"--format",
				format,
			);
		const text = await run("text");
		expect(text.stderr).toBe("");
		expect(text.code).toBe(0);
		expect(text.stdout).toBe(
			[
				"+ stores.main.tables.Ledger.exceptions",
				"differences: 1 · added 1 · removed 0 · changed 0",
				"+ excused Ledger delete src/ledger.ts",
				"- deviation facts-mutated src/ledger.ts: Ledger is declared facts but the code calls delete on it",
				"sightings: added 1 · removed 1 · deviations 1 → 0",
				"",
			].join("\n"),
		);
		const html = await run("html");
		expect(html.code).toBe(0);
		const changes = writtenIn(html.stdout)?.changed?.changes;
		expect(
			changes?.state === "read" &&
				changes.read.lines.map(({ mark, text }) => ({ mark, text })),
		).toEqual([
			{ mark: "added", text: "stores.main.tables.Ledger.exceptions" },
			{ mark: "added", text: "excused Ledger delete src/ledger.ts" },
			{
				mark: "removed",
				text: "deviation facts-mutated src/ledger.ts: Ledger is declared facts but the code calls delete on it",
			},
		]);
	}, 60_000);
});

describe("--include, --external and --reader on diff", () => {
	test("apply to both sides; each side's own settings fill what is not given", async () => {
		const { dir, repo } = repository();
		const a = commitA(repo);
		const b = commitB(repo);
		const result = await psytogen(
			dir,
			"diff",
			a,
			b,
			"repo",
			"--include",
			"modules/**/*.ts",
			"--include",
			"psytogen.ts",
			"--external",
			"backend/generated",
			"--reader",
			"fastify-trpc",
		);
		expect(result.stderr).toBe("");
		expect(result.code).toBe(0);
		const out = parsed(result.stdout);
		for (const side of [out.a, out.b]) {
			expect(side.check?.options).toMatchObject({
				include: ["modules/**/*.ts", "psytogen.ts"],
				external: ["backend/generated"],
				reader: "fastify-trpc",
			});
		}
		expect(out.b.check?.report.deviations.map((d) => [d.kind, d.file])).toEqual(
			[
				["surface-not-found", "modules/orders/surfaces.ts"],
				["table-unowned", "prisma/schema.prisma"],
				["table-unowned", "prisma/schema.prisma"],
			],
		);
		expect(
			out.sightingDifferences
				?.filter((d) => d.what !== "deviation")
				.map((d) => [d.kind, d.what, d.key]),
		).toEqual([
			["added", "surface", "orders.list\u0000trpc"],
			["added", "surface", "orders.list\u0000trpc"],
			["added", "table", "Invoice"],
			["removed", "table", "order_fact"],
			["added", "table", "order_fact"],
		]);
		write(
			repo,
			"psytogen.ts",
			`${PSYTOGEN_B}\nexport const settings = { reader: "fastify-trpc" };\n`,
		);
		const c = commit(repo, "C");
		const own = parsed((await psytogen(dir, "diff", b, c, "repo")).stdout);
		expect(own.a.check?.options.reader).toBe("none");
		expect(own.b.check?.options.reader).toBe("fastify-trpc");
	}, 60_000);

	test("--help --all says the three apply to diff too", async () => {
		const { stdout } = await psytogen(tmpdir(), "diff", "--help", "--all");
		expect(stdout).toContain("Options, check, map and diff:");
		expect(stdout).toContain("apply to both sides");
	});
});

describe("renderDiffText: one line per sighting difference", () => {
	const checkOf = (
		parts: Partial<CheckOutput["report"]> & {
			sightings?: CheckOutput["sightings"];
			reading?: Partial<NonNullable<CheckOutput["reading"]>>;
		},
	): CheckOutput => ({
		version: 1,
		options: { service: "", include: [], external: [], reader: "fastify-trpc" },
		report: {
			deviations: parts.deviations ?? [],
			unresolved: parts.unresolved ?? [],
			undeclaredInUnmanaged: [],
			importsIntoUnmanaged: parts.importsIntoUnmanaged ?? [],
			excused: parts.excused ?? [],
			unwritten: [],
		},
		sightings: parts.sightings ?? [],
		reading: {
			pages: [],
			tables: [],
			unresolved: [],
			writes: [],
			...parts.reading,
		},
		coverage: { managed: 0, total: 0, optedOut: 0, modules: [], clients: [] },
	});

	test("each what has its line, then the count line with both sides' deviations", () => {
		const a = checkOf({
			sightings: [
				{
					kind: "surface",
					name: "GET /health",
					binding: "http",
					file: "backend/src/app.ts",
				},
			],
			deviations: [
				{ kind: "unmanaged-file", file: "backend/src/x.ts" },
				{ kind: "unmanaged-file", file: "backend/src/y.ts" },
			],
			unresolved: [{ file: "backend/src/a.ts", specifier: "./gone" }],
		});
		const b = checkOf({
			deviations: [{ kind: "unmanaged-file", file: "backend/src/x.ts" }],
			excused: [
				{
					table: "Order",
					op: "update",
					file: "backend/src/a.ts",
					why: "a correction",
				},
			],
			importsIntoUnmanaged: [
				{
					file: "client/src/x.ts",
					specifier: "../lib/y",
					target: "client/lib/y.ts",
					module: null,
				},
			],
			reading: {
				pages: [
					{
						kind: "page",
						name: "/orders",
						client: "web",
						path: "/orders",
						reads: [],
						tools: [],
						resolved: { expression: "urls.orders()", helper: "web/urls.ts" },
					},
				],
				writes: [{ table: "Order", op: "update", file: "backend/src/a.ts" }],
				unresolved: [{ file: "backend/src/db.ts", text: "db.$executeRaw`x`" }],
			},
		});
		const manifest = {
			version: 3 as const,
			service: { name: "s", path: "" },
			layers: [],
			clients: [],
			stores: [],
			modules: [],
			unmanaged: { modules: [], files: [] },
		};
		const out: DiffOutput = {
			version: 1,
			a: { ref: "a", commit: null, manifest, check: a },
			b: { ref: "b", commit: null, manifest, check: b },
			differences: [],
			sightingDifferences: diffReadings(a, b),
		};
		expect(renderDiffText(out)).toBe(
			[
				"differences: 0 · added 0 · removed 0 · changed 0",
				"- sighted surface GET /health (http) backend/src/app.ts",
				"+ sighted page /orders (web)",
				"+ sighted write Order update backend/src/a.ts",
				"+ excused Order update backend/src/a.ts",
				"- deviation unmanaged-file backend/src/y.ts: no declaration covers it",
				"- unresolved backend/src/a.ts -> ./gone",
				"+ unresolved backend/src/db.ts: db.$executeRaw`x`",
				"+ import into unmanaged code client/src/x.ts -> ../lib/y",
				"sightings: added 5 · removed 3 · deviations 2 → 1",
				"",
			].join("\n"),
		);
		const { sightingDifferences: _, ...plain } = out;
		expect(renderDiffText(plain)).toBe(
			"differences: 0 · added 0 · removed 0 · changed 0\n",
		);
	});
});

describe("renderDiffText: entry points", () => {
	const point = (name: string, more: Partial<EntryPoint> = {}): EntryPoint => ({
		kind: "entrypoint",
		name,
		file: "packages/lib/src/index.ts",
		values: [],
		types: [],
		...more,
	});
	const manifest = (more: Partial<Manifest> = {}): Manifest => ({
		version: 3,
		service: { name: "s", path: "" },
		layers: [{ kind: "layer", name: "core", mayImport: [] }],
		clients: [],
		stores: [],
		modules: [],
		unmanaged: { modules: [], files: [] },
		...more,
	});
	const between = (a: Manifest, b: Manifest): DiffOutput => ({
		version: 1,
		a: { ref: "a", commit: null, manifest: a },
		b: { ref: "b", commit: null, manifest: b },
		differences: diffManifests(a, b),
	});

	test("a name, a type, a file exported, packed and a file: the general lines and their count as before, then the heading, then one line each in path order, a list exported whole one line a file", () => {
		const a = manifest({
			entryPoints: [
				point("@x/keep"),
				point("@x/lib", {
					values: ["a", "b"],
					types: ["T", "U"],
					exports: ["packages/lib/src/a.ts", "packages/lib/src/index.ts"],
				}),
				point("@x/old"),
			],
		});
		const b = manifest({
			layers: [
				{ kind: "layer", name: "core", mayImport: [] },
				{ kind: "layer", name: "edge", mayImport: ["core"] },
			],
			entryPoints: [
				point("@x/keep", {
					exports: ["packages/keep/src/a.ts", "packages/keep/src/b.ts"],
				}),
				point("@x/lib", {
					file: "packages/lib/src/main.ts",
					values: ["a", "c"],
					types: ["T"],
					exports: ["packages/lib/src/a.ts", "packages/lib/src/main.ts"],
					packed: true,
				}),
				point("@x/new"),
			],
		});
		expect(renderDiffText(between(a, b))).toBe(
			[
				"+ layers.edge",
				"differences: 1 · added 1 · removed 0 · changed 0",
				"entry points: 11 · added 6 · removed 4 · changed 1",
				"+ @x/keep exports packages/keep/src/a.ts",
				"+ @x/keep exports packages/keep/src/b.ts",
				"- @x/lib exports packages/lib/src/index.ts",
				"+ @x/lib exports packages/lib/src/main.ts",
				'~ @x/lib file: "packages/lib/src/index.ts" -> "packages/lib/src/main.ts"',
				"+ @x/lib packed",
				"- @x/lib type U",
				"- @x/lib b",
				"+ @x/lib c",
				"+ entry point @x/new",
				"- entry point @x/old",
				"",
			].join("\n"),
		);
	});

	test("a side holding none: one + entry point (or -) line per element of the other side's list", () => {
		const none = manifest();
		const two = manifest({ entryPoints: [point("@x/a"), point("@x/b")] });
		expect(renderDiffText(between(none, two))).toBe(
			[
				"differences: 0 · added 0 · removed 0 · changed 0",
				"entry points: 2 · added 2 · removed 0 · changed 0",
				"+ entry point @x/a",
				"+ entry point @x/b",
				"",
			].join("\n"),
		);
		expect(renderDiffText(between(two, none))).toBe(
			[
				"differences: 0 · added 0 · removed 0 · changed 0",
				"entry points: 2 · added 0 · removed 2 · changed 0",
				"- entry point @x/a",
				"- entry point @x/b",
				"",
			].join("\n"),
		);
	});

	test("no entry-point difference: nothing of the group written, the text byte-equal to the lines and the count line alone", () => {
		const same = [point("@x/lib", { values: ["a"] })];
		const a = manifest({ entryPoints: same });
		const b = manifest({
			layers: [
				{ kind: "layer", name: "core", mayImport: [] },
				{ kind: "layer", name: "edge", mayImport: ["core"] },
			],
			entryPoints: same,
		});
		expect(renderDiffText(between(a, b))).toBe(
			"+ layers.edge\ndifferences: 1 · added 1 · removed 0 · changed 0\n",
		);
		expect(renderDiffText(between(manifest(), manifest()))).toBe(
			"differences: 0 · added 0 · removed 0 · changed 0\n",
		);
	});
	test("painted: each entry point line in its difference's tone, + added, - removed, ~ changed, the heading a label", () => {
		const a = manifest({
			entryPoints: [
				point("@x/lib", { values: ["a", "b"], types: ["T", "U"] }),
				point("@x/old"),
			],
		});
		const b = manifest({
			layers: [
				{ kind: "layer", name: "core", mayImport: [] },
				{ kind: "layer", name: "edge", mayImport: ["core"] },
			],
			entryPoints: [
				point("@x/lib", {
					file: "packages/lib/src/main.ts",
					values: ["a", "c"],
					types: ["T"],
				}),
				point("@x/new"),
			],
		});
		const paint: Painter = (text, tone) => `⟦${tone}⟧${text}⟦/⟧`;
		expect(renderDiffText(between(a, b), { paint })).toBe(
			[
				"⟦added⟧+ layers.edge⟦/⟧",
				"⟦label⟧differences: 1 · added 1 · removed 0 · changed 0⟦/⟧",
				"⟦label⟧entry points: 6 · added 2 · removed 3 · changed 1⟦/⟧",
				'⟦changed⟧~ @x/lib file: "packages/lib/src/index.ts" -> "packages/lib/src/main.ts"⟦/⟧',
				"⟦removed⟧- @x/lib type U⟦/⟧",
				"⟦removed⟧- @x/lib b⟦/⟧",
				"⟦added⟧+ @x/lib c⟦/⟧",
				"⟦added⟧+ entry point @x/new⟦/⟧",
				"⟦removed⟧- entry point @x/old⟦/⟧",
				"",
			].join("\n"),
		);
	});
});

describe("renderDiffText: a client's base and a page's calls", () => {
	const at = (bases: Record<string, string | undefined>): Manifest => ({
		version: 3,
		service: { name: "s", path: "" },
		layers: [{ kind: "layer", name: "client", mayImport: [] }],
		clients: Object.entries(bases).map(([name, base]) => ({
			kind: "client",
			name,
			path: `clients/${name}`,
			layer: "client",
			form: "spa",
			...(base === undefined ? {} : { base }),
			pages: [],
		})),
		stores: [],
		modules: [],
		unmanaged: { modules: [], files: [] },
	});
	const text = (a: Manifest, b: Manifest) =>
		renderDiffText({
			version: 1,
			a: { ref: "a", commit: null, manifest: a },
			b: { ref: "b", commit: null, manifest: b },
			differences: diffManifests(a, b),
		});

	test("a client added or removed names its base, one read with none its path alone; a base moved is a change", () => {
		const one = at({ web: "/" });
		const two = at({ web: "/", admin: "/admin", ops: undefined });
		expect(text(one, two)).toBe(
			[
				'+ clients.admin: base "/admin"',
				"+ clients.ops",
				"differences: 2 · added 2 · removed 0 · changed 0",
				"",
			].join("\n"),
		);
		expect(text(two, one).split("\n")[0]).toBe(
			'- clients.admin: base "/admin"',
		);
		expect(text(one, at({ web: "/web" })).split("\n")[0]).toBe(
			'~ clients.web.base: "/" -> "/web"',
		);
	});

	test("a page's call added is one line, its path on the page's row and the surface", () => {
		const calling = (calls: string[]): Manifest => {
			const m = at({ web: "/" });
			const [web] = m.clients;
			if (web !== undefined)
				web.pages = [
					{
						kind: "page",
						name: "order",
						client: "web",
						reads: [],
						tools: [],
						calls,
					},
				];
			return m;
		};
		expect(
			text(calling(["order.get"]), calling(["order.follow", "order.get"])),
		).toBe(
			[
				'+ clients.web.pages.order.calls["order.follow"]',
				"differences: 1 · added 1 · removed 0 · changed 0",
				"",
			].join("\n"),
		);
	});
});

describe("renderDiffText: a service's steps", () => {
	const order = (steps: Step[] | undefined): Manifest => ({
		version: 3,
		service: { name: "s", path: "" },
		layers: [{ kind: "layer", name: "modules", mayImport: [] }],
		clients: [],
		stores: [],
		modules: [
			{
				kind: "module",
				name: "Order",
				path: "backend/src/modules/Order",
				layer: "modules",
				pages: [],
				tables: [],
				entities: [],
				surfaces: [],
				services: [
					{
						kind: "service",
						name: "create",
						module: "Order",
						file: "backend/src/modules/Order/services/create.ts",
						services: [],
						gateways: [],
						...(steps === undefined ? {} : { steps }),
					},
				],
			},
		],
		unmanaged: { modules: [], files: [] },
	});
	const between = (a: Manifest, b: Manifest): DiffOutput => ({
		version: 1,
		a: { ref: "a", commit: null, manifest: a },
		b: { ref: "b", commit: null, manifest: b },
		differences: diffManifests(a, b),
	});
	const STEPS: Step[] = [
		{ kind: "read", text: "load(id)", name: "load", module: "Order" },
		{
			kind: "branch",
			when: "order.state.id !== null",
			steps: [{ kind: "answer", text: "0" }],
		},
		{ kind: "answer", text: "1" },
	];

	test("across the change that reads them, one line a service, its steps counted; afterwards a step inserted under a branch one line, its path and its kind and text", () => {
		expect(renderDiffText(between(order(undefined), order(STEPS)))).toBe(
			[
				"+ modules.Order.services.create.steps: 4 steps",
				"differences: 1 · added 1 · removed 0 · changed 0",
				"",
			].join("\n"),
		);
		const after: Step[] = [
			STEPS[0] as Step,
			{
				kind: "branch",
				when: "order.state.id !== null",
				steps: [
					{
						kind: "refuse",
						reason: '"taken"',
						next: '"another id"',
						refusal: "conflict",
					},
					{ kind: "answer", text: "0" },
				],
			},
			STEPS[2] as Step,
		];
		expect(renderDiffText(between(order(STEPS), order(after)))).toBe(
			[
				'+ modules.Order.services.create.steps.1.steps.0: refuse "taken" · next "another id" · conflict',
				"differences: 1 · added 1 · removed 0 · changed 0",
				"",
			].join("\n"),
		);
	});
});

describe("renderDiffText: the callers written in code", () => {
	test("each caller one side alone writes is one line, the first of a project among them; one whose line alone moved is none", () => {
		const at = (callers?: WrittenCaller[]): Manifest => ({
			version: 3,
			service: { name: "s", path: "" },
			layers: [],
			clients: [],
			stores: [],
			modules: [],
			unmanaged: { modules: [], files: [] },
			...(callers === undefined ? {} : { callers }),
		});
		const between = (a: Manifest, b: Manifest) =>
			renderDiffText({
				version: 1,
				a: { ref: "a", commit: null, manifest: a },
				b: { ref: "b", commit: null, manifest: b },
				differences: diffManifests(a, b),
			}).split("\n");
		const one: WrittenCaller = {
			file: "src/job.ts",
			line: 3,
			source: "command",
			as: 'user { id: "x" }',
		};
		const two: WrittenCaller = { ...one, file: "src/b.ts", source: "http" };
		expect(between(at(), at([two, one]))).toEqual([
			'+ callers.0: src/b.ts: http as user { id: "x" }',
			'+ callers.1: src/job.ts: command as user { id: "x" }',
			"differences: 2 · added 2 · removed 0 · changed 0",
			"",
		]);
		expect(between(at([two, one]), at([{ ...one, line: 9 }]))).toEqual([
			'- callers.0: src/b.ts: http as user { id: "x" }',
			"differences: 1 · added 0 · removed 1 · changed 0",
			"",
		]);
	});
});

describe("renderDiffText: the files taking the database client", () => {
	test("each file one side alone takes it in is one line, the first of a project among them", () => {
		const at = (databaseTakers?: DatabaseTaker[]): Manifest => ({
			version: 3,
			service: { name: "s", path: "" },
			layers: [],
			clients: [],
			stores: [],
			modules: [],
			unmanaged: { modules: [], files: [] },
			...(databaseTakers === undefined ? {} : { databaseTakers }),
		});
		const between = (a: Manifest, b: Manifest) =>
			renderDiffText({
				version: 1,
				a: { ref: "a", commit: null, manifest: a },
				b: { ref: "b", commit: null, manifest: b },
				differences: diffManifests(a, b),
			}).split("\n");
		const job = {
			file: "src/job.ts",
			takes: ["pg", "prismaClient of src/c.ts"],
		};
		const b = { file: "src/b.ts", takes: ["pg"] };
		expect(between(at(), at([b, job]))).toEqual([
			"+ databaseTakers.0: src/b.ts: pg",
			"+ databaseTakers.1: src/job.ts: pg; prismaClient of src/c.ts",
			"differences: 2 · added 2 · removed 0 · changed 0",
			"",
		]);
		expect(between(at([b, job]), at([job]))).toEqual([
			"- databaseTakers.0: src/b.ts: pg",
			"differences: 1 · added 0 · removed 1 · changed 0",
			"",
		]);
	});
});

describe("renderDiffText: the policies", () => {
	test("a policy, a version of it and a text edited under its old number are a line each, the first of a project among them", () => {
		const version = (n: number, from: string, askAgain = false) => ({
			version: n,
			from,
			askAgain,
			text: `src/Policies/policies/terms/${n}.md`,
			hash: "a1",
		});
		const at = (...versions: PolicyVersion[]): Manifest => ({
			version: 3,
			service: { name: "s", path: "" },
			layers: [],
			clients: [],
			stores: [],
			modules: [],
			unmanaged: { modules: [], files: [] },
			...(versions.length === 0
				? {}
				: {
						policies: [
							{
								name: "terms",
								module: "Policies",
								asks: "acceptance",
								file: "src/Policies/policies.ts",
								versions,
							},
						],
					}),
		});
		const between = (a: Manifest, b: Manifest) =>
			renderDiffText({
				version: 1,
				a: { ref: "a", commit: null, manifest: a },
				b: { ref: "b", commit: null, manifest: b },
				differences: diffManifests(a, b),
			}).split("\n")[0];
		const one = version(1, "2026-01-01");
		const two = version(2, "2026-03-01", true);
		expect(between(at(), at(one))).toBe(
			"+ policies.terms: asks acceptance; version 1 from 2026-01-01 (src/Policies/policies/terms/1.md)",
		);
		expect(between(at(one), at(one, two))).toBe(
			"+ policies.terms.versions.2: from 2026-03-01, asked again (src/Policies/policies/terms/2.md)",
		);
		expect(between(at(one, two), at(two))).toBe(
			"- policies.terms.versions.1: from 2026-01-01 (src/Policies/policies/terms/1.md)",
		);
		expect(between(at(one), at({ ...one, hash: "b2" }))).toBe(
			'~ policies.terms.versions.1.hash: "a1" -> "b2"',
		);
	});
});

describe("renderDiffText: how long a person's data is kept", () => {
	test("a period added, changed and removed is a line each, on a kind listed before it and on one that was not", () => {
		const at = (retentions?: Retention[]): Manifest => ({
			version: 3,
			service: { name: "s", path: "" },
			layers: [],
			clients: [],
			stores: [],
			modules: [],
			unmanaged: { modules: [], files: [] },
			...(retentions === undefined ? {} : { retentions }),
		});
		const between = (a: Manifest, b: Manifest) =>
			renderDiffText({
				version: 1,
				a: { ref: "a", commit: null, manifest: a },
				b: { ref: "b", commit: null, manifest: b },
				differences: diffManifests(a, b),
			})
				.split("\n")
				.filter((line) => line.includes("retentions"));
		const until = "until its person is erased";
		const days = (n: number) => `${n} days after their last active day`;
		const files = (kept: string) => ({ name: "files", kept });
		const fulfil = { name: "Order.fulfil", kept: days(30) };
		expect(between(at([files(until)]), at([files(days(365))]))).toEqual([
			`~ retentions.files.kept: "${until}" -> "${days(365)}"`,
		]);
		expect(between(at([files(days(365))]), at([files(days(30))]))).toEqual([
			`~ retentions.files.kept: "${days(365)}" -> "${days(30)}"`,
		]);
		expect(between(at(), at([fulfil]))).toEqual([
			`+ retentions["Order.fulfil"]: ${days(30)}`,
		]);
		expect(between(at([fulfil]), at())).toEqual([
			`- retentions["Order.fulfil"]: ${days(30)}`,
		]);
	});
});

describe("renderDiffText: a flow changed with its version the same", () => {
	const at = (
		version: string,
		names: string[],
		{ attempts = 1, price = "1 in" } = {},
	): Manifest => ({
		version: 3,
		service: { name: "s", path: "" },
		layers: [{ kind: "layer", name: "core", mayImport: [] }],
		clients: [],
		stores: [],
		modules: [
			{
				kind: "module",
				name: "Order",
				path: "order",
				layer: "core",
				imports: [],
				pages: [],
				tables: [],
				entities: [],
				surfaces: [],
				flows: [
					{
						kind: "flow",
						name: "Order.fulfil",
						module: "Order",
						version,
						steps: names.map((name) => ({
							kind: "step",
							name,
							options: `{ attempts: ${attempts} }`,
							steps: [],
						})),
					},
				],
				ports: [
					{
						kind: "port",
						name: "model",
						module: "Order",
						contract: "modelContract",
						file: "order/model.ts",
						members: [],
						adapters: [
							{
								name: "xai",
								module: "Order",
								file: "order/xai.ts",
								runs: [],
								rates: [{ model: "m-1", price }],
							},
						],
					},
				],
			},
		],
		unmanaged: { modules: [], files: [] },
	});
	const output = (a: Manifest, b: Manifest): DiffOutput => ({
		version: 1,
		a: { ref: "a", commit: null, manifest: a },
		b: { ref: "b", commit: null, manifest: b },
		differences: diffManifests(a, b),
	});
	const flows = (a: Manifest, b: Manifest) =>
		diffLines(output(a, b))
			.filter((line) => line.group === "flows")
			.map((line) => line.text);

	test("one line where its outline differs at one version, what is gone and what is new named; none where the version was raised, where only what its outline leaves out moved, nor for a flow one side lacks", () => {
		const was = at("1", ["make", "pack"]);
		expect(flows(was, at("1", ["make", "send"]))).toEqual([
			"flows changed with their version the same: 1",
			"Order.fulfil: version 1 on both sides · no longer: step pack · new: step send; an instance open at it goes on by the newer code",
		]);
		expect(flows(was, at("1", ["pack", "make"]))[1]).toContain(
			"the same steps, in another order or under another condition",
		);
		expect(flows(was, at("2", ["make", "send"]))).toEqual([]);
		expect(flows(was, at("1", ["make", "pack"], { attempts: 2 }))).toEqual([]);
		const without = at("1", []);
		for (const m of without.modules) delete m.flows;
		expect(flows(was, without)).toEqual([]);
		expect(flows(without, was)).toEqual([]);
	});

	test("the page's line of it stands on the flow's card, and a moved price's on its port's", () => {
		const moved = output(
			at("1", ["make"]),
			at("1", ["send"], { price: "2 in" }),
		);
		const { changes } = changesOf(moved, changeLines(moved), {
			name: "a",
			commit: "a",
			head: null,
		});
		const cardOf = (text: string) =>
			changes.lines.find((line) => line.text.includes(text))?.card;
		expect(cardOf("version 1 on both sides")).toBe("flow:Order.Order.fulfil");
		expect(cardOf("rates: m-1 1 in -> 2 in")).toBe("port:Order.model");
		expect(changes.cards["port:Order.model"]).toBe("changed");
	});
});

describe("renderDiffText: the request stack", () => {
	const at = (stack: StackEntry[] | undefined): Manifest => ({
		version: 3,
		service: { name: "s", path: "" },
		layers: [{ kind: "layer", name: "wiring", mayImport: [] }],
		clients: [],
		stores: [],
		modules: [],
		unmanaged: { modules: [], files: [] },
		...(stack === undefined ? {} : { requestStack: stack }),
	});
	const between = (a: Manifest, b: Manifest): DiffOutput => ({
		version: 1,
		a: { ref: "a", commit: null, manifest: a },
		b: { ref: "b", commit: null, manifest: b },
		differences: diffManifests(a, b),
	});
	const APP = "backend/src/wiring/server/app.ts";
	const hook: StackEntry = {
		kind: "hook",
		name: "onError",
		file: APP,
		line: 9,
	};
	const auth: StackEntry = {
		kind: "mount",
		name: "mountAuth",
		file: APP,
		line: 10,
		from: "backend/src/modules/Auth/handler.ts",
	};
	const mcp: StackEntry = {
		kind: "mount",
		name: "mountMcp",
		file: APP,
		line: 11,
		from: "backend/src/wiring/mcp/mcp.ts",
	};

	test("a stack read where none was: one line and its count; two mounts swapped: the one moved, - at its old place and + at its new, its kind, name and file", () => {
		expect(renderDiffText(between(at(undefined), at([hook, auth, mcp])))).toBe(
			[
				"+ requestStack: 3 entries",
				"differences: 1 · added 1 · removed 0 · changed 0",
				"",
			].join("\n"),
		);
		expect(
			renderDiffText(
				between(
					at([hook, auth, mcp]),
					at([hook, { ...mcp, line: 10 }, { ...auth, line: 11 }]),
				),
			),
		).toBe(
			[
				"- requestStack.1: mount mountAuth (backend/src/modules/Auth/handler.ts)",
				"+ requestStack.2: mount mountAuth (backend/src/modules/Auth/handler.ts)",
				"differences: 2 · added 1 · removed 1 · changed 0",
				"",
			].join("\n"),
		);
	});
});

describe("renderDiffText: a flow's steps", () => {
	const refund = (steps: Step[], version?: string): Manifest => ({
		version: 3,
		service: { name: "s", path: "" },
		layers: [{ kind: "layer", name: "modules", mayImport: [] }],
		clients: [],
		stores: [],
		modules: [
			{
				kind: "module",
				name: "Refund",
				path: "backend/src/modules/Refund",
				layer: "modules",
				pages: [],
				tables: [],
				entities: [],
				surfaces: [],
				flows: [
					{
						kind: "flow",
						name: "Refund.approval",
						module: "Refund",
						...(version === undefined ? {} : { version }),
						steps,
					},
				],
			},
		],
		unmanaged: { modules: [], files: [] },
	});
	const between = (a: Manifest, b: Manifest): DiffOutput => ({
		version: 1,
		a: { ref: "a", commit: null, manifest: a },
		b: { ref: "b", commit: null, manifest: b },
		differences: diffManifests(a, b),
	});
	const pays: Step = {
		kind: "branch",
		when: "approved",
		steps: [
			{
				kind: "step",
				name: "refund",
				steps: [
					{
						kind: "service",
						text: "inStep(refund, { id: input.id })",
						name: "refund",
						module: "Refund",
					},
				],
			},
		],
	};
	const timer: Step = {
		kind: "timer",
		name: "followUp",
		text: 'wait("followUp", deps.pause)',
	};

	test("a step that pays taken out of the flow: one line a step it held, its path on the flow's row and its kind and text", () => {
		expect(
			renderDiffText(between(refund([pays, timer]), refund([timer]))),
		).toBe(
			[
				'- modules.Refund.flows["Refund.approval"].steps.0: if approved',
				'- modules.Refund.flows["Refund.approval"].steps.0.steps.0: step refund',
				'- modules.Refund.flows["Refund.approval"].steps.0.steps.0.steps.0: service inStep(refund, { id: input.id })',
				"differences: 3 · added 0 · removed 3 · changed 0",
				"",
			].join("\n"),
		);
	});

	test("a flow's version raised: one line, its path on the flow's row and the two versions", () => {
		expect(
			renderDiffText(between(refund([timer], "1"), refund([timer], "2"))),
		).toBe(
			[
				'~ modules.Refund.flows["Refund.approval"].version: "1" -> "2"',
				"differences: 1 · added 0 · removed 0 · changed 1",
				"",
			].join("\n"),
		);
	});
});

describe("renderDiffText: an entity's facts", () => {
	const order = (facts: EntityFact[]): Manifest => ({
		version: 3,
		service: { name: "s", path: "" },
		layers: [{ kind: "layer", name: "modules", mayImport: [] }],
		clients: [],
		stores: [],
		modules: [
			{
				kind: "module",
				name: "Order",
				path: "backend/src/modules/Order",
				layer: "modules",
				pages: [],
				tables: [],
				entities: [
					{
						kind: "entity",
						name: "Order",
						module: "Order",
						history: true,
						facts,
						tables: [],
					},
				],
				surfaces: [],
			},
		],
		unmanaged: { modules: [], files: [] },
	});
	const between = (a: Manifest, b: Manifest): DiffOutput => ({
		version: 1,
		a: { ref: "a", commit: null, manifest: a },
		b: { ref: "b", commit: null, manifest: b },
		differences: diffManifests(a, b),
	});

	test("a fact added and one removed, a field added, one removed and one retyped, and a version raised: one line each, naming the fact and the field", () => {
		const id = { name: "id", type: "Schema.String" };
		expect(
			renderDiffText(
				between(
					order([
						{
							name: "OrderCreated",
							version: 1,
							fields: [
								id,
								{ name: "by", type: "Schema.String", optional: true },
							],
						},
						{ name: "OrderGone", version: 1, fields: [id] },
					]),
					order([
						{
							name: "OrderCreated",
							version: 2,
							fields: [
								{ name: "id", type: "Schema.Number" },
								{ name: "at", type: "Schema.String" },
							],
						},
						{ name: "OrderShipped", version: 1, fields: [id] },
					]),
				),
			),
		).toBe(
			[
				"+ modules.Order.entities.Order.facts.OrderCreated.fields.at",
				"- modules.Order.entities.Order.facts.OrderCreated.fields.by",
				'~ modules.Order.entities.Order.facts.OrderCreated.fields.id.type: "Schema.String" -> "Schema.Number"',
				"~ modules.Order.entities.Order.facts.OrderCreated.version: 1 -> 2",
				"- modules.Order.entities.Order.facts.OrderGone",
				"+ modules.Order.entities.Order.facts.OrderShipped",
				"differences: 6 · added 2 · removed 2 · changed 2",
				"",
			].join("\n"),
		);
	});

	test("a flow's input: a field added, removed or of another schema is one line naming it, and an input stated whole or of another kind one line", () => {
		const taking = (input?: Flow["input"]) => {
			const manifest = structuredClone(order([]));
			const [module] = manifest.modules;
			if (module === undefined) throw new Error("no module");
			module.flows = [
				{
					kind: "flow",
					name: "Order.f",
					module: module.name,
					...(input === undefined ? {} : { input }),
				},
			];
			return manifest;
		};
		const said = (a: Flow["input"], b: Flow["input"]) =>
			renderDiffText(between(taking(a), taking(b)))
				.split("\n")
				.slice(0, -2);
		const path = 'modules.Order.flows["Order.f"].input';
		const id = { id: "Schema.String" };
		const both = { ...id, country: "Schema.String" };
		expect(said(id, both)).toEqual([`+ ${path}.country: Schema.String`]);
		expect(said(both, id)).toEqual([`- ${path}.country: Schema.String`]);
		expect(said(id, { id: "Schema.Number" })).toEqual([
			`~ ${path}.id: Schema.String -> Schema.Number`,
		]);
		expect(said(undefined, both)).toEqual([
			`+ ${path}: { id: Schema.String, country: Schema.String }`,
		]);
		expect(said("Schema.Null", id)).toEqual([
			`~ ${path}: Schema.Null -> { id: Schema.String }`,
		]);
	});

	test("a mark added, dropped or whose another's, a fact's, an input's, a payload's and a table's, and whose a step is, is one line each", () => {
		const holding = (
			marks: FieldMarks | undefined,
			whose?: Whose,
		): Manifest => {
			const manifest = structuredClone(order([]));
			const [module] = manifest.modules;
			if (module === undefined) throw new Error("no module");
			const marked = marks === undefined ? {} : { marks };
			module.entities = [
				{
					kind: "entity",
					name: "Order",
					module: module.name,
					history: true,
					tables: [],
					facts: [{ name: "OrderCreated", ...marked }],
				},
			];
			module.flows = [
				{
					kind: "flow",
					name: "Order.f",
					module: module.name,
					...marked,
					waits: { told: { answer: "starter", ...marked } },
					steps: [
						{
							kind: "step",
							name: "a",
							steps: [],
							...(whose === undefined ? {} : { whose }),
						},
					],
				},
			];
			return manifest;
		};
		const said = (a: Manifest, b: Manifest) =>
			renderDiffText(between(a, b)).split("\n").slice(0, -2);
		const text = (whose: Whose): FieldMarks => ({
			"lines[].text": { mark: "personal", whose },
		});
		const at = 'marks["lines[].text"]';
		const flow = 'modules.Order.flows["Order.f"]';
		const places = [
			"modules.Order.entities.Order.facts.OrderCreated",
			flow,
			`${flow}.waits.told`,
		];
		const none = holding(undefined);
		const starters = holding(text({ of: "starter" }), { of: "starter" });
		const theirs = holding(text({ named: "by" }), { named: "input.by" });
		expect(said(none, starters)).toEqual([
			`+ ${places[0]}.${at}: personal, of the starter`,
			`+ ${places[1]}.${at}: personal, of the starter`,
			`+ ${flow}.steps.0.whose: personal, of the starter`,
			`+ ${places[2]}.${at}: personal, of the starter`,
		]);
		expect(said(starters, theirs)).toEqual([
			`~ ${places[0]}.${at}: personal, of the starter -> personal, of the person in by`,
			`~ ${places[1]}.${at}: personal, of the starter -> personal, of the person in by`,
			`~ ${flow}.steps.0.whose: personal, of the starter -> personal, of the person in input.by`,
			`~ ${places[2]}.${at}: personal, of the starter -> personal, of the person in by`,
		]);
		expect(said(theirs, none)).toHaveLength(4);
	});

	test("between two commits: marks added to fields as they are, one of another's, one dropped, and a field gone with its own", async () => {
		const { repo } = repository();
		cpSync(new URL("../../mapper/fixtures/facts/", import.meta.url), repo, {
			recursive: true,
		});
		const facts = (...fields: string[]) => {
			write(
				repo,
				"backend/src/modules/Order/facts.ts",
				`import { marksOf, person, personal } from "@psytogen/flow/personal";
import { Schema } from "effect";
export const Fact = Schema.Union([Schema.Struct({ type: Schema.Literal("Made"), ${fields.join(", ")} })]);
export const marks = marksOf(Fact);
`,
			);
			return commit(repo, fields.join());
		};
		const id = "id: Schema.String, to: Schema.String";
		const plain = facts(id, "text: Schema.String");
		const marked = facts(
			"id: Schema.String, to: person(Schema.String)",
			"text: personal(Schema.String)",
		);
		const moved = facts(
			"id: person(Schema.String), to: Schema.String",
			"text: personal(Schema.String)",
		);
		const lines = async (a: string, b: string) =>
			(await psytogen(repo, "diff", a, b, "--format", "text")).stdout
				.split("\n")
				.filter((l) => l.includes(".facts."))
				.map((l) => l.replace(/modules.*Made\./, "").trim());
		expect(await lines(plain, marked)).toEqual([
			"+ marks.text: personal, of the person in to",
			"+ marks.to: names the person",
		]);
		expect(await lines(marked, moved)).toEqual([
			"+ marks.id: names the person",
			"~ marks.text: personal, of the person in to -> personal, of the person in id",
			"- marks.to: names the person",
		]);
		expect(await lines(moved, facts("id: person(Schema.String)"))).toEqual([
			"- fields.text",
			"- fields.to",
			"- marks.text: personal, of the person in id",
		]);
	});

	test("a wait and an input's field named marks or whose are compared as any other", () => {
		const holding = (schema: string, answer?: "starter"): Manifest => {
			const manifest = structuredClone(order([]));
			const [module] = manifest.modules;
			if (module === undefined) throw new Error("no module");
			module.flows = [
				{
					kind: "flow",
					name: "Order.f",
					module: module.name,
					input: { mark: schema, of: schema },
					waits: answer === undefined ? {} : { marks: { answer } },
				},
			];
			return manifest;
		};
		const flow = 'modules.Order.flows["Order.f"]';
		expect(
			renderDiffText(between(holding("A"), holding("B", "starter")))
				.split("\n")
				.slice(0, -2),
		).toEqual([
			`~ ${flow}.input.mark: A -> B`,
			`~ ${flow}.input.of: A -> B`,
			`+ ${flow}.waits.marks`,
		]);
	});

	test("a flow's first or last migration, one more or one less, and one that crosses another way, each says from which version and how", () => {
		const stating = (
			migrations?: Record<string, "no-transform" | "transform">,
		) => {
			const manifest = structuredClone(order([]));
			const [module] = manifest.modules;
			if (module === undefined) throw new Error("no module");
			module.flows = [
				{
					kind: "flow",
					name: "Order.f",
					module: module.name,
					...(migrations === undefined ? {} : { migrations }),
				},
			];
			return manifest;
		};
		const first = (a: Manifest, b: Manifest) =>
			renderDiffText(between(a, b)).split("\n")[0];
		const path = 'modules.Order.flows["Order.f"].migrations';
		const [none, one, two] = [
			stating(),
			stating({ v1: "no-transform" }),
			stating({ v1: "no-transform", v2: "transform" }),
		];
		expect(first(none, one)).toBe(
			`+ ${path}: from v1 with no transform (a dry run checks its input)`,
		);
		expect(first(one, none)).toBe(
			`- ${path}: from v1 with no transform (a dry run checks its input)`,
		);
		expect(first(one, two)).toBe(`+ ${path}.v2: by a transform`);
		expect(first(two, one)).toBe(`- ${path}.v2: by a transform`);
		expect(first(one, stating({ v1: "transform" }))).toBe(
			`~ ${path}.v1: with no transform (a dry run checks its input) -> by a transform`,
		);
	});

	test("a version first read or no longer read prints its value", () => {
		const unread = order([{ name: "OrderCreated" }]);
		const read = order([{ name: "OrderCreated", version: 1 }]);
		const path = "modules.Order.entities.Order.facts.OrderCreated.version";
		expect(renderDiffText(between(unread, read)).split("\n")[0]).toBe(
			`+ ${path}: 1`,
		);
		expect(renderDiffText(between(read, unread)).split("\n")[0]).toBe(
			`- ${path}: 1`,
		);
	});
});

describe("renderDiffText: templates", () => {
	const H = (c: string) => c.repeat(64);
	type Template = NonNullable<Manifest["modules"][number]["templates"]>[number];
	const template = (name: string, more: Partial<Template> = {}): Template => ({
		kind: "template",
		name,
		module: "Mail",
		...more,
	});
	const manifest = (
		mail: Template[] | undefined,
		more: Partial<Manifest> = {},
	): Manifest => ({
		version: 3,
		service: { name: "s", path: "" },
		layers: [{ kind: "layer", name: "core", mayImport: [] }],
		clients: [],
		stores: [],
		modules: [
			{
				kind: "module",
				name: "Mail",
				path: "backend/src/modules/Mail",
				layer: "core",
				imports: [],
				pages: [],
				tables: [],
				entities: [],
				surfaces: [],
				...(mail === undefined ? {} : { templates: mail }),
			},
		],
		unmanaged: { modules: [], files: [] },
		...more,
	});
	const between = (a: Manifest, b: Manifest): DiffOutput => ({
		version: 1,
		a: { ref: "a", commit: null, manifest: a },
		b: { ref: "b", commit: null, manifest: b },
		differences: diffManifests(a, b),
	});

	test("the templates' differences apart, after the count line, which counts the rest: a template added or removed, one changed with its files in path order, one read on one side only; a templates list added whole is a line per template", () => {
		const a = manifest([
			template("receipt", {
				files: { "subject.txt": H("1"), "body.md": H("2") },
				hash: H("3"),
			}),
			template("welcome"),
		]);
		const b = manifest([
			template("invoice"),
			template("receipt", {
				files: { "body.md": H("4"), "new.txt": H("5") },
				hash: H("6"),
			}),
			template("welcome", { files: {}, hash: H("7") }),
		]);
		expect(renderDiffText(between(a, b))).toBe(
			[
				"differences: 0 · added 0 · removed 0 · changed 0",
				"templates: changed 2 · added 1 · removed 0",
				"+ Mail.invoice",
				"~ Mail.receipt: changed 1 · added 1 · removed 1",
				"  ~ body.md",
				"  + new.txt",
				"  - subject.txt",
				"~ Mail.welcome: read on one side only",
				"",
			].join("\n"),
		);
		const edge = {
			layers: [
				{ kind: "layer" as const, name: "core", mayImport: [] },
				{ kind: "layer" as const, name: "edge", mayImport: ["core"] },
			],
		};
		expect(
			renderDiffText(
				between(
					manifest(undefined),
					manifest([template("b"), template("a")], edge),
				),
			),
		).toBe(
			[
				"+ layers.edge",
				"differences: 1 · added 1 · removed 0 · changed 0",
				"templates: changed 0 · added 2 · removed 0",
				"+ Mail.a",
				"+ Mail.b",
				"",
			].join("\n"),
		);
		expect(
			renderDiffText(
				between(manifest([template("gone")]), manifest(undefined)),
			),
		).toBe(
			[
				"differences: 0 · added 0 · removed 0 · changed 0",
				"templates: changed 0 · added 0 · removed 1",
				"- Mail.gone",
				"",
			].join("\n"),
		);
	});

	test("no template difference: nothing of the block written, the text byte-equal to the lines and the count line alone", () => {
		const same = [template("receipt", { files: { a: H("1") }, hash: H("2") })];
		const edge = {
			layers: [
				{ kind: "layer" as const, name: "core", mayImport: [] },
				{ kind: "layer" as const, name: "edge", mayImport: ["core"] },
			],
		};
		expect(renderDiffText(between(manifest(same), manifest(same, edge)))).toBe(
			"+ layers.edge\ndifferences: 1 · added 1 · removed 0 · changed 0\n",
		);
		expect(
			renderDiffText(between(manifest(undefined), manifest(undefined))),
		).toBe("differences: 0 · added 0 · removed 0 · changed 0\n");
	});
	test("painted: the heading a label, each template and file line in its kind's tone, an indent never painted", () => {
		const a = manifest([
			template("receipt", {
				files: { "subject.txt": H("1"), "body.md": H("2") },
				hash: H("3"),
			}),
			template("welcome"),
			template("gone"),
		]);
		const b = manifest([
			template("invoice"),
			template("receipt", {
				files: { "body.md": H("4"), "new.txt": H("5") },
				hash: H("6"),
			}),
			template("welcome", { files: {}, hash: H("7") }),
		]);
		const paint: Painter = (text, tone) => `⟦${tone}⟧${text}⟦/⟧`;
		expect(renderDiffText(between(a, b), { paint })).toBe(
			[
				"⟦label⟧differences: 0 · added 0 · removed 0 · changed 0⟦/⟧",
				"⟦label⟧templates: changed 2 · added 1 · removed 1⟦/⟧",
				"⟦removed⟧- Mail.gone⟦/⟧",
				"⟦added⟧+ Mail.invoice⟦/⟧",
				"⟦changed⟧~ Mail.receipt: changed 1 · added 1 · removed 1⟦/⟧",
				"  ⟦changed⟧~ body.md⟦/⟧",
				"  ⟦added⟧+ new.txt⟦/⟧",
				"  ⟦removed⟧- subject.txt⟦/⟧",
				"⟦changed⟧~ Mail.welcome: read on one side only⟦/⟧",
				"",
			].join("\n"),
		);
	});
});

describe("exit 2, with one line on stderr naming what failed", () => {
	test("an unknown ref names it, and leaves no worktree behind", async () => {
		const { dir, repo } = repository();
		const a = commitA(repo);
		const before = readings(repo);
		const result = await psytogen(dir, "diff", "no-such-ref", a, "repo");
		expect(result.code).toBe(2);
		expect(result.stdout).toBe("");
		expect(result.stderr).toBe('psytogen: "no-such-ref" names no commit\n');
		expect(readings(repo)).toStrictEqual(before);
	}, 60_000);

	test("declarations older than the vocabulary the extractor reads name the ref", async () => {
		const { dir, repo } = repository();
		const a = commitA(repo);
		write(
			repo,
			"modules/orders/surfaces.ts",
			readFileSync(join(repo, "modules/orders/surfaces.ts"), "utf8").replace(
				'\tmodule: "Orders",\n',
				"",
			),
		);
		const old = commit(repo, "old");
		const result = await psytogen(dir, "diff", old, a, "repo");
		expect(result.code).toBe(2);
		expect(result.stdout).toBe("");
		expect(result.stderr.startsWith(`psytogen: ${old}: `)).toBe(true);
		expect(result.stderr.trimEnd().split("\n")).toHaveLength(1);
		expect(git(repo, "worktree", "list").trimEnd().split("\n")).toHaveLength(1);
	}, 60_000);

	test("a root outside any git repository", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-diff-test-"));
		made.push(dir);
		const result = await psytogen(dir, "diff", "HEAD", ":worktree", ".");
		expect(result.code).toBe(2);
		expect(result.stderr).toContain("is not inside a git repository");
		expect(result.stderr).not.toContain(dir);
	}, 60_000);

	const usage: [string, string[], string][] = [
		["one ref", ["diff", "HEAD"], "diff needs two refs"],
		[
			"a --reader that names no reader",
			["diff", "HEAD", ":worktree", "--reader", "nope"],
			"--reader must be one of none, fastify-trpc",
		],
		[
			"a bad --format",
			["diff", "HEAD", ":worktree", "--format", "yaml"],
			"--format",
		],
		[
			"a fourth argument",
			["diff", "a", "b", ".", "extra"],
			'unexpected argument "extra"',
		],
	];
	for (const [name, argv, says] of usage) {
		test(name, async () => {
			const result = await psytogen(tmpdir(), ...argv);
			expect(result.code).toBe(2);
			expect(result.stdout).toBe("");
			expect(result.stderr.trimEnd().split("\n")).toHaveLength(1);
			expect(result.stderr).toContain(says);
		});
	}
});

describe("renderDiffText: commands", () => {
	test("a command added and its needs changed are general lines by path; a command sighting a sighted command line", () => {
		const FILE = "packages/cli/src/commands/index.ts";
		const module = (
			commands: NonNullable<Manifest["modules"][number]["commands"]>,
		): Manifest => ({
			version: 3,
			service: { name: "s", path: "" },
			layers: [{ kind: "layer", name: "edge", mayImport: [] }],
			clients: [],
			stores: [],
			modules: [
				{
					kind: "module",
					name: "cli",
					path: "packages/cli/src",
					layer: "edge",
					pages: [],
					tables: [],
					entities: [],
					surfaces: [],
					commands,
				},
			],
			unmanaged: { modules: [], files: [] },
		});
		const trace = (needs: string[]) => ({
			kind: "command" as const,
			name: "trace",
			module: "cli",
			needs,
		});
		const a = module([trace(["DATABASE_URL"])]);
		const b = module([
			trace(["PORT"]),
			{ kind: "command", name: "add.module", module: "cli" },
		]);
		const check = (needs: string[]): CheckOutput => ({
			version: 1,
			options: {
				service: "",
				include: [],
				external: [],
				reader: "fastify-trpc",
			},
			report: {
				deviations: [],
				unresolved: [],
				undeclaredInUnmanaged: [],
				importsIntoUnmanaged: [],
				excused: [],
				unwritten: [],
			},
			sightings: [],
			reading: {
				pages: [],
				tables: [],
				unresolved: [],
				writes: [],
				commands: [{ kind: "command", name: "trace", file: FILE, needs }],
			},
			coverage: { managed: 0, total: 0, optedOut: 0, modules: [], clients: [] },
		});
		const output: DiffOutput = {
			version: 1,
			a: {
				ref: "a",
				commit: null,
				manifest: a,
				check: check(["DATABASE_URL"]),
			},
			b: { ref: "b", commit: null, manifest: b, check: check(["PORT"]) },
			differences: diffManifests(a, b),
			sightingDifferences: diffReadings(
				check(["DATABASE_URL"]),
				check(["PORT"]),
			),
		};
		expect(renderDiffText(output)).toBe(
			[
				'+ modules.cli.commands["add.module"]',
				"- modules.cli.commands.trace.needs.DATABASE_URL",
				"+ modules.cli.commands.trace.needs.PORT",
				"differences: 3 · added 2 · removed 1 · changed 0",
				`- sighted command trace ${FILE}`,
				`+ sighted command trace ${FILE}`,
				"sightings: added 1 · removed 1 · deviations 0 → 0",
				"",
			].join("\n"),
		);
	});
});

describe("renderDiffText: ports", () => {
	type Port = NonNullable<Manifest["modules"][number]["ports"]>[number];
	type Adapter = NonNullable<Port["adapters"]>[number];
	const adapter = (name: string, runs: string[]): Adapter => ({
		name,
		module: "Shop",
		file: `shop/${name}.ts`,
		runs,
	});
	const port = (name: string, adapters: Adapter[]): Port => ({
		kind: "port",
		name,
		module: "Shop",
		contract: `${name.toLowerCase()}Contract`,
		file: `shop/${name.toLowerCase()}.ts`,
		members: [],
		adapters,
	});
	const manifest = (...ports: Port[]): Manifest => ({
		version: 3,
		service: { name: "s", path: "" },
		layers: [{ kind: "layer", name: "core", mayImport: [] }],
		clients: [],
		stores: [],
		modules: [
			{
				kind: "module",
				name: "Shop",
				path: "shop",
				layer: "core",
				pages: [],
				tables: [],
				entities: [],
				surfaces: [],
				...(ports.length === 0 ? {} : { ports }),
			},
		],
		unmanaged: { modules: [], files: [] },
	});
	const between = (a: Manifest, b: Manifest): DiffOutput => ({
		version: 1,
		a: { ref: "a", commit: null, manifest: a },
		b: { ref: "b", commit: null, manifest: b },
		differences: diffManifests(a, b),
	});

	test("the ports block after the count line: ports: N counting the port and adapter lines, each port that differs by module and name, its own lines before its adapters'; with no check on a side, no mark line; no port difference, no block", () => {
		const a = manifest(
			port("Payments", [adapter("card", []), adapter("gone", [])]),
			port("Clock", []),
		);
		const b = manifest(
			port("Payments", [adapter("card", ["shop/card.test.ts"])]),
			port("Mailer", [adapter("quiet", [])]),
		);
		const text = renderDiffText(between(a, b));
		const lines = text.trimEnd().split("\n");
		const at = lines.findIndex((l) => l.startsWith("differences: "));
		expect(lines.slice(at + 1)).toEqual([
			"ports: 5",
			"  Clock (Shop)",
			"    - port",
			"  Mailer (Shop)",
			"    + port",
			"    + adapter quiet (Shop): uncontracted",
			"  Payments (Shop)",
			"    ~ adapter card (Shop): uncontracted -> contracted",
			"    - adapter gone (Shop)",
		]);
		const same = between(a, a);
		expect(renderDiffText(same)).toBe(
			"differences: 0 · added 0 · removed 0 · changed 0\n",
		);
	});

	test("psytogen diff on two commits of the ports fixture, the second running the card adapter through the contract: the count line, then ports: 1, Payments (Shop), the adapter's move and ports-contracted ✗ -> ✓; the page's Ports section holding the same lines", async () => {
		const { dir, repo } = repository();
		cpSync(
			fileURLToPath(new URL("../../mapper/fixtures/ports/", import.meta.url)),
			repo,
			{ recursive: true },
		);
		const a = commit(repo, "the ports fixture");
		const payments = "backend/src/modules/Shop/adapters/payments";
		write(
			repo,
			`${payments}/card/index.test.ts`,
			readFileSync(
				join(repo, payments, "fake/index.test.ts"),
				"utf8",
			).replaceAll("fake", "card"),
		);
		const b = commit(repo, "the card provider under contract");
		const result = await psytogen(
			dir,
			"diff",
			a,
			b,
			"repo",
			"--format",
			"text",
		);
		expect(result.stderr).toBe("");
		expect(result.code).toBe(0);
		const lines = result.stdout.trimEnd().split("\n");
		const at = lines.indexOf(
			"differences: 0 · added 0 · removed 0 · changed 0",
		);
		expect(at).toBe(0);
		expect(lines.slice(at + 1, at + 5)).toEqual([
			"ports: 1",
			"  Payments (Shop)",
			"    ~ adapter card (Shop): uncontracted -> contracted",
			"    ports-contracted ✗ -> ✓",
		]);
	});

	test("painted: ports: N a label, a port's heading ink, each port and adapter line in its kind's tone, an indent never painted", () => {
		const a = manifest(
			port("Payments", [adapter("card", []), adapter("gone", [])]),
			port("Clock", []),
		);
		const b = manifest(
			port("Payments", [adapter("card", ["shop/card.test.ts"])]),
			port("Mailer", [adapter("quiet", [])]),
		);
		const paint: Painter = (text, tone) => `⟦${tone}⟧${text}⟦/⟧`;
		expect(renderDiffText(between(a, b), { paint })).toBe(
			[
				"⟦label⟧differences: 0 · added 0 · removed 0 · changed 0⟦/⟧",
				"⟦label⟧ports: 5⟦/⟧",
				"  Clock (Shop)",
				"    ⟦removed⟧- port⟦/⟧",
				"  Mailer (Shop)",
				"    ⟦added⟧+ port⟦/⟧",
				"    ⟦added⟧+ adapter quiet (Shop): uncontracted⟦/⟧",
				"  Payments (Shop)",
				"    ⟦changed⟧~ adapter card (Shop): uncontracted -> contracted⟦/⟧",
				"    ⟦removed⟧- adapter gone (Shop)⟦/⟧",
				"",
			].join("\n"),
		);
	});
});

describe("diffLines", () => {
	const fixture = (name: string): DiffOutput =>
		JSON.parse(
			readFileSync(
				new URL(`../../mapper/src/fixtures/diff/${name}.json`, import.meta.url),
				"utf8",
			),
		) as DiffOutput;
	const H = (c: string) => c.repeat(64);
	type Module = Manifest["modules"][number];
	type Port = NonNullable<Module["ports"]>[number];
	type Template = NonNullable<Module["templates"]>[number];
	const module = (
		name: string,
		path: string,
		more: Partial<Module>,
	): Module => ({
		kind: "module",
		name,
		path,
		layer: "core",
		imports: [],
		pages: [],
		tables: [],
		entities: [],
		surfaces: [],
		...more,
	});
	const manifest = (more: Partial<Manifest>): Manifest => ({
		version: 3,
		service: { name: "s", path: "" },
		layers: [{ kind: "layer", name: "core", mayImport: [] }],
		clients: [],
		stores: [],
		modules: [],
		unmanaged: { modules: [], files: [] },
		...more,
	});
	const point = (name: string, more: Partial<EntryPoint> = {}): EntryPoint => ({
		kind: "entrypoint",
		name,
		file: "packages/lib/src/index.ts",
		values: [],
		types: [],
		...more,
	});
	const template = (name: string, more: Partial<Template> = {}): Template => ({
		kind: "template",
		name,
		module: "Mail",
		...more,
	});
	const port = (name: string, adapters: [string, string[]][]): Port => ({
		kind: "port",
		name,
		module: "Shop",
		contract: `${name.toLowerCase()}Contract`,
		file: `shop/${name.toLowerCase()}.ts`,
		members: [],
		adapters: adapters.map(([adapter, runs]) => ({
			name: adapter,
			module: "Shop",
			file: `shop/${adapter}.ts`,
			runs,
		})),
	});
	const blocks = (): DiffOutput => {
		const a = manifest({
			entryPoints: [
				point("@x/lib", { values: ["a"], types: ["T", "U"] }),
				point("@x/old"),
			],
			modules: [
				module("Mail", "mail", {
					templates: [
						template("gone"),
						template("receipt", {
							files: { "body.txt": H("1"), "subject.txt": H("2") },
							hash: H("3"),
						}),
					],
				}),
				module("Shop", "shop", {
					ports: [
						port("Clock", []),
						port("Payments", [
							["card", []],
							["gone", []],
						]),
					],
				}),
			],
		});
		const b = manifest({
			service: { name: "s-2", path: "" },
			entryPoints: [
				point("@x/lib", {
					file: "packages/lib/src/main.ts",
					values: ["a", "c"],
					types: ["T"],
				}),
				point("@x/new"),
			],
			modules: [
				module("Mail", "mail", {
					templates: [
						template("receipt", {
							files: { "body.txt": H("4"), "footer.txt": H("5") },
							hash: H("6"),
						}),
						template("welcome"),
					],
				}),
				module("Shop", "shop", {
					ports: [
						port("Payments", [
							["card", ["shop/card.test.ts"]],
							["new", []],
						]),
					],
				}),
			],
		});
		return {
			version: 1,
			a: { ref: "a", commit: null, manifest: a },
			b: { ref: "b", commit: null, manifest: b },
			differences: diffManifests(a, b),
		};
	};
	const joined = (lines: readonly DiffLine[], paint: Painter): string =>
		`${lines
			.map(({ indent, sign, text, tone }) => {
				const whole = sign === undefined ? text : `${sign} ${text}`;
				return `${indent ?? ""}${tone === undefined ? whole : paint(whole, tone)}`;
			})
			.join("\n")}\n`;
	const BLOCKS = [
		"differences",
		"flows",
		"entry points",
		"templates",
		"ports",
		"sightings",
		"access",
	] as const;

	test("on diff.json, diff-checked.json and an output built here with entry points, templates and ports: each line joined <indent><sign> <text>, plain and through a recording painter, is renderDiffText's text; no text opens with its own sign; the blocks in order; the count lines alone count, each a label with no sign; the general lines carry the general differences and the sighting lines the sighting differences, in order; a port line's indent, sign, text and tone, its heading none", () => {
		const recording: Painter = (text, tone) => `[${tone}]${text}[/${tone}]`;
		const outputs = [fixture("diff"), fixture("diff-checked"), blocks()];
		for (const output of outputs) {
			const lines = diffLines(output);
			expect(joined(lines, (text) => text)).toBe(renderDiffText(output));
			expect(joined(lines, recording)).toBe(
				renderDiffText(output, { paint: recording }),
			);
			for (const line of lines) {
				if (line.sign !== undefined)
					expect(line.text.startsWith(`${line.sign} `)).toBe(false);
				if (line.count === true) {
					expect(line.sign).toBeUndefined();
					expect(line.tone).toBe("label");
				}
			}
			const order = lines.map((line) => BLOCKS.indexOf(line.group));
			expect(order).not.toContain(-1);
			expect(order).toEqual([...order].sort((x, y) => x - y));
			const general = output.differences.filter(
				(d) =>
					d.path[0] !== "entryPoints" &&
					!(
						d.path[0] === "modules" &&
						(d.path[2] === "templates" || d.path[2] === "ports")
					),
			);
			expect(
				lines
					.filter((l) => l.group === "differences" && l.count === undefined)
					.map((l) => l.difference),
			).toEqual(general);
			expect(
				lines
					.filter((l) => l.group === "sightings" && l.count === undefined)
					.map((l) => l.sighting),
			).toEqual(output.sightingDifferences ?? []);
		}
		const counts = (output: DiffOutput) =>
			diffLines(output)
				.filter((l) => l.count === true)
				.map((l) => [l.group, l.text]);
		expect(counts(fixture("diff"))).toEqual([
			["differences", "differences: 12 · added 5 · removed 1 · changed 6"],
		]);
		expect(counts(fixture("diff-checked"))).toEqual([
			["differences", "differences: 3 · added 2 · removed 1 · changed 0"],
			["sightings", "sightings: added 8 · removed 4 · deviations 2 → 2"],
		]);
		expect(counts(blocks())).toEqual([
			["differences", "differences: 1 · added 0 · removed 0 · changed 1"],
			["entry points", "entry points: 5 · added 2 · removed 2 · changed 1"],
			["templates", "templates: changed 1 · added 1 · removed 1"],
			["ports", "ports: 4"],
		]);
		const built = diffLines(blocks());
		expect(
			built
				.filter((l) => l.group === "ports" && l.count === undefined)
				.map((l) => [l.indent, l.sign, l.text, l.tone]),
		).toEqual([
			["  ", undefined, "Clock (Shop)", undefined],
			["    ", "-", "port", "removed"],
			["  ", undefined, "Payments (Shop)", undefined],
			[
				"    ",
				"~",
				"adapter card (Shop): uncontracted -> contracted",
				"changed",
			],
			["    ", "-", "adapter gone (Shop)", "removed"],
			["    ", "+", "adapter new (Shop): uncontracted", "added"],
		]);
		for (const l of built.filter(
			(x) => x.group === "entry points" && x.count === undefined,
		))
			expect(l.difference?.path[0]).toBe("entryPoints");
		for (const l of built.filter(
			(x) => x.group === "templates" && x.indent === "  ",
		))
			expect(l.difference?.path.slice(0, 4)).toEqual([
				"modules",
				"Mail",
				"templates",
				"receipt",
			]);
	});
});

describe("leftovers and controls", () => {
	const GONE = 2 ** 31 - 2;
	const registered = (repo: string): string[] =>
		git(repo, "worktree", "list", "--porcelain")
			.split("\n")
			.filter((line) => line.startsWith("worktree "))
			.map((line) => realpathOf(line.slice("worktree ".length)));
	const realpathOf = (path: string): string => {
		try {
			return realpathSync(path);
		} catch {
			return path;
		}
	};
	const leftover = (
		name: string,
		record: object | string | undefined,
		repo: string,
		commit: string,
	): string => {
		const at = join(realpathSync(tmpdir()), `psytogen-diff-${name}`);
		mkdirSync(at);
		made.push(at);
		if (record !== undefined)
			writeFileSync(
				join(at, "run.json"),
				typeof record === "string" ? record : JSON.stringify(record),
			);
		git(repo, "worktree", "add", "-q", "--detach", join(at, "tree"), commit);
		return at;
	};

	test("a killed run's directory, its record naming this machine and a process that is gone, is removed by the next diff with its worktree, in the repository its record names; a live process's, a record of another machine, one that does not parse and none are left, and the tests' psytogen-diff-test-* untouched", async () => {
		const one = repository();
		const a = commitA(one.repo);
		const b = commitB(one.repo);
		const other = repository();
		write(other.repo, "README.md", "another repository\n");
		const c = commit(other.repo, "C");
		const host = hostname();
		const gone = leftover(
			"gone",
			{ host, pid: GONE, root: one.repo },
			one.repo,
			a,
		);
		const elsewhere = leftover(
			"elsewhere",
			{ host, pid: GONE, root: other.repo },
			other.repo,
			c,
		);
		const live = leftover(
			"live",
			{ host, pid: process.pid, root: one.repo },
			one.repo,
			a,
		);
		const away = leftover(
			"away",
			{ host: `${host}-another`, pid: GONE, root: one.repo },
			one.repo,
			a,
		);
		const torn = leftover("torn", '{ "host": ', one.repo, a);
		const none = leftover("none", undefined, one.repo, a);
		expect(registered(one.repo)).toHaveLength(6);
		expect(registered(other.repo)).toHaveLength(2);
		const result = await psytogen(one.dir, "diff", a, b, "repo");
		expect([result.code, result.stderr]).toEqual([0, ""]);
		expect(existsSync(gone)).toBe(false);
		expect(existsSync(elsewhere)).toBe(false);
		expect(registered(other.repo)).toEqual([realpathSync(other.repo)]);
		for (const kept of [live, away, torn, none]) {
			expect(existsSync(join(kept, "tree"))).toBe(true);
		}
		expect(registered(one.repo)[0]).toBe(realpathSync(one.repo));
		expect(registered(one.repo).slice(1).sort()).toEqual(
			[live, away, torn, none].map((at) => join(at, "tree")).sort(),
		);
		expect(existsSync(one.repo)).toBe(true);
		expect(existsSync(other.repo)).toBe(true);
		for (const kept of [live, away, torn, none])
			git(one.repo, "worktree", "remove", "--force", join(kept, "tree"));
	}, 60_000);

	test("git worktree prune runs only when the repository lists a missing psytogen-diff-<x>/tree: a missing registration of another name is kept by a diff, then pruned with one that is", async () => {
		const { dir, repo } = repository();
		const a = commitA(repo);
		const b = commitB(repo);
		const own = join(realpathSync(dir), "the-engineers-own");
		git(repo, "worktree", "add", "-q", "--detach", own, a);
		rmSync(own, { recursive: true, force: true });
		expect(registered(repo)).toContain(own);
		const first = await psytogen(dir, "diff", a, b, "repo");
		expect(first.code).toBe(0);
		expect(registered(repo)).toContain(own);
		const killed = leftover("pruned", undefined, repo, a);
		rmSync(killed, { recursive: true, force: true });
		expect(registered(repo)).toContain(join(killed, "tree"));
		const second = await psytogen(dir, "diff", a, b, "repo");
		expect(second.code).toBe(0);
		expect(registered(repo)).toEqual([realpathSync(repo)]);
	}, 60_000);

	test("a killed run's directory whose worktree its git is still checking out keeps its record when its removal fails, the sweep and the diff going on; the next diff removes it whole", async () => {
		const { dir, repo } = repository();
		const a = commitA(repo);
		const b = commitB(repo);
		const host = hostname();
		const busy = leftover("busy", { host, pid: GONE, root: repo }, repo, a);
		const gone = leftover("gone", { host, pid: GONE, root: repo }, repo, a);
		const tree = join(busy, "tree");
		git(repo, "worktree", "lock", "--reason", "initializing", tree);
		const stuck = join(tree, "stuck");
		mkdirSync(stuck);
		writeFileSync(join(stuck, "file"), "");
		chmodSync(stuck, 0o555);
		try {
			const first = await psytogen(dir, "diff", a, b, "repo");
			expect([first.code, first.stderr]).toEqual([0, ""]);
			expect(existsSync(gone)).toBe(false);
			expect(readdirSync(busy).sort()).toEqual(["run.json", "tree"]);
		} finally {
			chmodSync(stuck, 0o755);
		}
		git(repo, "worktree", "unlock", tree);
		const second = await psytogen(dir, "diff", a, b, "repo");
		expect([second.code, second.stderr]).toEqual([0, ""]);
		expect(existsSync(busy)).toBe(false);
		expect(registered(repo)).toEqual([realpathSync(repo)]);
	}, 60_000);

	test("text on a TTY: a file name holding a title-set, a screen-clear and a conceal sequence, C0 and C1, reaches the terminal cleaned, every line's text cleaned after diffLines and before the painter; piped and with --out, the name as it is", async () => {
		const { dir, repo } = repository();
		const a = commitA(repo);
		const EVIL = "\u001b]0;owned\u0007\u001b[2J\u009b2J\u001b[8m\u007f";
		write(repo, `src/${EVIL}.ts`, "export const x = 1;\n");
		const b = commit(repo, "B");
		const argv = ["diff", a, b, "repo", "--format", "text"];
		const piped = await psytogen(dir, ...argv);
		expect(piped.code).toBe(0);
		expect(piped.stdout).toContain(
			`+ deviation unmanaged-file src/${EVIL}.ts: no declaration covers it\n`,
		);
		let stdout = "";
		const code = await run(withRelease(argv), {
			stdout: { write: (text: string) => (stdout += text), isTTY: true },
			stderr: { write: () => true },
			cwd: dir,
			env: { COLORTERM: "truecolor" },
		});
		expect(code).toBe(0);
		expect(controlsOf(stdout)).toEqual([]);
		expect(withoutCodes(stdout)).toBe(
			piped.stdout
				.split("\n")
				.map((line) => clean(line))
				.join("\n"),
		);
		expect(withoutCodes(stdout)).toContain(
			`+ deviation unmanaged-file src/${clean(EVIL)}.ts: no declaration covers it\n`,
		);
		const out = join(dir, "diff.txt");
		const written = await run([...argv, "--out", out], {
			stdout: { write: () => true, isTTY: true },
			stderr: { write: () => true },
			cwd: dir,
			env: { COLORTERM: "truecolor" },
		});
		expect(written).toBe(0);
		expect(readFileSync(out, "utf8")).toBe(piped.stdout);
	}, 60_000);
});

function withoutCodes(text: string): string {
	return text
		.split("\u001b[")
		.map((part, i) => {
			if (i === 0) return part;
			const m = part.indexOf("m");
			return m !== -1 && /^[0-9;]*$/.test(part.slice(0, m))
				? part.slice(m + 1)
				: `\u001b[${part}`;
		})
		.join("");
}

function controlsOf(text: string): string[] {
	return [...withoutCodes(text)].filter((ch) => {
		const point = ch.codePointAt(0) ?? 0;
		return (
			(point <= 0x1f && point !== 0x0a) || (point >= 0x7f && point <= 0x9f)
		);
	});
}
