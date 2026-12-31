import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import {
	chmodSync,
	existsSync,
	linkSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { hostname, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { EvalSpend } from "@psytogen/flow";
import type { EvalSpendRead } from "@psytogen/mapper";
import { afterEach, describe, expect, expectTypeOf, test } from "vitest";
import {
	type AcceptTarget,
	acceptRun,
	contentSeen,
	evalAnswer,
	evalTarget,
	exitOf,
	groupedCommand,
	runEval,
	spawned,
} from "./eval.js";

const NONE = { calls: 0, unpriced: 0, credits: 0, input: 0, output: 0 };

describe("psytogen eval", () => {
	test("the map reads a cell's spend in the engine's shape, part for part", () => {
		expectTypeOf<EvalSpendRead>().toEqualTypeOf<EvalSpend>();
	});

	test("the target is <Module>.<eval>[/<case>][:<point>], the eval's name any a directory holds but / and :, the case's a case's", () => {
		expect(evalTarget("Order.fulfil")).toEqual({
			module: "Order",
			eval: "fulfil",
		});
		expect(evalTarget("flow.refund:until-approval")).toEqual({
			module: "flow",
			eval: "refund",
			point: "until-approval",
		});
		expect(evalTarget("Order.fulfil/late-ship:after-start")).toEqual({
			module: "Order",
			eval: "fulfil",
			case: "late-ship",
			point: "after-start",
		});
		expect(evalTarget("a.b-2.c")).toEqual({ module: "a", eval: "b-2.c" });
		for (const bad of [
			"refund",
			"Order.",
			"Order..",
			"Order.fulfil:",
			"Order.fulfil:a b",
			"Order.fulfil/",
			"Order.fulfil/Late",
			"Order.fulfil/late/ship",
			"Order./late",
		]) {
			expect(evalTarget(bad)).toBeUndefined();
		}
	});

	test("exit 0 every cell agrees with the committed result, 1 one differs, 2 no report or a cell short", () => {
		const r = (verdict: "pass" | "fail", agrees: boolean) => ({
			case: "recorded",
			point: "p",
			change: "none",
			verdict,
			agrees,
		});
		const report = (results: ReturnType<typeof r>[], cells = 2) => ({
			cells,
			left: [],
			accepted: false,
			results,
		});
		expect(exitOf(report([r("pass", true), r("pass", true)]))).toBe(0);
		expect(exitOf(report([r("pass", true), r("fail", true)]))).toBe(0);
		expect(exitOf(report([r("pass", false), r("pass", true)]))).toBe(1);
		expect(exitOf(report([r("fail", true)]))).toBe(2);
		expect(exitOf(undefined)).toBe(2);
	});

	test("the child is the project's Vitest on the evals config and the file, the point and change in its environment, no shell", async () => {
		const seen: Array<{ argv: string[]; env: Record<string, string> }> = [];
		const { code, report } = await runEval(
			process.cwd(),
			"backend/src/modules/Order/evals/fulfil/fulfil.eval.ts",
			{ case: "recorded", point: "until-approval", change: "none" },
			{
				PSYTOGEN_EVAL_CHANGE: "stale",
				PSYTOGEN_EVAL_ACCEPT: "1",
				PSYTOGEN_EVAL_RUNS: "/elsewhere",
				KEPT: "1",
			},
			() => undefined,
			async (argv, _cwd, env) => {
				seen.push({ argv, env });
				writeFileSync(
					env.PSYTOGEN_EVAL_REPORT as string,
					JSON.stringify({
						cases: 1,
						accepted: false,
						results: [
							{
								case: "recorded",
								point: "until-approval",
								change: "none",
								verdict: "pass",
								agrees: false,
							},
						],
					}),
				);
				return 1;
			},
		);
		expect(code).toBe(1);
		expect(report?.results).toHaveLength(1);
		expect(seen[0]?.argv.slice(2)).toEqual([
			"run",
			"--config",
			"vitest.evals.config.ts",
			"backend/src/modules/Order/evals/fulfil/fulfil.eval.ts",
		]);
		expect(seen[0]?.argv[1]).toMatch(/vitest[\\/]vitest\.mjs$/);
		expect(seen[0]?.env).toMatchObject({
			PSYTOGEN_EVAL_POINT: "until-approval",
			PSYTOGEN_EVAL_CHANGE: "none",
			PSYTOGEN_EVAL_RUNS: join(process.cwd(), ".psytogen", "evals"),
			KEPT: "1",
		});
		expect(seen[0]?.env.PSYTOGEN_EVAL_ACCEPT).toBeUndefined();
	});

	test("--accept is PSYTOGEN_EVAL_ACCEPT=1 in the child's environment, and the report says accepted", async () => {
		const seen: Array<Record<string, string>> = [];
		const { code, report } = await runEval(
			process.cwd(),
			"backend/src/modules/Order/evals/fulfil/fulfil.eval.ts",
			{
				case: "recorded",
				point: "until-approval",
				change: "none",
				accept: true,
			},
			{},
			() => undefined,
			async (_argv, _cwd, env) => {
				seen.push(env);
				writeFileSync(
					env.PSYTOGEN_EVAL_REPORT as string,
					JSON.stringify({
						cases: 1,
						accepted: env.PSYTOGEN_EVAL_ACCEPT === "1",
						results: [
							{
								case: "recorded",
								point: "until-approval",
								change: "none",
								verdict: "fail",
								agrees: true,
							},
						],
					}),
				);
				return 0;
			},
		);
		expect(seen[0]?.PSYTOGEN_EVAL_ACCEPT).toBe("1");
		expect(report?.accepted).toBe(true);
		expect(code).toBe(0);
	});
});

describe("psytogen eval reads the committed result by the map's rule", () => {
	test("a committed result not of the form is refused in one line naming it, nothing run and nothing accepted", async () => {
		const root = join(import.meta.dirname, "../../mapper/fixtures/evals");
		const spawns: string[][] = [];
		for (const acceptRun of [undefined, "Order.broken/x.json"]) {
			const answer = await evalAnswer(
				{
					module: "Order",
					eval: "broken",
					case: "recorded",
					point: undefined,
					change: undefined,
					accept: false,
					acceptRun,
					root,
				},
				{
					cwd: root,
					env: {},
					write: () => {},
					spawner: (argv) => {
						spawns.push(argv);
						return Promise.resolve(0);
					},
				},
			);
			expect(answer).toEqual({
				code: 2,
				stdout: "",
				stderr: `psytogen: eval: ${join(root, "backend/src/modules/Order/evals/broken/broken.json")} is not a committed result of the eval broken, each entry naming its case, point and change and holding its spend; next: restore it from version control, or remove it, run the eval and accept again\n`,
			});
		}
		expect(spawns).toEqual([]);
	});
});

describe("psytogen eval passes a signal on", () => {
	const recording = (closeOn: string | undefined) => {
		const sent: string[] = [];
		const state: {
			report?: string | undefined;
			close?: (code: number) => void;
		} = {};
		const spawner = (
			_argv: string[],
			_cwd: string,
			env: Record<string, string>,
		) => {
			state.report = env.PSYTOGEN_EVAL_REPORT;
			const done = new Promise<number>((close) => {
				state.close = close;
			});
			return Object.assign(done, {
				kill: (signal: string) => {
					sent.push(signal);
					if (signal === closeOn) state.close?.(2);
				},
			});
		};
		return { sent, state, spawner };
	};
	const waitFor = async (holds: () => boolean) => {
		for (let i = 0; i < 200 && !holds(); i++)
			await new Promise((done) => setTimeout(done, 5));
		expect(holds()).toBe(true);
	};
	const started: Array<{
		state: { close?: (code: number) => void };
		running: Promise<unknown>;
	}> = [];
	afterEach(async () => {
		for (const { state, running } of started.splice(0)) {
			state.close?.(0);
			await running.catch(() => undefined);
		}
	});
	const evalWith = (
		{ state, spawner }: ReturnType<typeof recording>,
		options: { signals: EventEmitter; bound: number },
	) => {
		const running = runEval(
			process.cwd(),
			"backend/src/modules/Order/evals/fulfil/fulfil.eval.ts",
			{},
			{},
			() => undefined,
			spawner,
			options,
		);
		started.push({ state, running });
		return running;
	};

	for (const [signal, code] of [
		["SIGINT", 130],
		["SIGTERM", 143],
		["SIGHUP", 129],
	] as const) {
		test(`${signal} is sent on to the child; the command answers ${code} only once the child has closed, its scratch directory gone and its listeners removed`, async () => {
			const signals = new EventEmitter();
			const child = recording(undefined);
			const { sent, state } = child;
			let settled = false;
			const running = evalWith(child, { signals, bound: 60_000 }).finally(
				() => {
					settled = true;
				},
			);
			await waitFor(() => state.close !== undefined);
			const scratch = dirname(state.report as string);
			expect(existsSync(scratch)).toBe(true);
			expect(signals.listenerCount(signal)).toBe(1);
			signals.emit(signal, signal);
			expect(sent).toEqual([signal]);
			await new Promise((done) => setTimeout(done, 20));
			expect(settled).toBe(false);
			expect(existsSync(scratch)).toBe(true);
			state.close?.(code);
			const { code: answered, report } = await running;
			expect(answered).toBe(code);
			expect(report).toBeUndefined();
			expect(existsSync(scratch)).toBe(false);
			for (const name of ["SIGINT", "SIGTERM", "SIGHUP"])
				expect(signals.listenerCount(name)).toBe(0);
		});
	}

	test("a child that has not closed within the bound is sent SIGKILL; the command answers 143 once it closes", async () => {
		const signals = new EventEmitter();
		const child = recording("SIGKILL");
		const { sent, state } = child;
		const running = evalWith(child, { signals, bound: 30 });
		await waitFor(() => state.close !== undefined);
		signals.emit("SIGTERM", "SIGTERM");
		const { code } = await running;
		expect(sent).toEqual(["SIGTERM", "SIGKILL"]);
		expect(code).toBe(143);
		expect(existsSync(dirname(state.report as string))).toBe(false);
	});

	test("with no signal, the child's close is the run's as before: the bound sends nothing and the listeners are removed", async () => {
		const signals = new EventEmitter();
		const child = recording(undefined);
		const { sent, state } = child;
		const running = evalWith(child, { signals, bound: 10 });
		await waitFor(() => state.close !== undefined);
		await new Promise((done) => setTimeout(done, 40));
		state.close?.(0);
		const { code } = await running;
		expect(sent).toEqual([]);
		expect(code).toBe(2);
		expect(signals.listenerCount("SIGTERM")).toBe(0);
	});
});

describe("psytogen eval's child group ends with the command", () => {
	const PARENT = `
const { spawn } = require("node:child_process");
const [command, ...rest] = JSON.parse(process.env.ARGV);
const child = spawn(command, rest, {
	stdio: [process.env.PIPE === "1" ? "pipe" : "ignore", "pipe", "inherit"],
	detached: true,
});
process.stdout.write("group " + child.pid + "\\n");
child.stdout.on("data", (chunk) => process.stdout.write(chunk));
setInterval(() => {}, 1000);
`;
	const SLEEPER = [
		process.execPath,
		"-e",
		'process.stdout.write("pid " + process.pid + "\\n"); setInterval(() => {}, 1000);',
	];
	const until = async (holds: () => boolean, ms = 5_000) => {
		const end = Date.now() + ms;
		while (!holds() && Date.now() < end)
			await new Promise((done) => setTimeout(done, 20));
	};
	const alive = (pid: number): boolean => {
		try {
			process.kill(pid, 0);
			return true;
		} catch {
			return false;
		}
	};
	async function orphan(argv: readonly string[], pipe: boolean) {
		const parent = spawn(process.execPath, ["-e", PARENT], {
			env: {
				...process.env,
				ARGV: JSON.stringify(argv),
				PIPE: pipe ? "1" : "",
			},
			stdio: ["ignore", "pipe", "inherit"],
		});
		let out = "";
		parent.stdout.on("data", (chunk) => {
			out += String(chunk);
		});
		await until(() => /pid \d+/.test(out));
		const group = Number(/group (\d+)/.exec(out)?.[1]);
		const pid = Number(/pid (\d+)/.exec(out)?.[1]);
		parent.kill("SIGKILL");
		return { group, pid };
	}

	test("the child's output is decoded whole: a character its child writes in two chunks is written as itself", async () => {
		let written = "";
		const code = await spawned(
			[
				process.execPath,
				"-e",
				"process.stdout.write(Buffer.from([0xe2, 0x96])); setTimeout(() => process.stdout.write(Buffer.from([0xb2, 0x0a])), 50);",
			],
			process.cwd(),
			{ PATH: process.env.PATH ?? "" },
			(text) => {
				written += text;
			},
		);
		expect([code, written]).toEqual([0, "▲\n"]);
	});

	test.skipIf(process.platform === "win32")(
		"a command killed by SIGKILL leaves no child: its lifeline hears its pipe end and ends the group; a child run without one outlives it",
		async () => {
			const groups: number[] = [];
			try {
				const led = await orphan(groupedCommand(SLEEPER), true);
				groups.push(led.group);
				expect(led.group).not.toBe(led.pid);
				await until(() => !alive(led.pid));
				expect(alive(led.pid)).toBe(false);
				const bare = await orphan(SLEEPER, false);
				groups.push(bare.group);
				expect(bare.group).toBe(bare.pid);
				await new Promise((done) => setTimeout(done, 500));
				expect(alive(bare.pid)).toBe(true);
			} finally {
				for (const group of groups) {
					try {
						process.kill(-group, "SIGKILL");
					} catch {}
				}
			}
		},
		15_000,
	);
});

describe("psytogen eval --accept-run", () => {
	const entry = (point: string, change: string, score = 1) => ({
		case: "recorded",
		point,
		change,
		cutAt: 1,
		verdict: "pass",
		score,
		reason: "the committed judge",
		spend: { recorded: NONE, replayed: NONE, person: NONE, judge: NONE },
		differing: [],
	});
	const COMMITTED = {
		eval: "ship",
		flow: "Order.ship",
		results: [entry("a", "none"), entry("a", "slow", 0.25), entry("b", "none")],
	};
	const committedText = (file: object) =>
		`${JSON.stringify(file, null, "\t")}\n`;
	const target: AcceptTarget = {
		module: "Order",
		modulePath: "backend/src/modules/Order",
		eval: "ship",
		flow: "Order.ship",
		cases: ["recorded"],
		points: ["a", "b"],
		changes: ["none", "slow"],
	};
	const RESULT = "backend/src/modules/Order/evals/ship/ship.json";
	const RUNS = ".psytogen/evals/Order.ship";
	const project = (committed: object | null = COMMITTED) => {
		const root = mkdtempSync(join(tmpdir(), "psytogen-accept-run-"));
		mkdirSync(join(root, "backend/src/modules/Order/evals/ship"), {
			recursive: true,
		});
		if (committed !== null)
			writeFileSync(join(root, RESULT), committedText(committed));
		mkdirSync(join(root, RUNS), { recursive: true });
		return root;
	};
	const runFile = (
		root: string,
		name: string,
		record: Record<string, unknown>,
	): string => {
		writeFileSync(
			join(root, RUNS, name),
			`${JSON.stringify(
				{
					eval: "Order.ship",
					flow: "Order.ship",
					case: "recorded",
					point: "a",
					change: "slow",
					started: "2026-11-10T12:00:00.000Z",
					pid: 4242,
					host: "dev-1",
					person: { model: false },
					answers: [],
					replayed: [],
					...record,
				},
				null,
				"\t",
			)}\n`,
		);
		return `Order.ship/${name}`;
	};
	const ENDED = {
		ended: "2026-11-10T12:00:01.250Z",
		cutAt: 3,
		until: 5,
		verdict: "fail",
		score: 0.5,
		reason: "the scripted judge",
		spend: {
			recorded: NONE,
			replayed: { ...NONE, calls: 1, credits: 0.002, input: 4000 },
			person: { ...NONE, calls: 1, credits: 0.0001, input: 400 },
			judge: { ...NONE, calls: 1, unpriced: 1, input: 900 },
		},
		differing: [{ seq: 4, recorded: "wait_started", replayed: null }],
	};

	test("a completed run's point and change entry written from the run file's keys alone; every other entry's bytes and the file's order kept; nothing spawned", () => {
		const root = project();
		try {
			const file = runFile(root, "replaces.json", ENDED);
			const runs = readdirSync(join(root, RUNS)).sort();
			expect(acceptRun(root, target, file)).toEqual({
				case: "recorded",
				point: "a",
				change: "slow",
				verdict: "fail",
			});
			const { ended: _ended, spend, differing, ...result } = ENDED;
			const replaced = {
				...COMMITTED,
				results: [
					COMMITTED.results[0],
					{
						case: "recorded",
						point: "a",
						change: "slow",
						...result,
						person: { model: false },
						spend,
						differing,
					},
					COMMITTED.results[2],
				],
			};
			expect(readFileSync(join(root, RESULT), "utf8")).toBe(
				committedText(replaced),
			);
			const { until: _until, ...noUntil } = ENDED;
			const added = runFile(root, "adds.json", {
				...noUntil,
				point: "b",
				change: "slow",
				verdict: "pass",
				score: 1,
			});
			expect(acceptRun(root, target, added)).toEqual({
				case: "recorded",
				point: "b",
				change: "slow",
				verdict: "pass",
			});
			const {
				ended: _e,
				until: _u,
				spend: spent,
				differing: differs,
				...second
			} = {
				...ENDED,
				verdict: "pass",
				score: 1,
			};
			expect(readFileSync(join(root, RESULT), "utf8")).toBe(
				committedText({
					...replaced,
					results: [
						...replaced.results,
						{
							case: "recorded",
							point: "b",
							change: "slow",
							...second,
							person: { model: false },
							spend: spent,
							differing: differs,
						},
					],
				}),
			);
			const before = readFileSync(join(root, RESULT));
			acceptRun(root, target, added);
			expect(readFileSync(join(root, RESULT)).equals(before)).toBe(true);
			expect(readdirSync(join(root, RUNS)).sort()).toEqual(
				[...runs, "adds.json"].sort(),
			);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test("a run file given as a path from the root, .psytogen/evals/<Module>.<eval>/<file> as a shell completes it, is the file .psytogen/evals/ names", () => {
		const root = project();
		try {
			const file = runFile(root, "rooted.json", ENDED);
			expect(acceptRun(root, target, `.psytogen/evals/${file}`)).toEqual({
				case: "recorded",
				point: "a",
				change: "slow",
				verdict: "fail",
			});
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test("refused, writing nothing, one line each: another eval's run or a path past its directory, an absent or unreadable file, not a run record or one of a form before its answers, a run that has not ended (or was interrupted), a failed run, a point or change the eval does not declare or whose points and changes were not read, a result its directory will not take", () => {
		const root = project();
		const absent = project(null);
		try {
			const before = readFileSync(join(root, RESULT));
			const refused = (file: string, given: AcceptTarget = target) => {
				const answer = acceptRun(root, given, file);
				return "refused" in answer ? answer.refused : answer;
			};
			const ended = runFile(root, "ended.json", ENDED);
			for (const file of [
				"Order.other/2026-11-10T12-00-00-000Z--recorded--a--slow.json",
				"Order.ship/../Order.other/x.json",
				"Order.ship/sub/x.json",
				"x.json",
			])
				expect(refused(file)).toBe(`${file} is not a run of Order.ship`);
			const other = runFile(root, "other.json", {
				...ENDED,
				eval: "Order.other",
			});
			expect(refused(other)).toBe(`${other} is not a run of Order.ship`);
			expect(refused("Order.ship/none.json")).toBe(
				"Order.ship/none.json cannot be read: no such run file",
			);
			writeFileSync(join(root, RUNS, "torn.json"), '{ "eval": "Order.sh');
			expect(refused("Order.ship/torn.json")).toMatch(
				/^Order\.ship\/torn\.json cannot be read: (?!no such)\S/,
			);
			expect(refused("Order.ship/torn.json")).not.toContain("\n");
			const maybe = runFile(root, "maybe.json", {
				...ENDED,
				verdict: "maybe",
			});
			const older = runFile(root, "older.json", {
				...ENDED,
				answers: undefined,
			});
			for (const file of [maybe, older])
				expect(refused(file)).toBe(
					`${file} cannot be read: not a run record of this form, naming its case and holding its spend, person, answers and replayed facts; run the eval and accept again`,
				);
			const open = runFile(root, "open.json", {});
			expect(refused(open)).toBe(
				`${open} has not ended: only a finished run is accepted`,
			);
			const gone = runFile(root, "gone.json", {
				host: hostname(),
				pid: 2 ** 31 - 2,
			});
			expect(refused(gone)).toBe(
				`${gone} has not ended: only a finished run is accepted`,
			);
			const failed = runFile(root, "failed.json", {
				ended: "2026-11-10T12:00:01.000Z",
				error: "evaluate ship: the point is not in the history",
			});
			expect(refused(failed)).toBe(
				`${failed} failed: only a finished run is accepted`,
			);
			const sideways = runFile(root, "sideways.json", {
				...ENDED,
				change: "sideways",
			});
			expect(refused(sideways)).toBe(
				`${sideways}'s recorded at a under sideways is not among the eval's`,
			);
			const elsewhere = runFile(root, "elsewhere.json", {
				...ENDED,
				point: "z",
			});
			expect(refused(elsewhere)).toBe(
				`${elsewhere}'s recorded at z under slow is not among the eval's`,
			);
			expect(refused(ended, { ...target, points: undefined })).toBe(
				`${ended}'s recorded at a under slow is not among the eval's`,
			);
			expect(refused(ended, { ...target, changes: undefined })).toBe(
				`${ended}'s recorded at a under slow is not among the eval's`,
			);
			expect(readFileSync(join(root, RESULT)).equals(before)).toBe(true);
			const directory = dirname(join(root, RESULT));
			chmodSync(directory, 0o555);
			try {
				expect(refused(ended)).toBe(
					`${RESULT} cannot be written (EACCES); nothing written`,
				);
			} finally {
				chmodSync(directory, 0o755);
			}
			expect(readFileSync(join(root, RESULT)).equals(before)).toBe(true);
			expect(readdirSync(directory).filter((n) => n.endsWith(".tmp"))).toEqual(
				[],
			);
			expect(acceptRun(absent, target, "Order.ship/open.json")).toEqual({
				refused: "Order.ship/open.json cannot be read: no such run file",
			});
			expect(existsSync(join(absent, RESULT))).toBe(false);
		} finally {
			rmSync(root, { recursive: true, force: true });
			rmSync(absent, { recursive: true, force: true });
		}
	});

	test("a committed result or a run file that is a link, a second name of a file, or under a directory leading out of the root is refused at the write, its content as seen, nothing written through it", () => {
		const root = project();
		const outside = mkdtempSync(join(tmpdir(), "psytogen-accept-outside-"));
		try {
			const ended = runFile(root, "ended.json", ENDED);
			const result = join(root, RESULT);
			const held = readFileSync(result);
			const seen = {
				run: contentSeen(join(root, RUNS, "ended.json")),
				result: contentSeen(result),
			};
			const line = `${RESULT} is a link, no file of its own or out of the root; nothing written`;
			const away = join(outside, "ship.json");
			const swapped = (make: () => void, undo: () => void) => {
				make();
				const answer = acceptRun(root, target, ended, seen);
				undo();
				return answer;
			};
			renameSync(result, join(outside, "kept.json"));
			writeFileSync(away, held);
			expect(
				swapped(
					() => symlinkSync(away, result),
					() => rmSync(result),
				),
			).toEqual({ refused: line });
			writeFileSync(join(root, "beside.json"), held);
			expect(
				swapped(
					() => symlinkSync(join(root, "beside.json"), result),
					() => rmSync(result),
				),
			).toEqual({ refused: line });
			expect(
				swapped(
					() => linkSync(away, result),
					() => rmSync(result),
				),
			).toEqual({ refused: line });
			const dir = dirname(result);
			const moved = join(outside, "ship");
			expect(
				swapped(
					() => {
						renameSync(dir, moved);
						writeFileSync(join(moved, "ship.json"), held);
						symlinkSync(moved, dir);
					},
					() => rmSync(dir),
				),
			).toEqual({ refused: line });
			expect(
				swapped(
					() => {
						rmSync(join(moved, "ship.json"));
						symlinkSync(moved, dir);
					},
					() => rmSync(dir),
				),
			).toEqual({ refused: line });
			expect(readFileSync(away)).toEqual(held);
			expect(existsSync(join(moved, "ship.json"))).toBe(false);
			expect(readFileSync(join(root, "beside.json"))).toEqual(held);
			renameSync(moved, dir);
			renameSync(join(outside, "kept.json"), result);
			const run = join(root, RUNS, "ended.json");
			renameSync(run, join(outside, "ended.json"));
			symlinkSync(join(outside, "ended.json"), run);
			expect(acceptRun(root, target, ended, seen)).toEqual({
				refused: `${ended} is a link, no file of its own or out of the root; nothing written`,
			});
			expect(readFileSync(result)).toEqual(held);
			rmSync(run);
			renameSync(join(outside, "ended.json"), run);
			expect(acceptRun(root, target, ended, seen)).toEqual({
				case: "recorded",
				point: "a",
				change: "slow",
				verdict: "fail",
			});
			expect(readFileSync(away)).toEqual(held);
		} finally {
			rmSync(root, { recursive: true, force: true });
			rmSync(outside, { recursive: true, force: true });
		}
	});
});
