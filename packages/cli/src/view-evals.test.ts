import { execFileSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type EvalCells,
	type EvalResult,
	type EvalRunKept,
	type ListedCaseHead,
	type ListedCell,
	type PersonIs,
	recordedRun,
	type WaitAnswered,
} from "@psytogen/flow";
import type { EvalResultRead } from "@psytogen/mapper";
import type {
	Cell,
	EvalCaseRead,
	EvalEntry,
	EvalsRead,
	HistoryRead,
	ReplayedRead,
} from "@psytogen/observatory/model";
import { Effect } from "effect";
import {
	afterAll,
	beforeAll,
	describe,
	expect,
	expectTypeOf,
	test,
} from "vitest";
import {
	commitOf,
	type DeclaredEval,
	evalReads,
	heldEvals,
	type OutcomeRead,
	type OutcomeRuleRead,
	TEXT_MOST,
} from "./view-evals.js";
import type { ReadAnswer } from "./view-server.js";

const NONE = { calls: 0, unpriced: 0, credits: 0, input: 0, output: 0 };

const DIAGRAMS = fileURLToPath(
	new URL("../../mapper/fixtures/diagrams/", import.meta.url),
);

const FULFIL: DeclaredEval = {
	name: "Order.fulfil",
	module: "Order",
	modulePath: "backend/src/modules/Order",
	eval: "fulfil",
	flow: "Order.fulfil",
	points: [{ name: "after-start" }, { name: "until-pause", until: "pause" }],
	changes: ["none", "pause-2ms"],
	pass: { differing: 0 },
};

const KEPT: EvalRunKept = {
	person: { model: false },
	answers: [],
	replayed: [],
};

const result = (verdict: "pass" | "fail"): EvalResult & EvalRunKept => ({
	...KEPT,
	case: "recorded",
	point: "until-pause",
	change: "none",
	cutAt: 1,
	until: 4,
	verdict,
	score: verdict === "pass" ? 1 : 0.5,
	reason: verdict === "pass" ? "no fact differs" : "1 facts differ",
	spend: { recorded: NONE, replayed: NONE, person: NONE, judge: NONE },
	differing:
		verdict === "pass"
			? []
			: [{ seq: 4, recorded: "wait_started", replayed: null }],
});

const asked = async (
	read: (
		rest: readonly string[],
		q: URLSearchParams,
	) => Promise<ReadAnswer | undefined>,
	query: string,
	rest: readonly string[] = [],
) => {
	const answer = await read(rest, new URLSearchParams(query));
	if (answer === undefined) return { missing: true as const };
	return answer.kind === "refused"
		? { refused: answer.text }
		: { json: JSON.parse(answer.text) as Record<string, unknown> | null };
};

