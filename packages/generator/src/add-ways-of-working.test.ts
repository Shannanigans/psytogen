import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
	addWaysOfWorking,
	HARNESSES,
	type NewProjectOptions,
	newProject,
	templateDirectory,
} from "./index.js";

vi.setConfig({ testTimeout: 30_000 });

const FIXTURE = join(
	import.meta.dirname,
	"..",
	"fixtures",
	"ways-of-working",
	"expected-files.txt",
);
const TEMPLATE_DOCS = join(templateDirectory("project"), "docs");
const HEADING = "## Read in this order";

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

function temporary(): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-ways-"));
	made.push(dir);
	return dir;
}

function filesOn(dir: string, prefix = ""): string[] {
	const out: string[] = [];
	for (const entry of readdirSync(join(dir, prefix), { withFileTypes: true })) {
		const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
		if (entry.isDirectory()) out.push(...filesOn(dir, path));
		else out.push(path);
	}
	return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function contents(dir: string): Record<string, string> {
	return Object.fromEntries(
		filesOn(dir).map((f) => [f, readFileSync(join(dir, f), "utf8")]),
	);
}

const EXPECTED = readFileSync(FIXTURE, "utf8")
	.split("\n")
	.filter((line) => line !== "");

function sectionOf(text: string): string[] {
	const lines = text.split("\n");
	const start = lines.indexOf(HEADING);
	if (start < 0) return [];
	const end = lines.findIndex((line, i) => i > start && line === "---");
	const section = lines.slice(start, end < 0 ? lines.length : end);
	while (section.length > 0 && section[section.length - 1] === "") {
		section.pop();
	}
	return section;
}

const TEMPLATE_CLAUDE = join(templateDirectory("project"), "CLAUDE.md");

function cells(line: string): string[] {
	return line
		.trim()
		.slice(1, -1)
		.split("|")
		.map((cell) => cell.trim());
}

function isSeparator(line: string): boolean {
	return cells(line).every((cell) => /^:?-*:?$/.test(cell));
}

function tableUnder(
	text: string,
	heading: string,
): { header: string[] | undefined; rows: string[][] } {
	const lines = text.split("\n");
	const at = lines.indexOf(heading);
	if (at < 0) return { header: undefined, rows: [] };
	let i = at + 1;
	while (i < lines.length && !(lines[i] as string).startsWith("|")) {
		if ((lines[i] as string).startsWith("## ")) {
			return { header: undefined, rows: [] };
		}
		i++;
	}
	const table: string[] = [];
	while (i < lines.length && (lines[i] as string).startsWith("|")) {
		table.push(lines[i] as string);
		i++;
	}
	const first = table[0];
	const second = table[1];
	const header =
		first !== undefined &&
		!isSeparator(first) &&
		second !== undefined &&
		isSeparator(second)
			? cells(first)
			: undefined;
	const rows = table
		.slice(header === undefined ? 0 : 1)
		.filter((line) => !isSeparator(line))
		.map(cells);
	return { header, rows };
}

const CORE_STATES = [
	"ready",
	"working",
	"needs a person",
	"done",
	"failed",
	"dropped",
];

const unbold = (cell: string) => cell.replace(/\*\*/g, "");

function isMapping(cell: string): boolean {
	const states = CORE_STATES.join("|");
	return (
		CORE_STATES.includes(cell) ||
		new RegExp(`^(${states}), qualifier [^:]+: .+$`).test(cell) ||
		/^location: .+$/.test(cell) ||
		/^unmappable: .+$/.test(cell)
	);
}

const BODY_SENTENCE =
	"Everything an agent needs to work a brief is in the brief's body; this board carries only its state and the facts the lead dispatches by (area, type, priority).";

function boardHeader(text: string): string[] {
	return tableUnder(text, "## Status board").header ?? [];
}

const STATES = "one core state for every word of a brief's state";

const HOLDS: Record<string, (text: string) => boolean> = {
	"each brief's identities": (text) => boardHeader(text).includes("Identities"),
	[STATES]: (text) => {
		const core = tableUnder(text, "## Core states");
		const coreOk =
			JSON.stringify(core.header) === JSON.stringify(["Core state", "Means"]) &&
			JSON.stringify(core.rows.map((row) => unbold(row[0] ?? ""))) ===
				JSON.stringify(CORE_STATES);
		const mapping = tableUnder(text, "## Mapping a source's words");
		const mappingOk =
			JSON.stringify(mapping.header) ===
				JSON.stringify(["Source", "Word", "Maps to"]) &&
			mapping.rows.length > 0 &&
			mapping.rows.every((row) => isMapping(row[2] ?? ""));
		const words = new Set(mapping.rows.map((row) => row[1]));
		const native = [
			...tableUnder(text, "## Filename prefixes").rows,
			...tableUnder(text, "## Status vocabulary (the Status column)").rows,
		].map((row) => row[0]);
		const coveredOk =
			native.length > 0 && native.every((word) => words.has(word));
		return coreOk && mappingOk && coveredOk;
	},
	"each brief's outcome": (text) => boardHeader(text).includes("Outcome"),
	"who answers for a brief, and who works it": (text) =>
		boardHeader(text).includes("Responsible") &&
		boardHeader(text).includes("Working"),
	"how a move is recorded": (text) => text.split("\n").includes("## Moves"),
	"that a brief is worked from its body alone": (text) =>
		text.replace(/\s+/g, " ").includes(BODY_SENTENCE),
	"where each brief came from": (text) => boardHeader(text).includes("From"),
};

const WRITTEN_BOARD = () => {
	const dir = temporary();
	addWaysOfWorking(dir);
	return readFileSync(join(dir, "docs", "briefs", "README.md"), "utf8");
};

const PROVENANCE = [
	"earlier programmes",
	"research programme",
	"product programme",
	"second programme",
	"sibling programmes",
	"cost an arc",
];

const EXAMPLE_LINKS = [
	"briefs/BRIEF-TEMPLATE.md → ../../path/to/file.ts",
	"briefs/README.md → todo--a-thing-is-true.md",
	"briefs/README.md → ../arcs/slug/CHARTER.md",
];

function relativeLinks(text: string): string[] {
	const out: string[] = [];
	const prose = text.replace(/`[^`\n]*`/g, "");
	for (const match of prose.matchAll(/\]\(([^)\s]+)\)/g)) {
		const target = match[1] as string;
		if (/^[a-z]+:/i.test(target) || target.startsWith("#")) continue;
		out.push(target.split("#")[0] as string);
	}
	return out;
}

describe("addWaysOfWorking", () => {
	test("writes exactly the hand-written list, and the disk holds nothing else", () => {
		const dir = temporary();
		const result = addWaysOfWorking(dir);
		expect(result.written).toEqual(EXPECTED);
		expect(result.skipped).toEqual([]);
		expect(filesOn(dir)).toEqual(EXPECTED);
	});

	test("a second run writes nothing, skips every document and changes no byte", () => {
		const dir = temporary();
		addWaysOfWorking(dir);
		const before = contents(dir);
		const again = addWaysOfWorking(dir);
		expect(again.written).toEqual([]);
		expect(again.skipped).toEqual(EXPECTED);
		expect(contents(dir)).toEqual(before);
	});

	test("a document already there is skipped and left byte-equal", () => {
		const dir = temporary();
		addWaysOfWorking(dir);
		writeFileSync(join(dir, "docs/ROADMAP.md"), "mine\n");
		rmSync(join(dir, "docs/MODEL.md"));
		const result = addWaysOfWorking(dir);
		expect(result.written).toEqual(["docs/MODEL.md"]);
		expect(readFileSync(join(dir, "docs/ROADMAP.md"), "utf8")).toBe("mine\n");
	});

	test("with no CLAUDE.md: writes none, and returns the read-order section of the project template", () => {
		const dir = temporary();
		const result = addWaysOfWorking(dir);
		expect(filesOn(dir)).not.toContain("CLAUDE.md");
		const section = sectionOf(readFileSync(TEMPLATE_CLAUDE, "utf8"));
		expect(section[0]).toBe(HEADING);
		expect(section.length).toBeGreaterThan(6);
		expect(result.readOrder).toEqual(section);
	});

	test("with a CLAUDE.md lacking the section: returns the section and leaves CLAUDE.md byte-equal", () => {
		const dir = temporary();
		writeFileSync(
			join(dir, "CLAUDE.md"),
			"# Mine\n\n## Read in this order, maybe\n",
		);
		const result = addWaysOfWorking(dir);
		expect(result.readOrder).toEqual(
			sectionOf(readFileSync(TEMPLATE_CLAUDE, "utf8")),
		);
		expect(readFileSync(join(dir, "CLAUDE.md"), "utf8")).toBe(
			"# Mine\n\n## Read in this order, maybe\n",
		);
	});

	test("with a CLAUDE.md holding the heading line: returns no section", () => {
		const dir = temporary();
		writeFileSync(join(dir, "CLAUDE.md"), `# Mine\n\n${HEADING}\n`);
		expect(addWaysOfWorking(dir).readOrder).toBeUndefined();
	});

	test("with a CLAUDE.md kept in CRLF holding the heading line: returns no section", () => {
		const dir = temporary();
		writeFileSync(join(dir, "CLAUDE.md"), `# Mine\r\n\r\n${HEADING}\r\n`);
		expect(addWaysOfWorking(dir).readOrder).toBeUndefined();
	});

	test("a root that is not an existing directory is an error, and nothing is written", () => {
		const dir = temporary();
		expect(() => addWaysOfWorking(join(dir, "nowhere"))).toThrow(
			/not a directory/,
		);
		writeFileSync(join(dir, "file"), "x");
		expect(() => addWaysOfWorking(join(dir, "file"))).toThrow(
			/not a directory/,
		);
		expect(filesOn(dir)).toEqual(["file"]);
	});
});

