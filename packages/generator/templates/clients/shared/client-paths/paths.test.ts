import { expect, test } from "vitest";
import { urls } from "./{{client}}.ts";

test("every page's path", () => {
	expect(urls.home()).toBe("{{home}}");
	// psytogen:page-urls
});
