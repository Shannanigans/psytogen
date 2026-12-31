import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Exit } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sentBy } from "../test/fixtures/callers.ts";
import { ticketFlow } from "../test/fixtures/flows/ticket.ts";
import { stage } from "./door.js";
import type { EvalResult, EvalRunKept } from "./eval.js";
import { evaluate, recordHistory, scriptedPerson } from "./eval.js";
import {
	acceptRequested,
	type EvalRun,
	evalRunResult,
	evalRunsDir,
	liveness,
	processAlive,
	readEvalRun,
	readEvalRuns,
	recordedRun,
	runFileName,
	strayIn,
} from "./evalRuns.js";
import { runFlow } from "./flow.js";
import { childOf } from "./id.js";
import { memoryStore } from "./memory.js";

const RESULT: EvalResult = {
	case: "recorded",
	point: "after-start",
	change: "none",
	cutAt: 1,
	verdict: "pass",
	score: 1,
	reason: "the scripted judge",
	spend: {
		recorded: {
			calls: 1,
			unpriced: 0,
			credits: 0.0011,
			input: 1000,
			output: 200,
		},
		replayed: {
			calls: 1,
			unpriced: 0,
			credits: 0.0011,
			input: 1000,
			output: 200,
		},
		person: { calls: 2, unpriced: 0, credits: 0.00021, input: 600, output: 40 },
		judge: { calls: 1, unpriced: 1, credits: 0, input: 500, output: 40 },
	},
	differing: [],
};
const RAN: EvalResult & EvalRunKept = {
	...RESULT,
	person: { model: false },
	answers: [],
	replayed: [],
};
const START = {
	eval: "flow.refund",
	flow: "refund",
	case: "recorded",
	point: "after-start",
	change: "none",
};

const dirs: Array<string> = [];
const scratch = () => {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-eval-runs-"));
	dirs.push(dir);
	return dir;
};
afterEach(() => {
	vi.useRealTimers();
	for (const dir of dirs.splice(0))
		rmSync(dir, { recursive: true, force: true });
});
const files = (dir: string) => readdirSync(join(dir, "flow.refund")).sort();
const record = (dir: string, file: string) =>
	JSON.parse(readFileSync(join(dir, "flow.refund", file), "utf8"));

