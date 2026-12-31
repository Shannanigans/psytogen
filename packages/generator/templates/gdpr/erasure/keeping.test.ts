import { retention } from "@psytogen/runtime";
import { expect, test } from "vitest";
import { holdings } from "./holdings.ts";
import { entryOf, pagesOf, periodsIn } from "./keeping.ts";

const of = (kind: string) => ({ it: retention({ kind, after: "30 days" }) });

const streams = {
	flows: ["Order.fulfil", "Order.triage"],
	entities: ["Order", "Memory"],
};

test("a period names a flow, an agent type or an entity, what agents remember among them, whose text the streams hold; any other export is passed over", () => {
	for (const kind of ["Order.fulfil", "Order.triage", "Order", "Memory"]) {
		expect(periodsIn({ ...of(kind), other: 1 }, holdings, streams)).toEqual([
			{ kind, days: 30 },
		]);
		expect(entryOf(kind, holdings)).toBe("streams");
	}
});

test("a period on what stays, on nothing held or stated twice is refused, saying why", () => {
	for (const [kind, why] of [
		["streams", "name one of its kinds"],
		["acceptances", "kept as proof"],
		["remainder", "until it is over"],
		["request", "its own period"],
		["accounts", "the account stays"],
		["Order.fulfill", "names nothing this project holds"],
		["order", "names nothing this project holds"],
		["agent:support", "names nothing this project holds"],
		["toString", "names nothing this project holds"],
	] as const) {
		expect(() => periodsIn(of(kind), holdings, streams), kind).toThrow(why);
	}
	expect(() =>
		periodsIn({ one: of("Order").it, two: of("Order").it }, holdings),
	).toThrow("stated twice");
});

test("a read's pages begin at its start, then where the one before left off, until one leaves nothing", () => {
	const at: { next?: number | undefined } = {};
	const begun: (number | undefined)[] = [];
	for (const after of pagesOf(at)) {
		begun.push(after);
		if (begun.length < 3) at.next = begun.length;
	}
	expect(begun).toEqual([undefined, 1, 2]);
});