describe("psytogen new writes docs/ with the project", () => {
	const OPTIONS: NewProjectOptions = {
		name: "demo",
		mapper: "link:/somewhere/mapper",
		flow: "link:/somewhere/flow",
		runtime: "link:/r",
		cli: "link:/somewhere/cli",
	};

	for (const auth of [true, false]) {
		test(`${auth ? "with" : "without"} auth: the documents, byte-equal to what addWaysOfWorking writes, and CLAUDE.md holds the read order and the board rule`, () => {
			const project = temporary();
			newProject(project, { ...OPTIONS, auth });
			const docs = Object.fromEntries(
				Object.entries(contents(project)).filter(([p]) =>
					p.startsWith("docs/"),
				),
			);
			const alone = temporary();
			addWaysOfWorking(alone);
			expect(docs).toEqual(contents(alone));
			const claude = readFileSync(join(project, "CLAUDE.md"), "utf8");
			expect(sectionOf(claude)).toEqual(
				sectionOf(readFileSync(TEMPLATE_CLAUDE, "utf8")),
			);
			expect(claude).toContain(
				"- **Status lives in the file's name.** A brief's prefix is its status; `psytogen board` writes\n  the board, `docs/briefs/README.md`.",
			);
			expect(addWaysOfWorking(project).readOrder).toBeUndefined();
		});

		test(`${auth ? "with" : "without"} auth: every relative link in CLAUDE.md resolves to a file the project holds`, () => {
			const project = temporary();
			newProject(project, { ...OPTIONS, auth });
			const files = filesOn(project);
			const links = relativeLinks(
				readFileSync(join(project, "CLAUDE.md"), "utf8"),
			);
			expect(links).toEqual([
				"docs/MODEL.md",
				"docs/ROADMAP.md",
				"docs/briefs/README.md",
				"docs/ways-of-working/README.md",
				"docs/specs/README.md",
				"docs/ways-of-working/THE-CODE.md",
			]);
			for (const link of links) expect(files, link).toContain(link);
		});
	}
});

