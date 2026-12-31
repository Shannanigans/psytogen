import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { expect, test } from "vitest";
import { handleDataRequest } from "./entry.server.tsx";
import { ErrorBoundary, headers } from "./root.tsx";
import { CACHE, PRIVATE } from "./seo/site.ts";

function shown(error: unknown): string {
	const Stub = createRoutesStub([
		{ id: "page", path: "*", ErrorBoundary, loader: () => null },
	]);
	return renderToString(
		<Stub hydrationData={{ errors: { page: error }, loaderData: {} }} />,
	).replaceAll("<!-- -->", "");
}

test("a refused page shows the refusal's status and words, and no other failure's words", () => {
	const refused = {
		status: 429,
		statusText: "Too Many Requests",
		internal: false,
		data: { message: "too many requests; next: try again in 9 seconds" },
	};
	const html = shown(refused);
	expect(html).toContain("<h1>429 Too Many Requests</h1>");
	expect(html).toContain("try again in 9 seconds");
	const data = 'Error: No route matches URL "/nothing-here"';
	const missing = shown({ ...refused, status: 404, internal: true, data });
	expect(missing).not.toContain("nothing-here");
	expect(shown(new Error("a host"))).not.toContain("a host");
});

test("a page not found and a page that failed each say what happened and link home", () => {
	const missing = {
		status: 404,
		statusText: "Not Found",
		internal: true,
		data: "",
	};
	for (const [error, heading, says] of [
		[missing, "Page not found", "No page is at this address."],
		[
			new Error("a host"),
			"Something went wrong",
			"This page could not be shown. Try again in a moment.",
		],
	] as const) {
		const html = shown(error);
		expect(html).toContain(`<h1>${heading}</h1>`);
		expect(html).toContain(says);
		expect(html).toContain('href="/"');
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
