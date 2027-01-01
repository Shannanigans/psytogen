import { expect, test } from "vitest";
import { goesOn, judge, type Tried } from "./issue.ts";

const none = { sent: 0, refused: 0, unknown: 0 };

const round = (...came: Tried["came"][]): Tried[] =>
	came.map((each, n) => ({
		entry: `${n}`,
		since: null,
		at: 100 + n,
		came: each,
		again: false,
	}));

test.each([
	["one that is told to wait", ["sent", "held"], false],
	["three troubles in a row", ["refused", "unreachable", "refused"], false],
	[
		"three with a mail between",
		["refused", "sent", "refused", "refused"],
		true,
	],
] as const)("a round is broken off by %s", (_says, came, goes) => {
	expect(goesOn(round(...came))).toBe(goes);
});

test.each([
	["among others sent is the address's", ["sent", "refused"], ["1"], []],
	[
		"with nobody sent to is the sender's",
		["refused", "refused"],
		[],
		["0", "1"],
	],
	[
		"in a round broken off is the sender's, whoever was sent to before",
		["sent", "refused", "refused", "refused", "untried"],
		[],
		["1", "2", "3", "4"],
	],
] as const)("a refusal %s", (_says, came, drop, left) => {
	const judged = judge(round(...came), none);
	expect(judged.drop).toEqual(drop);
	expect(judged.left.map(({ entry }) => entry)).toEqual(left);
});

test("an entry that may have been sent keeps the time of its first such try, whatever a later one is answered", () => {
	const [cut, ...others] = round("held", "unreachable", "sent", "held");
	const tried = [{ ...(cut as Tried), again: true }, ...others];
	const { left } = judge(tried, none);
	expect(left).toEqual([
		{ entry: "0", since: 100 },
		{ entry: "1", since: 101 },
		{ entry: "3", since: null },
	]);
	const later = (came: Tried["came"]) =>
		judge(
			left.map((each) => ({ ...each, at: 900, came, again: false })),
			none,
		).left.map(({ since }) => since);
	expect(later("unreachable")).toEqual([100, 101, 900]);
	expect(later("refused")).toEqual([100, 101, null]);
});
