import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type CheckOutput, FORMS, readFieldMessage } from "@psytogen/mapper";
import { describe, expect, test, vi } from "vitest";
import { clean } from "./ansi.js";
import {
	type Io,
	printer,
	run,
	terminalJson,
	terminalPage,
	terminalText,
} from "./run.js";
import {
	CLEAN,
	oneLine,
	psytogen,
	psytogenIn,
	READ_BY_NONE,
	REPO,
	tally,
	withRelease,
} from "./run.support.js";

vi.setConfig({ testTimeout: 30_000 });

const FULFIL = 'flow("Order.fulfil", () => undefined, { waits })';

describe("check and map on a TTY", () => {
	const FLOW_WAITS = "packages/mapper/fixtures/flow-waits";
	const PAGE_TOOLS = "packages/mapper/fixtures/page-tools";
	const ESC = "\x1b[";
	const END = `${ESC}0m`;
	const RED = (text: string) => `${ESC}1;38;2;230;77;77m${text}${END}`;
	const BLUE = (text: string) => `${ESC}38;2;111;155;245m${text}${END}`;
	const BOLD = (text: string) => `${ESC}1m${text}${END}`;
	const DIM = (text: string) => `${ESC}2m${text}${END}`;
	const DARK = { COLORTERM: "truecolor", COLORFGBG: "15;0" };

	async function onTty(env: Record<string, string>, ...argv: string[]) {
		let stdout = "";
		let stderr = "";
		const code = await run(withRelease(argv), {
			stdout: { write: (text: string) => (stdout += text), isTTY: true },
			stderr: { write: (text: string) => (stderr += text) },
			cwd: REPO,
			env,
		});
		return { code, stdout, stderr };
	}

	const stripped = (text: string): string =>
		text
			.split(ESC)
			.map((part, i) => (i === 0 ? part : part.slice(part.indexOf("m") + 1)))
			.join("");

	const codesOf = (text: string): number[] =>
		text
			.split(ESC)
			.slice(1)
			.flatMap((part) => {
				const params = part.slice(0, part.indexOf("m")).split(";").map(Number);
				const codes: number[] = [];
				for (let at = 0; at < params.length; at++) {
					const code = params[at] ?? 0;
					codes.push(code);
					if (code === 38 || code === 48) at += params[at + 1] === 2 ? 4 : 2;
				}
				return codes;
			});

	const isGround = (c: number) =>
		(c >= 40 && c <= 49) || (c >= 100 && c <= 107);
	const isColour = (c: number) => (c >= 30 && c <= 38) || (c >= 90 && c <= 97);

	test("check on a TTY under COLORTERM truecolor and COLORFGBG 15;0: the flow-waits fixture's head and each deviation bold red with ▲ first, each count's label dim and a count not 0 bold, coverage's label dim; a passing project's head the night blue ● and a dim label; the exit codes as piped; no background code; the codes and the marks taken out, the piped bytes", async () => {
		const argv = ["check", FLOW_WAITS, "--service", "backend"];
		const piped = await psytogen(...argv);
		const tty = await onTty(DARK, ...argv);
		expect(piped.code).toBe(1);
		expect([tty.code, tty.stderr]).toEqual([piped.code, piped.stderr]);
		const lines = tty.stdout.split("\n");
		expect(lines[0]).toBe(`${DIM("reader:")} fastify-trpc`);
		expect(lines[1]).toBe(RED("▲ deviations: 3"));
		expect(lines.slice(2, 5)).toEqual([
			`  ${RED(`▲ outside-the-form backend/src/modules/Order/flows/fulfil.ts: Order.fulfil: ${FULFIL}; write ${FORMS.flow}`)}`,
			`  ${RED('▲ wait-reserved backend/src/modules/Order/flows/pack.ts: flow Order.pack opens the wait "retry", which is reserved: a signal of it resumes a held flow')}`,
			`  ${RED('▲ wait-unlisted backend/src/modules/Order/flows/pack.ts: flow Order.pack opens the wait "review", which its waits do not list')}`,
		]);
		expect(lines[5]).toBe(`${DIM("unresolved:")} 0`);
		expect(lines[6]).toBe(`${DIM("unread text:")} 0`);
		expect(lines.slice(7, 17)).toEqual([
			`${DIM("undeclared in unmanaged code:")} 0`,
			`${DIM("access unread:")} 0`,
			`${DIM("imports into unmanaged code:")} 0`,
			`${DIM("excused writes:")} 0`,
			`${DIM("writes from unmanaged code:")} 0`,
			`${DIM("callers written in code:")} 0`,
			`${DIM("files taking the database client:")} 0`,
			`${DIM("read models unwritten:")} 0`,
			`${DIM("coverage:")} 7/8 = 0.8750`,
			`${DIM("coverage, opted-out files not counted:")} 7/8 = 0.8750`,
		]);
		expect(lines.slice(17)).toEqual([""]);
		expect(codesOf(tty.stdout).filter(isGround)).toEqual([]);
		expect(stripped(tty.stdout).replace(/^( *)[●▲] /gm, "$1")).toBe(
			piped.stdout,
		);
		const cleanPiped = await psytogen("check", CLEAN);
		const clean = await onTty(DARK, "check", CLEAN);
		expect([clean.code, cleanPiped.code]).toEqual([0, 0]);
		expect(clean.stdout.split("\n").slice(0, 2)).toEqual([
			`${DIM("reader:")} none · imports and layers checked, no other code read`,
			`${BLUE("●")} ${DIM("deviations:")} 0`,
		]);
		expect(codesOf(clean.stdout).filter(isGround)).toEqual([]);
		expect(stripped(clean.stdout).replace(/^( *)[●▲] /gm, "$1")).toBe(
			cleanPiped.stdout,
		);
	});

	test("check and map on a TTY under NO_COLOR: no colour code and no background code; the marks ● and ▲, bold and dim kept", async () => {
		const env = { NO_COLOR: "1", COLORTERM: "truecolor", COLORFGBG: "15;0" };
		const check = await onTty(env, "check", FLOW_WAITS, "--service", "backend");
		const map = await onTty(
			env,
			"map",
			FLOW_WAITS,
			"--service",
			"backend",
			"--format",
			"text",
		);
		for (const { stdout } of [check, map]) {
			const codes = codesOf(stdout);
			expect(codes.filter(isColour)).toEqual([]);
			expect(codes.filter(isGround)).toEqual([]);
			expect(codes).toContain(1);
			expect(codes).toContain(2);
		}
		expect(check.stdout.split("\n")[1]).toBe(BOLD("▲ deviations: 3"));
		expect(map.stdout).toContain(`● ${DIM("files-covered")}`);
		expect(map.stdout).toContain(BOLD("▲ flows-declared"));
	});

	test("on a TTY, --out and --format json and html write the plain bytes: check --out, check --format json, map --format text --out, map --format json and map --format html equal the piped runs, no escape anywhere", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-tty-out-"));
		try {
			const out = join(dir, "out");
			const map = ["map", PAGE_TOOLS, "--service", "backend", "--format"];
			for (const argv of [
				["check", FLOW_WAITS, "--service", "backend", "--out", out],
				[...map, "text", "--out", out],
				[...map, "html", "--out", out],
			]) {
				const piped = await psytogen(...argv);
				const plain = readFileSync(out, "utf8");
				rmSync(out);
				const tty = await onTty(DARK, ...argv);
				expect([tty.code, tty.stdout, tty.stderr]).toEqual([
					piped.code,
					piped.stdout,
					piped.stderr,
				]);
				expect(tty.stdout).toBe("");
				expect(readFileSync(out, "utf8")).toBe(plain);
				expect(plain).not.toContain("\x1b");
			}
			for (const argv of [
				["check", FLOW_WAITS, "--service", "backend", "--format", "json"],
				["map", PAGE_TOOLS, "--service", "backend", "--format", "json"],
				["map", PAGE_TOOLS, "--service", "backend", "--format", "html"],
			]) {
				const piped = await psytogen(...argv);
				const tty = await onTty(DARK, ...argv);
				expect([tty.code, tty.stdout, tty.stderr]).toEqual([
					piped.code,
					piped.stdout,
					piped.stderr,
				]);
				expect(tty.stdout).not.toContain("\x1b");
			}
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("map --format text on a TTY: the page-tools fixture's tables and site map, each line, its codes taken out and the marks put back, the plain line; a title bold, a header dim, a passing check's ● the night blue and its name dim, a failing check ▲ and its name bold red; each page of its client, whose code the reader did not read, declared and dim, none declared, not sighted", async () => {
		const argv = [
			"map",
			PAGE_TOOLS,
			"--service",
			"backend",
			"--format",
			"text",
		];
		const piped = await psytogen(...argv);
		const tty = await onTty(DARK, ...argv);
		expect([tty.code, tty.stderr]).toEqual([piped.code, piped.stderr]);
		expect(
			stripped(tty.stdout)
				.replaceAll("●", "✓")
				.replaceAll("▲", "✗")
				.replaceAll("○", "·")
				.split("\n"),
		).toEqual(piped.stdout.split("\n"));
		expect(tty.stdout).toContain(`${BOLD("Modules")}\n${DIM("module")} | `);
		expect(tty.stdout).toContain(`${BLUE("●")} ${DIM("declared")}, `);
		expect(tty.stdout).toContain(RED("▲ page-tools-resolved"));
		expect(tty.stdout).toContain(
			BOLD("client: web  ·  form spa  ·  layer client  ·  path client"),
		);
		expect(tty.stdout.split(`${DIM("declared")}\n`)).toHaveLength(5);
		expect(tty.stdout).not.toContain("not sighted");
		expect(codesOf(tty.stdout).filter(isGround)).toEqual([]);
	});
});

describe("project text on a TTY is cleaned; piped it is as read", () => {
	const TITLE = "\u001b]0;owned\u0007";
	const CLEAR = "\u001b[2J\u009b2J";
	const CONCEAL = "\u001b[8m\u007f";
	function hostile(): string {
		const root = mkdtempSync(join(tmpdir(), "psytogen-hostile-"));
		cpSync(join(REPO, "packages/mapper/fixtures/flow-waits"), root, {
			recursive: true,
		});
		const edit = (path: string, from: string, to: string) => {
			const text = readFileSync(join(root, path), "utf8");
			expect(text).toContain(from);
			writeFileSync(join(root, path), text.replace(from, to));
		};
		const flows = "backend/src/modules/Order/flows";
		writeFileSync(
			join(root, "backend/src/modules/Order/tool.ts"),
			[
				'import { tool } from "@psytogen/flow";',
				"declare const flag: boolean;",
				`export const t = tool({ name: "t", approval: flag /*${TITLE}*/ });`,
				"",
			].join("\n"),
		);
		renameSync(
			join(root, flows, "pack.ts"),
			join(root, flows, `pack${CLEAR}.ts`),
		);
		edit(
			`${flows}/pack${CLEAR}.ts`,
			'NAME = "Order.pack"',
			`NAME = "Order.pack${CONCEAL}"`,
		);
		edit(
			"backend/src/modules/Order/flows.ts",
			'name: "Order.pack"',
			`name: "Order.pack${CONCEAL}"`,
		);
		edit(
			"backend/psytogen.ts",
			'{ name: "trpc",',
			`{ name: "trpc${CONCEAL}\u009b8m",`,
		);
		return root;
	}

	async function at(
		cwd: string,
		tty: { stdout: boolean; stderr: boolean },
		env: Record<string, string>,
		...argv: string[]
	) {
		let stdout = "";
		let stderr = "";
		const code = await run(withRelease(argv), {
			stdout: { write: (text: string) => (stdout += text), isTTY: tty.stdout },
			stderr: { write: (text: string) => (stderr += text), isTTY: tty.stderr },
			cwd,
			env,
		});
		return { code, stdout, stderr };
	}
	const PIPE = { stdout: false, stderr: false };
	const TTY = { stdout: true, stderr: true };
	const DARK = { COLORTERM: "truecolor", COLORFGBG: "15;0" };

	const withoutCodes = (text: string): string =>
		text
			.split("\u001b[")
			.map((part, i) => {
				if (i === 0) return part;
				const m = part.indexOf("m");
				return m !== -1 && /^[0-9;]*$/.test(part.slice(0, m))
					? part.slice(m + 1)
					: `\u001b[${part}`;
			})
			.join("");
	const controlsOf = (text: string): string[] =>
		[...withoutCodes(text)].filter((ch) => {
			const point = ch.codePointAt(0) ?? 0;
			return (
				(point <= 0x1f && point !== 0x0a) || (point >= 0x7f && point <= 0x9f)
			);
		});
	const cleanedLines = (text: string): string =>
		text
			.split("\n")
			.map((line) => clean(line))
			.join("\n");
	const plainMarks = (text: string): string =>
		text.replaceAll("●", "✓").replaceAll("▲", "✗").replaceAll("○", "·");

	test("check on a TTY: no C0 or C1 control but its line feeds and the painter's codes; its unread text, a file's name and a declared name cleaned, each line the piped one cleaned; piped, the bytes as read", async () => {
		const root = hostile();
		try {
			const argv = ["check", ".", "--service", "backend"];
			const piped = await at(root, PIPE, DARK, ...argv);
			expect([piped.code, piped.stderr]).toEqual([1, ""]);
			expect(piped.stdout).toBe(
				[
					"reader: fastify-trpc",
					"deviations: 3",
					`  outside-the-form backend/src/modules/Order/flows/fulfil.ts: Order.fulfil: ${FULFIL}; write ${FORMS.flow}`,
					`  wait-reserved backend/src/modules/Order/flows/pack${CLEAR}.ts: flow Order.pack${CONCEAL} opens the wait "retry", which is reserved: a signal of it resumes a held flow`,
					`  wait-unlisted backend/src/modules/Order/flows/pack${CLEAR}.ts: flow Order.pack${CONCEAL} opens the wait "review", which its waits do not list`,
					"unresolved: 0",
					"unread text: 1",
					`  backend/src/modules/Order/tool.ts: an approval is written in place, approval: true or approval: false: tool({ name: "t", approval: flag /*${TITLE}*/ })`,
					"undeclared in unmanaged code: 0",
					"access unread: 0",
					"imports into unmanaged code: 0",
					"excused writes: 0",
					"writes from unmanaged code: 0",
					"callers written in code: 0",
					"files taking the database client: 0",
					"read models unwritten: 0",
					"coverage: 8/9 = 0.8889",
					"coverage, opted-out files not counted: 8/9 = 0.8889",
					"",
				].join("\n"),
			);
			const tty = await at(root, TTY, DARK, ...argv);
			expect([tty.code, tty.stderr]).toEqual([1, ""]);
			expect(controlsOf(tty.stdout)).toEqual([]);
			expect(withoutCodes(tty.stdout).replace(/^( *)[●▲] /gm, "$1")).toBe(
				cleanedLines(piped.stdout),
			);
			expect(withoutCodes(tty.stdout)).toContain(
				`flows/pack${clean(CLEAR)}.ts: flow Order.pack${clean(CONCEAL)} opens`,
			);
			const json = await at(root, TTY, DARK, ...argv, "--format", "json");
			const jsonPiped = await at(root, PIPE, DARK, ...argv, "--format", "json");
			expect([json.code, json.stderr]).toEqual([jsonPiped.code, ""]);
			expect(controlsOf(jsonPiped.stdout)).not.toEqual([]);
			expect(controlsOf(json.stdout)).toEqual([]);
			expect(json.stdout).toBe(terminalJson(jsonPiped.stdout));
			expect(JSON.parse(json.stdout)).toEqual(JSON.parse(jsonPiped.stdout));
			expect(json.stdout).toContain("\\u009b2J");
			const out = join(root, "check.txt");
			const written = await at(root, TTY, DARK, ...argv, "--out", out);
			expect([written.code, written.stdout]).toEqual([1, ""]);
			expect(readFileSync(out, "utf8")).toBe(piped.stdout);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test("map --format text on a TTY: an unmanaged module's name cleaned, each line the piped one cleaned, its marks put back; piped, the bytes as read", async () => {
		const root = hostile();
		try {
			const argv = ["map", ".", "--service", "backend", "--format", "text"];
			const piped = await at(root, PIPE, DARK, ...argv);
			expect([piped.code, piped.stderr]).toEqual([0, ""]);
			expect(piped.stdout).toContain(
				`module | trpc${CONCEAL}\u009b8m | backend/src/providers/procedures\n`,
			);
			const tty = await at(root, TTY, DARK, ...argv);
			expect([tty.code, tty.stderr]).toEqual([0, ""]);
			expect(controlsOf(tty.stdout)).toEqual([]);
			expect(plainMarks(withoutCodes(tty.stdout))).toBe(
				cleanedLines(piped.stdout),
			);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test("map --format html on a TTY: no control but its line feeds and tabs, the piped page with each other control U+FFFD; piped and --out, the data's bytes", async () => {
		const root = hostile();
		try {
			const argv = ["map", ".", "--service", "backend", "--format", "html"];
			const piped = await at(root, PIPE, DARK, ...argv);
			expect([piped.code, piped.stderr]).toEqual([0, ""]);
			expect(controlsOf(piped.stdout)).toContain("\u009b");
			const tty = await at(root, TTY, DARK, ...argv);
			expect([tty.code, tty.stderr]).toEqual([0, ""]);
			expect(controlsOf(tty.stdout).filter((ch) => ch !== "\t")).toEqual([]);
			expect(tty.stdout).toBe(terminalPage(piped.stdout));
			const out = join(root, "map.html");
			const written = await at(root, TTY, DARK, ...argv, "--out", out);
			expect([written.code, written.stdout]).toEqual([0, ""]);
			expect(controlsOf(readFileSync(out, "utf8"))).toContain("\u009b");
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test("what eval and view print, an act's line or a run's output: cleaned on a TTY, each line feed kept; piped, as given", () => {
		const text = `Order.fulfil:a${TITLE} under none: pass\nb\u202ec\n`;
		const written = (isTTY: boolean): string[] => {
			const out: string[] = [];
			const io = {
				cwd: "/",
				stdout: { isTTY, write: (said: string) => out.push(said) },
				stderr: { write: () => true },
			} as unknown as Io;
			printer(io)(text);
			return out;
		};
		expect(written(true)).toEqual([terminalText(text)]);
		expect(controlsOf(written(true).join(""))).toEqual([]);
		expect(written(false)).toEqual([text]);
	});

	test("terminalText cleans each line and keeps its line feeds; terminalJson escapes U+007F, the C1 controls and the unseen characters JSON.stringify leaves, the value read back the same", () => {
		expect(terminalText(`a${TITLE}\nb\u202ec\n`)).toBe(
			`${clean(`a${TITLE}`)}\nb⟨U+202E⟩c\n`,
		);
		const value = { [`k${CONCEAL}`]: [`v\u009b2J\u200b`, "\u0007 \t"] };
		const text = `${JSON.stringify(value, null, 2)}\n`;
		const shown = terminalJson(text);
		expect(shown).toBe(
			'{\n  "k\\u001b[8m\\u007f": [\n    "v\\u009b2J\\u200b",\n    "\\u0007 \\t"\n  ]\n}\n',
		);
		expect(JSON.parse(shown)).toEqual(value);
		expect(controlsOf(shown)).toEqual([]);
		expect(terminalJson('{"a": "plain é 😀"}')).toBe('{"a": "plain é 😀"}');
	});

	test("new and an add on a TTY: a directory or path holding an escape cleaned in each line they print, the next steps' cd among them; piped, as given", async () => {
		const parent = mkdtempSync(join(tmpdir(), "psytogen-hostile-new-"));
		try {
			const dir = `shop${CLEAR}`;
			const piped = await at(parent, PIPE, {}, "new", "shop", "--dir", dir);
			expect([piped.code, piped.stderr]).toEqual([0, ""]);
			expect(piped.stdout).toContain(dir);
			rmSync(join(parent, dir), { recursive: true, force: true });
			const tty = await at(parent, TTY, {}, "new", "shop", "--dir", dir);
			expect([tty.code, tty.stderr]).toEqual([0, ""]);
			expect(controlsOf(tty.stdout)).toEqual([]);
			expect(tty.stdout).toBe(cleanedLines(piped.stdout));
			const added = await at(
				join(parent, dir),
				TTY,
				{},
				"add",
				"module",
				"Order",
			);
			expect(added.code).toBe(0);
			expect(controlsOf(added.stdout)).toEqual([]);
		} finally {
			rmSync(parent, { recursive: true, force: true });
		}
	});

	test("a psytogen: line on stderr echoing an argument that holds an escape: cleaned when stderr is a TTY, as given when not", async () => {
		const typed = `frob${TITLE}${CLEAR}`;
		const onTty = await at(REPO, TTY, {}, typed);
		const piped = await at(REPO, PIPE, {}, typed);
		expect([onTty.code, piped.code]).toEqual([2, 2]);
		expect(piped.stderr).toBe(
			`psytogen: unknown command "${typed}"; try psytogen --help\n`,
		);
		expect(onTty.stderr).toBe(
			`psytogen: unknown command "${clean(typed)}"; try psytogen --help\n`,
		);
		const missing = `missing${CONCEAL}`;
		const refusedTty = await at(REPO, TTY, {}, "check", missing);
		const refusedPiped = await at(REPO, PIPE, {}, "check", missing);
		expect([refusedTty.code, refusedPiped.code]).toEqual([2, 2]);
		expect(refusedPiped.stderr).toContain(missing);
		expect(refusedTty.stderr).toBe(cleanedLines(refusedPiped.stderr));
		expect(controlsOf(refusedTty.stderr)).toEqual([]);
	});
});

describe("a declaration file that will not load is named", () => {
	test("check, map, versions, eval, trace and history in a directory whose psytogen.ts ends early: one line each, the file named relative to the working directory before the loader's message, exit 2; a root given from its parent names its path", async () => {
		const parent = mkdtempSync(join(tmpdir(), "psytogen-broken-"));
		try {
			const root = join(parent, "a");
			mkdirSync(root);
			writeFileSync(join(root, "psytogen.ts"), "export const service = {\n");
			const inDir = async (cwd: string, argv: readonly string[]) => {
				let stdout = "";
				let stderr = "";
				const code = await run(withRelease(argv), {
					stdout: { write: (text: string) => (stdout += text) },
					stderr: { write: (text: string) => (stderr += text) },
					cwd,
					env: {},
				});
				return { code, stdout, stderr };
			};
			for (const [cwd, argv, lead] of [
				[root, ["check"], "psytogen: psytogen.ts: "],
				[root, ["map", "--format", "text"], "psytogen: psytogen.ts: "],
				[root, ["versions"], "psytogen: psytogen.ts: "],
				[root, ["eval", "Order.ship"], "psytogen: psytogen.ts: "],
				[root, ["trace", "a:1"], "psytogen: trace: psytogen.ts: "],
				[root, ["history", "a:1"], "psytogen: history: psytogen.ts: "],
				[parent, ["check", "a"], "psytogen: a/psytogen.ts: "],
			] as const) {
				const { code, stdout, stderr } = await inDir(cwd, argv);
				expect(code).toBe(2);
				expect(stdout).toBe("");
				oneLine(stderr);
				expect(stderr.startsWith(lead)).toBe(true);
				expect(stderr.length).toBeGreaterThan(lead.length + 1);
			}
		} finally {
			rmSync(parent, { recursive: true, force: true });
		}
	});
});

describe("a generated project's broken declaration is named", () => {
	test("check and map from a generated layout's root whose backend/psytogen.ts ends early: one line each, psytogen: backend/psytogen.ts: before the loader's message, exit 2, the file named once", async () => {
		const root = mkdtempSync(join(tmpdir(), "psytogen-broken-generated-"));
		try {
			mkdirSync(join(root, "backend"));
			writeFileSync(
				join(root, "backend", "psytogen.ts"),
				"export const service = {\n",
			);
			for (const argv of [["check"], ["map", "--format", "text"]]) {
				let stdout = "";
				let stderr = "";
				const code = await run([...argv, "--service", "backend"], {
					stdout: { write: (text: string) => (stdout += text) },
					stderr: { write: (text: string) => (stderr += text) },
					cwd: root,
					env: {},
				});
				expect(code).toBe(2);
				expect(stdout).toBe("");
				oneLine(stderr);
				const lead = "psytogen: backend/psytogen.ts: ";
				expect(stderr.startsWith(lead)).toBe(true);
				expect(stderr.length).toBeGreaterThan(lead.length + 1);
				expect(stderr.indexOf("backend/psytogen.ts")).toBe(
					stderr.lastIndexOf("backend/psytogen.ts"),
				);
			}
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("the project's formatter", () => {
	const INSTALL = "; run pnpm install first and the name is taken";
	const LONG = "AVeryLongModuleNameIndeed";

	async function withProject(
		body: (cwd: string, project: string) => Promise<void>,
		...newArgs: string[]
	) {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-format-"));
		try {
			const made = await psytogenIn(cwd, "new", "demo", ...newArgs);
			expect(made.code, made.stderr).toBe(0);
			await body(cwd, join(cwd, "demo"));
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	}

	function fakeBiome(root: string, code = 0): string {
		const bin = join(root, "node_modules", ".bin");
		mkdirSync(bin, { recursive: true });
		const calls = join(root, "node_modules", "biome-calls.txt");
		writeFileSync(
			join(bin, "biome"),
			`#!/bin/sh\n{ pwd -P; for arg in "$@"; do printf '%s\\n' "$arg"; done; echo "--"; } >> "${calls}"\nexit ${code}\n`,
			{ mode: 0o755 },
		);
		return calls;
	}

	function callsOf(calls: string): { cwd: string; args: string[] }[] {
		if (!existsSync(calls)) return [];
		return readFileSync(calls, "utf8")
			.split("--\n")
			.filter((block) => block !== "")
			.map((block) => {
				const [cwd = "", ...args] = block.trimEnd().split("\n");
				return { cwd, args };
			});
	}

	function files(dir: string): Map<string, string> {
		const out = new Map<string, string>();
		const walk = (at: string, prefix: string) => {
			for (const entry of readdirSync(at, { withFileTypes: true })) {
				if (entry.name === "node_modules") continue;
				const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
				if (entry.isDirectory()) walk(join(at, entry.name), path);
				else out.set(path, readFileSync(join(at, entry.name), "utf8"));
			}
		};
		walk(dir, "");
		return out;
	}

	function touched(
		before: Map<string, string>,
		after: Map<string, string>,
	): string[] {
		return [...after]
			.filter(([path, text]) => before.get(path) !== text)
			.map(([path]) => path)
			.filter((path) => /\.(?:[cm]?[jt]sx?|jsonc?|css)$/.test(path))
			.sort();
	}

	const ARGS = [
		"check",
		"--write",
		"--linter-enabled=false",
		"--no-errors-on-unmatched",
	];

	test("installed: add module, add entity, then add flow, each formats the files it created or inserted into, of the kinds Biome reads, from the root, its output as before; a second run writes nothing and formats nothing; a Biome above the root is not the project's", async () => {
		await withProject(async (cwd, project) => {
			const above = fakeBiome(cwd);
			const calls = fakeBiome(project);
			let before = files(project);
			const module = await psytogenIn(cwd, "add", "module", "Order", "demo");
			expect(module).toEqual({
				code: 0,
				stdout: tally("written N · skipped 0\n"),
				stderr: "",
			});
			let after = files(project);
			expect(callsOf(calls)).toEqual([
				{
					cwd: realpathSync(project),
					args: [...ARGS, ...touched(before, after)],
				},
			]);
			before = after;
			const entity = await psytogenIn(cwd, "add", "entity", "Order", "demo");
			expect(entity.code, entity.stderr).toBe(0);
			after = files(project);
			expect(callsOf(calls)[1]?.args).toEqual([
				...ARGS,
				...touched(before, after),
			]);
			before = after;
			const flow = await psytogenIn(cwd, "add", "flow", "Order.fulfil", "demo");
			expect(flow.code, flow.stderr).toBe(0);
			expect(flow.stdout).not.toContain("not formatted");
			after = files(project);
			const formatted = touched(before, after);
			expect(formatted).not.toContain("backend/package.json");
			expect(formatted).toContain("backend/src/modules/Order/flows/fulfil.ts");
			expect(after.get("CLAUDE.md")).not.toBe(before.get("CLAUDE.md"));
			expect(callsOf(calls)[2]?.args).toEqual([...ARGS, ...formatted]);
			expect(callsOf(calls)[2]?.args).not.toContain("CLAUDE.md");
			const again = await psytogenIn(
				cwd,
				"add",
				"flow",
				"Order.fulfil",
				"demo",
			);
			expect(again.stdout.startsWith("written 0 · ")).toBe(true);
			expect(callsOf(calls)).toHaveLength(3);
			expect(callsOf(above)).toEqual([]);
		});
	});

	test("from inside backend/, the project's Biome at its root: a module of 25 characters taken and formatted there, as from the root", async () => {
		await withProject(async (_cwd, project) => {
			const calls = fakeBiome(project);
			const scope = join(project, "backend", "node_modules", "@psytogen");
			mkdirSync(scope, { recursive: true });
			symlinkSync(join(REPO, "packages/mapper"), join(scope, "mapper"), "dir");
			const before = files(project);
			const result = await psytogenIn(
				join(project, "backend"),
				"add",
				"module",
				LONG,
			);
			expect(result).toEqual({
				code: 0,
				stdout: tally("written N · skipped 0\n"),
				stderr: "",
			});
			expect(callsOf(calls)).toEqual([
				{
					cwd: realpathSync(project),
					args: [...ARGS, ...touched(before, files(project))],
				},
			]);
		});
	});

	test("Biome failing: one line, not formatted: run pnpm exec biome check --write <files>, after the others, exit 0, the files written", async () => {
		await withProject(async (cwd, project) => {
			const calls = fakeBiome(project, 1);
			const before = files(project);
			const result = await psytogenIn(cwd, "add", "module", "Order", "demo");
			const formatted = touched(before, files(project));
			expect(result).toEqual({
				code: 0,
				stdout: tally(
					`written N · skipped 0\nnot formatted: run pnpm exec biome check --write ${formatted.join(" ")}\n`,
				),
				stderr: "",
			});
			expect(callsOf(calls)).toHaveLength(1);
			expect(
				existsSync(join(project, "backend/src/modules/Order/module.ts")),
			).toBe(true);
		});
	});

	test("new --client formats what it wrote with the project's own Biome; new into a directory with none runs none, nor a Biome above it", async () => {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-format-"));
		try {
			const client = fakeBiome(join(cwd, "demo"));
			const made = await psytogenIn(
				cwd,
				"new",
				"demo",
				"--client",
				"web",
				"--kind",
				"spa",
				"--base",
				"/",
			);
			expect(made.code, made.stderr).toBe(0);
			expect(made.stdout).not.toContain("not formatted");
			const [call, ...more] = callsOf(client);
			expect(more).toEqual([]);
			expect(call?.args.slice(0, ARGS.length)).toEqual(ARGS);
			const passed = call?.args.slice(ARGS.length) ?? [];
			expect(passed).toEqual(touched(new Map(), files(join(cwd, "demo"))));
			expect(passed).toContain("backend/src/paths/web.ts");
			expect(passed).toContain("backend/psytogen.ts");
			const above = fakeBiome(cwd);
			const plain = await psytogenIn(cwd, "new", "bare");
			expect(plain.code, plain.stderr).toBe(0);
			expect(callsOf(above)).toEqual([]);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});

	test("new <name> --dir . on a project whose Biome is installed hands Biome the files it wrote, of the kinds it reads; with Biome failing, one line not formatted, exit 0", async () => {
		for (const code of [0, 1]) {
			const cwd = mkdtempSync(join(tmpdir(), "psytogen-format-"));
			try {
				writeFileSync(join(cwd, "package.json"), '{ "name": "demo" }\n');
				const calls = fakeBiome(cwd, code);
				const before = files(cwd);
				const adopted = await psytogenIn(cwd, "new", "demo", "--dir", ".");
				const formatted = touched(before, files(cwd));
				expect(formatted).toContain("backend/psytogen.ts");
				expect(formatted).not.toContain("package.json");
				expect(adopted.code, adopted.stderr).toBe(0);
				expect(adopted.stdout).toMatch(/^written \d+ · skipped \d+\n/);
				expect(callsOf(calls)).toEqual([
					{ cwd: realpathSync(cwd), args: [...ARGS, ...formatted] },
				]);
				expect(
					adopted.stdout.endsWith(
						code === 0
							? "  package.json\n"
							: `not formatted: run pnpm exec biome check --write ${formatted.join(" ")}\n`,
					),
				).toBe(true);
			} finally {
				rmSync(cwd, { recursive: true, force: true });
			}
		}
	});

	test(`before the install, each command taking a module refuses one of 25 characters with the limit's line ending "${INSTALL.slice(2)}", nothing written`, async () => {
		await withProject(
			async (cwd, project) => {
				const before = files(project);
				for (const argv of [
					["add", "module", LONG],
					["add", "entity", LONG],
					["add", "flow", `${LONG}.ship`],
					["add", "agent-type", `${LONG}.assist`],
					["add", "eval", `${LONG}.ship`],
					[
						"add",
						"read-model",
						`${LONG}.totals`,
						"--from",
						LONG,
						"--kept",
						"after",
					],
					["add", "surface", `${LONG}.list`, "--binding", "trpc"],
					[
						"add",
						"page",
						"chat",
						"--path",
						"/chat/:id",
						"--streams",
						`${LONG}.ship`,
						"--render",
						"client",
					],
					["add", "seo", LONG],
					["add", "surface", `${LONG}.hello`, "--binding", "command"],
					["add", "corpus", LONG],
				]) {
					const result = await psytogenIn(cwd, ...argv, "demo");
					expect([argv.join(" "), result.code], result.stderr).toEqual([
						argv.join(" "),
						2,
					]);
					expect(result.stdout).toBe("");
					expect(result.stderr).toMatch(
						new RegExp(
							`^psytogen: (--streams ${LONG}\\.ship: )?the module name "${LONG}" is longer than 16 characters: its entity's decide\\.ts would pass the project's 80 columns, which its lint refuses; run pnpm install first and the name is taken\\n$`,
						),
					);
				}
				expect(files(project)).toEqual(before);
			},
			"--client",
			"web",
			"--kind",
			"ssr",
			"--base",
			"/",
		);
	});

	test("installed, the limits lifted: a module of 25 taken by every command taking one, each exit 0, and a flow of 40, a surface of 40, a page of 23 and read models of 2 and 30 characters", async () => {
		await withProject(
			async (cwd, project) => {
				const calls = fakeBiome(project);
				const flow = `f${"x".repeat(39)}`;
				for (const argv of [
					["add", "module", LONG],
					["add", "entity", LONG],
					["add", "flow", `${LONG}.${flow}`],
					["add", "agent"],
					["add", "agent-type", `${LONG}.k${"x".repeat(39)}`],
					["add", "eval", `${LONG}.${flow}`],
					[
						"add",
						"read-model",
						`${LONG}.or`,
						"--from",
						LONG,
						"--kept",
						"after",
					],
					[
						...["add", "read-model", `${LONG}.orderSummaryByCustomerAndRegion`],
						...["--from", LONG, "--kept", "inline"],
					],
					["add", "surface", `${LONG}.s${"x".repeat(39)}`, "--binding", "trpc"],
					[
						...[
							"add",
							"page",
							"aVeryLongPageNameIndeed",
							"--path",
							"/chat/:id",
						],
						...["--streams", `${LONG}.${flow}`, "--render", "client"],
					],
					["add", "seo", LONG],
					["add", "surface", `${LONG}.hello`, "--binding", "command"],
					[
						"add",
						"corpus",
						`${LONG}Corpus`,
						...["--read", "owner", "--write", "signed-in"],
					],
				]) {
					const result = await psytogenIn(cwd, ...argv, "demo");
					expect([argv.join(" "), result.code], result.stderr).toEqual([
						argv.join(" "),
						0,
					]);
					expect(result.stdout).not.toContain("not formatted");
				}
				expect(callsOf(calls)).toHaveLength(13);
				expect(
					existsSync(
						join(project, `backend/src/modules/${LONG}/flows/${flow}.ts`),
					),
				).toBe(true);
			},
			"--client",
			"web",
			"--kind",
			"ssr",
			"--base",
			"/",
		);
	});
});

describe("the check is never silent", () => {
	async function inProject(body: (dir: string) => Promise<void>) {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-never-silent-"));
		try {
			for (const argv of [
				["new", "demo", "--dir", "."],
				["add", "module", "Order"],
				["add", "entity", "Order"],
				["add", "surface", "Order.list", "--binding", "trpc"],
			]) {
				expect((await psytogenIn(dir, ...argv)).code, argv.join(" ")).toBe(0);
			}
			mkdirSync(join(dir, "node_modules", "@psytogen"), { recursive: true });
			symlinkSync(
				join(REPO, "packages/mapper"),
				join(dir, "node_modules", "@psytogen", "mapper"),
			);
			await body(dir);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	}

	test("settings with no reader make check, map and diff exit 2 with one line naming psytogen.ts and the two readers; --reader none runs and names none first", async () => {
		await inProject(async (dir) => {
			const declaration = join(dir, "backend/psytogen.ts");
			const text = readFileSync(declaration, "utf8");
			writeFileSync(
				declaration,
				text.replace('\treader: "fastify-trpc",\n', ""),
			);
			const line =
				'backend/psytogen.ts: its settings state no reader, and backend/package.json lists fastify among its dependencies; state reader: "fastify-trpc" or "none" there, or give --reader';
			for (const [argv, refusal] of [
				[["check"], line],
				[["map"], line],
				[["diff", ":worktree", ":worktree"], `:worktree: ${line}`],
			] as const) {
				const refused = await psytogenIn(dir, ...argv);
				expect([refused.code, refused.stdout], argv.join(" ")).toEqual([2, ""]);
				expect(refused.stderr).toBe(`psytogen: ${refusal}\n`);
			}
			const none = await psytogenIn(dir, "check", "--reader", "none");
			expect(none.code).toBe(0);
			expect(none.stdout.split("\n")[0]).toBe(READ_BY_NONE);
			const json = await psytogenIn(
				dir,
				"check",
				"--reader",
				"none",
				"--format",
				"json",
			);
			expect(json.code).toBe(0);
			const parsed = JSON.parse(json.stdout) as CheckOutput;
			expect(parsed.options.reader).toBe("none");
			writeFileSync(
				declaration,
				text.replace('reader: "fastify-trpc"', 'reader: "none"'),
			);
			const stated = await psytogenIn(dir, "check");
			expect([stated.code, stated.stdout.split("\n")[0]]).toEqual([
				0,
				READ_BY_NONE,
			]);
		});
	});
});

describe("a surface's reads stated in a declaration", () => {
	test("check, map and diff each exit 2, stdout empty, one line naming surfaces.ts and the reads it states; removed by hand, check exits 0", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-surface-reads-"));
		try {
			for (const argv of [
				["new", "demo", "--dir", "."],
				["add", "module", "Order"],
				["add", "entity", "Order"],
				["add", "surface", "Order.list", "--binding", "trpc"],
			]) {
				expect((await psytogenIn(dir, ...argv)).code, argv.join(" ")).toBe(0);
			}
			mkdirSync(join(dir, "node_modules", "@psytogen"), { recursive: true });
			symlinkSync(
				join(REPO, "packages/mapper"),
				join(dir, "node_modules", "@psytogen", "mapper"),
			);
			const file = "backend/src/modules/Order/surfaces.ts";
			const declared = readFileSync(join(dir, file), "utf8");
			const stated = declared.replace(
				'\tname: "order.list",\n\tmodule: "Order",\n',
				'\tname: "order.list",\n\tmodule: "Order",\n\treads: ["Order"],\n',
			);
			expect(stated).not.toBe(declared);
			writeFileSync(join(dir, file), stated);
			const line = `${file}: ${readFieldMessage("surface", "order.list", "reads")}`;
			for (const [argv, refusal] of [
				[["check"], line],
				[["map"], line],
				[["diff", ":worktree", ":worktree"], `:worktree: ${line}`],
			] as const) {
				const refused = await psytogenIn(dir, ...argv);
				expect(
					[refused.code, refused.stdout, refused.stderr],
					argv.join(" "),
				).toEqual([2, "", `psytogen: ${refusal}\n`]);
			}
			writeFileSync(join(dir, file), declared);
			expect((await psytogenIn(dir, "check")).code).toBe(0);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
