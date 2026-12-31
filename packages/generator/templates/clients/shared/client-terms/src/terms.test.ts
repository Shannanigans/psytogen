import { createTRPCUntypedClient } from "@trpc/client";
import { expect, onTestFinished, test, vi } from "vitest";

// This comment keeps the import below a chunk of its own, so the order holds
// whatever the project's name sorts as.

import { urls } from "@{{name}}/backend/paths/{{client}}";
import {
	askAnew,
	askedAt,
	markShown,
	nextOf,
	onwards,
	POLICIES_OWED,
	takenIn,
	takenTo,
} from "./terms.ts";
import { linksFor } from "./trpc.ts";

const below = (path: string): string =>
	`${urls.home().replace(/\/$/, "")}/${path}`;

const refusal = (refused?: string) => ({
	error: {
		message: "refused",
		code: -32603,
		data: { code: "FORBIDDEN", httpStatus: 403, refused },
	},
});

async function called(refused: string | undefined, from: string) {
	const [pathname = "", query] = from.split("?");
	return new Promise<string>((settle) => {
		const replace = (to: string | URL) => settle(`taken to ${to}`);
		const search = query === undefined ? "" : `?${query}`;
		Object.assign(globalThis, {
			window: { location: { pathname, search, replace } },
		});
		createTRPCUntypedClient({
			links: linksFor({
				fetch: async () =>
					new Response(JSON.stringify([refusal(refused)]), {
						status: 403,
						headers: { "content-type": "application/json" },
					}),
			}),
		})
			.query("probe.read", {})
			.then(
				() => settle("answered"),
				() => settle("refused"),
			);
	}).finally(() => Reflect.deleteProperty(globalThis, "window"));
}

test("a call refused for terms owed takes the browser to the page that asks, and only such a one", async () => {
	const from = `${urls.home()}?a=1`;
	expect(await called(POLICIES_OWED, from)).toBe(`taken to ${askedAt(from)}`);
	expect(await called(undefined, from)).toBe("refused");
});

test("the page that asks is not taken to itself", async () => {
	expect(await called(POLICIES_OWED, urls.accept())).toBe("refused");
});

test("whoever is stopped is taken there from any page but itself, and nobody else is", () => {
	const at = { pathname: urls.home(), search: "" };
	expect(takenTo(true, at)).toBe(askedAt(urls.home()));
	expect(takenTo(false, at)).toBeUndefined();
	expect(takenTo(true, { ...at, pathname: urls.accept() })).toBeUndefined();
});

test("whoever owes a consent alone is taken there once a sign-in, and whoever is stopped every time", () => {
	const at = { pathname: urls.home(), search: "" };
	const there = askedAt(urls.home());
	const consent = { stopped: false, owed: [{}] };
	const page = { cookie: "" };
	vi.stubGlobal("document", page);
	onTestFinished(() => void vi.unstubAllGlobals());
	expect(takenIn(consent, at, "theme=dark")).toBe(there);
	markShown();
	expect(page.cookie).not.toMatch(/Max-Age|Expires/);
	const cookies = `theme=dark; ${page.cookie.split("; ")[0]}`;
	expect(takenIn(consent, at, cookies)).toBeUndefined();
	expect(takenIn({ ...consent, stopped: true }, at, cookies)).toBe(there);
	expect(takenIn({ ...consent, stopped: true }, at, null)).toBe(there);
	expect(takenIn(consent, at, null)).toBeUndefined();
	expect(takenIn({ stopped: false, owed: [] }, at, "")).toBeUndefined();
});

test("a sign-in and a sign-out have the consent asked anew, and no other call of the library's", () => {
	const page = { cookie: "" };
	vi.stubGlobal("document", page);
	onTestFinished(() => void vi.unstubAllGlobals());
	const answered = (path: string) =>
		askAnew({ request: { url: new URL(`http://127.0.0.1/api/auth${path}`) } });
	answered("/get-session");
	expect(page.cookie).toBe("");
	for (const path of ["/sign-in/email", "/sign-up/email", "/sign-out"]) {
		page.cookie = "";
		answered(path);
		expect(page.cookie).toMatch(/^consent_asked=1; Max-Age=0; Path=\/;/);
	}
});

test("whoever owes nothing is sent on, and whoever owes something stays", () => {
	const query = new URLSearchParams({ next: below("somewhere") });
	expect(onwards([], query)).toBe(below("somewhere"));
	expect(onwards([{}], query)).toBeUndefined();
});

test("it goes on to where they were, and to no other site, nor out of this client", () => {
	const next = (from: string) =>
		nextOf(new URL(askedAt(from), "http://127.0.0.1").searchParams);
	for (const from of [urls.home(), below("order/one?a=1&b=2")]) {
		expect(next(from)).toBe(from);
	}
	for (const from of [
		"",
		"https://example.com/",
		"//example.com/",
		"/\\example.com/",
		"/\t/example.com/",
		"/.//example.com/",
		"/%2e//example.com/",
		below("..//example.com/"),
		below("%2e%2e//example.com/"),
		"javascript:alert(1)",
		"%2F%2Fexample.com/",
		urls.accept(),
		askedAt(urls.home()),
		...(urls.home() === "/" ? [] : ["/", "/other", `${urls.home()}other`]),
	]) {
		expect(next(from), from).toBe(urls.home());
	}
});
