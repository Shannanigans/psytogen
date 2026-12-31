import type { Reprice, Repriced } from "@psytogen/flow";
import { expect, test } from "vitest";
import { repriceCommand } from "./commands/reprice.js";
import { type RepriceAsked, repriceText, tally } from "./reprice.js";

const XAI = { adapter: "model.xai", model: "grok-4.3" };

const call = (seq: number, over: Partial<Reprice> = {}): Reprice => ({
	id: "Order.ship:1",
	seq,
	step: "plan",
	at: new Date("2026-12-01T09:00:00Z"),
	bound: XAI,
	was: 0.375,
	found: { now: 0.755 },
	...over,
});

const told = (
	calls: readonly Reprice[],
	apply: boolean,
	totals: Partial<Repriced> = {},
) => {
	const held = tally();
	for (const each of calls) held.add(each);
	return repriceText(
		{
			...held.held,
			read: calls.length,
			was: 1,
			now: 2,
			corrected: 0,
			...totals,
		},
		apply,
	);
};

test("reprice exits 1 while a figure would change and nothing was written, or a call with an adapter stands with no price, and 0 with none or each corrected", () => {
	expect(told([], false, { was: 1, now: 1 })).toEqual({
		text: "calls read: 0 · priced otherwise: 0 · credits: 1 → 1 · corrected: 0",
		code: 0,
	});
	expect(told([call(3)], false)).toEqual({
		text: "Order.ship:1 #3 plan · 2026-12-01T09:00:00.000Z · model.xai grok-4.3 · 0.375 → 0.755 credits\ncalls read: 1 · priced otherwise: 1 · credits: 1 → 2 · corrected: 0; nothing written, --apply --reason <text> corrects them",
		code: 1,
	});
	expect(told([call(3)], true, { corrected: 1 }).code).toBe(0);
	expect(told([call(3, { was: undefined })], false).text).toContain(
		"unpriced → 0.755 credits",
	);
	const priceless = call(4, { was: undefined, found: { not: "unpriced" } });
	expect(told([priceless], true).code).toBe(1);
	expect(told([{ ...priceless, was: 0.375 }], true).code).toBe(0);
});

test("a call left as it is is counted by why, the first of each named with the line that corrects it by hand, and past twenty the listed are counted", () => {
	const { bound: _, ...unbound } = call(2, { found: { not: "unbound" } });
	const { text, code } = told(
		[
			unbound,
			{ ...unbound, seq: 5 },
			call(6, { was: undefined, found: { not: "uncounted" } }),
			call(7, { found: { not: "unpriced" } }),
			call(8, { found: { not: "byHand" } }),
			...Array.from({ length: 22 }, (_, i) => call(10 + i)),
		],
		true,
		{ corrected: 22 },
	);
	expect(code).toBe(1);
	expect(text.split("\n").slice(20)).toEqual([
		"and 2 more calls",
		"not priced again: 2 recorded with no adapter, the first Order.ship:1 #2; next: psytogen reprice Order.ship:1 --seq 2 --credits <n>",
		"not priced again: 1 whose tokens its provider did not report, the first Order.ship:1 #6; next: psytogen reprice Order.ship:1 --seq 6 --credits <n>",
		"not priced again: 1 whose adapter gives no price for it, the first Order.ship:1 #7; next: psytogen reprice Order.ship:1 --seq 7 --credits <n>",
		"corrected by hand: 1, left as they are",
		"calls read: 27 · priced otherwise: 22 · credits: 1 → 2 · corrected: 22",
	]);
});

test("reprice refuses --apply or --reason alone, --credits without --seq, --seq without a flow id or beside what chooses calls, and a time of no zone", () => {
	const parse = (
		values: Partial<Record<keyof RepriceAsked, string>> & { apply?: true },
		...args: string[]
	) => repriceCommand.parse(values as never, args);
	expect(
		parse(
			{ seq: "3", credits: "0.4", apply: true, reason: "billed so" },
			"Order.ship:1",
		),
	).toMatchObject({
		flowId: "Order.ship:1",
		seq: 3,
		credits: 0.4,
		apply: true,
		reason: "billed so",
	});
	expect(parse({ since: "2026-12-01" }).since).toBe("2026-12-01T00:00:00.000Z");
	for (const [refused, values, ...args] of [
		["--apply and --reason together", { apply: true }],
		["--apply and --reason together", { apply: true, reason: " " }],
		["--apply and --reason together", { reason: "x" }],
		["--credits with --seq", { credits: "1" }, "Order.ship:1"],
		["--seq with the flow id", { seq: "1" }],
		["--model chooses nothing", { seq: "1", model: "m" }, "Order.ship:1"],
		["the seq of a fact", { seq: "0" }, "Order.ship:1"],
		["a number of 0 or more", { seq: "1", credits: "-1" }, "Order.ship:1"],
		["with its zone", { until: "2026-12-01T09:00:00" }],
		['unexpected argument "b"', {}, "a", "b"],
	] as const)
		expect(() => parse(values, ...args)).toThrow(refused);
});
