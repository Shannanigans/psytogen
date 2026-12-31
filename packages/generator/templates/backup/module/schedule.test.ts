import { expect, test } from "vitest";
import type { Copy } from "./ports/backup.ts";
import { daysAfter, dueOf, isPastKept, lateOf } from "./schedule.ts";

const now = new Date("2030-01-31T00:00:00.000Z");
const taken = (days: number, kept: number): Copy => ({
	id: `${days}`,
	takenAt: daysAfter(-days, now).toISOString(),
	until: daysAfter(kept - days, now).toISOString(),
	bytes: 1,
});

test("the longest kept is taken first, and serves the day too", () => {
	expect(dueOf([], now)).toEqual({ keep: 27 });
	expect(dueOf([taken(0, 27)], now)).toEqual({ rest: 86_400_000 });
});

test("a daily copy is due a day after the last of any kind, a weekly one a week after the last weekly", () => {
	expect(dueOf([taken(2, 27), taken(1, 6)], now)).toEqual({ keep: 6 });
	expect(dueOf([taken(7, 27), taken(0.5, 6)], now)).toEqual({ keep: 27 });
	expect(dueOf([taken(2, 27), taken(0.5, 6)], now)).toEqual({
		rest: 43_200_000,
	});
});

test("the newest copy is late a day and six hours after it was begun, whichever is listed last, and at once where there is none", () => {
	const hours = (n: number) => n / 24;
	expect(lateOf([taken(hours(30), 6), taken(9, 27)], now)).toBeUndefined();
	expect(lateOf([taken(hours(30.01), 6), taken(9, 27)], now)).toContain(
		"was taken at 2030-01-29T17:59:24.000Z, and one is due every 24 hours",
	);
	expect(lateOf([], now)).toContain("there is no copy");
});

test("a copy dated ahead of the clock hides neither that one is due nor that one is late", () => {
	const ahead = taken(-300, 27);
	expect(dueOf([ahead, taken(8, 27)], now)).toEqual({ keep: 27 });
	expect(lateOf([ahead], now)).toContain("there is no copy");
	expect(lateOf([ahead, taken(2, 6)], now)).toContain("2030-01-29T00:00:00");
});

test("a copy is past what any is kept a day after the longest, whatever it was kept for itself", () => {
	expect(isPastKept(taken(28, 6), now)).toBe(false);
	expect(isPastKept(taken(28.01, 60), now)).toBe(true);
});
