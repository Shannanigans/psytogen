import { urls } from "@site/backend/paths/web";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { expect, test, vi } from "vitest";
import { handleDataRequest } from "./entry.server.tsx";
import { ErrorBoundary, headers } from "./root.tsx";
import { CACHE, PRIVATE } from "./seo/site.ts";

vi.mock("virtual:site-tokens.css", () => ({}));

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

test("a refused page shows the refusal's own words, and no other failure's", () => {
	const refused = {
		status: 429,
		statusText: "Too Many Requests",
		internal: false,
		data: { message: "too many requests; next: try again in 9 seconds" },
	};
	const html = shown(refused);
	expect(html).toContain("<h1>This page could not be shown</h1>");
	expect(html).not.toMatch(/429|Too Many Requests/);
	expect(html).toContain("try again in 9 seconds");
	const gone = shown({ ...refused, status: 404, statusText: "Not Found" });
	expect(gone).toContain("try again in 9 seconds");
	expect(gone).not.toMatch(/404|Not Found/);
	const data = 'Error: No route matches URL "/nothing-here"';
	const missing = shown({ ...refused, status: 404, internal: true, data });
	expect(missing).not.toMatch(/404|Not Found|nothing-here/);
	expect(shown(new Error("a host"))).not.toContain("a host");
});

test("a page not found and a page that failed are pages of the site, each with its title, what happened and links on", () => {
	const missing = {
		status: 404,
		statusText: "Not Found",
		internal: true,
		data: "",
	};
	for (const [error, title, heading, links] of [
		[
			missing,
			"Psytogen: no page at this address",
			"There is no page at this address",
			[urls.home(), urls.docs()],
		],
		[
			new Error("a host"),
			"Psytogen: this page could not be shown",
			"This page could not be shown",
			["/from-here?a=1", urls.home()],
		],
	] as const) {
		const html = shown(error);
		expect(html).toContain(`<title>${title}</title>`);
		expect(html).toMatch(
			new RegExp(
				`<section class="wrap intro"><h1>${heading}</h1><p[^>]*>.+</p>`,
			),
		);
		expect(
			[...html.matchAll(/href="([^"]*)"/g)].map(([, href]) => href),
		).toEqual(links);
	}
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
