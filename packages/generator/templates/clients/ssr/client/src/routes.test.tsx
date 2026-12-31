import { urls } from "@{{name}}/backend/paths/{{client}}";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { expect, test, vi } from "vitest";
import { handleError, keepErrorsPrivate } from "./entry.server.tsx";
import HomePage, { headers as homeHeaders } from "./pages/HomePage.tsx";
// psytogen:page-imports
import { PRIVATE } from "./seo/site.ts";

test("the home page renders its heading", () => {
	const Stub = createRoutesStub([{ path: urls.home(), Component: HomePage }]);
	expect(renderToString(<Stub initialEntries={[urls.home()]} />)).toContain(
		"<h1>Home</h1>",
	);
});

test("the home page, open to anyone, is kept by a shared cache", () => {
	expect(homeHeaders()).toHaveProperty("Cache-Control");
});

test("handleError logs no 404, and any other error", () => {
	const logged = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		const args = {
			request: new Request("http://127.0.0.1:3000/nothing-here"),
			params: {},
			context: {},
		} as unknown as Parameters<typeof handleError>[1];
		const missing = {
			status: 404,
			statusText: "Not Found",
			internal: true,
			data: 'Error: No route matches URL "/nothing-here"',
		};
		handleError(missing, args);
		expect(logged).not.toHaveBeenCalled();
		const failure = new Error("the loader failed");
		handleError(failure, args);
		expect(logged.mock.calls).toEqual([[failure]]);
	} finally {
		logged.mockRestore();
	}
});

test("an error answer is kept by no cache unless a route set one", () => {
	for (const status of [404, 410, 500]) {
		const headers = new Headers();
		keepErrorsPrivate(status, headers);
		expect(headers.get("Cache-Control")).toBe(PRIVATE);
	}
	const ok = new Headers();
	keepErrorsPrivate(200, ok);
	expect(ok.has("Cache-Control")).toBe(false);
	const set = new Headers({ "Cache-Control": "public, max-age=60" });
	keepErrorsPrivate(404, set);
	expect(set.get("Cache-Control")).toBe("public, max-age=60");
});
// psytogen:page-tests