describe("the evals' reads", () => {
	let dir: string;
	let runs: string;

	beforeAll(async () => {
		dir = mkdtempSync(join(tmpdir(), "psytogen-view-evals-"));
		runs = join(dir, "runs");
		const start = {
			eval: "Order.fulfil",
			flow: "Order.fulfil",
			case: "recorded",
			point: "until-pause",
			change: "none",
		};
		await Effect.runPromise(
			recordedRun(runs, start, Effect.succeed(result("fail"))),
		);
		await new Promise((done) => setTimeout(done, 5));
		await Effect.runPromise(
			recordedRun(runs, start, Effect.succeed(result("pass"))),
		);
	});

	afterAll(() => rmSync(dir, { recursive: true, force: true }));

	const reads = () =>
		evalReads({ root: DIAGRAMS, declared: () => [FULFIL], runs });

	test("evals lists each declared eval with its committed result as the check reads it and its run files counted; it takes no query", async () => {
		const answer = await asked(reads().evals, "");
		const listed = (answer as { json: { evals: Record<string, unknown>[] } })
			.json.evals;
		expect(listed).toHaveLength(1);
		expect(listed[0]).toMatchObject({
			name: "Order.fulfil",
			flow: "Order.fulfil",
			pointsText: "after-start, until-pause (until pause)",
			passText: "differing at most 0",
			cells: [
				{ case: "recorded", point: "after-start", change: "none" },
				{ case: "recorded", point: "after-start", change: "pause-2ms" },
				{
					case: "recorded",
					point: "until-pause",
					until: "pause",
					change: "none",
				},
				{
					case: "recorded",
					point: "until-pause",
					until: "pause",
					change: "pause-2ms",
				},
			],
			cases: [
				{
					name: "recorded",
					outcome: false,
					history: {
						id: "Order.fulfil:Order-1",
						count: 6,
						bytes: 1537,
						last: { seq: 6, kind: "wait_started" },
						state: "waiting",
					},
				},
			],
			left: [],
			cuts: [
				{ case: "recorded", point: "after-start", cutAt: 1 },
				{ case: "recorded", point: "until-pause", cutAt: 1 },
			],
			refused: null,
			runFiles: 2,
			committed: {
				file: "backend/src/modules/Order/evals/fulfil/fulfil.json",
				eval: "fulfil",
			},
		});
		expect(await asked(reads().evals, "worktree=0123456789abcdef")).toEqual({
			refused: "evals takes no query",
		});
		expect(await asked(reads().evals, "", ["more"])).toEqual({ missing: true });
	});

	test("an eval's cells are listed once for each declared eval handed, so once a mapping: a case added reads on the next", async () => {
		const root = join(dir, "listed-once");
		const cases = join(root, "backend/src/modules/Order/evals/fulfil/cases");
		mkdirSync(cases, { recursive: true });
		const history = readFileSync(
			join(
				DIAGRAMS,
				"backend/src/modules/Order/evals/fulfil/cases/recorded.history.json",
			),
		);
		writeFileSync(join(cases, "recorded.history.json"), history);
		let declared = FULFIL;
		const listed = evalReads({ root, declared: () => [declared], runs });
		const cells = async () =>
			(
				(await asked(listed.evals, "")) as {
					json: { evals: { cells: unknown[] }[] };
				}
			).json.evals[0]?.cells.length;
		expect(await cells()).toBe(4);
		writeFileSync(join(cases, "late.history.json"), history);
		expect(await cells()).toBe(4);
		declared = { ...FULFIL };
		expect(await cells()).toBe(8);
		const words = `${"a".repeat(TEXT_MOST - 1)}é and more`;
		writeFileSync(join(cases, "late.outcome.md"), words);
		declared = { ...FULFIL };
		const told = (await asked(listed.eval, "name=Order.fulfil&case=late")) as {
			json: { history: { outcome: { words: string; cut: boolean } } };
		};
		expect(told.json.history.outcome.cut).toBe(true);
		expect(told.json.history.outcome.words).toBe("a".repeat(TEXT_MOST - 1));
		writeFileSync(join(cases, "late.outcome.md"), "Paid once.\n");
		expect(
			((await asked(listed.eval, "name=Order.fulfil&case=late")) as typeof told)
				.json.history.outcome,
		).toEqual({ words: "Paid once.", cut: false });
		const spaced = async (lines: number) => {
			writeFileSync(
				join(cases, "late.outcome.md"),
				`${"a".repeat(TEXT_MOST)}${"\n".repeat(lines)}`,
			);
			return (
				(await asked(listed.eval, "name=Order.fulfil&case=late")) as typeof told
			).json.history.outcome;
		};
		expect(await spaced(TEXT_MOST)).toEqual({
			words: "a".repeat(TEXT_MOST),
			cut: false,
		});
		expect(await spaced(TEXT_MOST + 1)).toEqual({
			words: "a".repeat(TEXT_MOST),
			cut: true,
		});
		const away = join(dir, "away.outcome.md");
		writeFileSync(away, "Out of the root.\n");
		rmSync(join(cases, "late.outcome.md"));
		symlinkSync(away, join(cases, "late.outcome.md"));
		declared = { ...FULFIL };
		expect(
			((await asked(listed.eval, "name=Order.fulfil&case=late")) as typeof told)
				.json.history.outcome,
		).toBeNull();
	});

	test("heldEvals keeps what a written page asks by its key, no run read though runs lie in its runs: the list; each eval's runs, none; each case's every page by its cursor, its name and history alone, the outcome whole; a refused listing its line and the read's own case", async () => {
		const root = join(dir, "held");
		const cases = join(root, "backend/src/modules/Order/evals/fulfil/cases");
		mkdirSync(cases, { recursive: true });
		const recorded = JSON.parse(
			readFileSync(
				join(
					DIAGRAMS,
					"backend/src/modules/Order/evals/fulfil/cases/recorded.history.json",
				),
				"utf8",
			),
		) as { id: string; facts: Record<string, unknown>[] };
		const first = recorded.facts[0] ?? {};
		writeFileSync(
			join(cases, "long.history.json"),
			JSON.stringify({
				id: recorded.id,
				facts: Array.from({ length: 60 }, (_, i) => ({ ...first, seq: i + 1 })),
			}),
		);
		const hostile = "</script><!--\u2028 & the card is charged once";
		writeFileSync(join(cases, "long.outcome.md"), hostile);
		const held = await heldEvals({ root, declared: () => [FULFIL], runs });
		expect(Object.keys(held).sort()).toEqual([
			"eval?after=50&case=long&name=Order.fulfil",
			"eval?case=long&name=Order.fulfil",
			"eval?case=recorded&name=Order.fulfil",
			"evalRuns?limit=50&name=Order.fulfil",
			"evals",
		]);
		expect((held.evals as EvalsRead).evals[0]?.runFiles).toBe(0);
		expect(held["evalRuns?limit=50&name=Order.fulfil"]).toEqual({
			rows: [],
			next: null,
			unreadable: [],
		});
		const page = (key: string) =>
			held[key] as { name: string; history: HistoryRead };
		const long = page("eval?case=long&name=Order.fulfil");
		expect(Object.keys(long)).toEqual(["name", "history"]);
		expect(long.history.outcome).toEqual({ words: hostile, cut: false });
		expect(long.history.read).toMatchObject({ count: 60, next: 50 });
		const rest = page("eval?after=50&case=long&name=Order.fulfil").history;
		expect(rest.read).toMatchObject({ next: null });
		expect(
			rest.read !== null &&
				typeof rest.read === "object" &&
				"facts" in rest.read &&
				rest.read.facts.map((f) => f.seq),
		).toEqual([51, 52, 53, 54, 55, 56, 57, 58, 59, 60]);
		expect(page("eval?case=recorded&name=Order.fulfil").history.read).toBe(
			null,
		);
		const odd = join(dir, "held-refused");
		const named = join(odd, "backend/src/modules/Order/evals/fulfil/cases");
		mkdirSync(named, { recursive: true });
		writeFileSync(join(named, "x<!--.history.json"), "{}");
		const refused = await heldEvals({
			root: odd,
			declared: () => [FULFIL],
			runs,
		});
		expect(Object.keys(refused).sort()).toEqual([
			"eval?name=Order.fulfil",
			"evalRuns?limit=50&name=Order.fulfil",
			"evals",
		]);
		expect((refused.evals as EvalsRead).evals[0]?.refused).toContain(
			"cases/x<!--.history.json",
		);
	});

	test("the page reads the Evals screen's reads as the server sends them, key for key", () => {
		type Kept = Extract<ReplayedRead["read"], { readonly kept: true }>;
		expectTypeOf<EvalCaseRead>().toEqualTypeOf<ListedCaseHead>();
		expectTypeOf<Cell>().toEqualTypeOf<ListedCell>();
		expectTypeOf<EvalEntry["left"]>().toEqualTypeOf<EvalCells["left"]>();
		expectTypeOf<EvalEntry["cuts"]>().toEqualTypeOf<EvalCells["cuts"]>();
		expectTypeOf<HistoryRead["outcome"]>().toEqualTypeOf<OutcomeRead>();
		expectTypeOf<EvalsRead["outcome"]>().toEqualTypeOf<OutcomeRuleRead>();
		expectTypeOf<Kept["person"]>().toEqualTypeOf<PersonIs>();
		expectTypeOf<Kept["answers"][number]>().toEqualTypeOf<WaitAnswered>();
		expectTypeOf<EvalResultRead["by"]>().toEqualTypeOf<EvalResult["by"]>();
	});

	test("eval answers the eval named and a page of its recorded history's own facts by seq, after a cursor; an eval not declared is null", async () => {
		const first = (await asked(reads().eval, "name=Order.fulfil&limit=2")) as {
			json: {
				history: {
					case: string;
					read: {
						id: string;
						count: number;
						facts: { seq: number }[];
						next: number;
					};
				};
			};
		};
		expect(first.json.history.case).toBe("recorded");
		expect(first.json).toMatchObject({ history: { outcome: null } });
		expect(first.json.history.read).toMatchObject({
			id: "Order.fulfil:Order-1",
			count: 6,
			next: 2,
		});
		expect(first.json.history.read.facts.map((f) => f.seq)).toEqual([1, 2]);
		const next = (await asked(
			reads().eval,
			"name=Order.fulfil&limit=50&after=2",
		)) as typeof first;
		expect(next.json.history.read.facts.map((f) => f.seq)).toEqual([
			3, 4, 5, 6,
		]);
		expect(next.json.history.read.next).toBeNull();
		expect(await asked(reads().eval, "name=Order.ship")).toEqual({
			json: null,
		});
	});

	test("a run's agreement is the command's: one agreeing with the committed entry, one differing with the line psytogen eval prints; newest first, a page at a time by cursor", async () => {
		const page = (await asked(
			reads().evalRuns,
			"name=Order.fulfil&limit=1",
		)) as {
			json: { rows: Record<string, unknown>[]; next: string };
		};
		expect(page.json.rows).toHaveLength(1);
		expect(page.json.rows[0]).toMatchObject({
			state: "completed",
			result: {
				case: "recorded",
				point: "until-pause",
				change: "none",
				verdict: "pass",
			},
			agrees: true,
		});
		expect(page.json.rows[0]).not.toHaveProperty("pid");
		expect(page.json.rows[0]).not.toHaveProperty("host");
		expect(page.json.rows[0]).not.toHaveProperty("verdict");
		const older = (await asked(
			reads().evalRuns,
			`name=Order.fulfil&limit=1&before=${encodeURIComponent(page.json.next)}`,
		)) as typeof page;
		expect(older.json.rows[0]).toMatchObject({
			result: { verdict: "fail" },
			agrees: false,
		});
		expect(String(older.json.rows[0]?.differs)).toBe(
			"Order.fulfil/recorded:until-pause under none: fail, committed pass; differing 1: seq 4 wait_started → none; accept it with psytogen eval Order.fulfil/recorded:until-pause --change none --accept",
		);
		expect(older.json.next).toBeNull();
	});

	test("eval with a run sends the facts it replayed on the history's seqs, one cursor for both, each fact its seq, kind, payload and recordedAt alone, with its person, the answers on the page's seqs and how many of each there are; a file written before they were kept is unreadable", async () => {
		const kept = join(dir, "replayed-runs");
		const start = {
			eval: "Order.fulfil",
			flow: "Order.fulfil",
			case: "recorded",
			point: "until-pause",
			change: "none",
		};
		const at = Date.parse("2026-12-14T10:00:00.000Z");
		const kindAt = (seq: number) =>
			seq === 3 || seq === 6 ? "wait_ended" : "step_started";
		const ran: EvalResult & EvalRunKept = {
			...result("fail"),
			person: { model: true, sight: "informed" },
			answers: [
				{ seq: 3, by: "recording" },
				{ seq: 6, by: "person" },
			],
			replayed: [2, 3, 4, 5, 6, 7].map((seq) => ({
				seq,
				kind: kindAt(seq),
				payload: { type: kindAt(seq), step: `s${seq}` },
				at: at + seq,
			})),
		};
		await Effect.runPromise(recordedRun(kept, start, Effect.succeed(ran)));
		const [file] = readdirSync(join(kept, "Order.fulfil"));
		const run = `Order.fulfil/${file}`;
		const keptReads = evalReads({
			root: DIAGRAMS,
			declared: () => [FULFIL],
			runs: kept,
		});
		type Paged = {
			json: {
				history: { read: { facts: { seq: number }[]; next: number | null } };
				replayed: {
					run: string;
					read: {
						kept: boolean;
						count: number;
						last: number;
						facts: Record<string, unknown>[];
					};
				};
			};
		};
		const first = (await asked(
			keptReads.eval,
			`name=Order.fulfil&limit=4&run=${encodeURIComponent(run)}`,
		)) as Paged;
		expect(first.json.history.read.facts.map((f) => f.seq)).toEqual([
			1, 2, 3, 4,
		]);
		expect(first.json.history.read.next).toBe(4);
		expect(first.json.replayed).toMatchObject({
			run,
			read: {
				kept: true,
				count: 6,
				last: 7,
				person: { model: true, sight: "informed" },
				answers: [{ seq: 3, by: "recording" }],
				answered: { recording: 1, person: 1, first: 6 },
			},
		});
		expect(first.json.replayed.read.facts).toEqual(
			[2, 3, 4].map((seq) => ({
				seq,
				kind: kindAt(seq),
				payload: { type: kindAt(seq), step: `s${seq}` },
				recordedAt: new Date(at + seq).toISOString(),
			})),
		);
		const rest = (await asked(
			keptReads.eval,
			`name=Order.fulfil&limit=4&after=4&run=${encodeURIComponent(run)}`,
		)) as Paged;
		expect(rest.json.history.read.facts.map((f) => f.seq)).toEqual([5, 6]);
		expect(rest.json.replayed.read.facts.map((f) => f.seq)).toEqual([5, 6, 7]);
		expect(rest.json.replayed.read).toMatchObject({
			answers: [{ seq: 6, by: "person" }],
			answered: { recording: 1, person: 1, first: 6 },
		});
		expect(rest.json.history.read.next).toBeNull();
		expect(
			await asked(
				keptReads.eval,
				`name=Order.fulfil&case=late&run=${encodeURIComponent(run)}`,
			),
		).toEqual({
			refused: `eval reads a run with its own case alone: ${run} is a run of recorded, not late`,
		});
		const without = (await asked(
			keptReads.eval,
			"name=Order.fulfil&limit=4",
		)) as Paged;
		expect(without.json).not.toHaveProperty("replayed");
		expect(without.json.history.read.facts.map((f) => f.seq)).toEqual([
			1, 2, 3, 4,
		]);
		const path = join(kept, run);
		const whole = JSON.parse(readFileSync(path, "utf8"));
		writeFileSync(
			path,
			JSON.stringify({
				...whole,
				replayed: [{ seq: 2, kind: "k", payload: {}, at: 1e20 }],
			}),
		);
		expect(
			await asked(
				keptReads.eval,
				`name=Order.fulfil&run=${encodeURIComponent(run)}`,
			),
		).toMatchObject({ json: { replayed: { run, read: "unreadable" } } });
		const { answers: _, ...old } = whole;
		writeFileSync(path, JSON.stringify(old));
		expect(
			await asked(
				keptReads.eval,
				`name=Order.fulfil&run=${encodeURIComponent(run)}`,
			),
		).toMatchObject({ json: { replayed: { run, read: "unreadable" } } });
		const gone =
			"Order.fulfil/2000-01-01T00-00-00-000Z--recorded--until-pause--none.json";
		expect(
			await asked(
				keptReads.eval,
				`name=Order.fulfil&run=${encodeURIComponent(gone)}`,
			),
		).toMatchObject({ json: { replayed: { run: gone, read: "unreadable" } } });
		const long = `Order.fulfil/${"a".repeat(4096)}.json`;
		expect(
			await asked(
				keptReads.eval,
				`name=Order.fulfil&run=${encodeURIComponent(long)}`,
			),
		).toMatchObject({ json: { replayed: { run: long, read: "unreadable" } } });
		for (const [query, line] of [
			[
				"name=Order.fulfil&run=..%2F..%2Fetc%2Fpasswd",
				"run takes a run's file as evalRuns names it, whole",
			],
			[
				"name=Order.fulfil&run=Order.pack%2Fa.json",
				"run takes a run's file as evalRuns names it, whole",
			],
			[
				"name=Order.fulfil&run=a.json",
				"run takes a run's file as evalRuns names it, whole",
			],
			[
				"name=Order.fulfil&run=",
				"run takes a run's file as evalRuns names it, whole",
			],
			[
				"name=Order.fulfil&run=Order.fulfil%2F..%2F..%2Fresult.json",
				"run takes a run's file as evalRuns names it, whole",
			],
			[
				"name=Order.fulfil&run=Order.fulfil%2F..%5C..%5Cresult.json",
				"run takes a run's file as evalRuns names it, whole",
			],
			[
				"name=Order.fulfil&run=Order.fulfil%2Fa%00.json",
				"run takes a run's file as evalRuns names it, whole",
			],
			[
				`name=Order.fulfil&run=${encodeURIComponent(run)}&run=${encodeURIComponent(run)}`,
				"eval takes run once",
			],
		] as const)
			expect(await asked(keptReads.eval, query)).toEqual({ refused: line });
		symlinkSync(
			join(dir, "outside.json"),
			join(
				kept,
				"Order.fulfil",
				"1999-01-01T00-00-00-000Z--recorded--until-pause--none.json",
			),
		);
		expect(
			await asked(
				keptReads.eval,
				`name=Order.fulfil&run=${encodeURIComponent(run)}`,
			),
		).toEqual({
			refused:
				"eval reads no run of Order.fulfil while .psytogen/evals/Order.fulfil/1999-01-01T00-00-00-000Z--recorded--until-pause--none.json is a link or no file of its own",
		});
	});

	test("every refusal is one line before any file is read: a name absent, empty, twice, a path or no eval's form, a key not taken, a limit outside 1 to 50, an after not a seq, a before not a run's", async () => {
		const refusals: [string, string][] = [
			["", "eval takes name, an eval as <Module>.<eval>"],
			["name=", "eval takes name, an eval as <Module>.<eval>"],
			["name=Order.fulfil&name=Order.fulfil", "eval takes name once"],
			[
				"name=../../../../etc/passwd",
				"eval takes name, an eval as <Module>.<eval>",
			],
			[
				"name=Order.fulfil/../../x",
				"eval takes name, an eval as <Module>.<eval>",
			],
			[
				"name=Order.fulfil%2F..%2F..",
				"eval takes name, an eval as <Module>.<eval>",
			],
			[
				"name=Order.fulfil:after-start",
				"eval takes name, an eval as <Module>.<eval>",
			],
			[
				"name=Order.fulfil&worktree=0123456789abcdef",
				"eval takes name, case, after, limit, run",
			],
			[
				"name=Order.fulfil&case=..%2F..%2Fx",
				"eval takes case, a case's name as ^[a-z][a-z0-9-]{0,63}$",
			],
			["name=Order.fulfil&limit=0", "limit takes a whole number from 1 to 50"],
			["name=Order.fulfil&limit=51", "limit takes a whole number from 1 to 50"],
			["name=Order.fulfil&after=0", "after takes a seq of at least 1"],
			["name=Order.fulfil&after=x", "after takes a seq of at least 1"],
		];
		for (const [query, line] of refusals)
			expect(await asked(reads().eval, query)).toEqual({ refused: line });
		for (const [query, line] of [
			[
				"name=Order.fulfil&before=..%2F..%2Fetc%2Fpasswd",
				"before takes the next the page before answered, whole",
			],
			["name=Order.fulfil&after=2", "evalRuns takes name, before, limit"],
		])
			expect(await asked(reads().evalRuns, query ?? "")).toEqual({
				refused: line,
			});
	});

	test("a case saved of an erased instance is sent with its eval's refusal, never as a file that cannot be read", async () => {
		const root = join(dir, "erased");
		const cases = join(root, "backend/src/modules/Order/evals/fulfil/cases");
		mkdirSync(cases, { recursive: true });
		const at = "2026-01-31T09:00:00.000Z";
		const fact = (seq: number, kind: string, payload: object, more = {}) => ({
			entityId: "Order.fulfil:o1",
			seq,
			kind,
			payload,
			recordedAt: at,
			...more,
		});
		writeFileSync(
			join(cases, "recorded.history.json"),
			JSON.stringify({
				id: "Order.fulfil:o1",
				facts: [
					fact(1, "flow_started", { flow: "Order.fulfil", input: null }),
					fact(2, "wait_ended", { name: "say", payload: null }, { erased: at }),
				],
			}),
		);
		const reads = evalReads({ root, declared: () => [FULFIL], runs });
		expect(await asked(reads.eval, "name=Order.fulfil")).toMatchObject({
			json: {
				history: {
					read: {
						refused: `holds wait_ended at 2 of Order.fulfil:o1, erased ${at}: no eval runs on what is left`,
					},
				},
			},
		});
	});

	test("a committed result or a history that leads out of the root by a link is read as unreadable, its content never sent", async () => {
		const root = join(dir, "project");
		const at = join(root, "backend/src/modules/Order/evals/fulfil");
		mkdirSync(at, { recursive: true });
		const outside = join(dir, "outside.json");
		writeFileSync(outside, JSON.stringify({ id: "secret-outside", facts: [] }));
		mkdirSync(join(at, "cases"));
		symlinkSync(outside, join(at, "cases", "recorded.history.json"));
		symlinkSync(outside, join(at, "fulfil.json"));
		const linked = evalReads({ root, declared: () => [FULFIL], runs });
		const answer = await linked.eval(
			[],
			new URLSearchParams("name=Order.fulfil"),
		);
		expect(answer?.kind).toBe("json");
		expect(answer?.text).not.toContain("secret-outside");
		expect(JSON.parse(answer?.text ?? "null")).toMatchObject({
			committed: "unreadable",
			history: {
				file: "backend/src/modules/Order/evals/fulfil/cases/recorded.history.json",
				read: "unreadable",
			},
		});
	});

	test("a page of runs reads that page's files alone: a torn file among older runs is not on the newest page; a before no longer present reads from where it stood, another eval's is refused; a link among them refuses every page", async () => {
		const paged = join(dir, "paged-runs");
		const at = join(paged, "Order.fulfil");
		mkdirSync(at, { recursive: true });
		const start = {
			eval: "Order.fulfil",
			flow: "Order.fulfil",
			case: "recorded",
			point: "until-pause",
			change: "none",
		};
		await Effect.runPromise(
			recordedRun(paged, start, Effect.succeed(result("pass"))),
		);
		const torn =
			"Order.fulfil/2000-01-01T00-00-01-000Z--recorded--until-pause--none.json";
		writeFileSync(join(paged, torn), '{"eval": "Order.fu');
		const pagedReads = evalReads({
			root: DIAGRAMS,
			declared: () => [FULFIL],
			runs: paged,
		});
		const newest = (await asked(
			pagedReads.evalRuns,
			"name=Order.fulfil&limit=1",
		)) as { json: { rows: unknown[]; next: string; unreadable: string[] } };
		expect(newest).toMatchObject({ json: { rows: [{}], unreadable: [] } });
		const older = await asked(
			pagedReads.evalRuns,
			`name=Order.fulfil&limit=1&before=${encodeURIComponent(newest.json.next)}`,
		);
		expect(older).toEqual({
			json: { rows: [], next: null, unreadable: [torn] },
		});
		const gone = "2000-01-01T00-00-02-000Z--recorded--gone--none.json";
		expect(
			await asked(
				pagedReads.evalRuns,
				`name=Order.fulfil&limit=1&before=Order.fulfil%2F${gone}`,
			),
		).toEqual(older);
		expect(
			await asked(
				pagedReads.evalRuns,
				`name=Order.fulfil&limit=1&before=Order.pack%2F${gone}`,
			),
		).toEqual({
			refused: "before takes the next the page before answered, whole",
		});
		symlinkSync(
			join(dir, "outside.json"),
			join(at, "1999-01-01T00-00-00-000Z--recorded--until-pause--none.json"),
		);
		expect(
			await asked(pagedReads.evalRuns, "name=Order.fulfil&limit=1"),
		).toEqual({
			refused:
				"evalRuns reads no run of Order.fulfil while .psytogen/evals/Order.fulfil/1999-01-01T00-00-00-000Z--recorded--until-pause--none.json is a link or no file of its own",
		});
	});

	test("an eval's runs are refused while a run file or its directory is a link, a run outside never sent", async () => {
		const outside = join(dir, "outside-runs");
		await Effect.runPromise(
			recordedRun(
				outside,
				{
					eval: "Order.fulfil",
					flow: "Order.fulfil",
					case: "recorded",
					point: "until-pause",
					change: "none",
				},
				Effect.succeed({ ...result("pass"), reason: "secret-outside-run" }),
			),
		);
		const [file] = readdirSync(join(outside, "Order.fulfil"));
		const linked = join(dir, "linked-runs");
		mkdirSync(join(linked, "Order.fulfil"), { recursive: true });
		symlinkSync(
			join(outside, "Order.fulfil", String(file)),
			join(
				linked,
				"Order.fulfil",
				"2026-12-14T10-00-00-000Z--recorded--until-pause--none.json",
			),
		);
		const byFile = await evalReads({
			root: DIAGRAMS,
			declared: () => [FULFIL],
			runs: linked,
		}).evalRuns([], new URLSearchParams("name=Order.fulfil"));
		expect(byFile).toEqual({
			kind: "refused",
			text: "evalRuns reads no run of Order.fulfil while .psytogen/evals/Order.fulfil/2026-12-14T10-00-00-000Z--recorded--until-pause--none.json is a link or no file of its own",
		});
		const byDirectory = join(dir, "linked-directory");
		mkdirSync(byDirectory);
		symlinkSync(
			join(outside, "Order.fulfil"),
			join(byDirectory, "Order.fulfil"),
		);
		const answer = await evalReads({
			root: DIAGRAMS,
			declared: () => [FULFIL],
			runs: byDirectory,
		}).evalRuns([], new URLSearchParams("name=Order.fulfil"));
		expect(answer?.kind).toBe("refused");
		expect(answer?.text).not.toContain("secret-outside-run");
		expect(
			(await asked(reads().evalRuns, "name=Order.fulfil")) as {
				json: { rows: unknown[] };
			},
		).toMatchObject({ json: { rows: [{}, {}] } });
	});
});

