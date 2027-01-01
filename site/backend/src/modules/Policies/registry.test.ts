import type { Policy, PolicyVersion } from "@psytogen/runtime";
import { expect, test } from "vitest";
import { policiesIn, registry, versionOf } from "./registry.ts";

const version = (number: number, from: string): PolicyVersion => ({
	version: number,
	from,
	text: `text ${number}`,
	hash: `hash ${number}`,
	askAgain: false,
});

const notice: Policy = {
	name: "notice",
	asks: "nothing",
	versions: [
		version(1, "2026-01-01"),
		version(2, "2026-03-01"),
		version(3, "2026-06-01"),
	],
};

const seen = (name: string, number: number | undefined, day: string) => {
	const found = versionOf([notice], name, number, new Date(day));
	if (found === undefined) return undefined;
	return [found.version.version, ...found.held.map((each) => each.version)];
};

test("a policy answers its version in force on a day, and an earlier one by its number", () => {
	expect(seen("notice", undefined, "2026-02-28T23:59:59.999Z")).toEqual([1, 1]);
	expect(seen("notice", undefined, "2026-03-01T00:00:00.000Z")).toEqual([
		2, 2, 1,
	]);
	expect(seen("notice", 1, "2026-03-01T00:00:00.000Z")).toEqual([1, 2, 1]);
});

test("a version to come, one that is not there, a policy not yet in force and an unknown name are answered alike", () => {
	const day = "2026-03-01T00:00:00.000Z";
	expect(seen("notice", 3, day)).toBeUndefined();
	expect(seen("notice", 9, day)).toBeUndefined();
	expect(seen("notice", undefined, "2025-12-31T00:00:00.000Z")).toBeUndefined();
	expect(seen("other", undefined, day)).toBeUndefined();
});

test("an export that is no policy is passed over", () => {
	expect(
		policiesIn({ notice, DAY: "2026-01-01", none: null, read: () => notice }),
	).toEqual([notice]);
});

test("the privacy page's words, the periods in them too, change only together with the day it says it was changed", () => {
	const shown = registry
		.find(({ name }) => name === "privacy")
		?.versions.map(({ from, hash }) => ({ from, hash }));
	expect(shown).toEqual([
		{
			from: "2027-01-01",
			hash: "3bb47b95b7c5dc64f2f1518461dd496fb19c9197e0d33c598229ada22e4330ab",
		},
	]);
});
