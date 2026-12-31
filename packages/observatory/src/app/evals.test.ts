import { describe, expect, test } from "vitest";
import type { EvalEntry, EvalRunRead } from "../reads.js";
import {
	ageWords,
	answeredWords,
	caseStandingOf,
	columnsOf,
	committedWords,
	commitWords,
	fromFailure,
	holdingOf,
	leftOf,
	marksByChange,
	marksOf,
	personWords,
	replayedMarksOf,
	replayedPaneOf,
	replayedSays,
	rowsOf,
	slotsOf,
	spentWords,
	standingOf,
	tableRowsOf,
} from "./evals.js";

const entry = (results: EvalEntry["committed"]): EvalEntry => ({
	name: "Order.fulfil",
	module: "Order",
	eval: "fulfil",
	flow: "Order.fulfil",
	cases: [{ name: "recorded", outcome: false, history: null }],
	left: [],
	cuts: [
		{ case: "recorded", point: "after-start", cutAt: 2 },
		{ case: "recorded", point: "until-pause", cutAt: 1 },
	],
	points: [{ name: "after-start" }, { name: "until-pause", until: "pause" }],
	changes: ["none", "pause-2ms"],
	pass: { differing: 0 },
	pointsText: "after-start, until-pause (until pause)",
	passText: "differing at most 0",
	cells: [
		{ case: "recorded", point: "after-start", change: "none" },
		{ case: "recorded", point: "after-start", change: "pause-2ms" },
		{ case: "recorded", point: "until-pause", until: "pause", change: "none" },
		{
			case: "recorded",
			point: "until-pause",
			until: "pause",
			change: "pause-2ms",
		},
	],
	refused: null,
	unaccepted: results === null,
	committed: results,
	directory: "backend/src/modules/Order/evals/fulfil",
	resultFile: "backend/src/modules/Order/evals/fulfil/fulfil.json",
	resultSeen: "none",
	runFiles: 1,
});

const NONE = { calls: 0, unpriced: 0, credits: 0, input: 0, output: 0 };
const NOTHING = { recorded: NONE, replayed: NONE, person: NONE, judge: NONE };

const committed = (verdict: "pass" | "fail", point = "until-pause") => ({
	case: "recorded",
	point,
	change: "none",
	cutAt: point === "until-pause" ? 1 : 2,
	...(point === "until-pause" ? { until: 4 } : {}),
	verdict,
	score: verdict === "pass" ? 1 : 0.5,
	reason: "the judge",
	spend: NOTHING,
	differing:
		verdict === "pass"
			? []
			: [{ seq: 7, recorded: null, replayed: "wait_ended" }],
});

const run = (more: Partial<EvalRunRead>): EvalRunRead => ({
	eval: "Order.fulfil",
	flow: "Order.fulfil",
	case: "recorded",
	point: "until-pause",
	change: "none",
	started: "2026-12-14T10:00:00.000Z",
	file: "Order.fulfil/2026-12-14T10-00-00-000Z--recorded--until-pause--none.json",
	seen: "none",
	state: "completed",
	...more,
});