test("a committed result's commit is git's last of its file, its short id and time, changed where the tree's file differs from it, in a shallow clone the commit its history ends at; none for a file git holds no commit of, read by its name alone, or out of the root; no repository for a tree in none", async () => {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-commit-"));
	try {
		const repo = join(dir, "repo");
		mkdirSync(join(repo, "-evals"), { recursive: true });
		mkdirSync(join(repo, "s"));
		mkdirSync(join(repo, "[s]"));
		const git = (...args: string[]) =>
			execFileSync("git", ["-C", repo, ...args], {
				env: {
					...process.env,
					GIT_AUTHOR_NAME: "t",
					GIT_AUTHOR_EMAIL: "t@example.invalid",
					GIT_COMMITTER_NAME: "t",
					GIT_COMMITTER_EMAIL: "t@example.invalid",
					GIT_COMMITTER_DATE: "2026-12-14T10:00:00Z",
				},
				encoding: "utf8",
			}).trim();
		git("init", "-q", "-b", "main");
		writeFileSync(join(repo, "-evals/fulfil.json"), "[]\n");
		writeFileSync(join(repo, "other.json"), "[]\n");
		writeFileSync(join(repo, "s/r.json"), "[]\n");
		git("add", "-A");
		git("commit", "-qm", "one");
		writeFileSync(join(repo, "other.json"), "[1]\n");
		git("commit", "-qam", "two");
		const one = git("rev-list", "--max-parents=0", "--abbrev-commit", "HEAD");
		const two = git("rev-parse", "--short", "HEAD");
		writeFileSync(join(repo, "other.json"), "[3]\n");
		const committed = {
			id: one,
			at: "2026-12-14T10:00:00.000Z",
			changed: false,
			shallow: false,
		};
		expect(await commitOf(repo, "-evals/fulfil.json")).toEqual(committed);
		writeFileSync(join(repo, "-evals/fulfil.json"), "[2]\n");
		expect(await commitOf(repo, "-evals/fulfil.json")).toEqual({
			...committed,
			changed: true,
		});
		writeFileSync(join(repo, "never.json"), "[]\n");
		writeFileSync(join(repo, "[s]/r.json"), "[]\n");
		expect([
			await commitOf(repo, "never.json"),
			await commitOf(repo, "[s]/r.json"),
			await commitOf(join(repo, "-evals"), "../other.json"),
		]).toEqual([null, null, null]);
		const shallow = join(dir, "shallow");
		execFileSync("git", [
			"clone",
			"-q",
			"--depth",
			"1",
			`file://${repo}`,
			shallow,
		]);
		expect(await commitOf(shallow, "-evals/fulfil.json")).toEqual({
			...committed,
			id: two,
			shallow: true,
		});
		mkdirSync(join(dir, "loose"));
		writeFileSync(join(dir, "loose/r.json"), "[]\n");
		expect(await commitOf(join(dir, "loose"), "r.json")).toBe("no repository");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
