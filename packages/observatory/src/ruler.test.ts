import { expect, test } from "vitest";
import {
	BIN_EDGES,
	BINS,
	DUE_SPANS,
	dueBounds,
	RULER_MOST,
	rulerAt,
	spanOf,
} from "./ruler.js";

test("the ruler's bins are equal in log time, their edges whole milliseconds ascending from now to a day, and the bounds the server counts by cut the rows as the page places them: a row at a bound in the span it opens, one at a day's reach past the ruler", () => {
	expect([BINS, BIN_EDGES.length, DUE_SPANS]).toEqual([48, 49, 50]);
	expect([BIN_EDGES[0], BIN_EDGES.at(-1)]).toEqual([0, RULER_MOST]);
	expect(BIN_EDGES.every((edge) => Number.isInteger(edge))).toBe(true);
	expect(
		BIN_EDGES.every((edge, i) => i === 0 || edge > (BIN_EDGES[i - 1] ?? 0)),
	).toBe(true);
	BIN_EDGES.forEach((edge, i) => {
		expect(Math.abs(rulerAt(edge) - i / BINS)).toBeLessThan(1e-4);
	});
	const at = Date.parse("2026-12-14T10:00:00.000Z");
	expect(dueBounds(at)).toEqual(BIN_EDGES.map((edge) => at + edge));
	expect([-1, 0, 1].map(spanOf)).toEqual([-1, 0, 0]);
	for (let i = 1; i < BINS; i += 1) {
		const edge = BIN_EDGES[i] ?? 0;
		expect([edge - 1, edge].map(spanOf)).toEqual([i - 1, i]);
	}
	expect([RULER_MOST - 1, RULER_MOST, Number.NaN].map(spanOf)).toEqual([
		BINS - 1,
		BINS,
		BINS,
	]);
});
