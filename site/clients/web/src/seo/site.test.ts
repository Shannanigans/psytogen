import { expect, test } from "vitest";
import {
	CACHE,
	headersFor,
	ORIGIN,
	PRIVATE,
	pageMeta,
	shareable,
} from "./site.ts";

test("a page's meta: its title, description and canonical link, the path under the origin", () => {
	const meta = pageMeta("Order", "The order page.");
	expect(meta({ location: { pathname: "/orders/o-1", search: "" } })).toEqual([
		{ title: "Order" },
		{ name: "description", content: "The order page." },
		{ tagName: "link", rel: "canonical", href: `${ORIGIN}/orders/o-1` },
	]);
});

test("a trailing slash is dropped from the canonical link, but the root's", () => {
	const canonical = (pathname: string) =>
		pageMeta("x", "y")({ location: { pathname, search: "" } }).at(2);
	expect(canonical("/info/")).toHaveProperty("href", `${ORIGIN}/info`);
	expect(canonical("/")).toHaveProperty("href", `${ORIGIN}/`);
});

test("a search (a query string) is noindex, its canonical link the plain path", () => {
	const meta = pageMeta("Orders", "Every order.");
	const tags = meta({ location: { pathname: "/orders", search: "?q=x" } });
	expect(tags).toContainEqual({ name: "robots", content: "noindex" });
	expect(tags).toContainEqual({
		tagName: "link",
		rel: "canonical",
		href: `${ORIGIN}/orders`,
	});
});

test("a public page is cached as CACHE says; a guarded one is kept by no cache", () => {
	expect(headersFor("anyone")()).toEqual({ "Cache-Control": CACHE });
	expect(headersFor("signed-in")()).toEqual({ "Cache-Control": PRIVATE });
});

test("shareable: a shared cache may keep an answer unless it says private or no-store, in any case", () => {
	for (const kept of [
		"public, s-maxage=300, stale-while-revalidate=86400",
		"Public, S-MAXAGE=0",
		"no-cache, public",
		"max-age=60",
		'private="set-cookie"',
		null,
	]) {
		expect(shareable(kept), String(kept)).toBe(true);
	}
	for (const refused of [
		"private, no-store",
		"no-store",
		"PRIVATE",
		"public, no-store",
	]) {
		expect(shareable(refused), refused).toBe(false);
	}
});