describe("an eval's runs as files", () => {
	it("the runs directory is PSYTOGEN_EVAL_RUNS when set, relative to the cwd, else <cwd>/.psytogen/evals; accepting is PSYTOGEN_EVAL_ACCEPT=1 alone", () => {
		expect(evalRunsDir({}, "/p")).toBe("/p/.psytogen/evals");
		expect(evalRunsDir({ PSYTOGEN_EVAL_RUNS: "" }, "/p")).toBe(
			"/p/.psytogen/evals",
		);
		expect(evalRunsDir({ PSYTOGEN_EVAL_RUNS: "/runs" }, "/p")).toBe("/runs");
		expect(evalRunsDir({ PSYTOGEN_EVAL_RUNS: "runs" }, "/p")).toBe("/p/runs");
		expect(acceptRequested({ PSYTOGEN_EVAL_ACCEPT: "1" })).toBe(true);
		for (const no of [undefined, "", "0", "true", "yes"]) {
			expect(acceptRequested({ PSYTOGEN_EVAL_ACCEPT: no })).toBe(false);
		}
	});

	it("a run file's name is its start with : and . as -, then --<case>--<point>--<change>, sorting by time; a name a path cannot hold encoded; -<n> for a start taken", () => {
		expect(
			runFileName("2026-10-25T10:53:03.702Z", {
				case: "recorded",
				point: "after-start",
				change: "none",
			}),
		).toBe("2026-10-25T10-53-03-702Z--recorded--after-start--none.json");
		expect(
			runFileName(
				"2026-10-25T10:53:03.702Z",
				{ case: "recorded", point: "a/b", change: "x y" },
				2,
			),
		).toBe("2026-10-25T10-53-03-702Z--recorded--a%2Fb--x%20y-2.json");
		expect(
			[
				runFileName("2026-10-25T10:53:04.000Z", {
					case: "recorded",
					point: "a",
					change: "none",
				}),
				runFileName("2026-10-25T10:53:03.999Z", {
					case: "recorded",
					point: "b",
					change: "none",
				}),
			].sort()[0],
		).toBe("2026-10-25T10-53-03-999Z--recorded--b--none.json");
	});

	it("recordedRun writes the start file alone before the run, with its pid and host, then rewrites it whole with the result", async () => {
		const dir = scratch();
		let during: Array<Record<string, unknown>> = [];
		const result = await Effect.runPromise(
			recordedRun(
				dir,
				START,
				Effect.sync(() => {
					during = files(dir).map((file) => record(dir, file));
					return RAN;
				}),
			),
		);
		expect(result).toBe(RAN);
		expect(during).toHaveLength(1);
		expect(Object.keys(during[0] ?? {})).toEqual([
			"eval",
			"flow",
			"case",
			"point",
			"change",
			"started",
			"pid",
			"host",
		]);
		expect(during[0]?.pid).toBe(process.pid);
		expect(during[0]?.host).toBe(hostname());
		const [file] = files(dir);
		expect(Object.keys(record(dir, file as string))).toEqual([
			"eval",
			"flow",
			"case",
			"point",
			"change",
			"started",
			"pid",
			"host",
			"ended",
			"cutAt",
			"verdict",
			"score",
			"reason",
			"spend",
			"differing",
			"person",
			"answers",
			"replayed",
		]);
		expect(files(dir)).toEqual([file]);
		expect(readdirSync(dir)).toEqual(["flow.refund"]);
	});

	it("a run ruled by its case's outcome keeps by outcome in its file, and its entry, read back, carries it", async () => {
		const dir = scratch();
		const ruled: EvalResult = { ...RESULT, by: "outcome" };
		await Effect.runPromise(
			recordedRun(dir, START, Effect.succeed({ ...RAN, ...ruled })),
		);
		const [file] = files(dir);
		const run = readEvalRun(dir, "flow.refund", `flow.refund/${file}`);
		expect(run?.by).toBe("outcome");
		expect(evalRunResult(run as EvalRun)).toEqual({
			...ruled,
			person: { model: false },
		});
	});

	it("a failed run is rewritten with its error in one line and fails again; an interrupted one keeps its start file", async () => {
		const dir = scratch();
		const exit = await Effect.runPromise(
			Effect.exit(
				recordedRun(
					dir,
					START,
					Effect.fail(new Error("judge unreadable\nmore")),
				),
			),
		);
		expect(Exit.isFailure(exit)).toBe(true);
		const [failed] = files(dir);
		expect(record(dir, failed as string).error).toBe("judge unreadable");
		const interrupted = await Effect.runPromise(
			Effect.exit(
				recordedRun(dir, { ...START, change: "x" }, Effect.interrupt),
			),
		);
		expect(Exit.isFailure(interrupted)).toBe(true);
		const kept = files(dir).find((f) => f.endsWith("--x.json")) as string;
		expect("ended" in record(dir, kept)).toBe(false);
	});

	it("a run's temporary files are made new: a link left at either's name is removed, never written through", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date("2026-10-25T10:00:00.000Z"));
		const dir = scratch();
		const outside = join(dir, "outside.txt");
		writeFileSync(outside, "outside");
		const at = join(dir, "flow.refund");
		mkdirSync(at);
		const name = runFileName(new Date().toISOString(), START);
		symlinkSync(outside, join(at, `.${process.pid}-${Date.now()}.tmp`));
		symlinkSync(outside, join(at, `${name}.${process.pid}.tmp`));
		await Effect.runPromise(recordedRun(dir, START, Effect.succeed(RAN)));
		expect(readFileSync(outside, "utf8")).toBe("outside");
		expect(files(dir)).toEqual([name]);
		expect(record(dir, name).verdict).toBe("pass");
	});

	it("two runs of one cell begun in the same millisecond take two files", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date("2026-10-25T10:00:00.000Z"));
		const dir = scratch();
		await Effect.runPromise(recordedRun(dir, START, Effect.succeed(RAN)));
		await Effect.runPromise(recordedRun(dir, START, Effect.succeed(RAN)));
		expect(files(dir)).toEqual([
			"2026-10-25T10-00-00-000Z--recorded--after-start--none-1.json",
			"2026-10-25T10-00-00-000Z--recorded--after-start--none.json",
		]);
	});

	it("readEvalRuns: twelve runs of one cell begun in the same millisecond newest first, their names' -<n> compared as numbers (-11, -10, -9 … -1, then the first), a change named retry-2 apart, a change named v-0 its second run first; read five at a time, the same runs in the same order", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date("2026-10-25T10:00:00.000Z"));
		const dir = scratch();
		for (let score = 0; score < 12; score += 1) {
			await Effect.runPromise(
				recordedRun(dir, START, Effect.succeed({ ...RAN, score })),
			);
		}
		const retry = { ...START, change: "retry-2" };
		await Effect.runPromise(
			recordedRun(dir, retry, Effect.succeed({ ...RAN, score: 12 })),
		);
		for (const score of [13, 14]) {
			await Effect.runPromise(
				recordedRun(
					dir,
					{ ...START, change: "v-0" },
					Effect.succeed({ ...RAN, score }),
				),
			);
		}
		expect(files(dir)).toContain(
			"2026-10-25T10-00-00-000Z--recorded--after-start--none-11.json",
		);
		expect(files(dir)).toContain(
			"2026-10-25T10-00-00-000Z--recorded--after-start--v-0-1.json",
		);
		const runs = readEvalRuns(dir, "flow.refund").runs;
		expect(runs.map((r) => r.score)).toEqual([
			14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0,
		]);
		const paged: Array<string> = [];
		let before: string | null = null;
		do {
			const page = readEvalRuns(dir, "flow.refund", {
				...(before === null ? {} : { before }),
				limit: 5,
			});
			paged.push(...page.runs.map((r) => r.file));
			before = page.next;
		} while (before !== null);
		expect(paged).toEqual(runs.map((r) => r.file));
	});

	it("readEvalRuns: an eval's runs newest first, each current, completed or failed, took once ended, the start's pid and host copied; a file not a run, one with a pid not a number, or one holding credits in place of spend, unreadable; another eval's directory never read, a directory absent, none", async () => {
		const dir = scratch();
		const at = (iso: string) => {
			vi.useFakeTimers({ toFake: ["Date"] });
			vi.setSystemTime(new Date(iso));
		};
		at("2026-10-25T10:00:00.000Z");
		await Effect.runPromise(
			recordedRun(
				dir,
				START,
				Effect.sync(() => {
					vi.setSystemTime(new Date("2026-10-25T10:00:00.250Z"));
					return RAN;
				}),
			),
		);
		at("2026-10-25T10:01:00.000Z");
		await Effect.runPromise(
			Effect.exit(recordedRun(dir, START, Effect.fail(new Error("broke")))),
		);
		at("2026-10-25T10:02:00.000Z");
		await Effect.runPromise(
			Effect.exit(recordedRun(dir, START, Effect.interrupt)),
		);
		writeFileSync(join(dir, "flow.refund", "torn.json"), '{"eval": "flow.re');
		writeFileSync(
			join(dir, "flow.refund", "other.json"),
			JSON.stringify({
				...START,
				eval: "flow.other",
				started: "2026-10-25T10:03:00.000Z",
			}),
		);
		writeFileSync(
			join(dir, "flow.refund", "pid.json"),
			JSON.stringify({
				...START,
				started: "2026-10-25T10:03:30.000Z",
				pid: "4242",
			}),
		);
		const { spend: _, ...counted } = RAN;
		writeFileSync(
			join(dir, "flow.refund", "older.json"),
			JSON.stringify({
				...START,
				started: "2026-10-25T10:03:45.000Z",
				ended: "2026-10-25T10:03:46.000Z",
				...counted,
				credits: { recorded: 0.0011, replayed: 0.0011 },
			}),
		);
		writeFileSync(join(dir, "flow.refund", "notes.txt"), "not a run");
		mkdirSync(join(dir, "flow.other"));
		writeFileSync(
			join(dir, "flow.other", "x.json"),
			JSON.stringify({
				...START,
				eval: "flow.other",
				started: "2026-10-25T10:04:00.000Z",
			}),
		);
		const read = readEvalRuns(dir, "flow.refund");
		expect(read.runs.map((r) => [r.state, r.started, r.took])).toEqual([
			["current", "2026-10-25T10:02:00.000Z", undefined],
			["failed", "2026-10-25T10:01:00.000Z", 0],
			["completed", "2026-10-25T10:00:00.000Z", 250],
		]);
		expect(read.runs[1]?.error).toBe("broke");
		expect(read.runs[2]?.verdict).toBe("pass");
		expect(read.runs[0]?.pid).toBe(process.pid);
		expect(read.runs[0]?.host).toBe(hostname());
		expect(read.unreadable).toEqual([
			"flow.refund/torn.json",
			"flow.refund/pid.json",
			"flow.refund/other.json",
			"flow.refund/older.json",
		]);
		expect(read.next).toBeNull();
		for (const [at, name] of [
			[join(dir, "absent"), "flow.refund"],
			[dir, "flow.gone"],
		] as const) {
			expect(readEvalRuns(at, name)).toEqual({
				runs: [],
				unreadable: [],
				next: null,
			});
		}
		expect(existsSync(join(dir, "absent"))).toBe(false);
	});

	it("a run file keeps the facts the run forward wrote after the cut, each whole, its ids the recorded run's, its person and its answers, and they read back; a completed run file without any of the three, a script's sight, or an answer at no wait_ended it replayed is unreadable", async () => {
		const dir = scratch();
		const store = memoryStore();
		const done = (name: string) => (ticketId: string) =>
			Effect.gen(function* () {
				yield* stage({ entityId: ticketId, facts: [{ type: `${name}_done` }] });
				return { result: name };
			});
		const ticket = ticketFlow({
			answerA: done("a"),
			answerB: done("b"),
			wait: 0,
		});
		await Effect.runPromise(
			runFlow(ticket, {
				store,
				id: "f:ticket-1",
				input: { ticketId: "ticket-1" },
				worker: "w1",
			}).pipe(sentBy()),
		);
		const history = await Effect.runPromise(recordHistory(store, "f:ticket-1"));
		await Effect.runPromise(
			recordedRun(
				dir,
				START,
				evaluate({
					case: "recorded",
					name: "ticket",
					history,
					flow: ticket,
					point: { name: "after-a", after: "A" },
					change: "none",
					person: scriptedPerson({}),
					judge: () => Effect.succeed({ score: 1, reason: "as recorded" }),
				}),
			).pipe(sentBy()),
		);
		const [file] = files(dir);
		const kept = record(dir, file as string).replayed as Array<{
			seq: number;
			kind: string;
			payload: Record<string, unknown>;
			at: number;
		}>;
		const recorded = history.facts.filter(
			(f) => f.entityId === history.id && f.seq > 3,
		);
		expect(kept.map((f) => [f.seq, f.kind])).toEqual(
			recorded.map((f) => [f.seq, f.kind]),
		);
		expect(kept.every((f) => typeof f.at === "number")).toBe(true);
		expect(JSON.stringify(kept)).toContain('"ticket-1"');
		expect(JSON.stringify(kept)).not.toContain(childOf("ticket-1", "eval"));
		expect(readEvalRuns(dir, "flow.refund").runs[0]).toMatchObject({
			replayed: kept,
			person: { model: false },
			answers: [],
		});
		const whole = record(dir, file as string);
		const ended = kept.find((f) => f.kind === "wait_ended")?.seq;
		expect(ended).toBe(5);
		const answered = {
			...whole,
			person: { model: true, sight: "informed" },
			answers: [{ seq: 5, by: "person" }],
		};
		writeFileSync(
			join(dir, "flow.refund", file as string),
			JSON.stringify(answered),
		);
		expect(readEvalRuns(dir, "flow.refund").runs[0]).toMatchObject({
			person: { model: true, sight: "informed" },
			answers: [{ seq: 5, by: "person" }],
		});
		for (const older of [
			{ ...whole, replayed: undefined },
			{ ...whole, person: undefined },
			{ ...whole, answers: undefined },
			{ ...whole, replayed: [{ seq: "4", kind: "x" }] },
			{ ...whole, person: { model: "yes", sight: "blind" } },
			{ ...whole, person: { model: false, sight: "blind" } },
			{ ...whole, person: { model: true } },
			{ ...whole, answers: [{ seq: 5, by: "judge" }] },
			{ ...whole, answers: [{ seq: 4, by: "person" }] },
			{ ...whole, answers: [{ seq: 99, by: "recording" }] },
		]) {
			writeFileSync(
				join(dir, "flow.refund", file as string),
				JSON.stringify(older),
			);
			expect(readEvalRuns(dir, "flow.refund").unreadable).toEqual([
				`flow.refund/${file}`,
			]);
		}
	});

	it("readEvalRuns reads one page of an eval's runs, newest first, after before and to limit, a file off the page never read: a run landing between two pages, or the page's last run gone, neither skips nor repeats one; a link or no file of its own among them, or as their directory, reads none (strayIn)", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		const dir = scratch();
		const at = join(dir, "flow.refund");
		const runAt = async (second: number) => {
			vi.setSystemTime(new Date(`2026-10-25T10:00:0${second}.000Z`));
			await Effect.runPromise(
				recordedRun(dir, START, Effect.succeed({ ...RAN, score: second })),
			);
		};
		for (const second of [0, 1, 2, 3, 4]) await runAt(second);
		const torn =
			"flow.refund/2026-10-25T09-00-00-000Z--recorded--after-start--none.json";
		writeFileSync(join(dir, torn), '{"eval": "flow.re');
		const page = (before: string | null, limit: number) =>
			readEvalRuns(dir, "flow.refund", {
				...(before === null ? {} : { before }),
				limit,
			});
		const first = page(null, 2);
		expect(first.runs.map((r) => r.score)).toEqual([4, 3]);
		expect(first).toMatchObject({
			unreadable: [],
			next: "flow.refund/2026-10-25T10-00-03-000Z--recorded--after-start--none.json",
		});
		await runAt(5);
		rmSync(join(dir, first.next ?? ""));
		const second = page(first.next, 2);
		expect(second.runs.map((r) => r.score)).toEqual([2, 1]);
		const third = page(second.next, 2);
		expect(third).toMatchObject({ unreadable: [torn], next: null });
		expect(third.runs.map((r) => r.score)).toEqual([0]);
		expect(page(null, 1).runs.map((r) => r.score)).toEqual([5]);
		expect(strayIn(dir, "flow.refund")).toBeUndefined();
		const newest =
			"flow.refund/2026-10-25T10-00-05-000Z--recorded--after-start--none.json";
		expect(readEvalRun(dir, "flow.refund", newest)?.score).toBe(5);
		const link =
			"flow.refund/2026-10-25T08-00-00-000Z--recorded--after-start--none.json";
		symlinkSync(join(dir, newest), join(dir, link));
		expect(page(null, 1)).toEqual({
			runs: [],
			unreadable: [],
			next: null,
			stray: link,
		});
		expect(strayIn(dir, "flow.refund")).toBe(link);
		expect(readEvalRun(dir, "flow.refund", newest)).toBeUndefined();
		symlinkSync(at, join(dir, "flow.linked"));
		expect(readEvalRuns(dir, "flow.linked")).toEqual({
			runs: [],
			unreadable: [],
			next: null,
			stray: "flow.linked",
		});
		expect(strayIn(dir, "flow.linked")).toBe("flow.linked");
	});

	it("liveness: a run with no end on this host whose process is gone reads interrupted; alive (EPERM among it), another host, no pid, or an ended run reads as it was", () => {
		const dir = scratch();
		const gone = spawnSync(process.execPath, ["-e", "0"]).pid;
		expect(processAlive(gone)).toBe(false);
		expect(processAlive(process.pid)).toBe(true);
		const start = (started: string, more: object) =>
			JSON.stringify({ ...START, started, ...more });
		mkdirSync(join(dir, "flow.refund"));
		const files = {
			"a.json": start("2026-10-25T10:00:00.000Z", {
				pid: gone,
				host: hostname(),
			}),
			"b.json": start("2026-10-25T10:01:00.000Z", {
				pid: process.pid,
				host: hostname(),
			}),
			"c.json": start("2026-10-25T10:02:00.000Z", {
				pid: gone,
				host: "elsewhere",
			}),
			"d.json": start("2026-10-25T10:03:00.000Z", {}),
		};
		for (const [name, text] of Object.entries(files)) {
			writeFileSync(join(dir, "flow.refund", name), text);
		}
		const states = (runs: ReadonlyArray<EvalRun>) =>
			Object.fromEntries(runs.map((r) => [r.file, r.state]));
		expect(states(readEvalRuns(dir, "flow.refund").runs)).toEqual({
			"flow.refund/a.json": "current",
			"flow.refund/b.json": "current",
			"flow.refund/c.json": "current",
			"flow.refund/d.json": "current",
		});
		const here = { host: hostname(), alive: processAlive };
		expect(
			states(readEvalRuns(dir, "flow.refund", { liveness: here }).runs),
		).toEqual({
			"flow.refund/a.json": "interrupted",
			"flow.refund/b.json": "current",
			"flow.refund/c.json": "current",
			"flow.refund/d.json": "current",
		});
		const eperm = (pid: number) => pid !== gone;
		const run = readEvalRuns(dir, "flow.refund").runs.find(
			(r) => r.file === "flow.refund/b.json",
		) as EvalRun;
		expect(liveness(run, { host: hostname(), alive: eperm })).toBe("current");
		expect(
			liveness(
				{ ...run, ended: "2026-10-25T10:01:01.000Z", state: "completed" },
				{
					host: hostname(),
					alive: () => false,
				},
			),
		).toBe("completed");
	});
});
