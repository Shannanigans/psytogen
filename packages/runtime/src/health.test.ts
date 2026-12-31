import { StoreError } from "@psytogen/flow";
import { Effect } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ANSWERED_WITHIN, ASKED_EVERY, healthOf } from "./health.js";

const NOW = new Date("2026-01-01T00:00:00.000Z");

beforeEach(() => {
	vi.useFakeTimers({ now: NOW });
	vi.spyOn(console, "error").mockReturnValue();
});
afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
});

const DOWN = Effect.fail(new StoreError({ cause: new Error("db.internal") }));

function server() {
	let stopped: Date | undefined;
	let starts: { id: string; since: Date }[] = [];
	let modules: string[] = [];
	let database: Effect.Effect<number, StoreError> = Effect.succeed(0);
	let asked = 0;
	const health = healthOf({
		stoppedSince: () => stopped,
		unanswered: () => starts,
		modules: () => modules,
	});
	const read = () => Effect.runPromise(health.read);
	return {
		read,
		open: async () => {
			health.use({
				clock: Effect.suspend(() => {
					asked += 1;
					return database;
				}),
			});
			await vi.advanceTimersByTimeAsync(0);
		},
		close: () => health.use(undefined),
		next: async () => {
			await vi.advanceTimersByTimeAsync(ASKED_EVERY);
			return read();
		},
		answers: (by: typeof database) => {
			database = by;
		},
		worker: (since: Date | undefined) => {
			stopped = since;
		},
		waiting: (list: typeof starts) => {
			starts = list;
		},
		found: (list: typeof modules) => {
			modules = list;
		},
		silent: health.databaseSilent,
		asked: () => asked,
	};
}

test("starting until the database has answered and the worker runs, whichever comes last", async () => {
	const { read, next, open, answers, worker } = server();
	expect((await read()).state).toBe("starting");
	answers(DOWN);
	await open();
	expect((await next()).state).toBe("starting");
	answers(Effect.succeed(0));
	worker(NOW);
	expect((await next()).state).toBe("starting");
	worker(undefined);
	expect(await next()).toEqual({ state: "ready" });
});

test("once ready it is never starting again: the database gone, the store closed, the worker stopped, a start unanswered, what a module's check found, one or all of them, are the same word and no more, and it is ready again when they are mended", async () => {
	const { read, next, open, close, answers, worker, waiting, found } = server();
	await open();
	await read();
	answers(DOWN);
	const degraded = { state: "degraded" };
	expect(await next()).toEqual(degraded);
	close();
	expect(await next()).toEqual(degraded);
	answers(Effect.succeed(0));
	await open();
	worker(NOW);
	expect(await next()).toEqual(degraded);
	worker(undefined);
	waiting([{ id: "Order.walk:standing", since: NOW }]);
	expect(await next()).toEqual(degraded);
	found(["Stock.count"]);
	answers(DOWN);
	worker(NOW);
	expect(await next()).toEqual(degraded);
	answers(Effect.succeed(0));
	worker(undefined);
	waiting([]);
	expect(await next()).toEqual(degraded);
	found([]);
	expect(await next()).toEqual({ state: "ready" });
});

test("the database is asked at once and each second, one question at a time however long it is silent, and no reader waits for it", async () => {
	const { read, next, open, close, answers, asked, silent } = server();
	expect(silent()).toBe(true);
	await open();
	expect(silent()).toBe(false);
	await Promise.all([read(), read(), read()]);
	expect(asked()).toBe(1);
	let answer = () => {};
	answers(
		Effect.uninterruptible(
			Effect.callback<number>((resume) => {
				answer = () => resume(Effect.succeed(0));
			}),
		),
	);
	expect(await next()).toEqual({ state: "ready" });
	await vi.advanceTimersByTimeAsync(ANSWERED_WITHIN);
	expect(await read()).toEqual({ state: "degraded" });
	expect(silent()).toBe(true);
	expect(await next()).toEqual({ state: "degraded" });
	expect(asked()).toBe(2);
	answers(Effect.succeed(0));
	answer();
	expect(await next()).toEqual({ state: "ready" });
	expect(asked()).toBe(3);
	close();
	await next();
	expect(asked()).toBe(3);
	expect(await read()).toEqual({ state: "degraded" });
});

test("the log says that the database is away, since when and why, whether or not anyone asks, and that it is back; a store that closed says nothing, nor does what it answers late", async () => {
	const said = vi.mocked(console.error);
	const lines = () => said.mock.calls.splice(0).map(([line]) => line);
	const { next, open, close, answers } = server();
	const second = () => vi.advanceTimersByTimeAsync(ASKED_EVERY);
	await open();
	expect(await next()).toEqual({ state: "ready" });
	answers(DOWN);
	await second();
	await second();
	expect(lines()).toEqual([
		expect.stringMatching(
			/^health: the database: since 2026-01-01T00:00:02\.000Z: .*db\.internal/,
		),
	]);
	answers(Effect.succeed(0));
	await second();
	expect(lines()).toEqual([
		"health: the database: well again, after a trouble since 2026-01-01T00:00:02.000Z",
	]);
	answers(Effect.never);
	await vi.advanceTimersByTimeAsync(4 * ASKED_EVERY);
	expect(lines()).toEqual([
		"health: the database: since 2026-01-01T00:00:05.000Z: it did not answer within 2 s",
	]);
	answers(Effect.succeed(0));
	await open();
	expect(lines()).toHaveLength(1);
	answers(Effect.never);
	await second();
	close();
	await vi.advanceTimersByTimeAsync(ANSWERED_WITHIN);
	expect(await next()).toEqual({ state: "degraded" });
	expect(lines()).toEqual([]);
});
