import { expect, test } from "vitest";
import { urls } from "./{{client}}.ts";

test("every page's path", () => {
	expect(urls.home()).toBe("{{home}}");
	expect(urls.signIn()).toBe("{{signIn}}");
	expect(urls.signUp()).toBe("{{signUp}}");
	expect(urls.verifyEmail()).toBe("{{verifyEmail}}");
	expect(urls.resetPassword()).toBe("{{resetPassword}}");
	// psytogen:page-urls
});
