import { expect, test } from "vitest";
import { sourceHref } from "./source.ts";

test("under a base, a file's address is its path appended, one slash between", () => {
	expect(sourceHref("packages/cli/reference/commands/map.md", "/files")).toBe(
		"/files/packages/cli/reference/commands/map.md",
	);
	expect(sourceHref("/packages/cli/reference/commands/map.md", "/files/")).toBe(
		"/files/packages/cli/reference/commands/map.md",
	);
});
