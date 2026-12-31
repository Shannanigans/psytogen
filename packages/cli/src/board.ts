import { place } from "@psytogen/mapper";
import { Data } from "effect";

export const BRIEFS_DIRECTORY = place("docsPart", { part: "briefs" });

export const BOARD_FILE = `${BRIEFS_DIRECTORY}/README.md`;

type Prefix =
	| "needs-a-person"
	| "failed"
	| "wip"
	| "next"
	| "todo"
	| "todo-blocked"
	| "draft"
	| "later"
	| "done"
	| "dropped";

export type BriefState = {
	readonly means: string;
	readonly words: readonly string[];
	readonly moves: readonly Prefix[];
};

export const BRIEF_STATES: Readonly<Record<Prefix, BriefState>> = {
	"needs-a-person": {
		means:
			"an attempt is under way and waits on a person: an answer, an approval, a sign-in",
		words: ["✋ Needs a person"],
		moves: ["failed", "wip", "dropped"],
	},
	failed: {
		means:
			"an attempt ended without delivering; its outcome says what its gates showed",
		words: ["❌ Failed"],
		moves: ["wip", "next", "todo", "todo-blocked", "draft", "later", "dropped"],
	},
	wip: {
		means: "an agent is on it",
		words: ["🔵 In progress"],
		moves: [
			"needs-a-person",
			"failed",
			"todo",
			"todo-blocked",
			"later",
			"done",
			"dropped",
		],
	},
	next: {
		means: "the one to pick up next",
		words: ["🟡 Accepted"],
		moves: ["wip", "todo", "todo-blocked", "draft", "later", "dropped"],
	},
	todo: {
		means: "drafted and accepted; not started",
		words: ["🟡 Accepted"],
		moves: ["wip", "next", "todo-blocked", "draft", "later", "dropped"],
	},
	"todo-blocked": {
		means: "accepted; waits on a named prerequisite",
		words: ["🟡 Accepted"],
		moves: ["wip", "next", "todo", "draft", "later", "dropped"],
	},
	draft: {
		means: "written; not yet accepted",
		words: ["📝 Draft"],
		moves: ["wip", "next", "todo", "todo-blocked", "later", "dropped"],
	},
	later: {
		means: "deferred by the owner; not blocked, just not now",
		words: ["⏳ Later"],
		moves: ["wip", "next", "todo", "todo-blocked", "draft", "dropped"],
	},
	done: {
		means: "delivered and reviewed",
		words: [
			"✅ Done (uncommitted)",
			"✅ Done (committed `sha`)",
			"✅ Done, reviewed",
		],
		moves: [],
	},
	dropped: {
		means: "withdrawn — the close block says on whose word or which finding",
		words: ["🗑️ Dropped"],
		moves: [],
	},
};

const STATES = new Map<string, BriefState>(Object.entries(BRIEF_STATES));

const ROW_ORDER = [...STATES.keys()];

const either = (items: readonly string[]) =>
	items.length < 2
		? (items[0] ?? "")
		: `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`;

const markOf = (text: string) => text.trim().split(/\s/)[0] ?? "";

function disagreement(
	prefix: string,
	state: BriefState,
	status: string,
): string | undefined {
	const mark = markOf(status);
	if (state.words.some((word) => markOf(word) === mark)) return undefined;
	const own = either(state.words);
	const others = [...STATES]
		.filter(([, other]) => other.words.some((word) => markOf(word) === mark))
		.map(([name]) => `${name}--`);
	if (others.length === 0) {
		return `its status opens with "${mark}", no state's word: open it with ${own}`;
	}
	return `its status opens with ${mark}, a word of ${either(others)}, and its prefix is ${prefix}--: the prefix is the state, so rename the file under ${either(others)} or open its status with ${own}`;
}

const BRIEF_NAME = /^([a-z][a-z-]*?)--(.+)\.md$/;

export class BoardUnreadable extends Data.TaggedError("BoardUnreadable")<{
	readonly line: string;
}> {}

export const BOARD_UNREADABLE = {
	reason: (line: string, root: string, given: string) =>
		line.split(root).join(given),
	next: "make the briefs' directory and its board readable",
};

export type BoardWritten =
	| { readonly ok: true; readonly text: string; readonly rows: number }
	| { readonly ok: false; readonly problems: readonly string[] };

class Unreadable extends Error {
	constructor(
		readonly line: number,
		why: string,
	) {
		super(why);
	}
}

const withoutReturn = (line: string) =>
	line.endsWith("\r") ? line.slice(0, -1) : line;

export function cellsOf(line: string): string[] {
	const inner = line
		.trim()
		.replace(/^\|/, "")
		.replace(/(?<!\\)\|$/, "");
	return inner.split(/(?<!\\)\|/).map((cell) => cell.trim());
}

function tableUnder(
	lines: readonly string[],
	heading: string,
): { header: number; firstRow: number; end: number } | undefined {
	const at = lines.indexOf(heading);
	if (at === -1) return undefined;
	let header = at + 1;
	while (header < lines.length && !lines[header]?.startsWith("|")) {
		if (lines[header]?.startsWith("## ")) return undefined;
		header++;
	}
	const separator = lines[header + 1];
	if (
		separator === undefined ||
		!cellsOf(separator).every((cell) => /^:?-+:?$/.test(cell))
	) {
		return undefined;
	}
	let end = header + 2;
	while (end < lines.length && lines[end]?.startsWith("|")) end++;
	return { header, firstRow: header + 2, end };
}

