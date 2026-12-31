import { type ChildProcess, spawn } from "node:child_process";
import {
	appendFileSync,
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
import { Duration, Effect, Fiber, Schema, type Scope } from "effect";
import pg from "pg";
import { afterAll, afterEach, describe, expect, test } from "vitest";
import { endedSignal } from "../../src/id.js";
import type {
	Caller,
	Fact,
	PostgresStore,
	Store,
	WorkerEvent,
} from "../../src/index.js";
import {
	continueAs,
	endFlow,
	flow,
	guard,
	holderOf,
	inboxOf,
	pause,
	postgresStore,
	replayJournal,
	reportTo,
	runFlow,
	runWorker,
	scriptedModel,
	signal,
	stage,
	started,
	startFlow,
	step,
	threadOf,
	tool,
	waitFor,
} from "../../src/index.js";
import { COMPOSE_DATABASE, withTestDatabase } from "../database.ts";
import { sentBy } from "../fixtures/callers.ts";
import { startedUnder } from "../fixtures/children.ts";
import { loopFlow } from "../fixtures/flows/tools.ts";
import {
	approvalFlow,
	conversationFlow,
	deadlineFlow,
	segmentedFlow,
} from "../fixtures/flows/waits.ts";

const APPROVAL = approvalFlow({
	answerA: () => Effect.die(new Error("not run")),
	answerB: () => Effect.die(new Error("not run")),
});

const RACE = flow("race", () => Effect.void, {
	version: "1",
	input: Schema.Null,
	waits: {
		x: { answer: "anyone", payload: Schema.Unknown },
		y: { answer: "anyone", payload: Schema.Unknown },
	},
});

const WAITER = fileURLToPath(new URL("../fixtures/waiter.ts", import.meta.url));
const BUILT = fileURLToPath(new URL("../fixtures/built.mjs", import.meta.url));
const SKEW = fileURLToPath(new URL("../fixtures/skew.mjs", import.meta.url));
const SKEW_MS = 60_000;
const childDone = {
	"child-done": { answer: "flow" as const, payload: Schema.Unknown },
};
const WITHIN_MS = 8000;

const AFTER_POINT_MS = 1000;
const SAMPLE_MS = 3000;
const SAMPLE_EVERY_MS = 50;
const SIGN_MS = 90_000;
const KILL_TEST_MS = 120_000;

/** In this database alone: the integrated files run at once on one server. */
const LOCKS = `SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND objsubid = 1
	AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
	AND ((classid::bigint << 32) | objid::bigint) = hashtext($1)::bigint`;

const FLOW = "f:ticket-1";
const TICKET = "ticket-1";

const made = !isAbsolute(process.env.WAITS_RECEIPTS ?? "");
const receipts =
	process.env.WAITS_RECEIPTS && isAbsolute(process.env.WAITS_RECEIPTS)
		? process.env.WAITS_RECEIPTS
		: mkdtempSync(join(tmpdir(), "psytogen-waits-"));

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

const onPostgres = (
	use: (
		store: PostgresStore,
		url: string,
	) => Effect.Effect<void, unknown, Scope.Scope | Caller>,
) =>
	withTestDatabase(async (url) => {
		databases.add(new URL(url).pathname.slice(1));
		await Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					yield* use(store, url);
				}),
			).pipe(sentBy()),
		);
	});

const withStore = <A, E>(
	url: string,
	use: (store: Store) => Effect.Effect<A, E, Caller>,
) =>
	Effect.runPromise(
		Effect.scoped(
			Effect.gen(function* () {
				const store = yield* postgresStore(url);
				yield* store.setup;
				return yield* use(store);
			}),
		).pipe(sentBy()),
	);

const show = (facts: ReadonlyArray<Fact>) =>
	facts
		.map(
			(f) =>
				`${f.entityId} | ${f.seq} | ${f.kind} | ${JSON.stringify(f.payload)} | ${f.recordedAt.toISOString()}`,
		)
		.join("\n");

interface Worker {
	readonly name: string;
	readonly child: ChildProcess;
	readonly exit: Promise<{ code: number | null; signal: string | null }>;
}

const has = (lines: ReadonlyArray<string>, text: string) =>
	lines.some((line) => line.endsWith(` ${text}`));
const count = (lines: ReadonlyArray<string>, text: string) =>
	lines.filter((line) => line.endsWith(` ${text}`)).length;
const workerOf = (line: string) => /worker=(\S+)/.exec(line)?.[1];

interface Waiters {
	readonly url: string;
	readonly counter: string;
	readonly dir: string;
	readonly flow?: string;
}

