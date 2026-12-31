import {
	COLOURS,
	DIRECTION,
	directionMark,
	MARKS,
	type Marks,
	type Painter,
	PLAIN,
	type Tone,
} from "@psytogen/mapper";
import type { Terminal } from "./inputs.js";

function truecolour(hex: string): string {
	const [r, g, b] = [1, 3, 5].map((at) =>
		Number.parseInt(hex.slice(at, at + 2), 16),
	);
	return `38;2;${r};${g};${b}`;
}

const DARK = new Set(["0", "1", "2", "3", "4", "5", "6", "8"]);
const LIGHT = new Set(["7", "9", "10", "11", "12", "13", "14", "15"]);

function background(value: string | undefined): "dark" | "light" | undefined {
	const fields = value?.split(";") ?? [];
	if (fields.length < 2 || fields.length > 3) return undefined;
	const last = fields[fields.length - 1] ?? "";
	if (DARK.has(last)) return "dark";
	if (LIGHT.has(last)) return "light";
	return undefined;
}

export function painterFor(terminal: Terminal): Painter {
	if (!terminal.tty) return PLAIN;
	const colour = terminal.NO_COLOR === undefined;
	const full =
		terminal.COLORTERM === "truecolor" || terminal.COLORTERM === "24bit";
	const ground = background(terminal.COLORFGBG);
	const red = full ? truecolour(COLOURS.red.night) : "31";
	const blue =
		full && ground === "dark"
			? truecolour(COLOURS.blue.night)
			: full && ground === "light"
				? truecolour(COLOURS.blue.daylight)
				: "34";
	const codes: Readonly<Record<Tone, readonly string[]>> = {
		holds: colour ? [blue] : [],
		fails: colour ? ["1", red] : ["1"],
		notRun: ["2"],
		unmanaged: ["2"],
		added: colour ? [blue] : [],
		removed: colour ? [red] : [],
		changed: ["1"],
		label: ["2"],
		bright: ["1"],
	};
	return (text, tone) => {
		const sgr = codes[tone];
		if (sgr.length === 0) return text;
		const open = `\x1b[${sgr.join(";")}m`;
		return text
			.split("\n")
			.map((line) => (line === "" ? "" : `${open}${line}\x1b[0m`))
			.join("\n");
	};
}

const REPLACEMENT = "�";

const UNSEEN = new Set([0x200b, 0x200c, 0x200d, 0x2060, 0xfeff]);

export function clean(text: string, tabs = false): string {
	let out = "";
	for (const ch of text) {
		const point = ch.codePointAt(0) ?? 0;
		if (point === 0x09) out += tabs ? "  " : REPLACEMENT;
		else if (DIRECTION.test(ch)) out += directionMark(ch);
		else if (
			point <= 0x1f ||
			(point >= 0x7f && point <= 0x9f) ||
			UNSEEN.has(point)
		)
			out += REPLACEMENT;
		else out += ch;
	}
	return out;
}

export const TTY_MARKS: Marks = {
	holds: MARKS.holds.mark,
	fails: MARKS.fails.mark,
	notRun: MARKS.notRun.mark,
};
