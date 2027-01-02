import { EventEmitter } from "node:events";
import { Effect } from "effect";
import { expect, test, vi } from "vitest";
import type { Pause } from "./deploys.js";
import { stateAfter } from "./health.js";
import { refuseWhilePaused, watchPause } from "./pause.js";

const asked = async (method: string, url = "/orders") => {
	const raw = new EventEmitter();
	const told: Record<string, unknown> = {};
	await refuseWhilePaused()({ method, routeOptions: { url } }, {
		raw,
		code: (status: number) => {
			told.status = status;
		},
		header: (name: string, value: string) => {
			told[name] = value;
		},
		send: (body: unknown) => {
			told.body = body;
		},
	} as unknown as Parameters<ReturnType<typeof refuseWhilePaused>>[1]);
	return { told, raw };
};

test("a paused server answers what writes 503 with Retry-After, naming no deploy, answers what reads, and is idle once what it let in is answered", async () => {
	vi.useFakeTimers({ now: new Date("2026-01-01T00:00:00.000Z") });
	const log = vi.spyOn(console, "error").mockReturnValue(undefined);
	let pause: Pause | undefined;
	const heard: (string | undefined)[] = [];
	const watching = Effect.runFork(
		Effect.scoped(
			watchPause({
				ask: (idle) =>
					Effect.sync(() => {
						heard.push(idle);
						return pause;
					}),
				leave: Effect.void,
			}).pipe(Effect.andThen(Effect.never)),
		),
	);
	try {
		await vi.advanceTimersByTimeAsync(10);
		const before = await asked("POST");
		expect(before.told).toEqual({});
		pause = { id: "1", by: "host-a", since: new Date() };
		await vi.advanceTimersByTimeAsync(2_000);
		expect(heard.at(-1)).toBeUndefined();
		const { told } = await asked("POST", "/trpc/:path");
		expect(told.status).toBe(503);
		expect(told["retry-after"]).toBe("10");
		expect(JSON.stringify(told.body)).toMatch(/try again shortly/);
		expect(JSON.stringify(told.body)).not.toMatch(/deploy|host-a|database/);
		expect((await asked("GET")).told).toEqual({});
		before.raw.emit("close");
		await vi.advanceTimersByTimeAsync(2_000);
		expect(heard.at(-1)).toBe("1");
		pause = undefined;
		await vi.advanceTimersByTimeAsync(2_000);
		expect((await asked("POST")).told).toEqual({});
		expect(log.mock.calls.flat()).toEqual([
			"pause: since 2026-01-01T00:00:00.010Z: a deploy (host-a) changes the database: requests that write are answered 503 and the worker takes no more work until it is over",
			"pause: over; this server serves whole again, after a pause since 2026-01-01T00:00:00.010Z",
		]);
	} finally {
		watching.interruptUnsafe();
		vi.useRealTimers();
		log.mockRestore();
	}
});

test("a server that stays paused for want of a migration says so once, naming it and the two ways out, and again only after a time", async () => {
	vi.useFakeTimers();
	const log = vi.spyOn(console, "error").mockReturnValue(undefined);
	const pause = { id: "1", by: "a", since: new Date(), without: "2_b" };
	let held: Pause | undefined = pause;
	const watching = Effect.runFork(
		Effect.scoped(
			watchPause({
				ask: () => Effect.sync(() => held),
				leave: Effect.void,
			}).pipe(Effect.andThen(Effect.never)),
		),
	);
	try {
		await vi.advanceTimersByTimeAsync(300_000);
		expect(log.mock.calls).toEqual([
			[expect.stringMatching(/2_b.*next: deploy.*pause\.ts end/)],
		]);
		await vi.advanceTimersByTimeAsync(600_000);
		expect(log).toHaveBeenCalledTimes(2);
		held = undefined;
		await vi.advanceTimersByTimeAsync(2_000);
	} finally {
		watching.interruptUnsafe();
		vi.useRealTimers();
		log.mockRestore();
	}
});

test("a server starts only once whether it is paused is answered, and one paused then never served", async () => {
	vi.useFakeTimers();
	const log = vi.spyOn(console, "error").mockReturnValue(undefined);
	let answers = false;
	let started = false;
	const watching = Effect.runFork(
		Effect.scoped(
			watchPause({
				ask: (): Effect.Effect<Pause | undefined, unknown> =>
					answers
						? Effect.succeed({ id: "1", by: "a", since: new Date() })
						: Effect.fail("no answer"),
				leave: Effect.void,
			}).pipe(
				Effect.tap(() =>
					Effect.sync(() => {
						started = true;
					}),
				),
				Effect.andThen(Effect.never),
			),
		),
	);
	try {
		await vi.advanceTimersByTimeAsync(5_000);
		expect(started).toBe(false);
		expect(log.mock.calls).toEqual([[expect.stringMatching(/not start/)]]);
		answers = true;
		await vi.advanceTimersByTimeAsync(1_000);
		expect(started).toBe(true);
		expect((await asked("POST")).told.status).toBe(503);
	} finally {
		watching.interruptUnsafe();
		vi.useRealTimers();
		log.mockRestore();
	}
});

test("a paused server is `paused`, from its start too, and no longer than its database answers", () => {
	const wrong = { workerStopped: true, paused: true };
	expect(stateAfter("ready", wrong)).toBe("paused");
	expect(stateAfter("starting", wrong)).toBe("paused");
	expect(stateAfter("ready", { ...wrong, databaseSilent: true })).toBe(
		"degraded",
	);
	expect(stateAfter("paused", {})).toBe("ready");
});
