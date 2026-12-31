import type { EvalResultRead } from "@psytogen/mapper";
import type {
	Cell,
	EvalCaseRead,
	EvalEntry,
	EvalListed,
	EvalRunRead,
	FactRead,
	KeptRead,
	ReplayedRead,
} from "../reads.js";
import { factSays, kindWords } from "./instances.js";

export const committedOf = (e: EvalEntry): readonly EvalResultRead[] =>
	typeof e.committed === "object" && e.committed !== null
		? e.committed.results
		: [];

export const committedFor = (
	e: EvalEntry,
	c: Pick<Cell, "case" | "point" | "change">,
): EvalResultRead | undefined =>
	committedOf(e).find(
		(r) => r.case === c.case && r.point === c.point && r.change === c.change,
	);

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const ageWords = (ms: number): string => {
	const ago = (n: number, unit: string) =>
		`${n} ${unit}${n === 1 ? "" : "s"} ago`;
	if (ms < MINUTE) return "just now";
	if (ms < HOUR) return ago(Math.floor(ms / MINUTE), "minute");
	if (ms < DAY) return ago(Math.floor(ms / HOUR), "hour");
	if (ms < 2 * DAY) return "yesterday";
	if (ms < 14 * DAY) return ago(Math.floor(ms / DAY), "day");
	if (ms < 60 * DAY) return ago(Math.floor(ms / (7 * DAY)), "week");
	if (ms < 730 * DAY) return ago(Math.floor(ms / (30 * DAY)), "month");
	return ago(Math.floor(ms / (365 * DAY)), "year");
};

export const commitWords = (
	{ commit }: Pick<EvalListed, "commit">,
	now: number,
): string =>
	commit === null
		? "not committed"
		: commit === "no repository"
			? "in no repository"
			: `${commit.id}${commit.shallow ? " or earlier · shallow clone" : ` · ${ageWords(now - Date.parse(commit.at))}`}${commit.changed ? " · changed since" : ""}`;

export const committedWords = (
	e: Pick<EvalListed, "committed" | "commit">,
	now: number,
): string => {
	if (e.committed === null) return "no committed result";
	if (e.committed === "unreadable") return "committed result unreadable";
	return `${typeof e.commit === "object" && e.commit !== null ? "committed" : "result"} ${commitWords(e, now)}`;
};

export type Tone = "pass" | "fail" | "unaccepted";

const passesOf = (
	all: readonly EvalResultRead[],
): { readonly words: string; readonly tone: Tone } => {
	const passing = all.filter((r) => r.verdict === "pass").length;
	return {
		words: `${passing} of ${all.length} pass`,
		tone: passing === all.length ? "pass" : "fail",
	};
};

export const standingOf = (
	e: EvalEntry,
): { readonly words: string; readonly tone: Tone } => {
	if (e.unaccepted) return { words: "no accepted result", tone: "unaccepted" };
	if (e.committed === "unreadable")
		return { words: "result unreadable", tone: "fail" };
	return passesOf(e.committed?.results ?? []);
};

export const caseStandingOf = (
	e: EvalEntry,
	name: string,
): { readonly words: string; readonly tone: Tone } => {
	const own = e.cells.flatMap((c) =>
		c.case === name ? (committedFor(e, c) ?? []) : [],
	);
	return own.length === 0
		? { words: "no accepted result", tone: "unaccepted" }
		: passesOf(own);
};

export const cutsOf = (
	e: EvalEntry,
	name: string | undefined,
): ReadonlyMap<string, number> =>
	new Map(e.cuts.flatMap((c) => (c.case === name ? [[c.point, c.cutAt]] : [])));

export const casesWords = (e: EvalEntry): string => {
	if (e.cases.length === 0) return "not read";
	if (e.cases.every((k) => k.history === null))
		return `none yet: its first run records ${e.cases.map((k) => k.name).join(", ")}`;
	const told = e.cases.filter((k) => k.outcome).length;
	return `${e.cases.map((k) => k.name).join(", ")}${told === 0 ? "" : ` · ${told} with an outcome`}`;
};

export type TableRow =
	| { readonly kind: "head"; readonly head: EvalCaseRead }
	| { readonly kind: "cell"; readonly cell: Cell };

export const tableRowsOf = (
	e: EvalEntry,
	unfolded: ReadonlySet<string>,
): TableRow[] =>
	e.cases.flatMap((head): TableRow[] => [
		{ kind: "head", head },
		...(unfolded.has(head.name)
			? e.cells
					.filter((cell) => cell.case === head.name)
					.map((cell) => ({ kind: "cell" as const, cell }))
			: []),
	]);

export type CaseMark = "pass" | "fail" | "none";

export const marksByChange = (
	e: EvalEntry,
	name: string,
): {
	readonly change: string;
	readonly marks: readonly {
		readonly point: string;
		readonly mark: CaseMark;
	}[];
}[] => {
	const reached = (e.points ?? [])
		.map((p) => p.name)
		.filter((point) =>
			e.cells.some((c) => c.case === name && c.point === point),
		);
	return (e.changes ?? []).map((change) => ({
		change,
		marks: reached.map((point) => ({
			point,
			mark: committedFor(e, { case: name, point, change })?.verdict ?? "none",
		})),
	}));
};