describe("the evals screen's model", () => {
	test("an eval stands with no accepted result as the check lists it, unreadable, or by its committed passes", () => {
		const e = entry(null);
		expect(standingOf(e)).toEqual({
			words: "no accepted result",
			tone: "unaccepted",
		});
		expect(standingOf(entry("unreadable")).tone).toBe("fail");
		const read = entry({
			file: "f.json",
			eval: "fulfil",
			flow: "Order.fulfil",
			results: [committed("pass"), committed("fail", "after-start")],
		});
		expect(standingOf(read)).toEqual({ words: "1 of 2 pass", tone: "fail" });
	});

	test("a run's holding says the server's agreement, a run of another cell is empty, a run not ended says its state, and the committed column holds the entry or none", () => {
		const e = entry({
			file: "f.json",
			eval: "fulfil",
			flow: "Order.fulfil",
			results: [committed("pass")],
		});
		const [, , pauseNone, pauseLonger] = e.cells;
		if (pauseNone === undefined || pauseLonger === undefined)
			throw new Error("no cases");
		const shown = {
			case: "recorded",
			point: "until-pause",
			change: "none",
			cutAt: 1,
			until: 4,
			verdict: "fail" as const,
			score: 0.5,
			reason: "r",
			spend: NOTHING,
			differing: [],
		};
		const [first, differing, other, current] = columnsOf(
			[
				run({ result: shown, agrees: false, differs: "a line" }),
				run({ case: "recorded", point: "after-start" }),
				run({ state: "current" }),
			],
			0,
		);
		if (
			first === undefined ||
			differing === undefined ||
			other === undefined ||
			current === undefined
		)
			throw new Error("no columns");
		expect(holdingOf(e, pauseNone, first)).toMatchObject({
			kind: "result",
			agrees: true,
		});
		expect(holdingOf(e, pauseLonger, first)).toEqual({
			kind: "empty",
			words: "none committed",
		});
		expect(holdingOf(e, pauseNone, differing)).toMatchObject({
			kind: "result",
			agrees: false,
			agreement: "differs from the committed",
		});
		expect(holdingOf(e, pauseNone, other)).toEqual({
			kind: "empty",
			words: "—",
		});
		expect(holdingOf(e, pauseNone, current)).toMatchObject({
			kind: "unfinished",
			words: "current",
		});
		const free = entry(null);
		expect(
			holdingOf(
				free,
				pauseNone,
				columnsOf(
					[run({ result: { ...shown, verdict: "pass" }, agrees: true })],
					0,
				)[1] as never,
			),
		).toMatchObject({
			agreement: "nothing committed: pass agrees",
		});
	});

	test("the history's marks: where the shown cell is cut and stops, and where each other point of the case cuts by the listing, committed or not", () => {
		const e = entry({
			file: "f.json",
			eval: "fulfil",
			flow: "Order.fulfil",
			results: [committed("pass")],
		});
		const pause = e.cells[2];
		const marks = marksOf(e, "recorded", pause, committed("pass"));
		expect(marks.get(1)).toEqual([
			{ line: "point until-pause: replayed from here", cut: true },
		]);
		expect(marks.get(4)).toEqual([
			{ line: "until pause: the replay stops here", cut: false },
		]);
		expect(marks.get(2)).toEqual([{ line: "point after-start", cut: false }]);
		expect([...replayedMarksOf(pause, committed("pass"), 6)]).toEqual([
			[1, [{ line: "point until-pause: replayed from here", cut: true }]],
			[6, [{ line: "until pause: the replay stops here", cut: false }]],
		]);
		const cut = { line: "point until-pause: replayed from here", cut: true };
		const other = { line: "point after-start", cut: false };
		const until = { line: "until pause: the replay stops here", cut: false };
		expect(slotsOf([other, cut], [cut])).toEqual([other, cut]);
		expect(slotsOf([], [until])).toEqual([until]);
		expect(slotsOf([until], [until])).toEqual([until]);
		const left = committed("fail", "after-start");
		const recordedLeaves = marksOf(e, "recorded", e.cells[0], left).get(6);
		const personFrom = replayedMarksOf(e.cells[0], left, null).get(6);
		expect(recordedLeaves).toContainEqual({
			line: "the run leaves the recording here",
			cut: false,
			left: true,
		});
		expect(
			slotsOf(recordedLeaves ?? [], personFrom ?? []).filter((m) => m.left),
		).toHaveLength(1);
	});

	test("the results fold under case heads, each head counting its committed passes, its marks grouped by change and the points it never reaches", () => {
		const late = {
			name: "late-pay",
			outcome: true,
			history: {
				id: "Order.fulfil:Order-2",
				count: 7,
				bytes: 1800,
				last: { seq: 7, kind: "flow_failed", payload: {} },
				state: "failed",
			},
		};
		const e = {
			...entry({
				file: "f.json",
				eval: "fulfil",
				flow: "Order.fulfil",
				results: [
					committed("pass"),
					committed("fail", "after-start"),
					committed("pass", "gone"),
				],
			}),
			cases: [{ name: "recorded", outcome: false, history: null }, late],
			left: [{ case: "late-pay", point: "until-pause" }],
		};
		const e2 = {
			...e,
			cells: [
				...e.cells,
				{ case: "late-pay", point: "after-start", change: "none" },
			],
		};
		expect(tableRowsOf(e2, new Set()).map((r) => r.kind)).toEqual([
			"head",
			"head",
		]);
		expect(
			tableRowsOf(e2, new Set(["late-pay"])).map((r) =>
				r.kind === "head" ? r.head.name : r.cell.point,
			),
		).toEqual(["recorded", "late-pay", "after-start"]);
		expect(caseStandingOf(e2, "recorded")).toEqual({
			words: "1 of 2 pass",
			tone: "fail",
		});
		expect(caseStandingOf(e2, "late-pay").tone).toBe("unaccepted");
		const marks = (name: string) =>
			marksByChange(e2, name).map((g) => [
				g.change,
				g.marks.map((m) => m.mark),
			]);
		expect(marks("recorded")).toEqual([
			["none", ["fail", "pass"]],
			["pause-2ms", ["none", "none"]],
		]);
		expect(marks("late-pay")).toEqual([
			["none", ["none"]],
			["pause-2ms", ["none"]],
		]);
		expect(leftOf(e2, "late-pay")).toEqual(["until-pause"]);
		expect(fromFailure(late)).toBe(true);
		expect(
			fromFailure({ ...late, history: { ...late.history, state: "waiting" } }),
		).toBe(false);
	});

	test("a run's person, who answered a fact, and what the three agents spent together", () => {
		const kept = {
			kept: true as const,
			count: 3,
			last: 9,
			facts: [],
			person: { model: true as const, sight: "informed" as const },
			answers: [
				{ seq: 6, by: "recording" as const },
				{ seq: 8, by: "person" as const },
			],
			answered: { recording: 1, person: 2, first: 8 },
		};
		expect(personWords(kept)).toBe(
			"a model, informed · 2 answers from seq 8, 1 given back",
		);
		expect(
			personWords({
				...kept,
				person: { model: false },
				answered: { recording: 1, person: 0, first: null },
			}),
		).toBe("never asked: 1 answer given back as recorded");
		expect(answeredWords(kept, 6)).toBe("the recording: its answer given back");
		expect(answeredWords({ ...kept, person: { model: false } }, 8)).toBe(
			"the person: a script",
		);
		expect(answeredWords(kept, 7)).toBeUndefined();
		const part = (credits: number) => ({ ...NONE, calls: 1, credits });
		expect(spentWords({ spend: NOTHING })).toBe("no model");
		expect(
			spentWords({
				spend: {
					recorded: part(1),
					replayed: part(0.0026),
					person: part(0.0008),
					judge: part(0.0011),
				},
			}),
		).toBe("0.0045 cr");
	});

	test("Replayed lines the run's facts up with the recorded ones by seq, marks a fact by the run's own pairs, and says in one line where no fact is kept", () => {
		const e = entry({
			file: "f.json",
			eval: "fulfil",
			flow: "Order.fulfil",
			results: [committed("pass")],
		});
		const pause = e.cells[2];
		const fact = (seq: number, kind: string) => ({
			seq,
			kind,
			payload: { step: "create" },
			recordedAt: "2026-12-14T10:00:00.000Z",
		});
		const recorded = [1, 2, 6].map((seq) => ({
			...fact(seq, "step_started"),
			entityId: "Order.fulfil:Order-1",
			version: 1,
		}));
		const rows = rowsOf(recorded, [
			fact(2, "step_started"),
			fact(7, "wait_ended"),
		]);
		expect(rows.map((r) => [r.seq, r.recorded?.seq, r.replayed?.seq])).toEqual([
			[1, 1, undefined],
			[2, 2, 2],
			[6, 6, undefined],
			[7, undefined, 7],
		]);
		const differing = run({ result: committed("fail"), agrees: false });
		const [, column] = columnsOf([differing], 0);
		const holding = holdingOf(e, pause as never, column as never);
		const kept = replayedPaneOf(column, holding, {
			run: differing.file,
			read: {
				kept: true,
				count: 2,
				last: 7,
				facts: [fact(7, "wait_ended")],
				person: { model: false },
				answers: [{ seq: 7, by: "person" }],
				answered: { recording: 0, person: 1, first: 7 },
			},
		});
		expect(kept.kind).toBe("facts");
		const shown = committed("fail");
		expect(replayedSays(1, shown, kept, undefined).words).toBe(
			"copied: before the cut",
		);
		expect(replayedSays(7, shown, kept, fact(7, "wait_ended"))).toMatchObject({
			differs: true,
		});
		expect(replayedSays(2, shown, kept, fact(2, "step_started"))).toEqual({
			words: "the same",
			differs: false,
		});
		expect(replayedSays(6, shown, kept, undefined).words).toBe("not replayed");
		for (const read of ["unreadable", { kept: false }] as const)
			expect(
				replayedPaneOf(column, holding, { run: differing.file, read }),
			).toEqual({
				kind: "line",
				line: "this run's file cannot be read now; what differs:",
				pairs: true,
			});
		expect(
			replayedPaneOf(column, holding, {
				run: "Order.fulfil/other.json",
				read: { kept: false },
			}),
		).toEqual({ kind: "line", line: "", pairs: false });
		const [committedColumn] = columnsOf([], 0);
		const pane = replayedPaneOf(
			committedColumn,
			holdingOf(e, pause as never, committedColumn as never),
			undefined,
		);
		expect(pane).toMatchObject({ kind: "line", pairs: true });
		expect(replayedSays(7, shown, pane, undefined)).toEqual({
			words: "none → wait_ended",
			differs: true,
		});
		const other = run({
			case: "recorded",
			point: "after-start",
			result: committed("pass"),
		});
		const [, elsewhere] = columnsOf([other], 0);
		expect(
			replayedPaneOf(
				elsewhere,
				holdingOf(e, pause as never, elsewhere as never),
				undefined,
			),
		).toEqual({ kind: "line", line: "—", pairs: false });
	});
});

