import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { templateDirectory } from "@psytogen/generator";
import { afterEach, describe, expect, test } from "vitest";
import { BRIEF_STATES, cellsOf, frontMatterOf, writtenBoard } from "./board.js";
import { referenceText } from "./reference.js";
import { run } from "./run.js";

const BOARD = readFileSync(
	join(templateDirectory("project"), "docs", "briefs", "README.md"),
	"utf8",
);

const COLUMNS = [
	"area",
	"type",
	"priority",
	"status",
	"responsible",
	"working",
	"outcome",
	"from",
	"identities",
	"notes",
];

const brief = (fields: string, title = "# A thing is true") =>
	`---\n${fields}\n---\n\n${title}\n`;

function written(files: Record<string, string>, board = BOARD): string {
	const result = writtenBoard(board, Object.keys(files), (name) => {
		const text = files[name];
		if (text === undefined) throw new Error(`read ${name}`);
		return text;
	});
	if (!result.ok) throw new Error(result.problems.join("\n"));
	return result.text;
}

function problemsOf(files: Record<string, string>): readonly string[] {
	const result = writtenBoard(BOARD, Object.keys(files), (name) => {
		return files[name] ?? "";
	});
	return result.ok ? [] : result.problems;
}

function rowsOf(board: string, heading = "## Status board"): string[][] {
	const lines = board.split("\n");
	const at = lines.indexOf(heading);
	const header = lines.findIndex((line, i) => i > at && line.startsWith("|"));
	const rows: string[][] = [];
	for (let i = header + 2; lines[i]?.startsWith("|") === true; i++) {
		rows.push(cellsOf(lines[i] as string));
	}
	return rows;
}

