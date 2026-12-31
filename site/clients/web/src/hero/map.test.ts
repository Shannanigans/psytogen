import { expect, test } from "vitest";
import { CARDS, CHANGED, cardTowards, DIFF, spread } from "./map.ts";

test("the cards drawn changed are the ones the diff printed", () => {
	const printed = DIFF.lines.flatMap(
		(line) => /^~ modules\.\w+\.services\.(\w+)\./.exec(line)?.[1] ?? [],
	);
	expect(printed.length).toBeGreaterThan(0);
	expect(CHANGED.map((card) => CARDS[card]?.name).toSorted()).toEqual(
		printed.toSorted(),
	);
});

test("the change runs along every connector its cards light, once, each from a card already reached", () => {
	const { hops, reached } = spread();
	const lit = new Set(CHANGED.flatMap((card) => CARDS[card]?.along ?? []));
	expect(hops.map(({ connector }) => connector).toSorted()).toEqual(
		[...lit].toSorted(),
	);
	for (const card of CHANGED.flatMap((each) => CARDS[each]?.lights ?? []))
		expect(reached.has(card)).toBe(true);
});

test("the arrows reach every card of the map", () => {
	const seen = new Set([cardTowards(-1, "arrowdown")]);
	for (const at of seen)
		for (const arrow of [
			"arrowleft",
			"arrowright",
			"arrowup",
			"arrowdown",
		] as const)
			seen.add(cardTowards(at, arrow));
	expect(seen.size).toBe(CARDS.length);
});
