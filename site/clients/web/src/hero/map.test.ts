import { expect, test } from "vitest";
import {
	BOUNDS,
	CARDS,
	CHANGED,
	CONNECTORS,
	cardTowards,
	DIFF,
	GROUND,
	kindOf,
	rowsOf,
	spread,
	TITLES,
} from "./map.ts";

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

test("the panel says whom a service admits, before the change and after it", () => {
	const card = CARDS.find(
		({ kind, name }) => kind === "service" && name === "make",
	);
	if (card === undefined) throw new Error("the map holds no service make");
	expect(rowsOf(card, false)).toContainEqual(["admits", "anyone"]);
	expect(rowsOf(card, true)).toContainEqual(["admits", "signed-in"]);
});

test("the panel says something of every card", () => {
	for (const card of CARDS)
		expect(rowsOf(card, false).length, card.name).toBeGreaterThan(0);
});

test("the outside systems stand clear of every other card, box and line, their heading no wider than they are", () => {
	const isSystem = ([cls]: readonly [string, ...unknown[]]) =>
		cls.includes("box-system");
	const systems = GROUND.filter(isSystem);
	const left = Math.min(...systems.map(([, x]) => x));
	const right = Math.max(...systems.map(([, x, , w]) => x + w));
	const foot = Math.max(...systems.map(([, , y, , h]) => y + h));
	expect(right).toBeLessThanOrEqual(BOUNDS.x + BOUNDS.w);
	for (const card of CARDS.filter(({ kind }) => kind !== "gateway"))
		expect(card.x + card.w < left || card.y > foot, card.name).toBe(true);
	for (const { path, from, to } of CONNECTORS) {
		if ([from, to].some((end) => CARDS[end]?.kind === "gateway")) continue;
		for (const point of path.slice(1).split("L")) {
			const [x = 0, y = 0] = point.split(" ").map(Number);
			expect(x < left || y > foot, path).toBe(true);
		}
	}
	const head = TITLES.find(([cls, x]) => cls === "out-head" && x === left);
	expect((head?.[3].length ?? 99) * 10.5 * (0.602 + 0.12)).toBeLessThanOrEqual(
		right - left,
	);
});

test("the panel says how each surface is reached", () => {
	for (const card of CARDS.filter(({ kind }) => kind === "surface"))
		expect(kindOf(card), card.name).toMatch(
			/^(tRPC procedure|HTTP route), a surface in \w+$/,
		);
});
