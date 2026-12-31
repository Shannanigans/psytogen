import { MARKS, PLAIN, PLAIN_MARKS, type Tone } from "@psytogen/mapper";
import { describe, expect, test } from "vitest";
import { clean, painterFor, TTY_MARKS } from "./ansi.js";
import type { Terminal } from "./inputs.js";

const TONES: readonly Tone[] = [
	"holds",
	"fails",
	"notRun",
	"unmanaged",
	"added",
	"removed",
	"changed",
	"label",
	"bright",
];

const ESC = "\x1b[";

const run = (codes: string, text = "x"): string =>
	`${ESC}${codes}m${text}${ESC}0m`;

function codesOf(text: string): number[][] {
	return text
		.split(ESC)
		.slice(1)
		.map((sequence) => {
			const params = sequence
				.slice(0, sequence.indexOf("m"))
				.split(";")
				.map(Number);
			const codes: number[] = [];
			for (let at = 0; at < params.length; at++) {
				const code = params[at] ?? 0;
				codes.push(code);
				if (code === 38 || code === 48) at += params[at + 1] === 2 ? 4 : 2;
			}
			return codes;
		});
}

const isColour = (codes: number[]): boolean =>
	codes.some((c) => (c >= 30 && c <= 38) || (c >= 90 && c <= 97));

const isGround = (codes: number[]): boolean =>
	codes.some((c) => (c >= 40 && c <= 49) || (c >= 100 && c <= 107));

const tty = (env: Omit<Terminal, "tty">) => painterFor({ tty: true, ...env });

const everyTone = (env: Omit<Terminal, "tty">): [Tone, string][] =>
	TONES.map((tone) => [tone, tty(env)("x", tone)]);

describe("painterFor (The terminal)", () => {
	test("off a TTY it is PLAIN itself, whatever the environment, and PLAIN changes no byte", () => {
		for (const env of [
			{},
			{ COLORTERM: "truecolor", COLORFGBG: "15;0" },
			{ NO_COLOR: "1" },
		]) {
			expect(painterFor({ tty: false, ...env })).toBe(PLAIN);
		}
		for (const tone of TONES) {
			for (const text of ["", "▲ x", "a\nb\n", `${ESC}1mx${ESC}0m`]) {
				expect(PLAIN(text, tone)).toBe(text);
			}
		}
	});

	test("each tone's codes: red the one red as truecolour under COLORTERM truecolor or 24bit, else 31; fails bold; changed and bright bold; label, notRun and unmanaged dim", () => {
		for (const COLORTERM of ["truecolor", "24bit"]) {
			expect(everyTone({ COLORTERM, COLORFGBG: "15;0" })).toEqual([
				["holds", run("38;2;111;155;245")],
				["fails", run("1;38;2;230;77;77")],
				["notRun", run("2")],
				["unmanaged", run("2")],
				["added", run("38;2;111;155;245")],
				["removed", run("38;2;230;77;77")],
				["changed", run("1")],
				["label", run("2")],
				["bright", run("1")],
			]);
		}
		for (const COLORTERM of [undefined, "", "TrueColor", "TRUECOLOR", "1"]) {
			expect(everyTone({ COLORTERM, COLORFGBG: "15;0" })).toEqual([
				["holds", run("34")],
				["fails", run("1;31")],
				["notRun", run("2")],
				["unmanaged", run("2")],
				["added", run("34")],
				["removed", run("31")],
				["changed", run("1")],
				["label", run("2")],
				["bright", run("1")],
			]);
		}
	});

	test("blue follows COLORFGBG's background with truecolour, else 34", () => {
		const blue = (COLORFGBG: string | undefined) =>
			tty({ COLORTERM: "truecolor", COLORFGBG })("x", "holds");
		for (const dark of ["15;0", "0;8", "7;6", "15;default;0"]) {
			expect(blue(dark)).toBe(run("38;2;111;155;245"));
		}
		for (const light of ["0;default;15", "0;7", "0;15", "0;9"]) {
			expect(blue(light)).toBe(run("38;2;47;95;208"));
		}
		for (const unknown of [
			undefined,
			"",
			"0;default",
			"default;default",
			"15",
			"0;16",
			"0;-1",
			"0;07",
			"0; 7",
			"0;15;0;7",
		]) {
			expect(blue(unknown)).toBe(run("34"));
		}
		expect(tty({ COLORFGBG: "15;0" })("x", "holds")).toBe(run("34"));
	});

	test("NO_COLOR, set to anything, the empty value included, drops every colour and keeps bold and dim", () => {
		for (const NO_COLOR of ["1", "", "0"]) {
			const painted = everyTone({
				NO_COLOR,
				COLORTERM: "truecolor",
				COLORFGBG: "15;0",
			});
			expect(
				codesOf(painted.map(([, text]) => text).join("")).some(isColour),
			).toBe(false);
			expect(painted).toEqual([
				["holds", "x"],
				["fails", run("1")],
				["notRun", run("2")],
				["unmanaged", run("2")],
				["added", "x"],
				["removed", "x"],
				["changed", run("1")],
				["label", run("2")],
				["bright", run("1")],
			]);
		}
	});

	test("never a background code; each line its own run, closed by 0m; nothing painted for nothing", () => {
		for (const env of [
			{},
			{ COLORTERM: "truecolor", COLORFGBG: "15;0" },
			{ COLORTERM: "24bit", COLORFGBG: "0;15" },
			{ NO_COLOR: "", COLORTERM: "truecolor" },
		]) {
			const paint = tty(env);
			for (const tone of TONES) {
				const painted = paint("a\n\nb\n", tone);
				expect(codesOf(painted).some(isGround)).toBe(false);
				const lines = painted.split("\n");
				expect(lines).toHaveLength(4);
				expect([lines[1], lines[3]]).toEqual(["", ""]);
				const runs: [string, string][] = [
					[lines[0] ?? "", "a"],
					[lines[2] ?? "", "b"],
				];
				for (const [line, text] of runs) {
					expect(
						line === text ||
							(line.startsWith(ESC) &&
								line.endsWith(`${text}${ESC}0m`) &&
								line.split(ESC).length === 3),
					).toBe(true);
				}
				expect(paint("", tone)).toBe("");
				expect(paint("\n", tone)).toBe("\n");
			}
		}
	});

	test("TTY_MARKS: the check marks the renderers write on a TTY are the record's, from MARKS: ● holds, ▲ fails, ○ not run, none of them a plain glyph", () => {
		expect(TTY_MARKS).toEqual({
			holds: MARKS.holds.mark,
			fails: MARKS.fails.mark,
			notRun: MARKS.notRun.mark,
		});
		expect(TTY_MARKS).toEqual({ holds: "●", fails: "▲", notRun: "○" });
		expect(PLAIN_MARKS).toEqual({ holds: "✓", fails: "✗", notRun: "·" });
		for (const mark of Object.values(TTY_MARKS)) {
			expect(mark).toHaveLength(1);
			expect(Object.values(PLAIN_MARKS)).not.toContain(mark);
		}
	});
});