describe("what the written board holds", () => {
	for (const name of Object.keys(HOLDS)) {
		test(`it holds ${name}`, () => {
			expect(HOLDS[name]?.(WRITTEN_BOARD())).toBe(true);
		});
	}

	test("a mapping row dropped, or a core state renamed, is seen", () => {
		const board = WRITTEN_BOARD();
		const lines = board.split("\n");
		const row = lines.findIndex((line) => line.includes("| file | `wip--` |"));
		const dropped = [...lines.slice(0, row), ...lines.slice(row + 1)].join(
			"\n",
		);
		expect(row).toBeGreaterThan(0);
		expect(HOLDS[STATES]?.(dropped)).toBe(false);
		expect(
			HOLDS[STATES]?.(board.replace("| **failed** |", "| **broken** |")),
		).toBe(false);
	});
});

describe("no provenance in the templates", () => {
	test("no written document holds an HTML comment that is a bare code", () => {
		const dir = temporary();
		addWaysOfWorking(dir);
		for (const file of filesOn(dir))
			expect(readFileSync(join(dir, file), "utf8"), file).not.toMatch(
				/<!--\s*[A-Z]+\d+\s*-->/,
			);
	});

	test("no file under templates/project/docs/ holds a provenance phrase, in any case", () => {
		const files = contents(TEMPLATE_DOCS);
		expect(Object.keys(files)).not.toEqual([]);
		for (const [path, text] of Object.entries(files)) {
			for (const phrase of PROVENANCE) {
				expect(text.toLowerCase(), `${path}: ${phrase}`).not.toContain(phrase);
			}
		}
	});

	test("the written docs/ holds the word Psytogen only in the command `psytogen board`", () => {
		const dir = temporary();
		addWaysOfWorking(dir);
		for (const [path, text] of Object.entries(contents(dir))) {
			expect(
				text.replaceAll("`psytogen board`", "").toLowerCase(),
				path,
			).not.toContain("psytogen");
		}
	});

	test("every relative link in the documents resolves inside the set, but the examples", () => {
		const dir = temporary();
		addWaysOfWorking(dir);
		const docs = join(dir, "docs");
		const set = filesOn(docs);
		const unresolved: string[] = [];
		for (const path of set) {
			for (const link of relativeLinks(
				readFileSync(join(docs, path), "utf8"),
			)) {
				const target = posix.normalize(posix.join(posix.dirname(path), link));
				const resolved =
					set.includes(target) || set.some((f) => posix.dirname(f) === target);
				if (!resolved) unresolved.push(`${path} → ${link}`);
			}
		}
		expect(unresolved).toEqual(EXAMPLE_LINKS);
	});
});

