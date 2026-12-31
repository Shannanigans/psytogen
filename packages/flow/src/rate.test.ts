import { describe, expect, it } from "vitest";
import {
	callCost,
	datedRate,
	flatRate,
	priceOf,
	type Rate,
	rates,
	tieredRate,
} from "./rate.js";

const AT = new Date("2026-12-29T12:00:00Z");
const GROK = tieredRate(
	{ input: 1.25, output: 2.5, cachedInput: 0.2 },
	{ from: 200_000, input: 2.5, output: 5, cachedInput: 0.4 },
);

describe("a rate answers one call's credits by its counts and its instant", () => {
	it("a tier holds from the prompt it names, for every token of the call, cached ones counted in the prompt", () => {
		expect(GROK({ input: 199_999, output: 0 }, AT)).toBe(0.24999875);
		expect(GROK({ input: 200_000, output: 0 }, AT)).toBe(0.5);
		expect(GROK({ input: 300_000, output: 1000 }, AT)).toBe(0.755);
		expect(GROK({ input: 200_000, output: 0, cached: 200_000 }, AT)).toBe(0.08);
	});

	it("a dated rate holds from its instant, the first before every date", () => {
		const one = flatRate({ input: 1, output: 0 });
		const rate = datedRate(
			one,
			{ from: "2027-01-01", rate: flatRate({ input: 2, output: 0 }) },
			{ from: "2027-06-01T00:00:00+02:00", rate: GROK },
		);
		const million = (at: string) =>
			rate({ input: 1_000_000, output: 0 }, new Date(at));
		expect(million("2026-12-31T23:59:59.999Z")).toBe(1);
		expect(million("2027-01-01T00:00:00Z")).toBe(2);
		expect(million("2027-05-31T21:59:59Z")).toBe(2);
		expect(million("2027-05-31T22:00:00Z")).toBe(2.5);
	});

	it("a side of no credible number, tiers or dates out of order, a time with no zone and a table entry that is no function are refused as they are written", () => {
		const one = { input: 1, output: 1 };
		expect(() => flatRate({ input: 1, output: Number.NaN })).toThrow(
			"flatRate: its output must be",
		);
		for (const from of [0, 1.5, 100]) {
			expect(() =>
				tieredRate(one, { from: 100, ...one }, { from, ...one }),
			).toThrow("tieredRate: each from");
		}
		for (const from of ["soon", "2027-01-01T00:00:00", "2026-01-01"]) {
			expect(() =>
				datedRate(
					flatRate(one),
					{ from: "2026-06-01", rate: GROK },
					{ from, rate: GROK },
				),
			).toThrow("datedRate: each from");
		}
		expect(() => rates({ m: one as unknown as Rate })).toThrow(
			"rates: m's rate must be a function",
		);
	});

	it("a rate that throws, or answers no finite credits of 0 or more, gives no price", () => {
		const throws = (): number => {
			throw new Error("no price");
		};
		for (const rate of [
			throws,
			() => Number.NaN,
			() => Number.POSITIVE_INFINITY,
			() => -1,
		]) {
			expect(priceOf({ input: 1, output: 1 }, rate, AT)).toBeUndefined();
		}
	});

	it("a bound call is priced by the id it was bound to, whatever id its usage names", () => {
		const cost = callCost(
			{ model: "grok-4.3-0915", input: 1_000_000, output: 0 },
			{
				reason: "r",
				at: AT,
				bound: { adapter: "model.xai", model: "grok-4.3" },
				rates: { "grok-4.3": flatRate({ input: 3, output: 0 }) },
			},
		);
		expect(cost).toMatchObject({
			answered: "grok-4.3-0915",
			at: AT.toISOString(),
			credits: 3,
		});
	});
});