export const leftOf = (e: EvalEntry, name: string): string[] =>
	e.left.filter((l) => l.case === name).map((l) => l.point);

export const fromFailure = (head: EvalCaseRead): boolean =>
	head.history !== null &&
	(head.history.state === "failed" || head.history.state === "held");

export const keyOf = (id: string, flow: string): string =>
	id.startsWith(`${flow}:`) ? id.slice(flow.length + 1) : id;

export const sizeWords = (bytes: number): string =>
	bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;

export type Column =
	| { readonly kind: "committed" }
	| { readonly kind: "run"; readonly run: EvalRunRead; readonly n: number };

export const columnsOf = (
	runs: readonly EvalRunRead[],
	first: number,
): Column[] => [
	{ kind: "committed" },
	...runs.map((run, i) => ({ kind: "run" as const, run, n: first + i + 1 })),
];

export type Shown = Pick<
	EvalResultRead,
	| "cutAt"
	| "until"
	| "verdict"
	| "by"
	| "score"
	| "reason"
	| "person"
	| "spend"
	| "differing"
>;

export type Holding =
	| { readonly kind: "empty"; readonly words: string }
	| {
			readonly kind: "unfinished";
			readonly words: string;
			readonly line: string | undefined;
	  }
	| {
			readonly kind: "result";
			readonly shown: Shown;
			readonly agreement: string | undefined;
			readonly agrees: boolean;
	  };

export const holdingOf = (e: EvalEntry, c: Cell, column: Column): Holding => {
	if (column.kind === "committed") {
		const entry = committedFor(e, c);
		return entry === undefined
			? { kind: "empty", words: "none committed" }
			: { kind: "result", shown: entry, agreement: undefined, agrees: true };
	}
	const { run } = column;
	if (run.case !== c.case || run.point !== c.point || run.change !== c.change)
		return { kind: "empty", words: "—" };
	const shown = run.result;
	if (shown === undefined)
		return { kind: "unfinished", words: run.state, line: run.error };
	const agrees = run.agrees === true;
	return {
		kind: "result",
		shown,
		agrees,
		agreement: agrees
			? committedFor(e, c) === undefined
				? "nothing committed: pass agrees"
				: "agrees with the committed"
			: "differs from the committed",
	};
};

export const differWords = (n: number): string =>
	n === 1 ? "1 fact differs" : `${n} facts differ`;

export const credits = (n: number): string => n.toFixed(4);

const askedOf = ({ spend }: Pick<Shown, "spend">) => [
	spend.replayed,
	spend.person,
	spend.judge,
];

export const askedNoModel = (shown: Pick<Shown, "spend">): boolean =>
	askedOf(shown).every((part) => part.calls === 0);

export const spentWords = (shown: Pick<Shown, "spend">): string =>
	askedNoModel(shown)
		? "no model"
		: `${credits(askedOf(shown).reduce((n, part) => n + part.credits, 0))} cr`;

export const leftRecordingAt = (shown: Shown | undefined): number | undefined =>
	shown?.differing[0]?.seq;

export const ruledWords = (e: EvalEntry, shown: Shown): string =>
	shown.by === "outcome"
		? `its case's outcome: the judge's score ${shown.score}, at least ${e.pass?.score ?? "the rule's"}; ${differWords(shown.differing.length)}, not counted`
		: `the eval's rule, ${e.passText ?? "not read"}: ${differWords(shown.differing.length)}, score ${shown.score}`;

type Kept = Extract<ReplayedRead["read"], { readonly kept: true }>;

export const personIs = (person: Kept["person"]): string =>
	person.model ? `a model, ${person.sight}` : "a script";

export const personWords = (kept: Kept): string => {
	const { recording, person, first } = kept.answered;
	if (person > 0)
		return `${personIs(kept.person)} · ${person} answer${person === 1 ? "" : "s"} from seq ${first}${recording === 0 ? "" : `, ${recording} given back`}`;
	if (recording > 0)
		return `never asked: ${recording} answer${recording === 1 ? "" : "s"} given back as recorded`;
	return "no wait a person answers";
};

export const answeredWords = (kept: Kept, seq: number): string | undefined => {
	const answer = kept.answers.find((a) => a.seq === seq);
	return answer === undefined
		? undefined
		: answer.by === "recording"
			? "the recording: its answer given back"
			: `the person: ${personIs(kept.person)}`;
};

export const pointsWords = (e: EvalEntry): string => e.pointsText ?? "not read";

export type Mark = {
	readonly line: string;
	readonly cut: boolean;
	readonly left?: true;
};

const cutMark = (c: Cell): Mark => ({
	line: `point ${c.point}: replayed from here`,
	cut: true,
});

const untilMark = (c: Cell, until: number | string): Mark => ({
	line: `until ${c.until ?? until}: the replay stops here`,
	cut: false,
});