test("a committed result is said by its commit and age as git read them, in a shallow clone the commit its history ends at or an earlier one, changed since where the tree's file differs, not committed where git holds no commit of it, in no repository where git reads none, and its age in the words the list says", () => {
	const now = Date.parse("2026-12-16T12:00:00.000Z");
	const at = (ms: number) => new Date(now - ms).toISOString();
	const minute = 60_000;
	const day = 1_440 * minute;
	expect(
		[
			0,
			-5_000,
			59_000,
			minute,
			90 * minute,
			day,
			2 * day,
			13 * day,
			20 * day,
			90 * day,
			800 * day,
		].map((ms) => ageWords(ms)),
	).toEqual([
		"just now",
		"just now",
		"just now",
		"1 minute ago",
		"1 hour ago",
		"yesterday",
		"2 days ago",
		"13 days ago",
		"2 weeks ago",
		"3 months ago",
		"2 years ago",
	]);
	const result = {
		file: "r.json",
		results: [],
	} as unknown as EvalEntry["committed"];
	const commit = {
		id: "a41c09e",
		at: at(2 * day),
		changed: false,
		shallow: false,
	};
	expect([
		committedWords({ committed: result, commit }, now),
		committedWords(
			{ committed: result, commit: { ...commit, changed: true } },
			now,
		),
		committedWords(
			{ committed: result, commit: { ...commit, shallow: true } },
			now,
		),
		committedWords({ committed: result, commit: null }, now),
		committedWords({ committed: result, commit: "no repository" }, now),
		committedWords({ committed: null, commit: null }, now),
		committedWords({ committed: "unreadable", commit }, now),
		commitWords({ commit: { ...commit, at: at(day + minute) } }, now),
		commitWords({ commit: null }, now),
	]).toEqual([
		"committed a41c09e · 2 days ago",
		"committed a41c09e · 2 days ago · changed since",
		"committed a41c09e or earlier · shallow clone",
		"result not committed",
		"result in no repository",
		"no committed result",
		"committed result unreadable",
		"a41c09e · yesterday",
		"not committed",
	]);
});
