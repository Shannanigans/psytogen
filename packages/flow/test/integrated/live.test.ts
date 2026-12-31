import { type ChildProcess, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
} from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Effect, Fiber, Option, Queue, type Scope, Stream } from "effect";
import pg from "pg";
import { afterAll, afterEach, describe, expect, test } from "vitest";
import type {
	Fact,
	PostgresStore,
	StepAnswer,
	Store,
	Writes,
} from "../../src/index.js";
import {
	live,
	postgresStore,
	rebuildEqualsLive,
	rewind,
	runFlow,
	stage,
} from "../../src/index.js";
import { CHANNEL } from "../../src/store.js";
import { withTestDatabase } from "../database.ts";
import { ticketFlow } from "../fixtures/flows/ticket.ts";
import { apply, initial } from "../fixtures/ticket-state.ts";

const SUBSCRIBER = fileURLToPath(
	new URL("../fixtures/subscriber.ts", import.meta.url),
);

const BOUND_MS = 1000;
const LATENCY_FACTS = 1000;
const LATENCY_GAP_MS = 2;
const RESTART_FACTS = 50;
const KILL_AFTER = 20;
/** Unthrottled, the writer would be done before the kill. */
const RESTART_GAP_MS = 10;
const BEFORE_BURST = 10;
const BURST = 25;
const POLL_MS = 10;
const SIGN_MS = 20_000;
const TEST_MS = 60_000;

const made = !isAbsolute(process.env.LIVE_RECEIPTS ?? "");
const receipts =
	process.env.LIVE_RECEIPTS && isAbsolute(process.env.LIVE_RECEIPTS)
		? process.env.LIVE_RECEIPTS
		: mkdtempSync(join(tmpdir(), "psytogen-live-"));

const children = new Set<ChildProcess>();

afterEach(() => {
	for (const child of children) child.kill("SIGKILL");
	children.clear();
});

afterAll(() => {
	if (made) rmSync(receipts, { recursive: true, force: true });
});

const sleep = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

const stamp = () => performance.timeOrigin + performance.now();

async function until(check: () => Promise<boolean> | boolean, ms = SIGN_MS) {
	const end = Date.now() + ms;
	while (Date.now() < end) {
		if (await check()) return true;
		await sleep(POLL_MS);
	}
	return false;
}

const onPostgres = <A>(
	use: (
		store: PostgresStore,
		url: string,
	) => Effect.Effect<A, unknown, Scope.Scope>,
) =>
	withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					yield* use(store, url);
				}),
			),
		),
	);

const next = (store: Store, entityId: string, from: number, n: number) =>
	store
		.subscribe(entityId, { from })
		.pipe(
			Stream.take(n),
			Stream.runCollect,
			Effect.timeout(`${BOUND_MS} millis`),
		);

const one = (entityId: string, type: string) => ({
	entityId,
	facts: [{ type }],
});

const shape = (facts: ReadonlyArray<Fact>) =>
	facts.map((fact) => [fact.entityId, fact.seq, fact.kind]);

