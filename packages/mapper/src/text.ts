export const HOLE = "*";

export const KEYED = `-${HOLE}`;

export function compareText(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

export function compareSystems(a: string, b: string): number {
	return compareText(a.toLowerCase(), b.toLowerCase()) || compareText(a, b);
}

// biome-ignore lint/complexity/useRegexLiterals: a literal is built into the raw characters
export const DIRECTION = new RegExp(
	"[\\u061c\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]",
);

export const directionMark = (character: string): string =>
	`⟨U+${(character.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}⟩`;

const DIRECTION_PARTS = new RegExp(`(${DIRECTION.source})`, "u");

export const markedText = (text: string): string =>
	DIRECTION.test(text)
		? text
				.split(DIRECTION_PARTS)
				.map((part, at) => (at % 2 === 1 ? directionMark(part) : part))
				.join("")
		: text;
