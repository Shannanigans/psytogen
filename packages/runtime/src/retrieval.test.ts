import { describe, expect, test } from "vitest";
import { CANDIDATES, fused, unheldOf } from "./retrieval.js";

describe("an embedder's answer and two rankings", () => {
	test("unheldOf names a count unlike the texts', a size unlike the column's, a NaN and a value half precision holds as infinite; any size where the column states none; none for vectors it can hold", () => {
		expect(unheldOf([[1, 0]], 2, 2)).toEqual({
			why: "count",
			answered: 1,
			asked: 2,
		});
		expect(
			unheldOf(
				[
					[1, 0],
					[1, 0, 0],
				],
				2,
				2,
			),
		).toEqual({ why: "size", answered: 3, held: 2 });
		expect(unheldOf([[Number.NaN, 0]], 1, 2)).toEqual({ why: "value" });
		expect(unheldOf([[70_000, 0]], 1, 2)).toEqual({ why: "value" });
		expect(unheldOf([[1, 0, 0]], 1, undefined)).toBeUndefined();
		expect(unheldOf([[65_504, -0.5]], 1, 2)).toBeUndefined();
	});

	test("fused scores an item 1 / (60 + its place) in each ranking whose first CANDIDATES hold it, rounded as nearestIn rounds", () => {
		const words = [
			"both",
			...Array.from({ length: CANDIDATES }, (_, i) => `w${i}`),
		];
		const meaning = ["m0", "both"];
		const scores = new Map(
			fused([words, meaning], (each) => each).map(({ item, score }) => [
				item,
				score,
			]),
		);
		expect(scores.get("both")).toBe(0.032522);
		expect(scores.get("m0")).toBe(0.016393);
		expect(scores.get(`w${CANDIDATES - 2}`)).toBe(0.01);
		expect(scores.has(`w${CANDIDATES - 1}`)).toBe(false);
	});
});
