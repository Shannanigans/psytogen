import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { troubleOf } from "./trouble.js";

const HOUR = 3_600_000;
const since = "since 2026-01-01T00:00:00.000Z";

beforeEach(() => {
	vi.useFakeTimers({ now: new Date("2026-01-01T00:00:00.000Z") });
	vi.spyOn(console, "error").mockReturnValue();
});
afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
});

const lines = () =>
	vi
		.mocked(console.error)
		.mock.calls.splice(0)
		.map(([line]) => line);

test("a trouble is told as it is found, for each new reason, each hour by its last one, and as it ends, always since it was found; one that comes back is a new one", () => {
	const trouble = troubleOf("health: a thing");
	trouble.over();
	expect(lines()).toEqual([]);
	trouble.found("it is slow");
	trouble.found("it is slow");
	vi.advanceTimersByTime(HOUR / 2);
	trouble.found("it is away");
	trouble.found("it is slow");
	trouble.found("it is away");
	expect(lines()).toEqual([
		`health: a thing: ${since}: it is slow`,
		`health: a thing: ${since}: it is away`,
	]);
	vi.advanceTimersByTime(HOUR / 2);
	expect(lines()).toEqual([`health: a thing: ${since}: it is away`]);
	trouble.over();
	vi.advanceTimersByTime(HOUR);
	expect(lines()).toEqual([
		`health: a thing: well again, after a trouble ${since}`,
	]);
	trouble.found("it is slow");
	expect(lines()).toEqual([
		"health: a thing: since 2026-01-01T02:00:00.000Z: it is slow",
	]);
	trouble.drop();
	vi.advanceTimersByTime(HOUR);
	expect(lines()).toEqual([]);
});

test("a trouble found late is told since it began", () => {
	const trouble = troubleOf("health: a thing");
	trouble.found("it is away", new Date("2025-12-31T23:59:30.000Z"));
	trouble.found("it is slow", new Date());
	trouble.drop();
	expect(lines()).toEqual([
		"health: a thing: since 2025-12-31T23:59:30.000Z: it is away",
		"health: a thing: since 2025-12-31T23:59:30.000Z: it is slow",
	]);
});
