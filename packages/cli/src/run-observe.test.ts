import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CheckOutput } from "@psytogen/mapper";
import { afterEach, describe, expect, test, vi } from "vitest";
import "./commands/index.js";
import { run } from "./run.js";
import {
	CLEAN,
	oneLine,
	psytogen,
	READ_BY_NONE,
	REPO,
	withRelease,
} from "./run.support.js";

const _NONE = { calls: 0, unpriced: 0, credits: 0, input: 0, output: 0 };

vi.setConfig({ testTimeout: 30_000 });

const envScratches: string[] = [];
afterEach(() => {
	for (const dir of envScratches.splice(0))
		rmSync(dir, { recursive: true, force: true });
});
function envScratch(): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-env-"));
	envScratches.push(dir);
	return dir;
}

function envRoot(text?: string): string {
	const root = envScratch();
	if (text !== undefined) writeFileSync(join(root, ".env"), text);
	mkdirSync(join(root, "backend"));
	writeFileSync(
		join(root, "backend", "psytogen.ts"),
		'export const service = { name: "env", path: "backend" };\n',
	);
	return root;
}

const ENV_SECRETS = ["filesecret", "shellsecret", "flagsecret"];

describe("psytogen trace", () => {
	const UNREACHABLE = "postgres://u:secret@127.0.0.1:1/x";
	const USAGE_LINE =
		"trace needs a flow id: psytogen trace <flow id> [--out <file>] [--format otlp|json] [--database <url>]";

	async function traced(
		env: Record<string, string | undefined>,
		...argv: string[]
	) {
		return tracedIn(REPO, env, ...argv);
	}

	async function tracedIn(
		cwd: string,
		env: Record<string, string | undefined> | undefined,
		...argv: string[]
	) {
		let stdout = "";
		let stderr = "";
		const code = await run(withRelease(argv), {
			stdout: { write: (text: string) => (stdout += text) },
			stderr: { write: (text: string) => (stderr += text) },
			cwd,
			...(env === undefined ? {} : { env }),
		});
		return { code, stdout, stderr };
	}

	test("a usage error, exit 2, one line: no flow id, two, an option of another command, --database elsewhere, a format not otlp or json", async () => {
		for (const [argv, line] of [
			[["trace"], USAGE_LINE],
			[
				["trace", "a:1", "b:1"],
				'trace takes one flow id, got 2 ("a:1", "b:1"); quote an id that holds a space: psytogen trace <flow id> [--out <file>] [--format otlp|json] [--database <url>]',
			],
			[
				["trace", "Order.fulfil:an", "id", "--out", "t.json", "x"],
				'trace takes one flow id, got 3 ("Order.fulfil:an", "id", "x"); quote an id that holds a space: psytogen trace <flow id> [--out <file>] [--format otlp|json] [--database <url>]',
			],
			[
				["trace", "a:1", "--service", "backend"],
				"--service does not apply to trace; it applies to check, map, diff and view",
			],
			[
				["trace", "a:1", "--include", "x"],
				"--include does not apply to trace; it applies to check, map, diff and view",
			],
			[
				["trace", "a:1", "--external", "x"],
				"--external does not apply to trace; it applies to check, map, diff and view",
			],
			[
				["trace", "a:1", "--reader", "none"],
				"--reader does not apply to trace; it applies to check, map, diff and view",
			],
			[
				["trace", "a:1", "--dir", "x"],
				"--dir does not apply to trace; it applies to new",
			],
			[
				["trace", "a:1", "--no-auth"],
				"--no-auth does not apply to trace; it applies to new",
			],
			[
				["trace", "a:1", "--binding", "trpc"],
				"--binding does not apply to trace; it applies to add surface",
			],
			[
				["trace", "a:1", "--psytogen", "releases/0.1.0"],
				"--psytogen does not apply to trace; it applies to drift and new",
			],
			[
				["check", CLEAN, "--database", UNREACHABLE],
				"--database does not apply to check; it applies to trace, history, versions, end, resume, migrate, backfill, refold, reprice, plan and view",
			],
			[
				["map", CLEAN, "--database", UNREACHABLE],
				"--database does not apply to map; it applies to trace, history, versions, end, resume, migrate, backfill, refold, reprice, plan and view",
			],
			[
				["diff", "HEAD", ":worktree", "--database", UNREACHABLE],
				"--database does not apply to diff; it applies to trace, history, versions, end, resume, migrate, backfill, refold, reprice, plan and view",
			],
			[
				["new", "demo", "--database", UNREACHABLE],
				"--database does not apply to new; it applies to trace, history, versions, end, resume, migrate, backfill, refold, reprice, plan and view",
			],
			[
				["add", "module", "Order", "--database", UNREACHABLE],
				"--database does not apply to add module; it applies to trace, history, versions, end, resume, migrate, backfill, refold, reprice, plan and view",
			],
			[
				["trace", "a:1", "--format", "text", "--database", UNREACHABLE],
				'--format must be one of otlp, json, got "text"',
			],
		] as const) {
			const { code, stdout, stderr } = await traced({}, ...argv);
			expect(code).toBe(2);
			expect(stdout).toBe("");
			expect(stderr).toBe(`psytogen: ${line}\n`);
			expect(stderr).not.toContain("secret");
		}
	});

	test("no database, neither --database nor DATABASE_URL in the shell nor DATABASE_URL in the project root's .env: exit 2, one line naming the three: no .env, one without the key, one whose value is empty; an empty env, DATABASE_URL undefined and no env at all", async () => {
		const LINE =
			"psytogen: trace needs a database: --database <url>, DATABASE_URL in the shell, or DATABASE_URL in the project root's .env\n";
		for (const text of [undefined, "OTHER=1\n", "DATABASE_URL=\n"]) {
			const root = envRoot(text);
			for (const env of [{}, { DATABASE_URL: undefined }, undefined]) {
				for (const cwd of [root, join(root, "backend")]) {
					const { code, stdout, stderr } = await tracedIn(
						cwd,
						env,
						"trace",
						"a:1",
					);
					expect(code).toBe(2);
					expect(stdout).toBe("");
					expect(stderr).toBe(LINE);
				}
			}
		}
	});

	test("the project root's .env read when neither --database nor DATABASE_URL in the shell gives one: its URL read, from the root and from inside the service, by its port in the refusal; the shell's over it, the flag's over both; an empty DATABASE_URL in the shell reading the file; a psytogen.ts in the working directory that cannot be read refused in one line, psytogen: trace: …, and never read with --database or the shell's; no URL and no password in any line", async () => {
		const FILE = "postgres://f:filesecret@127.0.0.1:1/x";
		const SHELL = "postgres://s:shellsecret@127.0.0.1:2/x";
		const FLAG = "postgres://g:flagsecret@127.0.0.1:3/x";
		const root = envRoot(`export DATABASE_URL="${FILE}"\n`);
		for (const [cwd, env, flag, port] of [
			[root, {}, [], "127.0.0.1:1"],
			[join(root, "backend"), {}, [], "127.0.0.1:1"],
			[root, { DATABASE_URL: "" }, [], "127.0.0.1:1"],
			[root, { DATABASE_URL: SHELL }, [], "127.0.0.1:2"],
			[join(root, "backend"), { DATABASE_URL: SHELL }, [], "127.0.0.1:2"],
			[root, { DATABASE_URL: SHELL }, ["--database", FLAG], "127.0.0.1:3"],
			[root, {}, ["--database", FLAG], "127.0.0.1:3"],
		] as const) {
			const { code, stdout, stderr } = await tracedIn(
				cwd,
				env,
				"trace",
				"a:1",
				...flag,
			);
			expect(code).toBe(2);
			expect(stdout).toBe("");
			oneLine(stderr);
			expect(
				stderr.startsWith("psytogen: trace: cannot read the journal: "),
			).toBe(true);
			expect(stderr).toContain(port);
			for (const word of [...ENV_SECRETS, FILE, SHELL, FLAG])
				expect(stderr).not.toContain(word);
		}
		const broken = envRoot(`DATABASE_URL=${FILE}\n`);
		writeFileSync(
			join(broken, "backend", "psytogen.ts"),
			"this is not a declaration\n",
		);
		const refused = await tracedIn(join(broken, "backend"), {}, "trace", "a:1");
		expect(refused.code).toBe(2);
		expect(refused.stdout).toBe("");
		oneLine(refused.stderr);
		expect(refused.stderr.startsWith("psytogen: trace: ")).toBe(true);
		expect(refused.stderr).not.toContain("cannot read the journal");
		expect(refused.stderr).not.toContain("needs a database");
		for (const word of [...ENV_SECRETS, FILE]) {
			expect(refused.stderr).not.toContain(word);
		}
		for (const [env, flag, port] of [
			[{}, ["--database", FLAG], "127.0.0.1:3"],
			[{ DATABASE_URL: SHELL }, [], "127.0.0.1:2"],
		] as const) {
			const { code, stderr } = await tracedIn(
				join(broken, "backend"),
				env,
				"trace",
				"a:1",
				...flag,
			);
			expect(code).toBe(2);
			oneLine(stderr);
			expect(
				stderr.startsWith("psytogen: trace: cannot read the journal: "),
			).toBe(true);
			expect(stderr).toContain(port);
		}
	});

	test("an unreachable database, by --database and by DATABASE_URL: exit 2, one line naming the failure, the password and the URL never printed", async () => {
		for (const [env, argv] of [
			[{}, ["trace", "Order.fulfil:Order-1", "--database", UNREACHABLE]],
			[{ DATABASE_URL: UNREACHABLE }, ["trace", "Order.fulfil:Order-1"]],
			[
				{ DATABASE_URL: "postgres://elsewhere" },
				[
					"trace",
					"Order.fulfil:Order-1",
					"--format",
					"json",
					"--database",
					UNREACHABLE,
				],
			],
		] as const) {
			const { code, stdout, stderr } = await traced(env, ...argv);
			expect(code).toBe(2);
			expect(stdout).toBe("");
			oneLine(stderr);
			expect(
				stderr.startsWith("psytogen: trace: cannot read the journal: "),
			).toBe(true);
			expect(stderr).not.toContain("secret");
			expect(stderr).not.toContain(UNREACHABLE);
		}
	});
});

