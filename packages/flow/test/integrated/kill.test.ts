import { type ChildProcess, spawn } from "node:child_process";
import {
	createWriteStream,
	existsSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
} from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Effect } from "effect";
import pg from "pg";
import { afterAll, afterEach, describe, expect, test } from "vitest";
import { replayJournal } from "../../src/flow.js";
import { type Fact, postgresStore } from "../../src/index.js";
import { COMPOSE_DATABASE, withTestDatabase } from "../database.ts";
import { ticketFlow } from "../fixtures/flows/ticket.ts";

const FIXTURES = fileURLToPath(new URL("../fixtures/", import.meta.url));
const WORKER = join(FIXTURES, "worker.ts");
const BUILT = join(FIXTURES, "built.mjs");
const SKEW = join(FIXTURES, "skew.mjs");

const AFTER_POINT_MS = 1000;
const HOLD_MS = 45_000;
const SKEW_MS = 60_000;
const SIGN_MS = 90_000;
const KILL_TEST_MS = 120_000;
const HOLD_TEST_MS = KILL_TEST_MS + HOLD_MS;

const made = !isAbsolute(process.env.KILL_RECEIPTS ?? "");
const receipts =
	process.env.KILL_RECEIPTS && isAbsolute(process.env.KILL_RECEIPTS)
		? process.env.KILL_RECEIPTS
		: mkdtempSync(join(tmpdir(), "psytogen-kill-"));

const children = new Set<ChildProcess>();
const databases = new Set<string>();

afterEach(() => {
	for (const child of children) child.kill("SIGKILL");
	children.clear();
});

afterAll(async () => {
	if (made) rmSync(receipts, { recursive: true, force: true });
	const admin = new pg.Client({
		connectionString: process.env.DATABASE_URL ?? COMPOSE_DATABASE,
	});
	await admin.connect();
	try {
		for (const name of databases) {
			await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
		}
	} finally {
		await admin.end();
	}
});

const sleep = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

async function until(
	check: () => Promise<boolean>,
	ms = SIGN_MS,
): Promise<boolean> {
	const end = Date.now() + ms;
	while (Date.now() < end) {
		if (await check()) return true;
		await sleep(100);
	}
	return false;
}

interface Worker {
	readonly name: string;
	readonly child: ChildProcess;
	readonly exit: Promise<{ code: number | null; signal: string | null }>;
}

interface Run {
	readonly dir: string;
	readonly url: string;
	readonly counter: string;
	readonly admin: pg.Client;
	readonly spawn: (name: string, env: Record<string, string>) => Worker;
	readonly lines: () => Promise<Array<string>>;
	readonly rows: () => Promise<{
		readonly flow: ReadonlyArray<Fact>;
		readonly ticket: ReadonlyArray<Fact>;
	}>;
	readonly save: (file: string, text: string) => Promise<void>;
}

const FLOW = "f:ticket-1";
const TICKET = "ticket-1";

const readRows = (url: string) =>
	Effect.runPromise(
		Effect.scoped(
			Effect.gen(function* () {
				const store = yield* postgresStore(url);
				return {
					flow: yield* store.load(FLOW),
					ticket: yield* store.load(TICKET),
				};
			}),
		),
	);

const show = (rows: {
	readonly flow: ReadonlyArray<Fact>;
	readonly ticket: ReadonlyArray<Fact>;
}) =>
	[...rows.flow, ...rows.ticket]
		.map(
			(f) =>
				`${f.entityId} | ${f.seq} | ${f.kind} | ${JSON.stringify(f.payload)} | ${f.recordedAt.toISOString()}`,
		)
		.join("\n");

