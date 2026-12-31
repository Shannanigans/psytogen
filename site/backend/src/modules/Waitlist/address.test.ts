import { expect, test } from "vitest";
import { normalise } from "./address.ts";
import { entityId } from "./facts.ts";

test("capitals and surrounding spaces give one address", () => {
	const typed = [
		"ada@example.org",
		"Ada@Example.org",
		"ADA@EXAMPLE.ORG",
		"  ada@example.org ",
		"\tAda@Example.org\n",
	];
	expect(new Set(typed.map(normalise))).toEqual(new Set(["ada@example.org"]));
	expect(new Set(typed.map((email) => entityId(normalise(email))))).toEqual(
		new Set(["Waitlist:ada@example.org"]),
	);
});

test("two addresses stay two", () => {
	expect(normalise("ada@example.org")).not.toBe(normalise("bob@example.org"));
});