describe("psytogen history", () => {
	const UNREACHABLE = "postgres://u:secret@127.0.0.1:1/x";
	const USAGE_LINE =
		"history needs a flow id: psytogen history <flow id> [--from <next>] [--out <file>] [--by user:<id>] [--database <url>]";

	async function history(
		env: Record<string, string | undefined>,
		...argv: string[]
	) {
		let stdout = "";
		let stderr = "";
		const code = await run(withRelease(argv), {
			stdout: { write: (text: string) => (stdout += text) },
			stderr: { write: (text: string) => (stderr += text) },
			cwd: REPO,
			env,
		});
		return { code, stdout, stderr };
	}

	test("psytogen history --help prints the usage, exit 0", async () => {
		const { code, stdout, stderr } = await history({}, "history", "--help");
		expect(code).toBe(0);
		expect(stderr).toBe("");
		expect(stdout).toContain("psytogen history <flow id> [options]");
	});

	test("a usage error, exit 2, one line: no flow id, two, --format, an option of another command", async () => {
		for (const [argv, line] of [
			[["history"], USAGE_LINE],
			[
				["history", "a:1", "b:1"],
				'history takes one flow id, got 2 ("a:1", "b:1"); quote an id that holds a space: psytogen history <flow id> [--from <next>] [--out <file>] [--by user:<id>] [--database <url>]',
			],
			[
				["history", "a:1", "--format", "json"],
				"--format does not apply to history; it applies to check, map, diff, drift, trace, versions, resume, migrate, refold, reprice and plan",
			],
			[
				["history", "a:1", "--service", "backend"],
				"--service does not apply to history; it applies to check, map, diff and view",
			],
			[
				["history", "a:1", "--include", "x"],
				"--include does not apply to history; it applies to check, map, diff and view",
			],
			[
				["history", "a:1", "--external", "x"],
				"--external does not apply to history; it applies to check, map, diff and view",
			],
			[
				["history", "a:1", "--reader", "none"],
				"--reader does not apply to history; it applies to check, map, diff and view",
			],
			[
				["history", "a:1", "--dir", "x"],
				"--dir does not apply to history; it applies to new",
			],
			[
				["history", "a:1", "--no-auth"],
				"--no-auth does not apply to history; it applies to new",
			],
			[
				["history", "a:1", "--binding", "trpc"],
				"--binding does not apply to history; it applies to add surface",
			],
			[
				["history", "a:1", "--psytogen", "releases/0.1.0"],
				"--psytogen does not apply to history; it applies to drift and new",
			],
			[
				["history", "a:1", "--kept", "inline"],
				"--kept does not apply to history; it applies to add read-model",
			],
			[
				["history", "a:1", "--by", "agent:secret"],
				"history's --by must be a person's party id, user:<id>, recorded in the case as who recorded it: psytogen history <flow id> [--from <next>] [--out <file>] [--by user:<id>] [--database <url>]",
			],
			[
				["history", "a:1", "--from", "1:a:1", "--out", "x.json"],
				"history's --out writes the history whole from its first fact, so it takes no --from: psytogen history <flow id> [--from <next>] [--out <file>] [--by user:<id>] [--database <url>]",
			],
		] as const) {
			const { code, stdout, stderr } = await history({}, ...argv);
			expect(code).toBe(2);
			expect(stdout).toBe("");
			expect(stderr).toBe(`psytogen: ${line}\n`);
			expect(stderr).not.toContain("secret");
		}
	});

	test("no database, neither --database nor DATABASE_URL in the shell nor DATABASE_URL in the project root's .env: exit 2, one line naming the three; with the .env its URL read, from the root and from inside the service, the shell's over it", async () => {
		const LINE =
			"psytogen: history needs a database: --database <url>, DATABASE_URL in the shell, or DATABASE_URL in the project root's .env\n";
		async function historyIn(
			cwd: string,
			env: Record<string, string | undefined> | undefined,
		) {
			let stdout = "";
			let stderr = "";
			const code = await run(["history", "a:1"], {
				stdout: { write: (text: string) => (stdout += text) },
				stderr: { write: (text: string) => (stderr += text) },
				cwd,
				...(env === undefined ? {} : { env }),
			});
			return { code, stdout, stderr };
		}
		const empty = envRoot();
		for (const env of [{}, { DATABASE_URL: undefined }, undefined]) {
			expect(await historyIn(empty, env)).toEqual({
				code: 2,
				stdout: "",
				stderr: LINE,
			});
		}
		const root = envRoot(
			"DATABASE_URL='postgres://f:filesecret@127.0.0.1:1/x' # the scratch one\r\n",
		);
		for (const [cwd, env, port] of [
			[root, {}, "127.0.0.1:1"],
			[join(root, "backend"), {}, "127.0.0.1:1"],
			[
				root,
				{ DATABASE_URL: "postgres://s:shellsecret@127.0.0.1:2/x" },
				"127.0.0.1:2",
			],
		] as const) {
			const { code, stdout, stderr } = await historyIn(cwd, env);
			expect(code).toBe(2);
			expect(stdout).toBe("");
			oneLine(stderr);
			expect(
				stderr.startsWith("psytogen: history: cannot read the journal: "),
			).toBe(true);
			expect(stderr).toContain(port);
			for (const word of ENV_SECRETS) expect(stderr).not.toContain(word);
		}
	});

	test("an unreachable database, by --database and by DATABASE_URL: exit 2, one line naming the failure, the password and the URL never printed", async () => {
		for (const [env, argv] of [
			[{}, ["history", "Order.fulfil:Order-1", "--database", UNREACHABLE]],
			[{ DATABASE_URL: UNREACHABLE }, ["history", "Order.fulfil:Order-1"]],
			[
				{ DATABASE_URL: "postgres://elsewhere" },
				["history", "Order.fulfil:Order-1", "--database", UNREACHABLE],
			],
		] as const) {
			const { code, stdout, stderr } = await history(env, ...argv);
			expect(code).toBe(2);
			expect(stdout).toBe("");
			oneLine(stderr);
			expect(
				stderr.startsWith("psytogen: history: cannot read the journal: "),
			).toBe(true);
			expect(stderr).not.toContain("secret");
			expect(stderr).not.toContain(UNREACHABLE);
		}
	});
});