async function withRun(name: string, use: (run: Run) => Promise<void>) {
	mkdirSync(receipts, { recursive: true });
	const dir = mkdtempSync(join(receipts, `${name}-`));
	const counter = join(dir, "counter.log");
	await withTestDatabase(async (url) => {
		databases.add(new URL(url).pathname.slice(1));
		const admin = new pg.Client({ connectionString: url });
		await admin.connect();
		try {
			const run: Run = {
				dir,
				url,
				counter,
				admin,
				spawn: (worker, env) => {
					const out = createWriteStream(join(dir, `${worker}.out`));
					const child = spawn("node", ["--import", BUILT, WORKER], {
						env: {
							...process.env,
							DATABASE_URL: url,
							WORKER: worker,
							COUNTER: counter,
							...env,
						},
						stdio: ["ignore", "pipe", "pipe"],
					});
					child.stdout?.pipe(out);
					child.stderr?.pipe(out);
					children.add(child);
					const exit = new Promise<{
						code: number | null;
						signal: string | null;
					}>((resolve) =>
						child.on("exit", (code, signal) => {
							children.delete(child);
							resolve({ code, signal });
						}),
					);
					return { name: worker, child, exit };
				},
				lines: async () =>
					existsSync(counter)
						? (await readFile(counter, "utf8")).split("\n").filter(Boolean)
						: [],
				rows: () => readRows(url),
				save: (file, text) => writeFile(join(dir, file), `${text}\n`),
			};
			await use(run);
		} finally {
			await admin.end();
		}
	});
}

const has = (lines: ReadonlyArray<string>, text: string) =>
	lines.some((line) => line.endsWith(` ${text}`));
const count = (lines: ReadonlyArray<string>, text: string) =>
	lines.filter((line) => line.endsWith(` ${text}`)).length;
const workerOf = (line: string) => /worker=(\S+)/.exec(line)?.[1];

async function exited(worker: Worker) {
	const result = await Promise.race([
		worker.exit,
		sleep(SIGN_MS).then(() => undefined),
	]);
	expect(
		result,
		`${worker.name} did not exit within ${SIGN_MS} ms`,
	).toBeDefined();
	return result;
}

type Point = "K1" | "K2" | "K3" | "K4" | "K5";

const POINTS: Record<
	Point,
	{
		readonly env: Record<string, string>;
		readonly reached: (run: Run) => Promise<boolean>;
	}
> = {
	K1: { env: {}, reached: async (run) => has(await run.lines(), "start A") },
	K2: {
		env: {},
		reached: async (run) =>
			(
				await run.admin.query(
					"SELECT 1 FROM facts WHERE entity_id = $1 AND kind = 'wait_started'",
					[FLOW],
				)
			).rowCount === 1,
	},
	K3: { env: {}, reached: async (run) => has(await run.lines(), "start B") },
	K4: {
		env: { PAUSE_AFTER_RETURN: "A" },
		reached: async (run) => has(await run.lines(), "pause-k4 A"),
	},
	K5: {
		env: { PAUSE_AFTER_FACT: "A" },
		reached: async (run) => has(await run.lines(), "pause-k5 A"),
	},
};

async function killAndResume(
	run: Run,
	point: Point,
	resumeEnv: Record<string, string> = {},
) {
	await table(run);
	const w0 = run.spawn("w0", { MODE: "start", ...POINTS[point].env });
	expect(
		await until(() => POINTS[point].reached(run)),
		`${point} never reached`,
	).toBe(true);
	await sleep(AFTER_POINT_MS);
	w0.child.kill("SIGKILL");
	expect((await exited(w0))?.signal).toBe("SIGKILL");
	const atKill = await run.rows();
	const killLine = (await run.lines()).length;
	await run.save("rows-at-kill.txt", show(atKill));
	const resumers = [
		run.spawn("w1", { MODE: "resume", ...resumeEnv }),
		run.spawn("w2", { MODE: "resume", ...resumeEnv }),
	];
	for (const worker of resumers) {
		expect((await exited(worker))?.code, `${worker.name} exit code`).toBe(0);
	}
	const after = await run.rows();
	const lines = await run.lines();
	await run.save("rows-after.txt", show(after));
	return { atKill, after, lines, killLine };
}

type Resumed = Awaited<ReturnType<typeof killAndResume>>;

