import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import {
	countedFiles,
	difference,
	numbers,
	read,
} from "../../../scripts/comments.mjs";

const REPO = join(import.meta.dirname, "../../..");

const COMMENT_LINES = {
	cli: { source: 11, tests: 4, fixtures: 0 },
	flow: { source: 81, tests: 24 },
	generator: { tests: 1, source: 2, templates: 410, fixtures: 229 },
	mapper: { tests: 5, source: 11, fixtures: 0 },
	model: { tests: 0, source: 1 },
	observatory: { source: 12, tests: 0 },
	runtime: { tests: 1, source: 23 },
	root: { source: 4 },
	scripts: { source: 1 },
};

type Kind =
	| "brief"
	| "decision"
	| "record"
	| "owner"
	| "date"
	| "stage"
	| "ordinal";

interface Found {
	readonly kind: Kind;
	readonly file: string;
	readonly line: number;
	readonly text: string;
}

const PATTERNS: Readonly<Record<Exclude<Kind, "ordinal">, RegExp>> = {
	brief: /\bbriefs?\s+`[a-z0-9]+(?:-[a-z0-9]+)+`/i,
	decision: /(?<!U\+)\bD\d{1,3}\b/,
	record:
		/\bADR \d{4}\b|(?<!read )\bmodel (?:statements? )?\d{1,2}[a-z]?\b|\bMODEL\.md\b/,
	owner:
		/⚖️|\bOwner,? 20\d\d|\bthe owner's (?:words?|rules?|decisions?|choice)\b|\bthe owner (?:chose|said|says|ruled|decided|asked|answered|wrote)\b/i,
	date: /\b20\d\d-\d\d-\d\d\b/,
	stage: /\b[Aa]cceptance (?:item )?\d|\bfalsifier\b|\bPhase \d/,
};

