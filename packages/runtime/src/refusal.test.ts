import { Effect } from "effect";
import { afterEach, expect, test, vi } from "vitest";
import { TooManyRequests } from "./caps.js";
import { MOST_LINES, refuseAndTell, tellLog, wordsOf } from "./refusal.js";

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

test("a refusal's reader is told its message alone; its cause is one line of the server's log, the same line once a minute however often it is refused", () => {
	vi.useFakeTimers();
	const log = vi.spyOn(console, "error").mockReturnValue(undefined);
	const refused = (cap: string) =>
		wordsOf(new TooManyRequests("too many", 9, `raise ${cap}`));
	expect(refused("A")).toBe("too many");
	refused("A");
	refused("B");
	expect(log.mock.calls).toEqual([["refused: raise A"], ["refused: raise B"]]);
	vi.advanceTimersByTime(60_000);
	refused("A");
	expect(log).toHaveBeenCalledTimes(3);
	expect(wordsOf(new TooManyRequests("closed"))).toBe("closed");
	expect(log).toHaveBeenCalledTimes(3);
	tellLog("it failed:\r\n  refused: raise C");
	expect(log).toHaveBeenLastCalledWith("refused: it failed: refused: raise C");
});

test("refuseAndTell fails with its reader's words, the engineer's line written as it is refused and not as it is made", () => {
	vi.useFakeTimers({ now: 1e12 });
	const log = vi.spyOn(console, "error").mockReturnValue(undefined);
	const refused = refuseAndTell(
		"set DOOR",
		"it is shut",
		"try again later",
		"unavailable",
	);
	expect(log).not.toHaveBeenCalled();
	expect(Effect.runSync(Effect.flip(refused))).toEqual({
		reason: "it is shut",
		next: "try again later",
		kind: "unavailable",
	});
	expect(log.mock.calls).toEqual([["refused: set DOOR"]]);
});

test("lines that vary are remembered up to a bound, each new one written, the earliest forgotten", () => {
	vi.useFakeTimers({ now: 2e12 });
	const log = vi.spyOn(console, "error").mockReturnValue(undefined);
	for (let each = 0; each <= MOST_LINES; each += 1) tellLog(`line ${each}`);
	expect(log).toHaveBeenCalledTimes(MOST_LINES + 1);
	tellLog(`line ${MOST_LINES}`);
	expect(log).toHaveBeenCalledTimes(MOST_LINES + 1);
	tellLog("line 0");
	expect(log).toHaveBeenCalledTimes(MOST_LINES + 2);
});
