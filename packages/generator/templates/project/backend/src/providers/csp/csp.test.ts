// Written out, never read from `csp.ts`: a default changed by accident fails here.

import { expect, test } from "vitest";
import { contentSecurityPolicy } from "./csp.ts";

test("the policy: the server's own origin alone, style attributes admitted, no object or embed, no base, forms to itself, never framed", () => {
	expect(contentSecurityPolicy()).toBe(
		"default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
	);
});

test("a nonce or digests admit a page's inline scripts and styles, and nothing else", () => {
	expect(contentSecurityPolicy({ nonce: "abc" })).toBe(
		"default-src 'self'; script-src 'self' 'nonce-abc'; style-src 'self' 'nonce-abc'; style-src-attr 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
	);
	expect(contentSecurityPolicy({ hashes: ["sha256-a", "sha256-b"] })).toBe(
		"default-src 'self'; script-src 'self' 'sha256-a' 'sha256-b'; style-src 'self' 'sha256-a' 'sha256-b'; style-src-attr 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
	);
});
