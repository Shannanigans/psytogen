import { Duration } from "effect";
import { expect, test } from "vitest";
import {
	isDue,
	isOpen,
	mayCancel,
	moveOf,
	OPEN,
	STATES,
	wasStopped,
} from "./request.ts";
import { runsAt } from "./waiting.ts";

test("a request is cancelled only before it runs, tried again until it is erased, and nothing follows that", () => {
	expect(STATES.filter(mayCancel)).toEqual(["asked"]);
	expect(OPEN).toEqual(["asked", "running", "unfinished"]);
	expect(isOpen("erased")).toBe(false);
	for (const move of ["ask", "cancel", "run", "leave", "finish"] as const) {
		expect(moveOf(move).from).not.toContain("erased");
	}
});

test("a request runs once the period is over, and at once where it is zero", () => {
	const now = new Date("2026-01-02T00:00:00.000Z");
	expect(runsAt(now, "14 days")).toBe("2026-01-16T00:00:00.000Z");
	expect(runsAt(now, Duration.zero)).toBe(now.toISOString());
});

test("the walk takes an open request once its time has come, and no other", () => {
	const now = new Date("2026-01-02T00:00:00.000Z");
	const due = (runs_at: string) =>
		STATES.filter((state) => isDue({ state, runs_at }, now));
	expect(due("2026-01-03T00:00:00.000Z")).toEqual([]);
	expect(due(now.toISOString())).toEqual(OPEN);
});

test("the walk was stopped where a run it began is not over, and nowhere else", () => {
	expect(STATES.filter((state) => wasStopped({ state, walked: true }))).toEqual(
		["running"],
	);
	expect(wasStopped({ state: "running", walked: false })).toBe(false);
});