describe("--accept and --accept-run apply to eval alone", () => {
	test("--accept applies to eval alone", async () => {
		const result = await psytogen("check", ".", "--accept");
		expect(result.code).toBe(2);
		expect(result.stderr).toBe(
			"psytogen: --accept does not apply to check; it applies to eval\n",
		);
	});

	test("--accept-run applies to eval alone, and with :<point>, --change or --accept is refused; eval's help names it", async () => {
		const file =
			"flow.refund/2026-11-10T12-00-00-000Z--recorded--after-start--none.json";
		const other = await psytogen("check", CLEAN, "--accept-run", file);
		expect(other).toEqual({
			code: 2,
			stdout: "",
			stderr:
				"psytogen: --accept-run does not apply to check; it applies to eval\n",
		});
		for (const given of [
			["flow.refund:after-start"],
			["flow.refund", "--change", "none"],
			["flow.refund", "--accept"],
		]) {
			expect(await psytogen("eval", ...given, "--accept-run", file)).toEqual({
				code: 2,
				stdout: "",
				stderr:
					"psytogen: --accept-run takes the run's own case, point and change: give no /<case>, :<point>, --change or --accept\n",
			});
		}
		expect(await psytogen("eval", "refund", "--accept-run", file)).toEqual({
			code: 2,
			stdout: "",
			stderr:
				"psytogen: eval needs <Module>.<eval>[/<case>][:<point>]: psytogen eval <Module>.<eval>[/<case>][:<point>] [--change <name>] [--accept | --accept-run <file>] [root]\n",
		});
		const help = (await psytogen("eval", "--help")).stdout;
		expect(help).toContain(
			[
				"                                   a verdict differs from the committed one;",
				"                                   with --accept-run <file>, one finished run",
				"                                   written into the committed result",
			].join("\n"),
		);
		expect(help).toContain(
			[
				"                        written",
				"  --accept-run <file>   write one finished run into the committed result,",
				"                        running nothing: <file> as .psytogen/evals/ names it,",
				"                        <Module>.<eval>/<stamp>--<case>--<point>--<change>.json,",
				"                        its cell's entry alone; refused for a run not",
				"                        ended, failed or unreadable, another eval's, or a",
				"                        case, point or change the eval does not hold;",
				"                        never with /<case>, :<point>, --change or --accept",
				"  exit 0 each cell agrees or accepted; 1 one differs; 2 refused or unfinished",
			].join("\n"),
		);
	});
});