describe("the board's rows, written from the briefs", () => {
	test("one row a brief whose prefix is open, needs-a-person, failed, wip, next, todo, todo-blocked, draft, later, then by name; done, dropped and every other file none", () => {
		const board = written({
			"later--b.md": "# B\n",
			"todo--z.md": "# Z\n",
			"todo--a.md": "# A\n",
			"done--c.md": "# C\n",
			"dropped--d.md": "# D\n",
			"todo-blocked--e.md": "# E\n",
			"next--f.md": "# F\n",
			"wip--g.md": "# G\n",
			"draft--h.md": "# H\n",
			"failed--i.md": "# I\n",
			"needs-a-person--j.md": "# J\n",
			"README.md": "# The board\n",
			"BRIEF-TEMPLATE.md": brief("area: x"),
			"CLOSED-2000-01.md": "# Closed\n",
		});
		expect(rowsOf(board).map((row) => row[0])).toEqual([
			"[`j`](needs-a-person--j.md)",
			"[`i`](failed--i.md)",
			"[`g`](wip--g.md)",
			"[`f`](next--f.md)",
			"[`a`](todo--a.md)",
			"[`z`](todo--z.md)",
			"[`e`](todo-blocked--e.md)",
			"[`h`](draft--h.md)",
			"[`b`](later--b.md)",
		]);
	});

	test("with no status, the Status cell is the first word of the prefix's state; every other cell absent is —", () => {
		const board = written({
			"needs-a-person--a.md": "# A\n",
			"failed--b.md": "# B\n",
			"wip--c.md": "# C\n",
			"next--d.md": "# D\n",
			"todo--e.md": "# E\n",
			"todo-blocked--f.md": "# F\n",
			"draft--g.md": "# G\n",
			"later--h.md": "# H\n",
		});
		expect(rowsOf(board).map((row) => row.slice(1))).toEqual(
			[
				"✋ Needs a person",
				"❌ Failed",
				"🔵 In progress",
				"🟡 Accepted",
				"🟡 Accepted",
				"🟡 Accepted",
				"📝 Draft",
				"⏳ Later",
			].map((status) => ["—", "—", "—", status, "—", "—", "—", "—", "—", "—"]),
		);
	});

	test("the board's Filename prefixes table as generated is the states, cell for cell; its Status vocabulary holds their words and no other; its mapping gives each word its prefix's core state; the reference names the open and the final prefixes in row order", () => {
		const header = "| prefix | means | status | moves to |";
		const lines = BOARD.split("\n");
		const at = lines.indexOf(header);
		const table: string[] = [];
		for (let i = at; at !== -1 && lines[i]?.startsWith("|") === true; i++) {
			table.push(lines[i] as string);
		}
		const states = Object.entries(BRIEF_STATES);
		expect(table).toEqual([
			header,
			"|---|---|---|---|",
			...states.map(
				([prefix, { means, words, moves }]) =>
					`| \`${prefix}--\` | ${means} | ${words.join(" · ")} | ${moves.map((move) => `\`${move}--\``).join(", ") || "—"} |`,
			),
		]);
		expect(
			new Set(
				rowsOf(BOARD, "## Status vocabulary (the Status column)").map((row) =>
					(row[0] ?? "").replace(/\*\*/g, ""),
				),
			),
		).toEqual(new Set(states.flatMap(([, { words }]) => words)));
		const core = new Map(
			rowsOf(BOARD, "## Mapping a source's words").map((row) => [
				(row[1] ?? "").replace(/\*\*/g, ""),
				(row[2] ?? "").split(",")[0],
			]),
		);
		for (const [prefix, { words }] of states) {
			expect(words.map((word) => [word, core.get(word)])).toEqual(
				words.map((word) => [word, core.get(`\`${prefix}--\``)]),
			);
		}
		const listed = (final: boolean) => {
			const prefixes = states
				.filter(([, { moves }]) => (moves.length === 0) === final)
				.map(([prefix]) => `\`${prefix}--\``);
			return `${prefixes.slice(0, -1).join(", ")} and ${prefixes.at(-1)}`;
		};
		expect(referenceText("commands/board.md").replace(/\s+/g, " ")).toContain(
			`${listed(false)}, in that order, and the final ones ${listed(true)}.`,
		);
	});

	test("each field is its column's cell, as written or from a double-quoted JSON string; a status given is the Status cell", () => {
		const board = written({
			"failed--a.md": brief(
				[
					'area: "`packages/cli` · `docs/briefs`"',
					"type: Feature",
					"priority: High",
					'status: "❌ Failed — 2000-01-01, the lead"',
					"responsible: a person",
					"working: one agent, in a worktree",
					'outcome: "a cell with a \\"quote\\" and a \\\\| kept"',
					'from: "a reviewer, 2000-01-01: *\\"Yes\\"*"',
					"identities: tracker: 12 (failed)",
					"notes: One line.",
				].join("\n"),
			),
		});
		const line = board
			.split("\n")
			.find((l) => l.startsWith("| [`a`]")) as string;
		expect(line).toBe(
			'| [`a`](failed--a.md) | `packages/cli` · `docs/briefs` | Feature | High | ❌ Failed — 2000-01-01, the lead | a person | one agent, in a worktree | a cell with a "quote" and a \\| kept | a reviewer, 2000-01-01: *"Yes"* | tracker: 12 (failed) | One line. |',
		);
	});

	test("every line but the rows is left byte-equal, and a second run changes no byte", () => {
		const files = {
			"wip--a.md": brief("area: here"),
			"later--b.md": "# B\n",
		};
		const once = written(files);
		expect(written(files, once)).toBe(once);
		const outside = (text: string) =>
			text.split("\n").filter((line) => !line.startsWith("| [`"));
		expect(outside(once)).toEqual(outside(BOARD));
		expect(rowsOf(once)).toHaveLength(2);
		expect(written({}, once)).toBe(BOARD);
	});

	test("renaming a todo brief with no status to wip moves its row first and changes its Status and its link alone", () => {
		const files = {
			"todo--a.md": brief("area: one"),
			"todo--b.md": brief("area: two\nnotes: kept"),
			"wip--c.md": brief("area: three"),
		};
		const before = rowsOf(written(files));
		const { "todo--b.md": moved, ...rest } = files;
		const after = rowsOf(written({ ...rest, "wip--b.md": moved }));
		expect(before.map((row) => row[0])).toEqual([
			"[`c`](wip--c.md)",
			"[`a`](todo--a.md)",
			"[`b`](todo--b.md)",
		]);
		expect(after.map((row) => row[0])).toEqual([
			"[`b`](wip--b.md)",
			"[`c`](wip--c.md)",
			"[`a`](todo--a.md)",
		]);
		const [b] = after;
		expect(before[2]?.[4]).toBe("🟡 Accepted");
		expect(b?.[4]).toBe("🔵 In progress");
		expect([...(b ?? [])].splice(1, 3)).toEqual(
			[...(before[2] ?? [])].splice(1, 3),
		);
		expect(b?.slice(5)).toEqual(before[2]?.slice(5));
	});

	test("a board kept in CRLF keeps it on every row written", () => {
		const crlf = BOARD.split("\n").join("\r\n");
		const board = written({ "todo--a.md": "# A\r\n" }, crlf);
		expect(board.split("\r\n").join("\n")).toBe(
			written({ "todo--a.md": "# A\n" }),
		);
	});

	test("a front matter in CRLF is read as in LF", () => {
		expect(
			frontMatterOf("---\r\narea: here\r\n---\r\n# A\r\n", COLUMNS),
		).toEqual(new Map([["area", "here"]]));
	});

	test("a blank value is none, a blank line is passed over, and a file that does not open with --- has no front matter", () => {
		expect(frontMatterOf(brief('area:\n\ntype: ""'), COLUMNS)).toEqual(
			new Map(),
		);
		expect(frontMatterOf("# A\n---\narea: x\n---\n", COLUMNS)).toEqual(
			new Map(),
		);
	});
});

