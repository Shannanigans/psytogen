import { expect, it } from "vitest";
import { isName, keyed, nameIn } from "./separators.js";

const PARTS = [
	"",
	"a",
	"1",
	"-",
	"/",
	"#",
	"%",
	"%2F",
	" ",
	"é",
	"🙂",
	"\n",
	"\0",
	"\ud83d",
];
const KEYS = [
	undefined,
	...new Set([
		...PARTS.flatMap((a) => PARTS.flatMap((b) => PARTS.map((c) => a + b + c))),
		String(-1),
		String(1.5),
		"x".repeat(10_000),
	]),
];

it("no two names and keys are written alike, none as a tool's run, and the name is read back from each", () => {
	const written = ["due", "duea", "e"].flatMap((name) =>
		KEYS.map((key) => ({ name, step: keyed(name, key) })),
	);
	expect(new Set(written.map(({ step }) => step)).size).toBe(written.length);
	for (const { name, step } of written) {
		expect(/[/#\0]/.test(step)).toBe(false);
		expect(step.isWellFormed()).toBe(true);
		expect(nameIn(step)).toBe(name);
		expect(nameIn(`${step}/look#2`)).toBe(name);
	}
});

it("a name is letters alone, one of a near alphabet, a space, a number and nothing being none", () => {
	for (const name of ["due", "followUp", "Z"]) expect(isName(name)).toBe(true);
	for (const none of [
		"",
		"due 1",
		"due1",
		"due-1",
		"é",
		"\u212a",
		"a\n",
		"🙂",
		1,
	])
		expect(isName(none)).toBe(false);
});