describe("postgresStore.subscribe, one process", () => {
	test("delivers the facts appended before it and after it, once, in seq order, from 0 and from k", async () => {
		await onPostgres((store) =>
			Effect.gen(function* () {
				yield* store.append([one("e", "a"), one("other", "x")]);
				yield* store.append([one("e", "b")]);
				yield* store.append([one("e", "c")]);
				const all = yield* Effect.forkChild(next(store, "e", 0, 6));
				const tail = yield* Effect.forkChild(next(store, "e", 2, 4));
				yield* store.append([one("e", "d")]);
				yield* store.append([one("other", "y"), one("e", "e")]);
				yield* store.append([
					{ entityId: "e", facts: [{ type: "f" }], after: 5 },
				]);
				expect(shape(yield* Fiber.join(all))).toEqual([
					["e", 1, "a"],
					["e", 2, "b"],
					["e", 3, "c"],
					["e", 4, "d"],
					["e", 5, "e"],
					["e", 6, "f"],
				]);
				expect(shape(yield* Fiber.join(tail))).toEqual([
					["e", 3, "c"],
					["e", 4, "d"],
					["e", 5, "e"],
					["e", 6, "f"],
				]);
			}),
		);
	});

	test("rewound facts are delivered raw; a subscription to a fork's target opened before the fork receives its facts", async () => {
		await onPostgres((store) =>
			Effect.gen(function* () {
				yield* store.append([one("e", "a")]);
				yield* store.append([one("e", "b")]);
				const raw = yield* Effect.forkChild(next(store, "e", 0, 4));
				const target = yield* Effect.forkChild(next(store, "e~t", 0, 3));
				yield* rewind(store, "e", 1);
				yield* store.append([one("e", "c")]);
				const forked = yield* store.fork("e", 2, "t");
				expect(forked.id).toBe("e~t");
				yield* store.append([one("e~t", "z")]);
				const got = yield* Fiber.join(raw);
				expect(got.map((fact) => [fact.seq, fact.kind])).toEqual([
					[1, "a"],
					[2, "b"],
					[3, "rewound"],
					[4, "c"],
				]);
				expect(got[2]?.payload).toEqual({ type: "rewound", to: 1 });
				expect(shape(yield* Fiber.join(target))).toEqual([
					["e~t", 1, "a"],
					["e~t", 2, "b"],
					["e~t", 3, "z"],
				]);
			}),
		);
	});

	test("the subscription as an async iterable (Stream.toAsyncIterable)", async () => {
		await onPostgres((store) =>
			Effect.gen(function* () {
				yield* store.append([one("e", "a")]);
				const got = yield* Effect.promise(async () => {
					const seen: Array<number> = [];
					const iterable = Stream.toAsyncIterable(
						store.subscribe("e", { from: 0 }),
					);
					const writer = (async () => {
						await sleep(50);
						await Effect.runPromise(store.append([one("e", "b")]));
					})();
					for await (const fact of iterable) {
						seen.push(fact.seq);
						if (seen.length === 2) break;
					}
					await writer;
					return seen;
				});
				expect(got).toEqual([1, 2]);
			}),
		);
	});

	test("a fenced append that fails StaleWrite sends no notification; the committed append after it sends one", async () => {
		await onPostgres((store) =>
			Effect.gen(function* () {
				yield* store.append([one("e", "a")]);
				const notes = yield* store.sql.listen(CHANNEL);
				const stale = yield* Effect.flip(
					store.append([
						one("other", "lost"),
						{ entityId: "e", facts: [{ type: "late" }], after: 0 },
					]),
				);
				expect(stale._tag).toBe("StaleWrite");
				const silence = yield* Queue.take(notes).pipe(
					Effect.timeoutOption(`${BOUND_MS} millis`),
				);
				expect(Option.getOrUndefined(silence)?.payload).toBeUndefined();
				yield* store.append([
					{ entityId: "e", facts: [{ type: "b" }], after: 1 },
				]);
				const note = yield* Queue.take(notes).pipe(
					Effect.timeout(`${BOUND_MS} millis`),
				);
				const digest = createHash("md5").update("e").digest("hex");
				expect(note.payload).toBe(`${digest}:2`);
				expect(note.channel).toBe(CHANNEL);
				const more = yield* Queue.take(notes).pipe(
					Effect.timeoutOption("100 millis"),
				);
				expect(Option.isNone(more)).toBe(true);
			}),
		);
	});
});

describe("live on Postgres", () => {
	const FLOW = "f:ticket-1";
	const TICKET = "ticket-1";

	const answering =
		(name: string, answer: string) =>
		(ticketId: string): Effect.Effect<StepAnswer<string>, never, Writes> =>
			Effect.gen(function* () {
				yield* stage({
					entityId: ticketId,
					facts: [{ type: `answer_${name.toLowerCase()}_recorded`, answer }],
				});
				return { result: answer };
			});

	const ticket = ticketFlow({
		answerA: answering("A", "answer-A"),
		answerB: answering("B", "answer-B"),
		wait: 0,
	});

	const settled = (
		store: Store,
		view: {
			readonly get: Effect.Effect<
				{ readonly state: typeof initial; readonly seq: number },
				unknown
			>;
		},
	) =>
		Effect.gen(function* () {
			const highest = (yield* store.load(TICKET)).at(-1)?.seq ?? 0;
			for (;;) {
				const now = yield* view.get;
				if (now.seq === highest) {
					const gate = yield* rebuildEqualsLive(
						store,
						TICKET,
						apply,
						initial,
						now.state,
					);
					return { ...gate, seq: now.seq };
				}
				yield* Effect.sleep(`${POLL_MS} millis`);
			}
		}).pipe(Effect.timeout(`${BOUND_MS} millis`));

	test("equals rebuild after the ticket flow completes and again after a rewind of the ticket", async () => {
		await onPostgres((store) =>
			Effect.gen(function* () {
				const before = yield* live(store, TICKET, apply, initial);
				expect(yield* before.get).toEqual({ state: initial, seq: 0 });
				const result = yield* runFlow(ticket, {
					store,
					id: FLOW,
					input: { ticketId: TICKET },
					worker: "w",
				});
				expect(result).toBe("answer-A+answer-B");
				const done = yield* settled(store, before);
				expect(done).toMatchObject({ equal: true, seq: 2 });
				expect(done.live).toEqual({ a: "answer-A", b: "answer-B", facts: 2 });
				const after = yield* live(store, TICKET, apply, initial);
				expect(yield* after.get).toEqual({ state: done.live, seq: 2 });
				yield* rewind(store, TICKET, 1);
				const back = yield* settled(store, before);
				expect(back).toMatchObject({ equal: true, seq: 3 });
				expect(back.live).toEqual({ a: "answer-A", b: null, facts: 1 });
				expect((yield* settled(store, after)).equal).toBe(true);
			}),
		);
	});
});