describe("a brief the board cannot read", () => {
	test("each is named with its line and why, every one, and nothing is written", () => {
		expect(
			problemsOf({
				"todo--open.md": "---\narea: x\n# A\n",
				"todo--line.md": brief("area x"),
				"todo--key.md": brief("area: x\nprority: High"),
				"todo--twice.md": brief("area: x\narea: y"),
				"todo--quote.md": brief('area: "x'),
				"todo--break.md": brief('area: "one\\ntwo"'),
				"todo--pipe.md": brief("area: one | two"),
				"wipp--prefix.md": "# A\n",
				"wip-one-hyphen.md": "# A\n",
				"WIP--capitals.md": "# A\n",
				"wip--todo--two-prefixes.md": "# A\n",
				"wip--says-done.md": brief('status: "✅ **Done** — closed"'),
				"wip--adds-words.md": brief('status: "🔵 In progress — day 2"'),
				"wip--fine.md": brief("area: x"),
				"todo--needs-a-person-under-todo.md": brief(
					'status: "✋ Needs a person — an answer"',
				),
				"wip--needs-a-person-in-words.md": brief(
					"status: Needs a person — an answer",
				),
				"done--closed-still-in-progress.md": brief(
					'status: "🔵 In progress — day 2"',
				),
			}),
		).toEqual(
			[
				"docs/briefs/todo--open.md:1: its front matter opens with --- and no --- closes it",
				'docs/briefs/todo--line.md:2: "area x" is not key: value',
				`docs/briefs/todo--key.md:3: prority is no column of the board's (${COLUMNS.join(", ")})`,
				"docs/briefs/todo--twice.md:3: area is given twice",
				"docs/briefs/todo--quote.md:2: the quoted value of area does not parse",
				"docs/briefs/todo--break.md:2: area holds a line break: a cell is one line",
				"docs/briefs/todo--pipe.md:2: area holds a | not written \\|: the row would split there",
				...["wipp--prefix.md", "wip-one-hyphen.md", "WIP--capitals.md"].map(
					(name) =>
						`docs/briefs/${name}: no state's prefix opens its name: rename the file under needs-a-person--, failed--, wip--, next--, todo--, todo-blocked--, draft--, later--, done-- or dropped--`,
				),
				"docs/briefs/wip--todo--two-prefixes.md: its name opens with two states' prefixes, wip-- and todo--: a brief is in one state, so rename the file wip--two-prefixes.md or todo--two-prefixes.md",
				"docs/briefs/wip--says-done.md: its status opens with ✅, a word of done--, and its prefix is wip--: the prefix is the state, so rename the file under done-- or open its status with 🔵 In progress",
				"docs/briefs/todo--needs-a-person-under-todo.md: its status opens with ✋, a word of needs-a-person--, and its prefix is todo--: the prefix is the state, so rename the file under needs-a-person-- or open its status with 🟡 Accepted",
				'docs/briefs/wip--needs-a-person-in-words.md: its status opens with "Needs", no state\'s word: open it with 🔵 In progress',
				"docs/briefs/done--closed-still-in-progress.md: its status opens with 🔵, a word of wip--, and its prefix is done--: the prefix is the state, so rename the file under wip-- or open its status with ✅ Done (uncommitted), ✅ Done (committed `sha`) or ✅ Done, reviewed",
			].sort(),
		);
	});

	test("one brief under two prefixes, an open one or a closed one, is named and nothing is written", () => {
		for (const other of [
			"wip--a-thing-is-true.md",
			"done--a-thing-is-true.md",
		]) {
			const files: Record<string, string> = {
				"todo--a-thing-is-true.md": brief("type: Fix"),
				[other]: brief("type: Fix"),
			};
			const result = writtenBoard(
				BOARD,
				Object.keys(files),
				(name) => files[name] ?? "",
			);
			expect(result).toEqual({
				ok: false,
				problems: [
					`docs/briefs/${["todo--a-thing-is-true.md", other].sort()[1]}: ${["todo--a-thing-is-true.md", other].sort()[0]} is the same brief under another prefix`,
				],
			});
		}
	});

	test("a board with no Status board table opening with Brief is the problem", () => {
		const result = writtenBoard(
			BOARD.replace("## Status board", "## Status"),
			[],
			() => "",
		);
		expect(result).toEqual({
			ok: false,
			problems: [
				'docs/briefs/README.md: no table under "## Status board" opens with a Brief column',
			],
		});
	});
});