const marked = () => {
	const marks = new Map<number, Mark[]>();
	return {
		marks,
		add: (seq: number, mark: Mark) =>
			marks.set(seq, [...(marks.get(seq) ?? []), mark]),
	};
};

export const marksOf = (
	e: EvalEntry,
	caseName: string | undefined,
	c: Cell | undefined,
	shown: Shown | undefined,
): ReadonlyMap<number, readonly Mark[]> => {
	const { marks, add } = marked();
	const cuts = cutsOf(e, caseName);
	for (const p of e.points ?? []) {
		if (p.name === c?.point) continue;
		const cut = cuts.get(p.name);
		if (cut !== undefined) add(cut, { line: `point ${p.name}`, cut: false });
	}
	if (c !== undefined && shown !== undefined) {
		add(shown.cutAt, cutMark(c));
		if (shown.until !== undefined) add(shown.until, untilMark(c, shown.until));
		const left = leftRecordingAt(shown);
		if (left !== undefined)
			add(left - 1, {
				line: "the run leaves the recording here",
				cut: false,
				left: true,
			});
	}
	return marks;
};

export const replayedMarksOf = (
	c: Cell | undefined,
	shown: Shown | undefined,
	last: number | null,
): ReadonlyMap<number, readonly Mark[]> => {
	const { marks, add } = marked();
	if (c === undefined || shown === undefined) return marks;
	add(shown.cutAt, cutMark(c));
	if (c.until !== undefined && last !== null) add(last, untilMark(c, last));
	const left = leftRecordingAt(shown);
	if (left !== undefined)
		add(left - 1, {
			line: "the person answers from here",
			cut: false,
			left: true,
		});
	return marks;
};

export const sameSlot = (a: Mark, b: Mark): boolean =>
	a.line === b.line || (a.left === true && b.left === true);

export const slotsOf = (
	recorded: readonly Mark[],
	replayed: readonly Mark[],
): Mark[] => [
	...recorded,
	...replayed.filter((m) => !recorded.some((r) => sameSlot(r, m))),
];

export type FactRow = {
	readonly seq: number;
	readonly recorded?: FactRead;
	readonly replayed?: KeptRead;
};

export const rowsOf = (
	recorded: readonly FactRead[],
	replayed: readonly KeptRead[],
): FactRow[] => {
	const rows = new Map<number, FactRow>();
	for (const fact of recorded)
		rows.set(fact.seq, {
			...rows.get(fact.seq),
			seq: fact.seq,
			recorded: fact,
		});
	for (const fact of replayed)
		rows.set(fact.seq, {
			...rows.get(fact.seq),
			seq: fact.seq,
			replayed: fact,
		});
	return [...rows.values()].sort((a, b) => a.seq - b.seq);
};

export type ReplayedPane =
	| { readonly kind: "facts"; readonly facts: readonly KeptRead[] }
	| { readonly kind: "line"; readonly line: string; readonly pairs: boolean };

export const replayedPaneOf = (
	column: Column | undefined,
	holding: Holding | undefined,
	replayed: ReplayedRead | undefined,
): ReplayedPane => {
	const line = (words: string, pairs = false): ReplayedPane => ({
		kind: "line",
		line: words,
		pairs,
	});
	if (column === undefined || holding === undefined) return line("");
	if (holding.kind === "empty")
		return line(
			column.kind === "committed" ? "nothing committed for this cell" : "—",
		);
	if (holding.kind === "unfinished")
		return line(`this run has no result: ${holding.words}`);
	if (column.kind === "committed")
		return line(
			"the committed result keeps no replayed facts; what differs:",
			true,
		);
	if (replayed === undefined || replayed.run !== column.run.file)
		return line("");
	if (replayed.read === "unreadable" || !replayed.read.kept)
		return line("this run's file cannot be read now; what differs:", true);
	return { kind: "facts", facts: replayed.read.facts };
};

export const replayedSays = (
	seq: number,
	shown: Shown | undefined,
	pane: ReplayedPane,
	fact: KeptRead | undefined,
): { readonly words: string; readonly differs: boolean } => {
	if (shown === undefined) return { words: "—", differs: false };
	if (seq <= shown.cutAt)
		return { words: "copied: before the cut", differs: false };
	const pair = shown.differing.find((d) => d.seq === seq);
	if (pane.kind === "line")
		return pair === undefined
			? { words: "no difference recorded", differs: false }
			: {
					words: `${pair.recorded ?? "none"} → ${pair.replayed ?? "none"}`,
					differs: true,
				};
	if (pair !== undefined)
		return {
			words: fact === undefined ? "none" : (factSays(fact) ?? kindWords(fact)),
			differs: true,
		};
	return {
		words: fact === undefined ? "not replayed" : "the same",
		differs: false,
	};
};

export const pointsCuttingAt = (
	e: EvalEntry,
	caseName: string | undefined,
	seq: number,
): string[] =>
	(e.points ?? [])
		.filter((p) => cutsOf(e, caseName).get(p.name) === seq)
		.map((p) => p.name);
