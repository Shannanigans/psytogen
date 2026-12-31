import { expect, test } from "vitest";
import { requestUrl } from "./request.ts";

const TARGETS: ReadonlyArray<readonly [string, string, string | undefined]> = [
	["/order/1?x=2", "127.0.0.1:3000", "http://127.0.0.1:3000/order/1?x=2"],
	["//", "127.0.0.1:3000", "http://127.0.0.1:3000//"],
	[
		"//evil.example/about",
		"127.0.0.1:3000",
		"http://127.0.0.1:3000//evil.example/about",
	],
	["///evil.example", "127.0.0.1:3000", "http://127.0.0.1:3000///evil.example"],
	[
		"/\\evil.example/x",
		"127.0.0.1:3000",
		"http://127.0.0.1:3000//evil.example/x",
	],
	["/x", "EXAMPLE.COM:3000", "http://example.com:3000/x"],
	["/x", "[::1]:3000", "http://[::1]:3000/x"],
	["http://evil.example/about", "127.0.0.1:3000", undefined],
	["*", "127.0.0.1:3000", undefined],
	["evil.example/about", "127.0.0.1:3000", undefined],
	["/x", "", undefined],
	["/x", "evil.example/admin", undefined],
	["/x", "ada@evil.example", undefined],
	["/x", "two words", undefined],
	["/x", "[", undefined],
	["/x", "example.com:99999", undefined],
];

test("requestUrl: a request's path at the server's own scheme and host, never a host its path names; a target that is no path, or a host that is no host, none", () => {
	for (const [url, host, named] of TARGETS) {
		expect(
			requestUrl({ url, protocol: "http", host })?.href,
			`${url} at ${host}`,
		).toBe(named);
	}
});