function assertResumed({ atKill, after, lines }: Resumed) {
	const completed = after.flow.filter((f) => f.kind === "flow_completed");
	expect(completed).toHaveLength(1);
	const journalled = atKill.flow
		.filter((f) => f.kind === "step_completed")
		.map((f) => String(f.payload.step));
	for (const step of journalled) {
		expect(count(lines, `return ${step}`), `return ${step}`).toBe(1);
	}
	for (const step of ["A", "B"]) {
		expect(count(lines, `return ${step}`)).toBeGreaterThanOrEqual(1);
	}

	expect(after.ticket.map((f) => f.kind).sort()).toEqual([
		"answer_a_recorded",
		"answer_b_recorded",
	]);

	const steps = after.flow.filter((f) => f.kind === "step_completed");
	expect(steps.map((f) => f.payload.step)).toEqual(["A", "B"]);
	for (const fact of steps) {
		const worker = String(fact.payload.worker);
		expect(["w0", "w1", "w2"]).toContain(worker);
		expect(
			lines.some(
				(line) =>
					workerOf(line) === worker &&
					line.endsWith(` return ${String(fact.payload.step)}`),
			),
			`${worker} returned ${String(fact.payload.step)}`,
		).toBe(true);
	}
	for (const step of journalled) {
		expect(steps.find((f) => f.payload.step === step)?.payload.worker).toBe(
			"w0",
		);
	}
	expect(steps.find((f) => f.payload.step === "B")?.payload.worker).not.toBe(
		"w0",
	);
}

function assertStarted(point: Point, { after }: Resumed) {
	const killed = point === "K3" ? "B" : point === "K2" ? undefined : "A";
	for (const step of ["A", "B"]) {
		const workers = after.flow
			.filter((f) => f.kind === "step_started" && f.payload.step === step)
			.map((f) => f.payload.worker);
		const completer = after.flow.find(
			(f) => f.kind === "step_completed" && f.payload.step === step,
		)?.payload.worker;
		expect(completer, `${step} completed`).toBeDefined();
		expect(workers, `step_started of ${step} at ${point}`).toEqual(
			step === killed ? ["w0", completer] : [completer],
		);
	}
}

async function table(run: Run) {
	await Effect.runPromise(
		Effect.scoped(
			Effect.gen(function* () {
				const store = yield* postgresStore(run.url);
				yield* store.setup;
			}),
		),
	);
}

async function replayed(run: Run) {
	const rows = async () =>
		(await run.admin.query("SELECT count(*)::int AS n FROM facts")).rows[0]?.n;
	const before = await rows();
	const result = await Effect.runPromise(
		Effect.scoped(
			Effect.gen(function* () {
				const store = yield* postgresStore(run.url);
				return yield* replayJournal(store, FLOW, [
					ticketFlow({
						answerA: () => Effect.die(new Error("replay ran step A")),
						answerB: () => Effect.die(new Error("replay ran step B")),
						wait: 0,
					}),
				]);
			}),
		),
	);
	await run.save("replay.txt", JSON.stringify(result));
	expect(result.divergence, `replay of ${FLOW}`).toBeUndefined();
	expect(await rows(), "facts rows after the replay").toBe(before);
}

function wokeNoEarlier(
	atKill: { readonly flow: ReadonlyArray<Fact> },
	after: { readonly flow: ReadonlyArray<Fact> },
) {
	const started = atKill.flow.find((f) => f.kind === "wait_started");
	expect(started, "the wait started before the kill").toBeDefined();
	expect(atKill.flow.some((f) => f.kind === "wait_ended")).toBe(false);
	const until = Number(started?.payload.until);
	const ended = after.flow.find((f) => f.kind === "wait_ended");
	expect(ended).toBeDefined();
	const early = until - (ended?.recordedAt.getTime() ?? 0);
	expect(early, `woke ${early} ms before the deadline`).toBeLessThanOrEqual(0);
	return { until, ended: ended?.recordedAt.toISOString(), early };
}