describe("clean", () => {
	const REPLACEMENT = "�";
	const range = (from: number, to: number): string[] =>
		Array.from({ length: to - from + 1 }, (_, i) =>
			String.fromCodePoint(from + i),
		);

	test("each C0 control but tab, U+007F and each C1 control is U+FFFD, alone and inside a text", () => {
		const controls = [
			...range(0x00, 0x08),
			...range(0x0a, 0x1f),
			"\u007f",
			...range(0x80, 0x9f),
		];
		expect(controls).toHaveLength(9 + 22 + 1 + 32);
		for (const control of controls) {
			expect(clean(control)).toBe(REPLACEMENT);
			expect(clean(`a${control}b`)).toBe(`a${REPLACEMENT}b`);
		}
		expect(clean("\u001b]0;owned\u0007\u001b[2J\u001b[8mhidden")).toBe(
			`${REPLACEMENT}]0;owned${REPLACEMENT}${REPLACEMENT}[2J${REPLACEMENT}[8mhidden`,
		);
	});

	test("a tab is U+FFFD by default, two spaces in a file's line (tabs true)", () => {
		expect(clean("a\tb")).toBe(`a${REPLACEMENT}b`);
		expect(clean("a\tb", false)).toBe(`a${REPLACEMENT}b`);
		expect(clean("a\tb", true)).toBe("a  b");
		expect(clean("\t\u001b", true)).toBe(`  ${REPLACEMENT}`);
	});

	test("a text with no control is returned as it was: printable ASCII, U+00A0 on, wide and astral characters", () => {
		for (const text of [
			"",
			" !~",
			range(0x20, 0x7e).join(""),
			" é—●▲○",
			"漢字",
			"😀 𝒜",
			"�",
		]) {
			expect(clean(text)).toBe(text);
			expect(clean(text, true)).toBe(text);
		}
	});

	test("each direction character is its code point and each zero-width character U+FFFD, alone and inside a text; a combining mark is kept", () => {
		const direction = [
			"\u061c",
			"\u200e",
			"\u200f",
			...range(0x202a, 0x202e),
			...range(0x2066, 0x2069),
		];
		expect(direction).toHaveLength(12);
		for (const ch of direction) {
			const mark = `⟨U+${(ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}⟩`;
			expect(clean(ch)).toBe(mark);
			expect(clean(`a${ch}b`, true)).toBe(`a${mark}b`);
		}
		for (const ch of ["\u200b", "\u200c", "\u200d", "\u2060", "\ufeff"]) {
			expect(clean(ch)).toBe(REPLACEMENT);
			expect(clean(`a${ch}b`, true)).toBe(`a${REPLACEMENT}b`);
		}
		expect(clean("report\u202etxt.exe")).toBe("report⟨U+202E⟩txt.exe");
		expect(clean("👩\u200d💻")).toBe(`👩${REPLACEMENT}💻`);
		expect(clean("e\u0301")).toBe("e\u0301");
		for (const ch of ["\u200a", "\u2061", "\u202f", "\u2065"])
			expect(clean(ch)).toBe(ch);
	});
});