describe("the read-order heading across the harness table", () => {
	for (const path of Object.values(HARNESSES)) {
		test(`a heading in ${path} alone: no section`, () => {
			const dir = temporary();
			const target = join(dir, ...path.split("/"));
			mkdirSync(join(target, ".."), { recursive: true });
			writeFileSync(target, `# Mine\n\n${HEADING}\n`);
			const result = addWaysOfWorking(dir);
			expect(result.readOrder).toBeUndefined();
			expect(result.briefing).toBe(path);
		});
	}

	test("on a project written with --harness gemini, no section, and GEMINI.md byte-equal", () => {
		const dir = temporary();
		newProject(dir, {
			name: "demo",
			mapper: "link:/m",
			flow: "link:/f",
			runtime: "link:/r",
			cli: "link:/c",
			harness: "gemini",
		});
		const before = readFileSync(join(dir, "GEMINI.md"), "utf8");
		const result = addWaysOfWorking(dir);
		expect(result.readOrder).toBeUndefined();
		expect(filesOn(dir)).not.toContain("CLAUDE.md");
		expect(readFileSync(join(dir, "GEMINI.md"), "utf8")).toBe(before);
	});

	test("a heading in one table file is enough though another lacks it", () => {
		const dir = temporary();
		writeFileSync(join(dir, "CLAUDE.md"), "# Mine\n");
		writeFileSync(join(dir, "AGENTS.md"), `${HEADING}\n`);
		expect(addWaysOfWorking(dir).readOrder).toBeUndefined();
	});

	test("a heading only in a file outside the table: the section, and the briefing named CLAUDE.md", () => {
		const dir = temporary();
		writeFileSync(join(dir, "BRIEFING.md"), `${HEADING}\n`);
		const result = addWaysOfWorking(dir);
		expect(result.readOrder).toEqual(
			sectionOf(readFileSync(TEMPLATE_CLAUDE, "utf8")),
		);
		expect(result.briefing).toBe("CLAUDE.md");
	});

	test("the briefing named: the one table file that exists, else CLAUDE.md", () => {
		const one = temporary();
		writeFileSync(join(one, "GEMINI.md"), "# Mine\n");
		expect(addWaysOfWorking(one).briefing).toBe("GEMINI.md");
		const two = temporary();
		writeFileSync(join(two, "GEMINI.md"), "# Mine\n");
		writeFileSync(join(two, "AGENTS.md"), "# Mine\n");
		expect(addWaysOfWorking(two).briefing).toBe("CLAUDE.md");
		expect(addWaysOfWorking(temporary()).briefing).toBe("CLAUDE.md");
	});
});