describe("a flow survives a kill (two workers)", () => {
	for (const point of ["K1", "K2", "K3", "K4"] as const) {
		test(
			`kill -9 ${{ K1: "inside step A", K2: "in the wait", K3: "inside step B", K4: "after step A's call returns" }[point]}, two workers resume: it completes, one return per journalled step, one fact per step, each step names its worker, and each step_started the worker that ran it`,
			async () => {
				await withRun(point, async (run) => {
					const resumed = await killAndResume(run, point);
					assertResumed(resumed);
					assertStarted(point, resumed);
					await replayed(run);
					const { atKill, after } = resumed;
					if (point === "K2") {
						await run.save(
							"wait.txt",
							JSON.stringify(wokeNoEarlier(atKill, after)),
						);
					}
				});
			},
			KILL_TEST_MS,
		);
	}

	test(
		"kill -9 after step A's completion is appended, with the resumers' fake answering -v2: the entity's fact for A, the journal's result for A and the A the flow went on with are one string; no start A after the kill",
		async () => {
			await withRun("K5", async (run) => {
				const resumed = await killAndResume(run, "K5", {
					FAKE_VARIANT: "v2",
				});
				const { after, lines, killLine } = resumed;
				const fact = after.ticket.find((f) => f.kind === "answer_a_recorded");
				const journal = after.flow.find(
					(f) => f.kind === "step_completed" && f.payload.step === "A",
				);
				const result = String(
					after.flow.find((f) => f.kind === "flow_completed")?.payload.result,
				);
				expect(fact?.payload.answer).toBe("answer-A");
				expect(journal?.payload.result).toBe(fact?.payload.answer);
				expect(result.split("+")[0]).toBe(fact?.payload.answer);
				expect(result).toBe("answer-A+answer-B-v2");
				expect(
					lines.slice(killLine).filter((line) => line.endsWith(" start A")),
				).toEqual([]);
				assertResumed(resumed);
				await replayed(run);
			});
		},
		KILL_TEST_MS,
	);

	test(
		"a wait killed partway wakes no earlier than its recorded deadline with the resumers' Date.now() 60 s ahead",
		async () => {
			await withRun("K2-skew", async (run) => {
				const resumed = await killAndResume(run, "K2", {
					NODE_OPTIONS: `--import=${SKEW}`,
					SKEW_MS: String(SKEW_MS),
				});
				const { atKill, after } = resumed;
				for (const worker of ["w1", "w2"]) {
					expect(
						await readFile(join(run.dir, `${worker}.out`), "utf8"),
					).toContain(`skew: SKEW_MS=${SKEW_MS}`);
				}
				await run.save(
					"wait.txt",
					JSON.stringify(wokeNoEarlier(atKill, after)),
				);
				assertResumed(resumed);
				await replayed(run);
			});
		},
		KILL_TEST_MS,
	);

	test(
		"a holder stopped inside A with its connections up for 45 s: the other worker does not start A; after the holder is killed it completes there, with no new process",
		async () => {
			await withRun("hold", async (run) => {
				await table(run);
				const w0 = run.spawn("w0", { MODE: "start" });
				expect(await until(() => POINTS.K1.reached(run))).toBe(true);
				await sleep(AFTER_POINT_MS);
				w0.child.kill("SIGSTOP");
				const w1 = run.spawn("w1", { MODE: "resume" });
				await sleep(HOLD_MS);
				const held = await run.lines();
				await run.save("counter-after-hold.txt", held.join("\n"));
				expect(
					held.filter(
						(line) => workerOf(line) === "w1" && line.endsWith(" start A"),
					),
				).toEqual([]);
				expect(count(held, "start A")).toBe(1);
				expect(
					held.filter(
						(line) =>
							workerOf(line) === "w1" && line.includes(" harness lock-busy "),
					).length,
				).toBeGreaterThan(1);
				expect(w1.child.exitCode).toBeNull();
				w0.child.kill("SIGKILL");
				expect((await exited(w0))?.signal).toBe("SIGKILL");
				expect((await exited(w1))?.code).toBe(0);
				const after = await run.rows();
				const lines = await run.lines();
				await run.save("rows-after.txt", show(after));
				expect(
					after.flow.filter((f) => f.kind === "flow_completed"),
				).toHaveLength(1);
				const steps = after.flow.filter((f) => f.kind === "step_completed");
				expect(steps.map((f) => [f.payload.step, f.payload.worker])).toEqual([
					["A", "w1"],
					["B", "w1"],
				]);
				expect(after.ticket).toHaveLength(2);
				const pids = new Set(lines.map((line) => /pid=(\d+)/.exec(line)?.[1]));
				expect(pids).toEqual(
					new Set([String(w0.child.pid), String(w1.child.pid)]),
				);
				await replayed(run);
			});
		},
		HOLD_TEST_MS,
	);

	test(
		"a holder stopped inside A whose lock backend is terminated: the other worker completes the flow; the holder, sent SIGCONT, writes no row",
		async () => {
			await withRun("terminate", async (run) => {
				await table(run);
				const w0 = run.spawn("w0", { MODE: "start" });
				expect(await until(() => POINTS.K1.reached(run))).toBe(true);
				await sleep(AFTER_POINT_MS);
				w0.child.kill("SIGSTOP");
				const locks = `SELECT pid FROM pg_locks WHERE locktype = 'advisory' AND granted
					AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`;
				const held = await run.admin.query(locks);
				expect(held.rowCount, "w0 holds one advisory lock").toBe(1);
				const terminated = await run.admin.query(
					`SELECT pid, pg_terminate_backend(pid) AS ok FROM (${locks}) l`,
				);
				expect(terminated.rows.map((r) => r.ok)).toEqual([true]);
				expect(
					await until(
						async () => (await run.admin.query(locks)).rowCount === 0,
						5000,
					),
				).toBe(true);
				const w1 = run.spawn("w1", { MODE: "resume" });
				expect((await exited(w1))?.code).toBe(0);
				const before = await run.rows();
				await run.save("rows-before-cont.txt", show(before));
				expect(
					before.flow.filter((f) => f.kind === "flow_completed"),
				).toHaveLength(1);
				const count0 = (
					await run.admin.query("SELECT count(*)::int AS n FROM facts")
				).rows[0]?.n;
				const cont = (await run.admin.query("SELECT clock_timestamp() AS t"))
					.rows[0]?.t as Date;
				w0.child.kill("SIGCONT");
				const w0exit = await Promise.race([
					w0.exit,
					sleep(30_000).then(() => undefined),
				]);
				if (w0exit === undefined) w0.child.kill("SIGKILL");
				await run.save(
					"w0-exit.txt",
					JSON.stringify(w0exit ?? "alive 30 s after SIGCONT; killed"),
				);
				const after = await run.rows();
				const lines = await run.lines();
				await run.save("rows-after.txt", show(after));
				const late = await run.admin.query(
					"SELECT entity_id, seq, kind FROM facts WHERE recorded_at >= $1",
					[cont],
				);
				await run.save(
					"rows-after-cont.txt",
					`cont at ${cont.toISOString()}: ${JSON.stringify(late.rows)}`,
				);
				expect(late.rows).toEqual([]);
				expect(
					(await run.admin.query("SELECT count(*)::int AS n FROM facts"))
						.rows[0]?.n,
				).toBe(count0);
				const steps = after.flow.filter((f) => f.kind === "step_completed");
				expect(steps.map((f) => [f.payload.step, f.payload.worker])).toEqual([
					["A", "w1"],
					["B", "w1"],
				]);
				expect(
					lines.some(
						(line) =>
							workerOf(line) === "w0" && line.includes(" harness flow-failed "),
					),
				).toBe(true);
				await replayed(run);
			});
		},
		KILL_TEST_MS,
	);
});