describe("psytogen board [root]", () => {
	const made: string[] = [];
	afterEach(() => {
		for (const dir of made.splice(0))
			rmSync(dir, { recursive: true, force: true });
	});

	function project(files: Record<string, string>): string {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-board-"));
		made.push(dir);
		mkdirSync(join(dir, "docs", "briefs"), { recursive: true });
		writeFileSync(join(dir, "docs", "briefs", "README.md"), BOARD);
		for (const [name, text] of Object.entries(files)) {
			writeFileSync(join(dir, "docs", "briefs", name), text);
		}
		return dir;
	}

	async function psytogen(cwd: string, ...argv: string[]) {
		let stdout = "";
		let stderr = "";
		const code = await run(["board", ...argv], {
			stdout: { write: (text: string) => (stdout += text) },
			stderr: { write: (text: string) => (stderr += text) },
			cwd,
			env: {},
		});
		return { code, stdout, stderr };
	}

	test("writes the rows, then, run again, changes no byte; the root given relative to the working directory", async () => {
		const dir = project({ "todo--a.md": brief("area: here") });
		const file = join(dir, "docs", "briefs", "README.md");
		expect(await psytogen(dir)).toEqual({
			code: 0,
			stdout: "docs/briefs/README.md: written, rows: 1\n",
			stderr: "",
		});
		const once = readFileSync(file, "utf8");
		expect(once).toContain("| [`a`](todo--a.md) | here | — |");
		expect(
			await psytogen(join(dir, ".."), dir.split("/").at(-1) as string),
		).toEqual({
			code: 0,
			stdout: `${dir.split("/").at(-1)}/docs/briefs/README.md: unchanged, rows: 1\n`,
			stderr: "",
		});
		expect(readFileSync(file, "utf8")).toBe(once);
	});

	test("a brief it cannot read: its line on stderr, exit 2, the board untouched", async () => {
		const dir = project({ "todo--a.md": "---\narea: x\n" });
		expect(await psytogen(dir)).toEqual({
			code: 2,
			stdout: "",
			stderr:
				"psytogen: board: docs/briefs/todo--a.md:1: its front matter opens with --- and no --- closes it\n",
		});
		expect(readFileSync(join(dir, "docs", "briefs", "README.md"), "utf8")).toBe(
			BOARD,
		);
	});

	test("no board: one line naming it as given, exit 2; a second root refused", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-board-"));
		made.push(dir);
		const { code, stderr } = await psytogen(dir, "elsewhere");
		expect(code).toBe(2);
		expect(stderr).toMatch(
			/^psytogen: board: ENOENT: no such file or directory, open 'elsewhere\/docs\/briefs\/README\.md'\n$/,
		);
		expect(await psytogen(dir, ".", "more")).toEqual({
			code: 2,
			stdout: "",
			stderr: 'psytogen: unexpected argument "more"\n',
		});
	});
});
