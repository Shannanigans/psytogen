import type { WrongRow } from "@psytogen/flow";
import { expect, test } from "vitest";
import { refoldText } from "./refold.js";

const DIFFERS: WrongRow = {
	found: "differs",
	id: "Order.ship:1",
	columns: ["due", "fold"],
};
const UNREADABLE: WrongRow = {
	found: "unreadable",
	id: "Order.ship:9",
	problem: "it states no version",
};

test("refold exits 1 while a row is still wrong, shown or unreadable, and 0 with none or each corrected; past twenty its lines are counted, an unreadable journal always told", () => {
	expect(refoldText({ read: 3, wrong: [] }, false)).toEqual({
		text: "instances read: 3 · rows wrong: 0 · corrected: 0",
		code: 0,
	});
	expect(refoldText({ read: 3, wrong: [DIFFERS] }, false)).toEqual({
		text: "Order.ship:1 · would be corrected: due, fold\ninstances read: 3 · rows wrong: 1 · corrected: 0; nothing written, --apply corrects them",
		code: 1,
	});
	expect(refoldText({ read: 3, wrong: [DIFFERS] }, true)).toEqual({
		text: "Order.ship:1 · corrected: due, fold\ninstances read: 3 · rows wrong: 1 · corrected: 1",
		code: 0,
	});
	const many = refoldText(
		{ read: 30, wrong: [UNREADABLE, ...Array(22).fill(DIFFERS)] },
		true,
	);
	expect(many.code).toBe(1);
	expect(many.text.split("\n").slice(-3)).toEqual([
		"and 2 more rows",
		"Order.ship:9 · not corrected: it states no version",
		"instances read: 30 · rows wrong: 23 · corrected: 22",
	]);
});