interface Subscriber {
	readonly child: ChildProcess;
	readonly out: string;
	readonly exit: Promise<{ code: number | null; signal: string | null }>;
}

const linesOf = (out: string): Array<{ seq: number; at: number }> =>
	existsSync(out)
		? readFileSync(out, "utf8")
				.split("\n")
				.slice(0, -1)
				.map((line) => {
					const [seq, at] = line.split(" ");
					return { seq: Number(seq), at: Number(at) };
				})
		: [];

const consecutive = (seqs: ReadonlyArray<number>, first: number) =>
	seqs.every((seq, index) => seq === first + index);

const percentile = (sorted: ReadonlyArray<number>, p: number) =>
	sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];

const LISTENERS = `SELECT count(*)::int AS n FROM pg_stat_activity
	WHERE datname = current_database() AND query LIKE 'LISTEN%'`;

describe("two processes: a subscriber on the built package, the writer here", () => {
	const withRun = (
		name: string,
		use: (run: {
			readonly url: string;
			readonly dir: string;
			readonly admin: pg.Client;
			readonly store: PostgresStore;
			readonly spawn: (file: string, from: number) => Subscriber;
			readonly listening: () => Promise<boolean>;
		}) => Promise<void>,
	) =>
		withTestDatabase(async (url) => {
			mkdirSync(receipts, { recursive: true });
			const dir = mkdtempSync(join(receipts, `${name}-`));
			const admin = new pg.Client({ connectionString: url });
			await admin.connect();
			try {
				await Effect.runPromise(
					Effect.scoped(
						Effect.gen(function* () {
							const store = yield* postgresStore(url);
							yield* store.setup;
							yield* Effect.promise(() =>
								use({
									url,
									dir,
									admin,
									store,
									spawn: (file, from) => {
										const out = join(dir, file);
										const child = spawn("node", [SUBSCRIBER], {
											env: {
												...process.env,
												DATABASE_URL: url,
												ENTITY: "e",
												FROM: String(from),
												OUT: out,
											},
											stdio: ["ignore", "inherit", "inherit"],
										});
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
										return { child, out, exit };
									},
									listening: async () =>
										(await admin.query(LISTENERS)).rows[0]?.n === 1,
								}),
							);
						}),
					),
				);
			} finally {
				await admin.end();
			}
		});

	const appendOne = (store: PostgresStore) =>
		Effect.runPromise(store.append([one("e", "x")]));

	test(
		`${LATENCY_FACTS} facts ${LATENCY_GAP_MS} ms apart: all received, consecutive, once, each within ${BOUND_MS} ms of its append`,
		async () => {
			await withRun("latency", async (run) => {
				const sub = run.spawn("subscriber.out", 0);
				expect(await until(run.listening)).toBe(true);
				const called: Array<number> = [];
				for (let i = 0; i < LATENCY_FACTS; i++) {
					called.push(stamp());
					await appendOne(run.store);
					await sleep(LATENCY_GAP_MS);
				}
				expect(
					await until(() => linesOf(sub.out).length >= LATENCY_FACTS),
				).toBe(true);
				await sleep(100);
				const lines = linesOf(sub.out);
				const seqs = lines.map((line) => line.seq);
				const ms = lines.map((line) => line.at - (called[line.seq - 1] ?? 0));
				const sorted = [...ms].sort((a, b) => a - b);
				const summary = `received ${lines.length}/${LATENCY_FACTS}, consecutive from 1: ${consecutive(seqs, 1)}, duplicates ${seqs.length - new Set(seqs).size}; ms append called -> delivered: min ${sorted[0]?.toFixed(2)} p50 ${percentile(sorted, 50)?.toFixed(2)} p95 ${percentile(sorted, 95)?.toFixed(2)} p99 ${percentile(sorted, 99)?.toFixed(2)} max ${sorted.at(-1)?.toFixed(2)}`;
				console.log(`live latency: ${summary}`);
				await writeFile(join(run.dir, "latency.txt"), `${summary}\n`);
				expect(seqs).toHaveLength(LATENCY_FACTS);
				expect(consecutive(seqs, 1)).toBe(true);
				expect(sorted.at(-1)).toBeLessThanOrEqual(BOUND_MS);
				sub.child.kill("SIGKILL");
				await sub.exit;
			});
		},
		TEST_MS,
	);

	test(
		`a subscriber killed with kill -9 after ${KILL_AFTER} of ${RESTART_FACTS} facts, restarted from its last line: every seq once, consecutive`,
		async () => {
			await withRun("restart", async (run) => {
				const first = run.spawn("first.out", 0);
				expect(await until(run.listening)).toBe(true);
				let written = 0;
				const writer = (async () => {
					for (let i = 0; i < RESTART_FACTS; i++) {
						await appendOne(run.store);
						written++;
						await sleep(RESTART_GAP_MS);
					}
				})();
				expect(await until(() => linesOf(first.out).length >= KILL_AFTER)).toBe(
					true,
				);
				first.child.kill("SIGKILL");
				expect((await first.exit).signal).toBe("SIGKILL");
				const killedAt = written;
				const before = linesOf(first.out).map((line) => line.seq);
				const from = before.at(-1) ?? 0;
				const second = run.spawn("second.out", from);
				await writer;
				expect(
					await until(
						() =>
							linesOf(second.out).at(-1)?.seq === RESTART_FACTS ||
							linesOf(second.out).length > RESTART_FACTS,
					),
				).toBe(true);
				await sleep(100);
				const after = linesOf(second.out).map((line) => line.seq);
				const all = [...before, ...after];
				const summary = `killed with ${killedAt}/${RESTART_FACTS} written and ${before.length} delivered (last ${from}); restarted from ${from}: delivered ${after.length} (${after[0]}…${after.at(-1)}); together consecutive from 1: ${consecutive(all, 1)}, count ${all.length}/${RESTART_FACTS}, duplicates ${all.length - new Set(all).size}`;
				console.log(`live restart: ${summary}`);
				await writeFile(join(run.dir, "restart.txt"), `${summary}\n`);
				expect(before.length).toBeGreaterThanOrEqual(KILL_AFTER);
				expect(killedAt).toBeLessThan(RESTART_FACTS);
				expect(all).toEqual(
					Array.from({ length: RESTART_FACTS }, (_, i) => i + 1),
				);
				second.child.kill("SIGKILL");
				await second.exit;
			});
		},
		TEST_MS,
	);

	test(
		`a dropped notification: the subscriber stopped, its LISTEN backend terminated, a burst of ${BURST}, SIGCONT, nothing more appended: all arrive within ${BOUND_MS} ms, consecutive, once`,
		async () => {
			await withRun("dropped", async (run) => {
				const sub = run.spawn("subscriber.out", 0);
				expect(await until(run.listening)).toBe(true);
				for (let i = 0; i < BEFORE_BURST; i++) await appendOne(run.store);
				expect(await until(() => linesOf(sub.out).length >= BEFORE_BURST)).toBe(
					true,
				);
				sub.child.kill("SIGSTOP");
				const terminated = await run.admin.query(
					`SELECT pg_terminate_backend(pid) AS ok FROM pg_stat_activity
					WHERE datname = current_database() AND query LIKE 'LISTEN%'`,
				);
				expect(terminated.rows.map((row) => row.ok)).toEqual([true]);
				expect(
					await until(
						async () => (await run.admin.query(LISTENERS)).rows[0]?.n === 0,
						5000,
					),
				).toBe(true);
				for (let i = 0; i < BURST; i++) await appendOne(run.store);
				const during = (await run.admin.query(LISTENERS)).rows[0]?.n;
				expect(during).toBe(0);
				const cont = stamp();
				sub.child.kill("SIGCONT");
				const total = BEFORE_BURST + BURST;
				await until(() => linesOf(sub.out).length >= total, 2 * BOUND_MS);
				await sleep(100);
				const lines = linesOf(sub.out);
				const seqs = lines.map((line) => line.seq);
				const lastAt = lines.find((line) => line.seq === total)?.at;
				const summary = `terminated ${JSON.stringify(terminated.rows.map((row) => row.ok))}; LISTEN backends during the burst: ${during}; after SIGCONT, no append: delivered ${seqs.length}/${total}, consecutive from 1: ${consecutive(seqs, 1)}, duplicates ${seqs.length - new Set(seqs).size}; seq ${total} ${lastAt === undefined ? "never" : `${(lastAt - cont).toFixed(1)} ms`} after SIGCONT`;
				console.log(`live dropped: ${summary}`);
				await writeFile(join(run.dir, "dropped.txt"), `${summary}\n`);
				expect(seqs).toEqual(Array.from({ length: total }, (_, i) => i + 1));
				expect(lastAt).toBeDefined();
				expect((lastAt ?? Number.POSITIVE_INFINITY) - cont).toBeLessThanOrEqual(
					BOUND_MS,
				);
				sub.child.kill("SIGKILL");
				await sub.exit;
			});
		},
		TEST_MS,
	);
});
