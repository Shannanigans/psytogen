import { existsSync } from "node:fs";
import { urls } from "@site/backend/paths/web";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { expect, test } from "vitest";
import { handleDataRequest } from "./entry.server.tsx";
import { Icons } from "./Icons.tsx";
import { refusalPage } from "./refusalPage.tsx";
import { ErrorBoundary, headers } from "./root.tsx";
import { CACHE, PRIVATE } from "./seo/site.ts";

function shown(error: unknown): string {
	const Stub = createRoutesStub([
		{ id: "page", path: "*", ErrorBoundary, loader: () => null },
	]);
	return renderToString(
		<Stub
			initialEntries={["/from-here?a=1"]}
			hydrationData={{ errors: { page: error }, loaderData: {} }}
		/>,
	).replaceAll("<!-- -->", "");
}

const refused = (status: number, data: unknown) => ({
	status,
	statusText: "The Server's Word",
	internal: false,
	data,
});

test("a page not shown says what happened and the wait, with ways on, and nothing of what the server said", () => {
	const wait = { message: "past the cap in app.ts; try again in 9 seconds" };
	for (const [error, heading, says, links] of [
		[
			refused(404, { message: "no row in app.ts" }),
			"There is no page at this address",
			"mistyped",
			[urls.home(), urls.docroot()],
		],
		[
			refused(429, JSON.stringify(wait)),
			"Too many requests",
			"Try again in 9 seconds.",
			["", urls.home()],
		],
		[
			refused(429, wait),
			"Too many requests",
			"Try again in 9 seconds.",
			["", urls.home()],
		],
		[
			new Error("a host in app.ts"),
			"This page could not be shown",
			"failed on the server",
			["", urls.home()],
		],
	] as const) {
		const html = shown(error);
		expect(html).toContain(`<title>Psytogen: ${heading.toLowerCase()}</title>`);
		expect(html).toContain(`<h1>${heading}</h1>`);
		expect(html).toContain(says);
		expect(html).not.toMatch(/app\.ts|Server's Word/);
		expect(
			[...html.matchAll(/href="([^"]*)"/g)].map(([, href]) => href),
		).toEqual(links);
	}
});

test("a refusal's page brings its style and asks for nothing else but its icons", () => {
	const html = refusalPage(429, 9);
	expect(html).toContain("Try again in 9 seconds.");
	expect(html).toMatch(/<style>:root/);
	expect(html).not.toMatch(/rel="stylesheet"|\ssrc=|@import|url\((?!#)/);
});

test("each icon a page links is a file the site serves", () => {
	const linked = [
		...renderToString(<Icons />).matchAll(/href="\/([^"]+)"/g),
	].map(([, file]) => file ?? "");
	expect(linked).toHaveLength(3);
	for (const file of linked)
		expect(
			existsSync(new URL(`../public/${file}`, import.meta.url)),
			file,
		).toBe(true);
});

test("a refused page's answer holds the refusal's wait, and any other none", () => {
	const args = {
		loaderHeaders: new Headers(),
		parentHeaders: new Headers(),
		actionHeaders: new Headers(),
	};
	const errorHeaders = new Headers({ "Retry-After": "9", "X-Other": "1" });
	expect(headers({ ...args, errorHeaders })).toEqual({ "Retry-After": "9" });
	expect(headers({ ...args, errorHeaders: undefined })).toEqual({});
});

test("a refused page's data is kept by no cache, whatever its page's headers say", () => {
	const kept = (status: number) =>
		handleDataRequest(
			new Response(null, { status, headers: { "Cache-Control": CACHE } }),
		).headers.get("Cache-Control");
	expect([200, 403, 429].map(kept)).toEqual([CACHE, PRIVATE, PRIVATE]);
});