export function frontMatterOf(
	text: string,
	columns: readonly string[],
): Map<string, string> {
	const lines = text.split("\n").map(withoutReturn);
	const fields = new Map<string, string>();
	if (lines[0] !== "---") return fields;
	const end = lines.indexOf("---", 1);
	if (end === -1) {
		throw new Unreadable(
			1,
			"its front matter opens with --- and no --- closes it",
		);
	}
	const given = new Set<string>();
	for (let i = 1; i < end; i++) {
		const line = lines[i] as string;
		if (line.trim() === "") continue;
		const match = /^([A-Za-z][\w-]*):(?:[ \t]+(.*))?$/.exec(line);
		if (match === null) {
			throw new Unreadable(i + 1, `"${line}" is not key: value`);
		}
		const key = match[1] as string;
		const raw = (match[2] ?? "").trim();
		if (!columns.includes(key)) {
			throw new Unreadable(
				i + 1,
				`${key} is no column of the board's (${columns.join(", ")})`,
			);
		}
		if (given.has(key)) throw new Unreadable(i + 1, `${key} is given twice`);
		given.add(key);
		let value = raw;
		if (raw.startsWith('"')) {
			try {
				value = JSON.parse(raw) as string;
			} catch {
				throw new Unreadable(
					i + 1,
					`the quoted value of ${key} does not parse`,
				);
			}
		}
		if (/[\r\n]/.test(value)) {
			throw new Unreadable(
				i + 1,
				`${key} holds a line break: a cell is one line`,
			);
		}
		if (/(?<!\\)\|/.test(value)) {
			throw new Unreadable(
				i + 1,
				`${key} holds a | not written \\|: the row would split there`,
			);
		}
		if (value !== "") fields.set(key, value);
	}
	return fields;
}

export function writtenBoard(
	board: string,
	names: readonly string[],
	read: (name: string) => string,
): BoardWritten {
	const lines = board.split("\n");
	const plain = lines.map(withoutReturn);
	const table = tableUnder(plain, "## Status board");
	const header = table === undefined ? [] : cellsOf(plain[table.header] ?? "");
	if (table === undefined || header[0] !== "Brief") {
		return {
			ok: false,
			problems: [
				`${BOARD_FILE}: no table under "## Status board" opens with a Brief column`,
			],
		};
	}
	const columns = header.slice(1).map((cell) => cell.toLowerCase());
	const problems: string[] = [];
	const rows: { order: number; name: string; row: string }[] = [];
	const nameOf = new Map<string, string>();
	const unprefixed = (name: string) =>
		`${BRIEFS_DIRECTORY}/${name}: no state's prefix opens its name: rename the file under ${either(ROW_ORDER.map((other) => `${other}--`))}`;
	for (const name of [...names].sort()) {
		const named = BRIEF_NAME.exec(name);
		if (named === null) {
			if (/[a-z]/.test(name.replace(/\.md$/, ""))) {
				problems.push(unprefixed(name));
			}
			continue;
		}
		const prefix = named[1] as string;
		const slug = named[2] as string;
		const other = nameOf.get(slug);
		if (other !== undefined) {
			problems.push(
				`${BRIEFS_DIRECTORY}/${name}: ${other} is the same brief under another prefix`,
			);
			continue;
		}
		nameOf.set(slug, name);
		const state = STATES.get(prefix);
		if (state === undefined) {
			problems.push(unprefixed(name));
			continue;
		}
		const second = BRIEF_NAME.exec(`${slug}.md`);
		if (second !== null && STATES.has(second[1] as string)) {
			problems.push(
				`${BRIEFS_DIRECTORY}/${name}: its name opens with two states' prefixes, ${prefix}-- and ${second[1]}--: a brief is in one state, so rename the file ${prefix}--${second[2]}.md or ${second[1]}--${second[2]}.md`,
			);
			continue;
		}
		let fields: Map<string, string>;
		try {
			fields = frontMatterOf(read(name), columns);
		} catch (error) {
			if (!(error instanceof Unreadable)) throw error;
			problems.push(
				`${BRIEFS_DIRECTORY}/${name}:${error.line}: ${error.message}`,
			);
			continue;
		}
		const status = fields.get("status");
		const against =
			status === undefined ? undefined : disagreement(prefix, state, status);
		if (against !== undefined) {
			problems.push(`${BRIEFS_DIRECTORY}/${name}: ${against}`);
			continue;
		}
		if (state.moves.length === 0) continue;
		const cells = columns.map(
			(column) =>
				fields.get(column) ??
				(column === "status" ? state.words[0] : undefined) ??
				"—",
		);
		rows.push({
			order: ROW_ORDER.indexOf(prefix),
			name,
			row: `| ${[`[\`${slug}\`](${name})`, ...cells].join(" | ")} |`,
		});
	}
	if (problems.length > 0) return { ok: false, problems };
	rows.sort((a, b) =>
		a.order !== b.order ? a.order - b.order : a.name < b.name ? -1 : 1,
	);
	const ending = lines[table.firstRow - 1]?.endsWith("\r") === true ? "\r" : "";
	const text = [
		...lines.slice(0, table.firstRow),
		...rows.map(({ row }) => `${row}${ending}`),
		...lines.slice(table.end),
	].join("\n");
	return { ok: true, text, rows: rows.length };
}
