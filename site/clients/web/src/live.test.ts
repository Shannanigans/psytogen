import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
	type Handlers,
	HELD,
	LATE,
	problemOf,
	reached,
	refused,
	reload,
	TRIES,
	type Trouble,
	UNREACHED,
	unavailable,
} from "./live.ts";

type Event = { id: string; data: number };

function followed() {
	const opened: (string | undefined)[] = [];
	const seen: number[] = [];
	const told: (Trouble | undefined)[] = [];
	const held = { unsubscribed: 0 };
	let now: Handlers<Event> | undefined;
	const stop = reload<Event>(
		(handlers, lastEventId) => {
			now = handlers;
			opened.push(lastEventId);
			return {
				unsubscribe: () => {
					held.unsubscribed += 1;
				},
			};
		},
		({ data }) => seen.push(data),
		(trouble) => told.push(trouble),
	);
	const on = () => now as Handlers<Event>;
	return { opened, seen, told, held, stop, on };
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

const coded = (code: string, message: string) =>
	Object.assign(new Error(message), { data: { code } });

test("one event calls onEvent once, with the event; the function it answers unsubscribes", () => {
	const { on, seen, told, held, stop } = followed();
	on().onData({ id: "a", data: 7 });
	expect(seen).toEqual([7]);
	expect(told).toEqual([]);
	expect(held.unsubscribed).toBe(0);
	stop();
	expect(held.unsubscribed).toBe(1);
});

test("a follow lost or refused by a cap is said and opened again from its last event, and the words go once it is held; stopped, it is not opened again", () => {
	const { on, opened, told, stop } = followed();
	on().onData({ id: "a", data: 1 });
	on().onError(new Error("Unknown error"));
	expect(told.at(-1)?.words).toBe(
		"The page lost its connection to the server. It tries again in 5 seconds.",
	);
	vi.advanceTimersByTime(5000);
	expect(opened).toEqual([undefined, "a"]);
	on().onStarted();
	on().onError(coded("TOO_MANY_REQUESTS", "50 are open"));
	expect(told.at(-1)?.words).toBe("50 are open. It tries again in 10 seconds.");
	vi.advanceTimersByTime(10_000);
	on().onStarted();
	expect(told.at(-1)).toBeDefined();
	vi.advanceTimersByTime(HELD);
	expect(told.at(-1)).toBeUndefined();
	on().onError(new Error(""));
	expect(told.at(-1)?.words).toContain("again in 5 seconds");
	stop();
	vi.runAllTimers();
	expect(opened).toHaveLength(3);
});

test("the tries are bounded, together past the five minutes a follow lasts, and the last says to load the page", () => {
	const { on, opened, told } = followed();
	for (const wait of TRIES) {
		on().onError(new Error(""));
		vi.advanceTimersByTime(wait * 1000);
	}
	expect(opened).toHaveLength(TRIES.length + 1);
	expect(TRIES.reduce((all, wait) => all + wait, 0)).toBeGreaterThan(300);
	on().onError(new Error(""));
	expect(told.at(-1)?.words).toContain("Load the page again");
	vi.runAllTimers();
	expect(opened).toHaveLength(TRIES.length + 1);
});

test("a failure of the server's own is tried again, as one of the connection is", () => {
	const { on, opened } = followed();
	on().onError(coded("INTERNAL_SERVER_ERROR", ""));
	vi.runAllTimers();
	expect(opened).toHaveLength(2);
});

test("a refusal by the rule is final: said in its own words, never tried again", () => {
	const { on, opened, told } = followed();
	on().onError(refusal);
	expect(told).toEqual([{ error: refusal, words: "one: not admitted" }]);
	vi.runAllTimers();
	expect(opened).toHaveLength(1);
});

const refusal = Object.assign(new Error("one: not admitted"), {
	data: { code: "FORBIDDEN" },
});

test("a refusal is a FORBIDDEN", () => {
	expect(refused(refusal)).toBe(true);
	expect(refused(coded("NOT_FOUND", "no"))).toBe(false);
	expect(refused(new Error("no"))).toBe(false);
	expect(refused(undefined)).toBe(false);
});

test("a page says the error's message, or a fixed line where it has none", () => {
	expect(problemOf(refusal)).toBe("one: not admitted");
	expect(problemOf(new Error(""))).toBe("the request failed");
});

test("what is refused for now, or for want of a sign-in, is said in the server's words, a call's and the sign-in library's alike, and no other failure is", () => {
	const message = "the project is being updated; next: try again shortly";
	expect(unavailable(coded("SERVICE_UNAVAILABLE", message))).toBe(message);
	expect(unavailable(coded("UNAUTHORIZED", message))).toBe(message);
	expect(unavailable({ status: 503, message })).toBe(message);
	for (const other of [
		{ status: 503 },
		{ status: 500, message },
		{ status: 401, message },
		refusal,
		new TypeError("Failed to fetch"),
		null,
	])
		expect(unavailable(other)).toBeUndefined();
});

test("a server not there is told in one line, whether nothing answered or a proxy did, and one that was reached and answered late in another; its own answer, known by a header it puts on every one, is handed on, whatever its status", async () => {
	const answers = (status: number, headers = {}) =>
		Promise.resolve(new Response("", { status, headers }));
	const own = { "x-content-type-options": "nosniff" };
	for (const asked of [
		Promise.reject(new TypeError("Failed to fetch")),
		answers(502),
		answers(503),
	]) {
		await expect(reached(asked)).rejects.toThrow(UNREACHED);
	}
	await expect(reached(answers(504))).rejects.toThrow(LATE);
	for (const status of [200, 401, 500, 502, 503, 504]) {
		expect((await reached(answers(status, own))).status).toBe(status);
	}
});
