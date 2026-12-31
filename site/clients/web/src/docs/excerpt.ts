import { sources } from "./sources.ts";

export const MOST_LINES = 30;

const isMarker = (line: string, name: string) =>
	line.trim() === `// docs:${name}`;

export function cut(text: string, name: string, file: string): string {
	const lines = text.split("\n");
	const opens = lines.flatMap((line, at) => (isMarker(line, name) ? [at] : []));
	if (opens.length !== 1)
		throw new Error(
			`${file}: the marker // docs:${name} is written ${opens.length} times, not once`,
		);
	const from = (opens[0] ?? 0) + 1;
	const length = lines.slice(from).findIndex((line) => isMarker(line, "end"));
	if (length === -1)
		throw new Error(`${file}: no // docs:end follows // docs:${name}`);
	const body = lines.slice(from, from + length);
	if (body.some((line) => line.trim().startsWith("// docs:")))
		throw new Error(`${file}: a marker stands inside // docs:${name}`);
	const filled = body.filter((line) => line.trim() !== "");
	if (filled.length === 0)
		throw new Error(`${file}: the excerpt // docs:${name} is empty`);
	if (body.length > MOST_LINES)
		throw new Error(
			`${file}: the excerpt // docs:${name} is ${body.length} lines, more than ${MOST_LINES}`,
		);
	const shared = Math.min(
		...filled.map((line) => line.length - line.trimStart().length),
	);
	return body.map((line) => line.slice(shared)).join("\n");
}

export function excerpt(file: string, name: string): string {
	const text = sources[file];
	if (text === undefined)
		throw new Error(`${file}: not a file the documentation shows`);
	return cut(text, name, file);
}

export const KINDS = [
	"comment",
	"string",
	"property",
	"keyword",
	"number",
	"function",
	"type",
] as const;

export type Kind = (typeof KINDS)[number];

export type Token = { kind: Kind | null; text: string };

const KEYWORDS = [
	"as",
	"async",
	"await",
	"break",
	"case",
	"catch",
	"class",
	"const",
	"continue",
	"default",
	"delete",
	"do",
	"else",
	"enum",
	"export",
	"extends",
	"finally",
	"for",
	"from",
	"function",
	"if",
	"implements",
	"import",
	"in",
	"instanceof",
	"interface",
	"keyof",
	"let",
	"new",
	"null",
	"of",
	"private",
	"protected",
	"public",
	"readonly",
	"return",
	"satisfies",
	"static",
	"super",
	"switch",
	"this",
	"throw",
	"try",
	"type",
	"typeof",
	"undefined",
	"var",
	"void",
	"while",
	"yield",
];

const PRIMITIVES = [
	"any",
	"bigint",
	"boolean",
	"never",
	"number",
	"string",
	"symbol",
	"unknown",
];

const NAME = String.raw`(?<![\w$])[A-Za-z_$][\w$]*(?![\w$])`;

const anyOf = (words: string[]) =>
	String.raw`(?<![\w$])(?:${words.join("|")})(?![\w$])`;

/** Tried in the order of `KINDS` at each place, leftmost first: a quote inside a comment is the comment's. */
const PATTERNS: Record<Kind, string> = {
	comment: String.raw`\/\/[^\n]*|\/\*[\s\S]*?\*\/`,
	string: String.raw`"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\x60(?:[^\x60\\]|\\[\s\S])*\x60`,
	property: String.raw`(?<=(?:^|[{,])[ \t]*)(?<!\([^(){}\n]*)(?!default\b)${NAME}(?=\??\s*:)`,
	keyword: String.raw`(?<!\.)${anyOf(KEYWORDS)}`,
	number: String.raw`(?<![\w$.])(?:\d[\d_]*(?:\.\d+)?|true|false)(?![\w$])`,
	function: String.raw`${NAME}(?=\s*\()`,
	type: String.raw`(?<![\w$])[A-Z][\w$]*|(?<!\.)${anyOf(PRIMITIVES)}`,
};

const TOKEN = new RegExp(
	KINDS.map((kind) => `(?<${kind}>${PATTERNS[kind]})`).join("|"),
	"gm",
);

export function tokens(text: string): Token[] {
	const out: Token[] = [];
	let at = 0;
	for (const match of text.matchAll(TOKEN)) {
		if (match.index > at)
			out.push({ kind: null, text: text.slice(at, match.index) });
		const kind =
			KINDS.find((kind) => match.groups?.[kind] !== undefined) ?? null;
		out.push({ kind, text: match[0] });
		at = match.index + match[0].length;
	}
	if (at < text.length) out.push({ kind: null, text: text.slice(at) });
	return out;
}