const TITLE =
	/(?<!\.)\b(?:describe|it|test|suite|bench)(?:\.\w+(?:\([^()]*\))?)*\(/;
const TITLE_HERE = new RegExp(`${TITLE.source}\\s*["'\`]`);
const TITLE_NEXT = new RegExp(`${TITLE.source}$`);
const ORDINAL =
	/["'`](?!\((?:1|a|i)\).*\((?:2|b|ii)\))(?:\((?:\d{1,2}[abc]?|[a-z]|[ivx]{2,4})[′″]?\)|[⑴-⒇⒜-⒵])/;
const ORDINAL_HERE = new RegExp(`${TITLE.source}\\s*${ORDINAL.source}`);
const ORDINAL_NEXT = new RegExp(`^${ORDINAL.source}`);

function foundInBriefing(root: string): Found[] {
	const patterns = Object.entries(PATTERNS) as [Kind, RegExp][];
	const found: Found[] = [];
	readFileSync(join(root, "CLAUDE.md"), "utf8")
		.split("\n")
		.forEach((line, index) => {
			for (const [kind, pattern] of patterns) {
				if (pattern.test(line))
					found.push({
						kind,
						file: "CLAUDE.md",
						line: index + 1,
						text: line.trim(),
					});
			}
		});
	return found;
}

function foundUnder(root: string): Found[] {
	const patterns = Object.entries(PATTERNS) as [Kind, RegExp][];
	const found: Found[] = [];
	for (const file of countedFiles(root)) {
		const text = readFileSync(join(root, file), "utf8");
		const { bare, comments } = read(file, text);
		const commented = new Map<number, string>();
		for (const { start, end } of comments) {
			const first = text.slice(0, start).split("\n").length;
			text
				.slice(start, end)
				.split("\n")
				.forEach((line, i) => {
					commented.set(
						first + i,
						`${commented.get(first + i) ?? ""}${line.trim()}`,
					);
				});
		}
		const titles =
			/^packages\/[^/]+\/test\//.test(file) || /\.test\.tsx?$/.test(file);
		let next = false;
		bare.split("\n").forEach((line, index) => {
			const code = line.trim();
			const title = titles && (next || TITLE_HERE.test(code));
			const comment = commented.get(index + 1);
			for (const [kind, pattern] of patterns)
				if (
					(comment !== undefined && pattern.test(comment)) ||
					(title && kind !== "date" && pattern.test(code))
				)
					found.push({
						kind,
						file,
						line: index + 1,
						text: comment ?? code,
					});
			if (titles && (next ? ORDINAL_NEXT : ORDINAL_HERE).test(code))
				found.push({ kind: "ordinal", file, line: index + 1, text: code });
			if (code !== "") next = titles && TITLE_NEXT.test(code);
		});
	}
	return found;
}

const RULE =
	"A comment says what the code does and why, and a title what its test holds, in words a reader with only the source can follow: neither names a document of the way of working, a brief, an arc, a decision or a model's statement, nor a part of one, its acceptance items, falsifiers or phases, nor an owner's words, nor a date; no title opens with the number or letter of a list kept elsewhere; git blame finds the change that wrote a line.";

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

test("each package's comment lines are these, so one more or one fewer is a line of a diff", () => {
	const counted = Object.fromEntries(
		Object.entries(numbers()).map(([name, parts]) => [
			name,
			Object.fromEntries(
				Object.entries(parts).map(([part, { comments }]) => [part, comments]),
			),
		]),
	);
	expect(
		counted,
		"A comment exists only where a careful reader of the code would otherwise make a mistake. A number that falls is written down here; one that rises wants its reason. `pnpm comments` prints them.",
	).toEqual(COMMENT_LINES);
});

test("a comment line holds text of a comment, beside code or not, and no directive's or anchor's", () => {
	const lines = (path: string, text: string) => read(path, text).lines;
	expect(
		lines(
			"a.tsx",
			[
				"/* one",
				"",
				"   three, no star */",
				"const a = 1; // beside code",
				"// @ts-expect-error",
				`const url = \`// text \${/* in code */ a}\`;`,
				"const re = /\\/*x/;",
				"const b = (",
				"\t<A>",
				"\t\t{/* ten */}",
				"\t\t// eleven is text",
				"\t</A>",
				");",
				"// psytogen:imports",
				"// psytogen:imports is where fifteen stands",
			].join("\n"),
		),
	).toEqual([1, 3, 4, 6, 10, 15]);
	expect(lines("a.css", 'a { b: "/* c */" }\n/* two\nthree */')).toEqual([
		2, 3,
	]);
	expect(lines("a.sh", "#!/bin/sh\n# two\necho # three")).toEqual([2]);
	expect(lines("a.sql", "SELECT 1;\n-- two")).toEqual([2]);
});

test("what differs besides a comment is told", () => {
	const told = (was: string, is: string) => difference("a.tsx", was, is);
	const same: [string, string][] = [
		["// a\nconst a = 1;", "const a = 1;"],
		["const a = <b>\n\t{/* c */}\n\td\n</b>;", "const a = <b>\n\td\n</b>;"],
		["// @ts-ignore\n// why\na();", "// @ts-ignore\na();"],
	];
	for (const [was, is] of same) expect(told(was, is), is).toBeUndefined();
	const differs: [string, string][] = [
		["const a = 1;", "const a = 2;"],
		["const a = `// b`;", "const a = ``;"],
		["// @ts-ignore\na();", "a();"],
		["/**\n * @jsxImportSource b\n */\na();", "a();"],
		["const {{a.b}} = 1;", "const {{a_b}} = 1;"],
		["// @ts-ignore\na();\nb();", "a();\n// @ts-ignore\nb();"],
		["() => { return /*\n*/ a }", "() => { return a }"],
		["<b>c{/* d */} e</b>", "<b>ce</b>"],
		["<b>\n\tc\n\t{/* d */}\n\te\n</b>", "<b>\n\tc\n\te\n</b>"],
	];
	for (const [was, is] of differs) expect(told(was, is), is).toBeDefined();
	expect(difference("a.sql", "-- a", "")).toBeDefined();
});

describe("a comment and a test's title give their reason, not where it was decided", () => {
	test("no comment or title line of the code is of a kind", () => {
		expect(
			foundUnder(REPO).map(
				(each) => `${each.kind} ${each.file}:${each.line}: ${each.text}`,
			),
			`${RULE} Each line below is one; rewrite it to its reason or delete it.`,
		).toEqual([]);
	});

	test("no line of the root's CLAUDE.md is of a kind", () => {
		expect(
			foundInBriefing(REPO).map(
				(each) => `${each.kind} ${each.file}:${each.line}: ${each.text}`,
			),
			"CLAUDE.md ships with the code: a rule there says what it asks and why, in words a reader with only the source can follow, and quotes no one.",
		).toEqual([]);
	});

	test("which lines count, in which files", () => {
		const root = mkdtempSync(join(tmpdir(), "psytogen-comments-"));
		made.push(root);
		const at = (path: string, lines: string[]) => {
			mkdirSync(join(root, path, ".."), { recursive: true });
			writeFileSync(join(root, path), [...lines, ""].join("\n"));
		};
		const tick = "`";
		const cited = [
			`// as brief ${tick}an-example-slug-here${tick} says`,
			"/**",
			" * the second form, D12 b",
			" */",
			"/* the quiet rule (ADR 0001) */",
			"// Owner, 2001-02-03: kept",
			"// the owner chose it",
			"// Phase 2: the second half",
		];
		const clean = [
			"// a read model 3 to 18 characters long",
			"// U+D800, a lone surrogate",
			`// the ${tick}an-example-slug-here${tick} file`,
			"// a table's owner, and the owner's column",
			"export const a = 1;",
			'const text = "brief `an-example-slug-here` and D12, 2001-02-03";',
		];
		at("packages/demo/src/deep/a.ts", [...cited, ...clean]);
		at("packages/demo/src/a.test.ts", [
			`${"test"}("kept, on 2001-02-03", () => {});`,
			"\tit(",
			'\t\t"the second (falsifier ⑴)",',
			"\t\t() => {});",
		]);
		const numbered = [
			"(a) kept",
			"(3) kept (4)",
			"(10b) kept",
			"(12′) kept",
			"(iii) kept",
			"⑴ kept",
		];
		const worded = [
			"3 attempts, then held",
			"S3: a file kept",
			"(v2) a signature",
			"(5s) a wait",
			"HTTP 2xx (a) kept",
			"(a) taken, (b) left",
		];
		at(
			"packages/demo/src/e.test.ts",
			[...numbered, ...worded].map(
				(title) => `${"test"}("${title}", () => {});`,
			),
		);
		at("packages/demo/src/i.test.ts", [
			`${"test"}("kept", () => expect(/./.test("(a) b")).toBe(is("(a) b")));`,
		]);
		at("packages/generator/templates/h.test.ts", [
			`\t${"it"}(`,
			'\t\t"(2) kept",',
			"\t\t() => {});",
		]);
		const coded = (n: number) => `${"D"}${n} b`;
		at("packages/demo/test/b.mjs", [
			"// 2001-02-03",
			`${"describe"}(\`${coded(7)}\`, () => {});`,
		]);
		at("packages/demo/src/c.d.ts", cited);
		at("packages/demo/fixtures/d.ts", cited);
		at("packages/generator/templates/e.ts", [
			`// ${coded(7)}`,
			`${"test"}("${coded(8)}", () => {});`,
		]);
		at("packages/generator/templates/f.sql", ["-- 2001-02-03", "# 2001-02-03"]);
		at("packages/generator/templates/compose.yaml", [`# ${coded(9)}`]);
		at("packages/generator/templates/.gitignore", [`# ${coded(6)}`]);
		at("packages/generator/templates/g.md", ["the owner chose D10"]);
		const counted = foundUnder(root).map(
			(each) => `${each.kind} ${each.file}:${each.line}`,
		);
		expect(counted).toEqual([
			"stage packages/demo/src/a.test.ts:3",
			"brief packages/demo/src/deep/a.ts:1",
			"decision packages/demo/src/deep/a.ts:3",
			"record packages/demo/src/deep/a.ts:5",
			"owner packages/demo/src/deep/a.ts:6",
			"date packages/demo/src/deep/a.ts:6",
			"owner packages/demo/src/deep/a.ts:7",
			"stage packages/demo/src/deep/a.ts:8",
			...numbered.map((_, i) => `ordinal packages/demo/src/e.test.ts:${i + 1}`),
			"date packages/demo/test/b.mjs:1",
			"decision packages/demo/test/b.mjs:2",
			"decision packages/generator/templates/.gitignore:1",
			"decision packages/generator/templates/compose.yaml:1",
			"decision packages/generator/templates/e.ts:1",
			"date packages/generator/templates/f.sql:1",
			"ordinal packages/generator/templates/h.test.ts:2",
		]);
		at("CLAUDE.md", [
			`- **A rule.** Kept (⚖️ Owner, 2001-02-03: *"kept"*).`,
			"- **Another.** Its reason, in its own words.",
			"See the `an-example-slug-here` file.",
		]);
		expect(
			foundInBriefing(root).map(
				(each) => `${each.kind} ${each.file}:${each.line}`,
			),
		).toEqual(["owner CLAUDE.md:1", "date CLAUDE.md:1"]);
	});
});
