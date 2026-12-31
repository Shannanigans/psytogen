import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { cut, excerpt, KINDS, MOST_LINES, tokens } from "./excerpt.ts";
import { sources } from "./sources.ts";

const EXCERPTS = [
	{
		file: "backend/src/modules/Waitlist/facts.ts",
		name: "fact",
		first: "export const Joined = Schema.Struct({",
		last: "export type Fact = typeof Fact.Type;",
		lines: 8,
	},
	{
		file: "backend/src/modules/Waitlist/state.ts",
		name: "apply",
		first: "export type State = { id: string | null };",
		last: "}",
		lines: 10,
	},
	{
		file: "backend/src/modules/Waitlist/services/join.ts",
		name: "step",
		first: "// The address was on the list already, or has been taken off.",
		last: "return facts.length;",
		lines: 14,
	},
] as const;

test("each file the pages show is named by its path from the project's root, which holds its text", () => {
	const root = new URL("../../../../", import.meta.url);
	expect(Object.keys(sources)).toHaveLength(EXCERPTS.length);
	for (const [file, text] of Object.entries(sources))
		expect(readFileSync(new URL(file, root), "utf8"), file).toBe(text);
});

describe("the excerpts the pages show", () => {
	for (const { file, name, first, last, lines } of EXCERPTS) {
		test(`${file} // docs:${name}: ${lines} lines, from its first to its last`, () => {
			const text = excerpt(file, name).split("\n");
			expect(text).toHaveLength(lines);
			expect(text.length).toBeLessThan(MOST_LINES + 1);
			expect(text[0]).toBe(first);
			expect(text.at(-1)).toBe(last);
			expect(text.join("\n")).not.toContain("// docs:");
		});
	}
});

describe("cut throws, naming the file", () => {
	test("for a marker absent", () => {
		expect(() => cut("const a = 1;\n", "x", "f.ts")).toThrow(
			"f.ts: the marker // docs:x is written 0 times, not once",
		);
	});

	test("for a marker written twice", () => {
		const text = "// docs:x\na\n// docs:end\n// docs:x\nb\n// docs:end\n";
		expect(() => cut(text, "x", "f.ts")).toThrow(
			"f.ts: the marker // docs:x is written 2 times, not once",
		);
	});

	test("for no // docs:end after the marker", () => {
		expect(() => cut("// docs:x\na\n", "x", "f.ts")).toThrow(
			"f.ts: no // docs:end follows // docs:x",
		);
	});

	test("for another marker inside the excerpt", () => {
		const text = "// docs:x\na\n// docs:y\n// docs:end\n";
		expect(() => cut(text, "x", "f.ts")).toThrow(
			"f.ts: a marker stands inside // docs:x",
		);
	});

	test("for an empty excerpt", () => {
		expect(() => cut("// docs:x\n\n// docs:end\n", "x", "f.ts")).toThrow(
			"f.ts: the excerpt // docs:x is empty",
		);
	});

	test(`for an excerpt of ${MOST_LINES + 1} lines`, () => {
		const body = Array.from({ length: MOST_LINES + 1 }, (_, i) => `l${i}`);
		const text = ["// docs:x", ...body, "// docs:end"].join("\n");
		expect(() => cut(text, "x", "f.ts")).toThrow(
			`f.ts: the excerpt // docs:x is ${MOST_LINES + 1} lines, more than ${MOST_LINES}`,
		);
	});

	test("and not for an excerpt of the most lines, its shared indentation removed", () => {
		const body = Array.from({ length: MOST_LINES }, (_, i) => `\t\tl${i}`);
		const text = ["\t\t// docs:x", ...body, "\t\t// docs:end"].join("\n");
		expect(cut(text, "x", "f.ts").split("\n")).toEqual(
			body.map((line) => line.slice(2)),
		);
	});

	test("for a file the documentation does not show", () => {
		expect(() => excerpt("backend/nowhere.ts", "x")).toThrow(
			"backend/nowhere.ts: not a file the documentation shows",
		);
	});
});

describe("tokens", () => {
	test.each(EXCERPTS.map(({ file, name }) => [file, name]))(
		"%s // docs:%s: joined, its tokens are the excerpt exactly",
		(file, name) => {
			const text = excerpt(file, name);
			expect(
				tokens(text)
					.map(({ text }) => text)
					.join(""),
			).toBe(text);
		},
	);

	test("the step's excerpt holds a token of every kind", () => {
		const kinds = new Set(
			tokens(
				excerpt("backend/src/modules/Waitlist/services/join.ts", "step"),
			).map(({ kind }) => kind),
		);
		expect([...kinds].filter((kind) => kind !== null).toSorted()).toEqual(
			[...KINDS].toSorted(),
		);
	});

	test.each([
		[
			'const a = "x // y";',
			[
				["keyword", "const"],
				["string", '"x // y"'],
			],
		],
		["// it's here", [["comment", "// it's here"]]],
		[
			"Effect.try({ try: f })",
			[
				["type", "Effect"],
				["function", "try"],
				["property", "try"],
			],
		],
		[
			"{ type: z.literal(1) }",
			[
				["property", "type"],
				["function", "literal"],
				["number", "1"],
			],
		],
		[
			"export type T = string | null;",
			[
				["keyword", "export"],
				["keyword", "type"],
				["type", "T"],
				["type", "string"],
				["keyword", "null"],
			],
		],
		[
			"return `a $" + "{b}`;",
			[
				["keyword", "return"],
				["string", "`a $" + "{b}`"],
			],
		],
		[
			"function apply(state: State, fact: Fact): State {",
			[
				["keyword", "function"],
				["function", "apply"],
				["type", "State"],
				["type", "Fact"],
				["type", "State"],
			],
		],
		[
			'decide(state, { type: "join", email: input.email })',
			[
				["function", "decide"],
				["property", "type"],
				["string", '"join"'],
				["property", "email"],
			],
		],
		[
			"{\n\tid: x,\n\tname?: string,\n}",
			[
				["property", "id"],
				["property", "name"],
				["type", "string"],
			],
		],
		[
			'switch (k) {\n\tcase "a":\n\t\treturn true;\n\tdefault:\n\t\treturn false;\n}',
			[
				["keyword", "switch"],
				["keyword", "case"],
				["string", '"a"'],
				["keyword", "return"],
				["number", "true"],
				["keyword", "default"],
				["keyword", "return"],
				["number", "false"],
			],
		],
		[
			"held.at(-1)?.seq ?? x1 ? null : 0.5",
			[
				["function", "at"],
				["number", "1"],
				["keyword", "null"],
				["number", "0.5"],
			],
		],
		[
			"const s: string = z.string(MOST_LINES);",
			[
				["keyword", "const"],
				["type", "string"],
				["function", "string"],
				["type", "MOST_LINES"],
			],
		],
	])("%s: its tokens of a kind", (text, expected) => {
		expect(
			tokens(text)
				.filter(({ kind }) => kind !== null)
				.map(({ kind, text }) => [kind, text]),
		).toEqual(expected);
	});
});