describe("psytogen versions and a fact's evolution in check", () => {
	const FIXTURE = "packages/mapper/fixtures/fact-evolution";
	const UNREACHABLE = "postgres://someone:secret@127.0.0.1:1/x";

	async function versions(
		env: Record<string, string | undefined>,
		...argv: string[]
	) {
		let stdout = "";
		let stderr = "";
		const code = await run(withRelease(argv), {
			stdout: { write: (text: string) => (stdout += text) },
			stderr: { write: (text: string) => (stderr += text) },
			cwd: REPO,
			env,
		});
		return { code, stdout, stderr };
	}

	test("versions with no database: exit 2, its one line; --format html, --out, --service and a second root refused; a refused connection, from --database or DATABASE_URL, exit 2, one line, the secret in neither stream; --database on check names versions", async () => {
		for (const env of [{}, { DATABASE_URL: undefined }, { DATABASE_URL: "" }]) {
			expect(await versions(env, "versions", FIXTURE)).toEqual({
				code: 2,
				stdout: "",
				stderr:
					"psytogen: versions needs a database: --database <url>, DATABASE_URL in the shell, or, where the project has a journal, DATABASE_URL in the project root's .env\n",
			});
		}
		for (const [argv, line] of [
			[
				["versions", FIXTURE, "--format", "html"],
				'--format must be one of text, json, got "html"',
			],
			[
				["versions", FIXTURE, "--out", "x.txt"],
				"--out does not apply to versions; it applies to check, map, diff, trace and history",
			],
			[
				["versions", FIXTURE, "--service", "backend"],
				"--service does not apply to versions; it applies to check, map, diff and view",
			],
			[["versions", FIXTURE, "extra"], 'unexpected argument "extra"'],
			[
				["check", FIXTURE, "--database", UNREACHABLE],
				"--database does not apply to check; it applies to trace, history, versions, end, resume, migrate, backfill, refold, reprice, plan and view",
			],
		] as const) {
			const { code, stdout, stderr } = await versions({}, ...argv);
			expect(code).toBe(2);
			expect(stdout).toBe("");
			expect(stderr).toBe(`psytogen: ${line}\n`);
		}
		for (const [env, argv] of [
			[{}, ["versions", FIXTURE, "--database", UNREACHABLE]],
			[{ DATABASE_URL: UNREACHABLE }, ["versions", FIXTURE]],
			[
				{ DATABASE_URL: UNREACHABLE },
				["versions", FIXTURE, "--format", "json"],
			],
		] as const) {
			const { code, stdout, stderr } = await versions(env, ...argv);
			expect(code).toBe(2);
			expect(stdout).toBe("");
			oneLine(stderr);
			expect(
				stderr.startsWith("psytogen: versions: cannot read the journal: "),
			).toBe(true);
			expect(`${stdout}${stderr}`).not.toContain("secret");
			expect(`${stdout}${stderr}`).not.toContain(UNREACHABLE);
		}
	});

	test("versions reads the project root's .env only where the mapped project has a journal: the table-reads fixture, whose schema maps facts, as a project of its own, its URL read from its root and from inside its service, the shell's over it; the fact-evolution fixture, which maps no schema, with a .env refused, its file not read; no password in any line", async () => {
		const LINE =
			"psytogen: versions needs a database: --database <url>, DATABASE_URL in the shell, or, where the project has a journal, DATABASE_URL in the project root's .env\n";
		const FILE = "postgres://f:filesecret@127.0.0.1:1/x";
		const journalled = envScratch();
		cpSync(join(REPO, "packages/mapper/fixtures/table-reads"), journalled, {
			recursive: true,
		});
		writeFileSync(join(journalled, ".env"), `DATABASE_URL=${FILE}\n`);
		for (const [root, env, port] of [
			[journalled, {}, "127.0.0.1:1"],
			[join(journalled, "backend"), {}, "127.0.0.1:1"],
			[
				journalled,
				{ DATABASE_URL: "postgres://s:shellsecret@127.0.0.1:2/x" },
				"127.0.0.1:2",
			],
		] as const) {
			const { code, stdout, stderr } = await versions(env, "versions", root);
			expect(code).toBe(2);
			expect(stdout).toBe("");
			oneLine(stderr);
			expect(
				stderr.startsWith("psytogen: versions: cannot read the journal: "),
			).toBe(true);
			expect(stderr).toContain(port);
			for (const word of ENV_SECRETS) expect(stderr).not.toContain(word);
		}
		const none = envScratch();
		cpSync(join(REPO, FIXTURE), none, { recursive: true });
		writeFileSync(join(none, ".env"), `DATABASE_URL=${FILE}\n`);
		expect(await versions({}, "versions", none)).toEqual({
			code: 2,
			stdout: "",
			stderr: LINE,
		});
	});

	test("check on the fixture fact-evolution, its reader none: exit 1, the upcaster-missing line, fact versions unrecorded: 1 naming Order.OrderCreated@2, no unread text; its JSON's evolution Order alone and report.unrecorded", async () => {
		const { code, stdout, stderr } = await psytogen("check", FIXTURE);
		expect(stderr).toBe("");
		expect(code).toBe(1);
		expect(stdout).toBe(
			[
				READ_BY_NONE,
				"deviations: 1",
				'  upcaster-missing backend/src/modules/Order/facts.ts: OrderCreated is at version 3 in versions, but upcast holds no "OrderCreated@2"; a OrderCreated recorded at version 2 cannot be read',
				"unresolved: 0",
				"unread text: 0",
				"undeclared in unmanaged code: 0",
				"access unread: 0",
				"imports into unmanaged code: 0",
				"excused writes: 0",
				"writes from unmanaged code: 0",
				"callers written in code: 0",
				"files taking the database client: 0",
				"read models unwritten: 0",
				"fact versions unrecorded: 1",
				"  Order.OrderCreated@2: no committed history records a fact of this version",
				"coverage: 4/4 = 1.0000",
				"coverage, opted-out files not counted: 4/4 = 1.0000",
				"",
			].join("\n"),
		);
		const json = await psytogen("check", FIXTURE, "--format", "json");
		expect(json.code).toBe(1);
		const parsed = JSON.parse(json.stdout) as CheckOutput;
		expect(parsed.reading).toBeNull();
		expect(parsed.evolution).toEqual([
			{
				module: "Order",
				file: "backend/src/modules/Order/facts.ts",
				versions: { OrderCreated: 3, OrderShipped: 2 },
				upcast: ["OrderCreated@1", "OrderShipped@1"],
			},
		]);
		expect(parsed.report.unrecorded).toEqual([
			{ module: "Order", fact: "OrderCreated", version: 2 },
		]);
	});
});