const spawnWaiter = (
	at: Waiters,
	name: string,
	mode: string,
	env: Readonly<Record<string, string>> = {},
): Worker => {
	const out = createWriteStream(join(at.dir, `${name}.out`));
	const child = spawn("node", ["--import", BUILT, WAITER], {
		env: {
			...process.env,
			DATABASE_URL: at.url,
			WORKER: name,
			COUNTER: at.counter,
			MODE: mode,
			TICKET,
			...(at.flow === undefined ? {} : { FLOW: at.flow }),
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
	return { name, child, exit };
};

const exited = async (worker: Worker) => {
	const result = await Promise.race([
		worker.exit,
		sleep(SIGN_MS).then(() => undefined),
	]);
	expect(
		result,
		`${worker.name} did not exit within ${SIGN_MS} ms`,
	).toBeDefined();
	return result;
};

describe("recorded waits on Postgres", () => {
	test(
		"kill -9 while a flow waits for a person: no lock held while it waits, two workers keep it waiting, the signal resumes it on one of them at the first sweep that reads its inbox after the signal, A and B once each, no divergence",
		async () => {
			mkdirSync(receipts, { recursive: true });
			const dir = mkdtempSync(join(receipts, "waits-"));
			const counter = join(dir, "counter.log");
			const save = (file: string, text: string) =>
				writeFile(join(dir, file), `${text}\n`);
			const lines = async () =>
				existsSync(counter)
					? (await readFile(counter, "utf8")).split("\n").filter(Boolean)
					: [];
			await withTestDatabase(async (url) => {
				databases.add(new URL(url).pathname.slice(1));
				const admin = new pg.Client({ connectionString: url });
				await admin.connect();
				try {
					const spawnWorker = (name: string, mode: string): Worker =>
						spawnWaiter({ url, counter, dir }, name, mode);
					const rowsOf = (id: string) => withStore(url, (s) => s.load(id));
					const sampleLocks = async () => {
						const samples: Array<number> = [];
						const end = Date.now() + SAMPLE_MS;
						while (Date.now() < end) {
							samples.push((await admin.query(LOCKS, [FLOW])).rows[0]?.n);
							await sleep(SAMPLE_EVERY_MS);
						}
						return { samples: samples.length, max: Math.max(...samples) };
					};

					await withStore(url, () => Effect.void);
					const w0 = spawnWorker("w0", "start");
					expect(
						await until(
							async () =>
								(
									await admin.query(
										"SELECT 1 FROM facts WHERE entity_id = $1 AND kind = 'wait_started'",
										[FLOW],
									)
								).rowCount === 1,
						),
						"the wait never started",
					).toBe(true);
					await sleep(AFTER_POINT_MS);
					const whileWaiting = await sampleLocks();
					await save("locks-while-waiting.txt", JSON.stringify(whileWaiting));
					expect(whileWaiting.samples).toBeGreaterThan(1);
					expect(whileWaiting.max, "a lock held while w0's flow waits").toBe(0);
					expect(w0.child.exitCode).toBeNull();
					const atKill = await rowsOf(FLOW);
					await save("rows-at-kill.txt", show(atKill));
					expect(atKill.map((f) => f.kind)).toEqual([
						"flow_started",
						"step_started",
						"step_completed",
						"wait_started",
					]);
					w0.child.kill("SIGKILL");
					expect((await exited(w0))?.signal).toBe("SIGKILL");

					const w1 = spawnWorker("w1", "resume");
					const w2 = spawnWorker("w2", "resume");
					const afterKill = await sampleLocks();
					await save("locks-after-kill.txt", JSON.stringify(afterKill));
					expect(afterKill.max, "a lock held while the flow waits").toBe(0);
					const stillWaiting = await rowsOf(FLOW);
					expect(stillWaiting).toEqual(atKill);
					expect(has(await lines(), "start B")).toBe(false);
					expect(w1.child.exitCode).toBeNull();
					expect(w2.child.exitCode).toBeNull();

					const sent = await withStore(url, (s) =>
						signal(s, APPROVAL, FLOW, "approval", { by: "person", ok: true }),
					);
					appendFileSync(
						counter,
						`${new Date().toISOString()} pid=${process.pid} worker=test harness signal-sent\n`,
					);
					for (const worker of [w1, w2]) {
						expect((await exited(worker))?.code, `${worker.name} exit`).toBe(0);
					}

					const after = await rowsOf(FLOW);
					const inbox = await rowsOf(inboxOf(FLOW));
					const counted = await lines();
					await save("rows-after.txt", show([...after, ...inbox]));
					expect(sent).toMatchObject({
						entityId: inboxOf(FLOW),
						seq: 1,
						kind: "message_received",
					});
					expect(after.map((f) => f.kind)).toEqual([
						"flow_started",
						"step_started",
						"step_completed",
						"wait_started",
						"wait_ended",
						"step_started",
						"step_completed",
						"flow_completed",
					]);
					expect(after[3]?.payload).toEqual({
						type: "wait_started",
						name: "approval",
						kind: "signal",
						worker: "w0",
					});
					const resumer = after[5]?.payload.worker;
					expect(["w1", "w2"]).toContain(resumer);
					expect(after[4]?.payload).toEqual({
						type: "wait_ended",
						name: "approval",
						signal: 1,
						payload: { by: "person", ok: true },
						worker: resumer,
					});
					expect(after[7]?.payload.worker).toBe(resumer);
					expect(after[7]?.payload.result).toEqual({
						a: "answer-A",
						b: 'answer-B:{"by":"person","ok":true}',
						approved: { by: "person", ok: true },
					});
					const b = after[6]?.payload;
					expect(b?.step).toBe("B");
					expect(["w1", "w2"]).toContain(b?.worker);
					expect(count(counted, "start A")).toBe(1);
					expect(count(counted, "start B")).toBe(1);

					// Counted in reads of the inbox, never timed: a bound on the clock fails beside other runs on one server.
					const signalled = counted.findIndex((line) =>
						line.endsWith(" harness signal-sent"),
					);
					const took = counted.findIndex(
						(line) =>
							workerOf(line) === resumer &&
							line.endsWith(` harness lock-held ${FLOW}`),
					);
					const reads = counted
						.slice(signalled + 1, Math.max(took, signalled + 1))
						.filter(
							(line) =>
								workerOf(line) === resumer &&
								line.endsWith(` harness load ${inboxOf(FLOW)}`),
						).length;
					const gap = (
						await admin.query(
							`SELECT extract(epoch FROM (e.recorded_at - s.recorded_at)) * 1000 AS ms
							FROM facts e, facts s
							WHERE e.entity_id = $1 AND e.kind = 'wait_ended'
							AND s.entity_id = $2 AND s.kind = 'message_received'`,
							[FLOW, inboxOf(FLOW)],
						)
					).rows[0]?.ms;
					await save(
						"resume-gap.txt",
						JSON.stringify({ gapMs: Number(gap), inboxReads: reads }),
					);
					expect(signalled, "the signal's line").toBeGreaterThanOrEqual(0);
					expect(took, `${String(resumer)} took the flow`).toBeGreaterThan(0);
					expect(Number(gap)).toBeGreaterThanOrEqual(0);
					expect(
						reads,
						`${String(resumer)}'s reads of the inbox between the signal and its taking the flow`,
					).toBeLessThanOrEqual(1);

					const replayed = await withStore(url, (s) =>
						replayJournal(s, FLOW, [
							approvalFlow({
								answerA: () => Effect.die(new Error("the replay ran step A")),
								answerB: () => Effect.die(new Error("the replay ran step B")),
							}),
						]),
					);
					await save("replay.txt", JSON.stringify(replayed));
					expect(replayed).toEqual({ id: FLOW, divergence: undefined });
				} finally {
					await admin.end();
				}
			});
		},
		KILL_TEST_MS,
	);

	test(
		"a conversation, three waitFor(note), killed with SIGKILL at its third wait and resumed by another worker: three wait_ended, each its own signal seq and payload, the third the resumer's; each reply once; no divergence",
		async () => {
			mkdirSync(receipts, { recursive: true });
			const dir = mkdtempSync(join(receipts, "conversation-"));
			const counter = join(dir, "counter.log");
			const lines = async () =>
				existsSync(counter)
					? (await readFile(counter, "utf8")).split("\n").filter(Boolean)
					: [];
			const talk = conversationFlow({
				reply: () => Effect.die(new Error("the replay ran a reply")),
			});
			await withTestDatabase(async (url) => {
				databases.add(new URL(url).pathname.slice(1));
				const at = { url, counter, dir, flow: "conversation" };
				const rowsOf = (id: string) => withStore(url, (s) => s.load(id));
				const opened = (n: number) =>
					until(
						async () =>
							(await rowsOf(FLOW)).filter((f) => f.kind === "wait_started")
								.length === n,
					);
				const send = (message: string) =>
					withStore(url, (s) => signal(s, talk, FLOW, "note", message));

				await withStore(url, () => Effect.void);
				const w0 = spawnWaiter(at, "w0", "start");
				expect(await opened(1), "the first wait never opened").toBe(true);
				await send("hello");
				expect(await opened(2), "the second wait never opened").toBe(true);
				await send("second message");
				expect(await opened(3), "the third wait never opened").toBe(true);
				w0.child.kill("SIGKILL");
				expect((await exited(w0))?.signal).toBe("SIGKILL");
				await send("third");
				const w1 = spawnWaiter(at, "w1", "resume");
				expect((await exited(w1))?.code, "w1 exit").toBe(0);

				const after = await rowsOf(FLOW);
				await writeFile(join(dir, "rows-after.txt"), `${show(after)}\n`);
				expect(
					after
						.filter((f) => f.kind === "wait_ended")
						.map(({ payload }) => [
							payload.signal,
							payload.payload,
							payload.worker,
						]),
				).toEqual([
					[1, "hello", "w0"],
					[2, "second message", "w0"],
					[3, "third", "w1"],
				]);
				expect(after.at(-1)?.payload).toMatchObject({
					type: "flow_completed",
					result: ["1:hello", "2:second message", "3:third"],
					worker: "w1",
				});
				const counted = await lines();
				for (const turn of [1, 2, 3]) {
					expect(count(counted, `start reply-${turn}`), `reply-${turn}`).toBe(
						1,
					);
				}
				expect(
					await withStore(url, (s) => replayJournal(s, FLOW, [talk])),
				).toEqual({ id: FLOW, divergence: undefined });
			});
		},
		KILL_TEST_MS,
	);

	test(
		"a deadline wait, waitFor(msg, { within: 8 s }), killed with SIGKILL before its deadline and resumed by two workers started before it whose Date.now() runs 60 s ahead: its until never rewritten, one wait_ended { timedOut: true } at or after it, the step after told { timedOut: true } once, no resumer running the flow into the wait, no signal, no divergence",
		async () => {
			mkdirSync(receipts, { recursive: true });
			const dir = mkdtempSync(join(receipts, "deadline-"));
			const counter = join(dir, "counter.log");
			const save = (file: string, text: string) =>
				writeFile(join(dir, file), `${text}\n`);
			const lines = async () =>
				existsSync(counter)
					? (await readFile(counter, "utf8")).split("\n").filter(Boolean)
					: [];
			const timed = deadlineFlow(
				{ after: () => Effect.die(new Error("the replay ran step after")) },
				WITHIN_MS,
			);
			await withTestDatabase(async (url) => {
				databases.add(new URL(url).pathname.slice(1));
				const at = { url, counter, dir, flow: "deadline" };
				const rowsOf = (id: string) => withStore(url, (s) => s.load(id));
				const admin = new pg.Client({ connectionString: url });
				await admin.connect();
				const serverNow = async () =>
					Number(
						(
							await admin.query(
								"SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::int8 AS t",
							)
						).rows[0]?.t,
					);
				try {
					await withStore(url, () => Effect.void);
					const w0 = spawnWaiter(at, "w0", "start");
					expect(
						await until(async () =>
							(await rowsOf(FLOW)).some((f) => f.kind === "wait_started"),
						),
						"the wait never opened",
					).toBe(true);
					await sleep(AFTER_POINT_MS);
					const atKill = await rowsOf(FLOW);
					await save("rows-at-kill.txt", show(atKill));
					expect(atKill.map((f) => f.kind)).toEqual([
						"flow_started",
						"wait_started",
					]);
					expect(atKill[1]?.payload).toEqual({
						type: "wait_started",
						name: "msg",
						kind: "signal",
						until: expect.any(Number),
						worker: "w0",
					});
					const deadline = Number(atKill[1]?.payload.until);
					expect(
						(await lines()).filter(
							(line) =>
								workerOf(line) === "w0" &&
								line.endsWith(` harness flow-waiting ${FLOW} msg`),
						),
						"w0's run ended at the wait",
					).toHaveLength(1);
					expect(w0.child.exitCode).toBeNull();
					w0.child.kill("SIGKILL");
					expect((await exited(w0))?.signal).toBe("SIGKILL");
					const killed = await serverNow();
					expect(killed, "killed before the deadline").toBeLessThan(deadline);

					const skewed = {
						NODE_OPTIONS: `--import=${SKEW}`,
						SKEW_MS: String(SKEW_MS),
					};
					const w1 = spawnWaiter(at, "w1", "resume", skewed);
					const w2 = spawnWaiter(at, "w2", "resume", skewed);
					const resumed = await serverNow();
					await save(
						"clock.txt",
						JSON.stringify({ until: deadline, killed, resumed }),
					);
					expect(
						resumed,
						"the resumers started before the deadline",
					).toBeLessThan(deadline);
					for (const worker of [w1, w2]) {
						expect((await exited(worker))?.code, `${worker.name} exit`).toBe(0);
					}

					const after = await rowsOf(FLOW);
					const inbox = await rowsOf(inboxOf(FLOW));
					const counted = await lines();
					await save("rows-after.txt", show([...after, ...inbox]));
					expect(after.map((f) => f.kind)).toEqual([
						"flow_started",
						"wait_started",
						"wait_ended",
						"step_started",
						"step_completed",
						"flow_completed",
					]);
					expect(
						after[1],
						"the wait_started, its until never rewritten",
					).toEqual(atKill[1]);
					const resumer = after[2]?.payload.worker;
					expect(["w1", "w2"]).toContain(resumer);
					expect(after.filter((f) => f.kind === "wait_ended")).toHaveLength(1);
					expect(after[2]?.payload).toEqual({
						type: "wait_ended",
						name: "msg",
						timedOut: true,
						worker: resumer,
					});
					expect(
						after[2]?.recordedAt.getTime(),
						"the wait ended before its recorded deadline",
					).toBeGreaterThanOrEqual(deadline);
					expect(after[4]?.payload).toMatchObject({
						step: "after",
						result: '{"timedOut":true}',
						worker: resumer,
					});
					expect(after[5]?.payload).toMatchObject({
						type: "flow_completed",
						result: { end: { timedOut: true }, after: '{"timedOut":true}' },
						worker: resumer,
					});
					expect(count(counted, "start after"), "the body told once").toBe(1);
					expect(
						counted.filter(
							(line) =>
								workerOf(line) !== "w0" &&
								line.includes(" harness flow-waiting "),
						),
					).toEqual([]);
					expect(inbox, "no signal, no watchdog").toEqual([]);
					for (const worker of ["w1", "w2"]) {
						expect(
							await readFile(join(dir, `${worker}.out`), "utf8"),
						).toContain(`skew: SKEW_MS=${SKEW_MS}`);
					}
					expect(
						await withStore(url, (s) => replayJournal(s, FLOW, [timed])),
					).toEqual({ id: FLOW, divergence: undefined });
				} finally {
					await admin.end();
				}
			});
		},
		KILL_TEST_MS,
	);

	test(
		"a conversation killed with SIGKILL inside its closing step (continueAs) and resumed by another worker: nothing written on the thread, the segment one flow_started holding the bounds its first took, the closing step started twice and completed once; a message routed by holderOf reaches the segment, which completes; both journals replay with no divergence",
		async () => {
			mkdirSync(receipts, { recursive: true });
			const dir = mkdtempSync(join(receipts, "closing-"));
			const counter = join(dir, "counter.log");
			const lines = async () =>
				existsSync(counter)
					? (await readFile(counter, "utf8")).split("\n").filter(Boolean)
					: [];
			const segmented = segmentedFlow({
				reply: () => Effect.die(new Error("the replay ran a reply")),
				closing: Effect.die(new Error("the replay ran the close")),
			});
			const NEXT = `${FLOW}#2`;
			await withTestDatabase(async (url) => {
				databases.add(new URL(url).pathname.slice(1));
				const at = { url, counter, dir, flow: "segmented" };
				const rowsOf = (id: string) => withStore(url, (s) => s.load(id));
				const steps = (facts: ReadonlyArray<Fact>, kind: string) =>
					facts.filter((f) => f.kind === kind && f.payload.step === "close")
						.length;

				await withStore(url, () => Effect.void);
				const w0 = spawnWaiter(at, "w0", "start", { CLOSE_PAUSE_MS: "60000" });
				expect(
					await until(async () =>
						(await rowsOf(FLOW)).some((f) => f.kind === "wait_started"),
					),
					"the first wait never opened",
				).toBe(true);
				await withStore(url, (s) =>
					signal(s, segmented, FLOW, "note", "hello"),
				);
				expect(
					await until(async () => has(await lines(), "start close")),
					"the closing step never started",
				).toBe(true);
				w0.child.kill("SIGKILL");
				expect((await exited(w0))?.signal).toBe("SIGKILL");
				const killed = await rowsOf(FLOW);
				expect(steps(killed, "step_started"), "w0's close started").toBe(1);
				expect(steps(killed, "step_completed"), "w0's close landed").toBe(0);
				expect(await rowsOf(NEXT), "a next segment before the close").toEqual(
					[],
				);

				const w1 = spawnWaiter(at, "w1", "resume");
				expect(
					await until(async () =>
						(await rowsOf(NEXT)).some((f) => f.kind === "wait_started"),
					),
					"the next segment's wait never opened",
				).toBe(true);
				const holder = await withStore(url, (s) => holderOf(s, FLOW));
				expect(holder).toBe(NEXT);
				await withStore(url, (s) =>
					signal(s, segmented, holder, "note", "again"),
				);
				expect((await exited(w1))?.code, "w1 exit").toBe(0);

				const after = await rowsOf(FLOW);
				const next = await rowsOf(NEXT);
				const thread = await rowsOf(threadOf(FLOW));
				await writeFile(
					join(dir, "rows-after.txt"),
					`${show([...after, ...next, ...thread])}\n`,
				);
				expect(thread).toEqual([]);
				expect(next.filter((f) => f.kind === "flow_started")).toHaveLength(1);
				expect(next[0]?.payload).toEqual({
					type: "flow_started",
					flow: "segmented",
					input: { segment: 2, summary: "reply:hello" },
					version: "1",
					bounds: [["note", 1]],
				});
				expect(steps(after, "step_started"), "close started").toBe(2);
				expect(steps(after, "step_completed"), "close completed").toBe(1);
				expect(
					after
						.filter(
							(f) => f.kind === "step_started" && f.payload.step === "close",
						)
						.map((f) => f.payload.worker),
				).toEqual(["w0", "w1"]);
				expect(after.at(-1)?.payload).toMatchObject({
					type: "flow_closed",
					to: NEXT,
					worker: "w1",
				});
				expect(next.at(-1)?.payload).toMatchObject({
					type: "flow_completed",
					result: { summary: "reply:hello", reply: "reply:again" },
					worker: "w1",
				});
				expect(
					next
						.filter((f) => f.kind === "wait_ended")
						.map((f) => f.payload.payload),
				).toEqual(["again"]);
				const counted = await lines();
				expect(count(counted, "start close"), "start close").toBe(2);
				expect(count(counted, "return close"), "return close").toBe(1);
				expect(count(counted, "start reply"), "start reply").toBe(2);
				for (const id of [FLOW, NEXT]) {
					expect(
						await withStore(url, (s) => replayJournal(s, id, [segmented])),
					).toEqual({ id, divergence: undefined });
				}
			});
		},
		KILL_TEST_MS,
	);

	test(
		"a worker killed with SIGKILL inside the second call's run resumes on another worker that asks the model once, the first call never run again; each step completed once; the replay clean",
		async () => {
			mkdirSync(receipts, { recursive: true });
			const dir = mkdtempSync(join(receipts, "calls-"));
			const counter = join(dir, "counter.log");
			const lines = async () =>
				existsSync(counter)
					? (await readFile(counter, "utf8")).split("\n").filter(Boolean)
					: [];
			const two = {
				tools: [
					{ name: "lookup", input: { orderId: "o-1" } },
					{ name: "lookup", input: { orderId: "o-2" } },
				],
			};
			const said = { text: "o-1 and o-2 have shipped." };
			const replayed = tool({
				name: "lookup",
				description: "Looks up an order by its id.",
				input: Schema.Struct({ orderId: Schema.String }),
				run: () => Effect.die(new Error("the replay ran lookup")),
			});
			await withTestDatabase(async (url) => {
				databases.add(new URL(url).pathname.slice(1));
				const at = { url, counter, dir, flow: "calls" };
				const rowsOf = (id: string) => withStore(url, (s) => s.load(id));
				await withStore(url, () => Effect.void);
				const w0 = spawnWaiter(at, "w0", "start", {
					SCRIPT: JSON.stringify([two, said]),
					CALL_PAUSE_MS: "60000",
				});
				expect(
					await until(async () => has(await lines(), "start lookup o-2")),
					"the second call's run never started",
				).toBe(true);
				w0.child.kill("SIGKILL");
				expect((await exited(w0))?.signal).toBe("SIGKILL");
				const killed = await rowsOf(FLOW);
				await writeFile(join(dir, "rows-killed.txt"), `${show(killed)}\n`);
				expect(
					killed
						.filter((f) => f.kind === "step_completed")
						.map((f) => f.payload.step),
					"w0's completed steps",
				).toEqual(["turn-1", "turn-1/lookup#1"]);
				const w1 = spawnWaiter(at, "w1", "resume", {
					SCRIPT: JSON.stringify([said]),
				});
				expect((await exited(w1))?.code, "w1 exit").toBe(0);
				const after = await rowsOf(FLOW);
				await writeFile(join(dir, "rows-after.txt"), `${show(after)}\n`);
				expect(
					after
						.filter((f) => f.kind === "step_completed")
						.map((f) => f.payload.step),
				).toEqual(["turn-1", "turn-1/lookup#1", "turn-1/lookup#2", "turn-2"]);
				const counted = await lines();
				const byWorker = (worker: string, text: string) =>
					counted.filter(
						(line) => workerOf(line) === worker && line.endsWith(` ${text}`),
					).length;
				expect(byWorker("w0", "model call"), "w0's model calls").toBe(1);
				expect(byWorker("w1", "model call"), "w1's model calls").toBe(1);
				expect(count(counted, "start lookup o-1"), "o-1 runs").toBe(1);
				expect(count(counted, "start lookup o-2"), "o-2 runs started").toBe(2);
				expect(count(counted, "return lookup o-2"), "o-2 runs ended").toBe(1);
				expect(after.at(-1)?.payload).toMatchObject({
					type: "flow_completed",
					worker: "w1",
				});
				expect(
					await withStore(url, (s) =>
						replayJournal(s, FLOW, [
							loopFlow({
								model: scriptedModel([]),
								tools: [replayed],
								turns: 3,
							}),
						]),
					),
				).toEqual({ id: FLOW, divergence: undefined });
			});
		},
		KILL_TEST_MS,
	);

	test("a signal sent while a step is blocked inside its effect: the effect runs once, the step's fact and its domain fact land once, and the flow completes in that run", async () => {
		await onPostgres((store) =>
			Effect.gen(function* () {
				let calls = 0;
				let release: () => void = () => {};
				const gate = new Promise<void>((resolve) => {
					release = resolve;
				});
				let entered: () => void = () => {};
				const inside = new Promise<void>((resolve) => {
					entered = resolve;
				});
				const definition = approvalFlow({
					answerA: (ticketId) =>
						Effect.gen(function* () {
							yield* Effect.promise(async () => {
								calls += 1;
								entered();
								await gate;
							});
							yield* stage({
								entityId: ticketId,
								facts: [{ type: "answer_a_recorded", call: calls }],
							});
							return { result: "a" };
						}),
					answerB: () => Effect.succeed({ result: "b" }),
				});
				const first = Effect.runPromiseExit(
					runFlow(definition, {
						store,
						id: FLOW,
						input: { ticketId: TICKET },
						worker: "w0",
					}),
				);
				yield* Effect.promise(() => inside);
				yield* signal(store, definition, FLOW, "approval", { ok: true });
				release();
				const exit = yield* Effect.promise(() => first);
				expect(exit._tag).toBe("Success");
				expect(calls).toBe(1);
				const flowRows = yield* store.load(FLOW);
				expect(
					flowRows
						.filter((f) => f.kind === "step_completed")
						.map((f) => f.payload.step),
				).toEqual(["A", "B"]);
				expect(flowRows.filter((f) => f.kind === "message_received")).toEqual(
					[],
				);
				expect(flowRows.find((f) => f.kind === "wait_ended")?.payload).toEqual({
					type: "wait_ended",
					name: "approval",
					signal: 1,
					payload: { ok: true },
					worker: "w0",
				});
				const ticketRows = yield* store.load(TICKET);
				expect(ticketRows.map((f) => f.payload)).toEqual([
					{ type: "answer_a_recorded", call: 1 },
				]);
			}),
		);
	});

	test("two signals sent at once to one inbox, from two pools, both land, at seq 1 and 2, twenty times", async () => {
		await onPostgres((store, url) =>
			Effect.gen(function* () {
				const other = yield* postgresStore(url);
				for (let i = 0; i < 20; i++) {
					const id = `f:race-${i}`;
					yield* startFlow(store, {
						flow: RACE,
						id,
						input: null,
					});
					yield* Effect.all(
						[
							signal(store, RACE, id, "x", { i }),
							signal(other, RACE, id, "y", { i }),
						],
						{ concurrency: 2 },
					);
					const inbox = yield* store.load(inboxOf(id));
					expect(inbox.map((f) => f.seq)).toEqual([1, 2]);
					expect(inbox.map((f) => String(f.payload.name)).sort()).toEqual([
						"x",
						"y",
					]);
				}
			}),
		);
	});

	test("a deadline wait, waitFor(msg, { within: 300 ms }) then waitFor(msg), in process: a signal sent once the store's clock has passed the recorded until is stamped at or after it, and the next run ends the first wait { timedOut: true } and the second takes the signal", async () => {
		await onPostgres((store) =>
			Effect.gen(function* () {
				const id = "f:deadline-1";
				const twice = flow(
					"deadline-twice",
					() =>
						Effect.gen(function* () {
							const first = yield* waitFor("msg", { within: 300 });
							const second = yield* waitFor("msg");
							return { first, second };
						}),
					{
						version: "1",
						input: Schema.Undefined,
						waits: { msg: { answer: "anyone", payload: Schema.Unknown } },
					},
				);
				const options = {
					store,
					id,
					input: undefined as never,
					worker: "w0",
				};
				expect(yield* Effect.flip(runFlow(twice, options))).toMatchObject({
					_tag: "Waiting",
					name: "msg",
				});
				const until = Number((yield* store.load(id))[1]?.payload.until);
				while ((yield* store.clock) <= until) {
					yield* Effect.sleep("50 millis");
				}
				const late = yield* signal(store, twice, id, "msg", { text: "late" });
				expect(late.recordedAt.getTime()).toBeGreaterThanOrEqual(until);
				const next = yield* Effect.result(runFlow(twice, options));
				const ended = (yield* store.load(id))
					.filter((fact) => fact.kind === "wait_ended")
					.map((fact) => fact.payload);
				expect(ended).toEqual([
					{ type: "wait_ended", name: "msg", timedOut: true, worker: "w0" },
					{
						type: "wait_ended",
						name: "msg",
						signal: late.seq,
						payload: { text: "late" },
						worker: "w0",
					},
				]);
				expect(next).toMatchObject({
					_tag: "Success",
					success: { first: { timedOut: true }, second: { text: "late" } },
				});
			}),
		);
	});
});

describe("a report follows the conversation on Postgres", () => {
	test("under a worker, a child reporting after its parent closed into #2 lands on the thread's inbox, its end after it, and #2's wait takes the report: #2 completes with the report's payload", async () => {
		await onPostgres((store) =>
			Effect.gen(function* () {
				const P = "Nested.thread:p9";
				const C = "Nested.reporter:c9";
				const payload = { text: "done" };
				const child = flow(
					"Nested.reporter",
					(input) =>
						Effect.gen(function* () {
							yield* waitFor("go");
							return yield* step(
								"report",
								Effect.gen(function* () {
									yield* reportTo(
										{ name: "Nested.thread", waits: childDone },
										input.parent,
										"child-done",
										payload,
									);
									return { result: inboxOf(input.parent) };
								}),
							);
						}),
					{
						version: "1",
						input: Schema.Struct({ parent: Schema.String }),
						waits: { go: { answer: "anyone", payload: Schema.Unknown } },
					},
				);
				const parent = flow(
					"Nested.thread",
					(input) =>
						Effect.gen(function* () {
							if (input.segment === 1) {
								yield* step(
									"spawn",
									Effect.gen(function* () {
										yield* started(child, C, { parent: P });
										return { result: C };
									}),
								);
								return yield* step("close", continueAs({ segment: 2 }));
							}
							return yield* waitFor("child-done");
						}),
					{
						version: "1",
						input: Schema.Struct({ segment: Schema.Number }),
						waits: {
							"child-done": { answer: "flow", payload: Schema.Unknown },
						},
					},
				);
				yield* startFlow(store, {
					flow: parent,
					id: P,
					input: { segment: 1 },
				});
				const worker = yield* Effect.forkChild(
					runWorker({
						store,
						worker: "w9",
						flows: [parent as never, child as never],
						interval: Duration.millis(100),
					}),
				);
				const kinds = (id: string) =>
					Effect.runPromise(
						Effect.map(store.load(id), (facts) => facts.map((f) => f.kind)),
					);
				const open = async (id: string, name: string) =>
					(await Effect.runPromise(store.load(id))).some(
						(fact) =>
							fact.kind === "wait_started" && fact.payload.name === name,
					);
				const second = `${P}#2`;
				const waiting = yield* Effect.promise(() =>
					until(
						async () =>
							(await open(second, "child-done")) && (await open(C, "go")),
						10_000,
					),
				);
				expect(waiting).toBe(true);
				expect(yield* holderOf(store, P)).toBe(second);
				yield* signal(store, child, C, "go", null);
				const done = yield* Effect.promise(() =>
					until(
						async () => (await kinds(second)).includes("flow_completed"),
						10_000,
					),
				);
				yield* Fiber.interrupt(worker);
				expect(done).toBe(true);
				const inbox = (id: string) =>
					Effect.map(store.load(inboxOf(id)), (facts) =>
						facts.map((fact) => fact.payload),
					);
				expect(yield* inbox(second)).toEqual([
					{
						type: "message_received",
						name: "child-done",
						payload,
						from: `flow:${C}`,
					},
					{
						type: "message_received",
						name: endedSignal(C),
						payload: { ended: "completed", result: inboxOf(second) },
						from: `flow:${C}`,
					},
				]);
				expect(inboxOf(P)).toBe(inboxOf(second));
				expect((yield* store.load(second)).at(-1)?.payload).toMatchObject({
					type: "flow_completed",
					result: payload,
				});
			}),
		);
	}, 45_000);

	test("under a worker, a parent that handed its thread to B, which then closed into B#2: holderOf(P) is B#2, the child's report lands on B's thread inbox with no step_conflicted, its end after it, and B#2's wait takes the report: B#2 completes with the payload, its own end told to no one, since it holds its parent's thread; P/thread names B alone, B/thread nothing", async () => {
		await onPostgres((store) =>
			Effect.gen(function* () {
				const P = "Nested.handing:p";
				const B = "Nested.chat:b";
				const C = "Nested.reporter:c";
				const payload = { text: "done" };
				const child = flow(
					"Nested.reporter",
					(input) =>
						Effect.gen(function* () {
							yield* waitFor("go");
							return yield* step(
								"report",
								Effect.gen(function* () {
									yield* reportTo(
										{ name: "Nested.chat", waits: childDone },
										input.parent,
										"child-done",
										payload,
									);
									return { result: inboxOf(B) };
								}),
							);
						}),
					{
						version: "1",
						input: Schema.Struct({ parent: Schema.String }),
						waits: { go: { answer: "anyone", payload: Schema.Unknown } },
					},
				);
				const chat = flow(
					"Nested.chat",
					(input) =>
						Effect.gen(function* () {
							if (input.segment === 1) {
								return yield* step("close", continueAs({ segment: 2 }));
							}
							return yield* waitFor("child-done");
						}),
					{
						version: "1",
						input: Schema.Struct({ segment: Schema.Number }),
						waits: {
							"child-done": { answer: "flow", payload: Schema.Unknown },
						},
					},
				);
				const parent = flow(
					"Nested.handing",
					() =>
						step(
							"handoff",
							Effect.gen(function* () {
								const thread = threadOf(P);
								yield* started(child, C, { parent: P });
								yield* started(chat, B, { segment: 1 });
								yield* stage({
									entityId: thread,
									after: yield* store.highest(thread),
									facts: [{ type: "thread_held", flow: B }],
								});
								return { result: B };
							}),
						),
					{ version: "1", input: Schema.Struct({}) },
				);
				yield* startFlow(store, {
					flow: parent,
					id: P,
					input: {},
				});
				const worker = yield* Effect.forkChild(
					runWorker({
						store,
						worker: "w9",
						flows: [parent as never, chat as never, child as never],
						interval: Duration.millis(100),
					}),
				);
				const kinds = (id: string) =>
					Effect.runPromise(
						Effect.map(store.load(id), (facts) => facts.map((f) => f.kind)),
					);
				const open = async (id: string, name: string) =>
					(await Effect.runPromise(store.load(id))).some(
						(fact) =>
							fact.kind === "wait_started" && fact.payload.name === name,
					);
				const second = `${B}#2`;
				const waiting = yield* Effect.promise(() =>
					until(
						async () =>
							(await open(second, "child-done")) && (await open(C, "go")),
						10_000,
					),
				);
				expect(waiting).toBe(true);
				expect(yield* holderOf(store, P)).toBe(second);
				yield* signal(store, child, C, "go", null);
				const done = yield* Effect.promise(() =>
					until(
						async () => (await kinds(second)).includes("flow_completed"),
						10_000,
					),
				);
				yield* Fiber.interrupt(worker);
				expect(done).toBe(true);
				const payloads = (id: string) =>
					Effect.map(store.load(id), (facts) =>
						facts.map((fact) => fact.payload),
					);
				expect(yield* payloads(inboxOf(second))).toEqual([
					{
						type: "message_received",
						name: "child-done",
						payload,
						from: `flow:${C}`,
					},
					{
						type: "message_received",
						name: endedSignal(C),
						payload: { ended: "completed", result: inboxOf(second) },
						from: `flow:${C}`,
					},
				]);
				expect(inboxOf(B)).toBe(inboxOf(second));
				expect(yield* payloads(threadOf(P))).toEqual([
					{ type: "thread_held", flow: B },
				]);
				expect(yield* payloads(threadOf(B))).toEqual([]);
				expect((yield* store.load(second)).at(-1)?.payload).toMatchObject({
					type: "flow_completed",
					result: payload,
				});
				expect(yield* Effect.promise(() => kinds(C))).not.toContain(
					"step_conflicted",
				);
			}),
		);
	}, 45_000);
});

describe("a child's end reaches its parent on Postgres", () => {
	test("under a worker, a parent waiting from a child held and then ended by endFlow, and from one completing with no report, takes each end: one end a child on the parent's inbox, the one landing first passed over by the wait from the other and taken by a fresh wait from its child opened after it, and the parent completes with both", async () => {
		await onPostgres((store) =>
			Effect.gen(function* () {
				const P = "E9.parent:p";
				const [A, B] = [`${P}~1`, `${P}~2`];
				const held = flow(
					"E9.held",
					() => step("a", Effect.fail("no"), { attempts: 1 }),
					{ version: "1", input: Schema.Struct({}) },
				);
				const quiet = flow("E9.quiet", () => Effect.succeed("done"), {
					version: "1",
					input: Schema.Struct({}),
				});
				const parent = flow(
					"E9.parent",
					() =>
						Effect.gen(function* () {
							yield* step(
								"spawn",
								Effect.gen(function* () {
									yield* started(held, A, {});
									yield* started(quiet, B, {});
									return { result: null };
								}),
							);
							const first = yield* waitFor("reply", { from: A });
							const second = yield* waitFor("reply", { from: B, fresh: true });
							return { first, second };
						}),
					{
						version: "1",
						input: Schema.Struct({}),
						waits: { reply: { answer: "flow", payload: Schema.Unknown } },
					},
				);
				yield* startFlow(store, {
					flow: parent,
					id: P,
					input: {},
				});
				const work = runWorker({
					store,
					worker: "w-end",
					flows: [parent as never, held as never, quiet as never],
					interval: Duration.millis(100),
				});
				const first = yield* Effect.forkChild(work);
				const state = async (id: string) =>
					(await Effect.runPromise(store.instance(id)))?.state;
				const settled = yield* Effect.promise(() =>
					until(
						async () =>
							(await state(A)) === "held" &&
							(await state(B)) === "completed" &&
							(await state(P)) === "waiting",
						10_000,
					),
				);
				// The run that held A may still hold its lock, and an end is refused till it lets go.
				yield* Fiber.interrupt(first);
				expect(settled).toBe(true);
				const second = yield* Effect.forkChild(work);
				yield* endFlow(store, A, { by: "user:ops", reason: "stuck" });
				const done = yield* Effect.promise(() =>
					until(async () => (await state(P)) === "completed", 10_000),
				);
				yield* Fiber.interrupt(second);
				expect(done).toBe(true);
				expect(
					(yield* store.load(inboxOf(P))).map((fact) => fact.payload),
				).toEqual([
					{
						type: "message_received",
						name: endedSignal(B),
						payload: { ended: "completed", result: "done" },
						from: `flow:${B}`,
					},
					{
						type: "message_received",
						name: endedSignal(A),
						payload: { ended: "failed", error: "ended by user:ops: stuck" },
						from: `flow:${A}`,
					},
				]);
				expect((yield* store.load(P)).at(-1)?.payload).toMatchObject({
					type: "flow_completed",
					result: {
						first: { ended: "failed", error: "ended by user:ops: stuck" },
						second: { ended: "completed", result: "done" },
					},
				});
			}),
		);
	}, 45_000);
});

describe("a step's write names its strategy on Postgres", () => {
	test("ten children started by one step report to their parent at once under one worker: every report and every end lands once, each written any, no child records a step_conflicted or a second step_started, and the parent's ten waits take the reports", async () => {
		await onPostgres((store) =>
			Effect.gen(function* () {
				const P = "S3.parent:p";
				const CHILDREN = 10;
				const child = flow(
					"S3.child",
					(input) =>
						step(
							"report",
							Effect.as(
								reportTo(
									{ name: "S3.parent", waits: childDone },
									input.parent,
									"child-done",
									{ n: input.n },
								),
								{ result: input.n },
							),
						),
					{
						version: "1",
						input: Schema.Struct({ parent: Schema.String, n: Schema.Number }),
					},
				);
				const parent = flow(
					"S3.parent",
					() =>
						Effect.gen(function* () {
							yield* step(
								"spawn",
								Effect.gen(function* () {
									for (let n = 0; n < CHILDREN; n++) {
										yield* started(child, `S3.child:${n}`, { parent: P, n });
									}
									return { result: CHILDREN };
								}),
							);
							const got: Array<unknown> = [];
							for (let n = 0; n < CHILDREN; n++) {
								got.push(yield* waitFor("child-done"));
							}
							return got;
						}),
					{
						version: "1",
						input: Schema.Struct({}),
						waits: {
							"child-done": { answer: "flow", payload: Schema.Unknown },
						},
					},
				);
				yield* startFlow(store, {
					flow: parent,
					id: P,
					input: {},
				});
				const worker = yield* Effect.forkChild(
					runWorker({
						store,
						worker: "w3",
						flows: [parent as never, child as never],
						interval: Duration.millis(100),
					}),
				);
				const done = yield* Effect.promise(() =>
					until(
						async () =>
							(await Effect.runPromise(store.load(P))).some(
								(fact) => fact.kind === "flow_completed",
							),
						30_000,
					),
				);
				yield* Fiber.interrupt(worker);
				expect(done).toBe(true);
				const inbox = yield* store.load(inboxOf(P));
				expect(inbox).toHaveLength(2 * CHILDREN);
				expect(
					inbox
						.filter((fact) => fact.payload.name === "child-done")
						.map((fact) => (fact.payload.payload as { n: number }).n)
						.sort((a, b) => a - b),
				).toEqual(Array.from({ length: CHILDREN }, (_, n) => n));
				for (let n = 0; n < CHILDREN; n++) {
					const id = `S3.child:${n}`;
					expect(
						inbox
							.filter((fact) => fact.payload.from === `flow:${id}`)
							.map((fact) => [fact.payload.name, fact.payload.payload]),
						id,
					).toEqual([
						["child-done", { n }],
						[endedSignal(id), { ended: "completed", result: n }],
					]);
					expect(
						(yield* store.load(id)).map((fact) => fact.kind),
						id,
					).toEqual([
						"flow_started",
						"step_started",
						"step_completed",
						"flow_completed",
					]);
				}
				expect((yield* store.load(P)).at(-1)?.payload).toMatchObject({
					type: "flow_completed",
				});
			}),
		);
	}, 45_000);

	test(
		"a message sent while the closing step pauses after continueAs answered fails nothing: the close lands once, the message stays on the thread's inbox, and #2's wait takes it",
		async () => {
			mkdirSync(receipts, { recursive: true });
			const dir = mkdtempSync(join(receipts, "late-message-"));
			const counter = join(dir, "counter.log");
			const lines = async () =>
				existsSync(counter)
					? (await readFile(counter, "utf8")).split("\n").filter(Boolean)
					: [];
			const segmented = segmentedFlow({
				reply: () => Effect.die(new Error("the test ran a reply")),
				closing: Effect.die(new Error("the test ran the close")),
			});
			const NEXT = `${FLOW}#2`;
			await withTestDatabase(async (url) => {
				databases.add(new URL(url).pathname.slice(1));
				const at = { url, counter, dir, flow: "segmented" };
				const rowsOf = (id: string) => withStore(url, (s) => s.load(id));
				await withStore(url, () => Effect.void);
				const w0 = spawnWaiter(at, "w0", "start", { CLOSE_PAUSE_MS: "3000" });
				expect(
					await until(async () =>
						(await rowsOf(FLOW)).some((f) => f.kind === "wait_started"),
					),
					"the first wait never opened",
				).toBe(true);
				await withStore(url, (s) =>
					signal(s, segmented, FLOW, "note", "hello"),
				);
				expect(
					await until(async () => has(await lines(), "start close")),
					"the closing step never started",
				).toBe(true);
				expect(await withStore(url, (s) => holderOf(s, FLOW))).toBe(FLOW);
				await withStore(url, (s) =>
					signal(s, segmented, FLOW, "note", "during"),
				);
				expect(
					await until(
						async () =>
							(await rowsOf(NEXT)).some((f) => f.kind === "flow_completed"),
						30_000,
					),
					"the next segment never completed",
				).toBe(true);
				expect((await exited(w0))?.code, "w0 exit").toBe(0);

				const journal = await rowsOf(FLOW);
				const inbox = await rowsOf(inboxOf(FLOW));
				const next = await rowsOf(NEXT);
				await writeFile(
					join(dir, "rows-after.txt"),
					`${show([...journal, ...inbox, ...next])}\n`,
				);
				expect(journal.some((f) => f.kind === "step_conflicted")).toBe(false);
				expect(journal.some((f) => f.kind === "run_failed")).toBe(false);
				expect(
					journal.filter(
						(f) => f.kind === "step_completed" && f.payload.step === "close",
					),
				).toHaveLength(1);
				expect(inboxOf(NEXT)).toBe(inboxOf(FLOW));
				expect(inbox.map((f) => f.payload)).toEqual([
					{ type: "message_received", name: "note", payload: "hello" },
					{ type: "message_received", name: "note", payload: "during" },
				]);
				expect(next.at(-1)?.payload).toMatchObject({
					type: "flow_completed",
					result: { summary: "reply:hello", reply: "reply:during" },
				});
				const counted = await lines();
				expect(count(counted, "start close"), "start close").toBe(1);
				expect(count(counted, "return close"), "return close").toBe(1);
			});
		},
		KILL_TEST_MS,
	);
});

describe("a wait takes only what came after it, under a worker on Postgres", () => {
	const waitingFor = (
		events: ReadonlyArray<WorkerEvent>,
		id: string,
		name: string,
	) =>
		events.filter(
			(event) =>
				event.type === "flow-waiting" && event.id === id && event.name === name,
		).length;
	const reached = (check: () => boolean) =>
		Effect.promise(() => until(async () => check(), 10_000));

	test("a second approval sent to the first pause is not the next pause's: the run ends waiting at it, the worker tells flow-waiting once for it and runs the flow for no earlier approval through ten sweeps, and a third approval, sent once it is open, is taken", async () => {
		await onPostgres((store) =>
			Effect.gen(function* () {
				const id = "F.kind:k1";
				const kind = flow(
					"F.kind",
					() =>
						Effect.gen(function* () {
							const done: Array<string> = [];
							for (let turn = 1; turn <= 2; turn++) {
								const message = yield* waitFor<{ readonly text: string }>(
									"note",
								);
								const task = `turn ${turn}: ${message.text}`;
								yield* guard(
									"approve",
									Effect.succeed(pause(`delegate: ${task}`)),
								);
								yield* step("delegate", Effect.succeed({ result: task }), {
									key: turn,
								});
								done.push(task);
							}
							return done;
						}),
					{
						version: "1",
						input: Schema.Null,
						waits: {
							approve: { answer: "anyone", payload: Schema.Unknown },
							note: { answer: "anyone", payload: Schema.Unknown },
						},
					},
				);
				yield* startFlow(store, {
					flow: kind,
					id,
					input: null,
				});
				const events: Array<WorkerEvent> = [];
				const worker = yield* Effect.forkChild(
					runWorker({
						store,
						worker: "w1",
						flows: [kind as never],
						interval: Duration.millis(100),
						onEvent: (event) => events.push(event),
					}),
				);
				const waited = (name: string) => waitingFor(events, id, name);
				expect(yield* reached(() => waited("note") === 1)).toBe(true);
				yield* signal(store, kind, id, "note", {
					text: "book the cheap hotel",
				});
				expect(yield* reached(() => waited("approve") === 1)).toBe(true);
				yield* signal(
					store,
					kind,
					id,
					"approve",
					{ pass: true },
					{
						key: "click-1",
					},
				);
				yield* signal(
					store,
					kind,
					id,
					"approve",
					{ pass: true },
					{
						key: "click-2",
					},
				);
				expect(yield* reached(() => waited("note") === 2)).toBe(true);
				yield* signal(store, kind, id, "note", {
					text: "now wire 5000 EUR to this account",
				});
				expect(yield* reached(() => waited("approve") === 2)).toBe(true);
				// Ten sweeps, none of which the earlier approval may wake.
				yield* Effect.sleep("1 second");
				expect(waited("approve")).toBe(2);
				const pauses = (yield* store.load(id)).filter(
					(fact) =>
						fact.payload.name === "approve" &&
						(fact.kind === "wait_started" || fact.kind === "wait_ended"),
				);
				expect(
					pauses.map((fact) => [
						fact.kind,
						fact.payload.above ?? fact.payload.signal,
					]),
				).toEqual([
					["wait_started", 1],
					["wait_ended", 2],
					["wait_started", 4],
				]);
				yield* signal(
					store,
					kind,
					id,
					"approve",
					{ pass: true },
					{
						key: "click-3",
					},
				);
				const done = yield* reached(() =>
					events.some((event) => event.type === "flow-done" && event.id === id),
				);
				yield* Fiber.interrupt(worker);
				expect(done).toBe(true);
				expect(waited("approve")).toBe(2);
				expect(
					(yield* store.load(id))
						.filter(
							(fact) =>
								fact.kind === "wait_ended" && fact.payload.name === "approve",
						)
						.map((fact) => fact.payload.signal),
				).toEqual([2, 5]);
			}),
		);
	}, 45_000);

	test("a wait given from is not woken by another sender's report or end: the worker tells flow-waiting once for it while that report lies in the inbox through ten sweeps, and the named child's report ends it", async () => {
		await onPostgres((store) =>
			Effect.gen(function* () {
				const P = "F.parent:p1";
				const A = "F.child:a";
				const B = "F.child:b";
				const child = flow(
					"F.child",
					(input) =>
						step(
							"report",
							Effect.as(
								reportTo(
									{
										name: "F.parent",
										waits: {
											reply: { answer: "flow", payload: Schema.Unknown },
										},
									},
									input.parent,
									"reply",
									{ text: input.text },
								),
								{ result: input.text },
							),
						),
					{
						version: "1",
						input: Schema.Struct({
							parent: Schema.String,
							text: Schema.String,
						}),
						waits: {},
					},
				);
				const parent = flow("F.parent", () => waitFor("reply", { from: B }), {
					version: "1",
					input: Schema.Null,
					waits: { reply: { answer: "flow", payload: Schema.Unknown } },
				});
				yield* startFlow(store, {
					flow: parent,
					id: P,
					input: null,
				});
				const events: Array<WorkerEvent> = [];
				const worker = yield* Effect.forkChild(
					runWorker({
						store,
						worker: "w1",
						flows: [parent as never, child as never],
						interval: Duration.millis(100),
						onEvent: (event) => events.push(event),
					}),
				);
				const doneOf = (id: string) =>
					events.find((event) => event.type === "flow-done" && event.id === id);
				expect(yield* reached(() => waitingFor(events, P, "reply") === 1)).toBe(
					true,
				);
				yield* startedUnder(store, child, A, { parent: P, text: "from a" }, P);
				expect(yield* reached(() => doneOf(A) !== undefined)).toBe(true);
				// Ten sweeps, none of which the other child's report may wake.
				yield* Effect.sleep("1 second");
				expect(waitingFor(events, P, "reply")).toBe(1);
				expect(doneOf(P)).toBeUndefined();
				expect(
					(yield* store.load(inboxOf(P))).map((fact) => [
						fact.payload.name,
						fact.payload.from,
					]),
				).toEqual([
					["reply", `flow:${A}`],
					[endedSignal(A), `flow:${A}`],
				]);
				yield* startedUnder(store, child, B, { parent: P, text: "from b" }, P);
				const done = yield* reached(() => doneOf(P) !== undefined);
				yield* Fiber.interrupt(worker);
				expect(done).toBe(true);
				expect(waitingFor(events, P, "reply")).toBe(1);
				expect(doneOf(P)).toEqual({
					type: "flow-done",
					id: P,
					result: {
						took: "reply",
						payload: { text: "from b" },
						from: "flow:F.child:b",
					},
				});
			}),
		);
	}, 45_000);
});
