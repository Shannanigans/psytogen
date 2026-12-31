import { urls } from "@{{name}}/backend/paths/{{client}}";
import { renderToString } from "react-dom/server";
import {
	createRoutesStub,
	createStaticHandler,
	RouterContextProvider,
} from "react-router";
import { expect, test, vi } from "vitest";
import {
	middleware as guard,
	loader as guardLoader,
} from "./components/AuthRequiredRoute.tsx";
import {
	type Caller,
	callerContext,
	type Session,
	sessionContext,
} from "./context.ts";
import { handleError, keepErrorsPrivate } from "./entry.server.tsx";
import HomePage, {
	loader as home,
	headers as homeHeaders,
} from "./pages/HomePage.tsx";
import SignInPage from "./pages/SignInPage.tsx";
// psytogen:page-imports
import { PRIVATE } from "./seo/site.ts";

const ada: Session = { user: { id: "1", role: null } };

function contextOf(session: Session): RouterContextProvider {
	const context = new RouterContextProvider();
	context.set(sessionContext, session);
	context.set(callerContext, {
		auth: {
			me: async () => (session === null ? "" : "ada@example.com"),
		},
		// psytogen:callers
	} as unknown as Caller);
	return context;
}

function args(session: Session) {
	return {
		request: new Request("http://127.0.0.1:3000/"),
		params: {},
		context: contextOf(session),
		unstable_pattern: "/",
	} as unknown as Parameters<typeof home>[0];
}

test("the sign-in page is open to anyone", () => {
	const Stub = createRoutesStub([
		{ path: urls.signIn(), Component: SignInPage },
	]);
	expect(renderToString(<Stub initialEntries={[urls.signIn()]} />)).toContain(
		"<h1>Sign in</h1>",
	);
});

test("the guard sends no session to sign-in before any loader", async () => {
	for (const names of [undefined, ["home"]]) {
		let loaded = 0;
		const handler = createStaticHandler([
			{
				id: "guard",
				path: "/",
				middleware: guard,
				loader: guardLoader,
				children: [
					{
						id: "home",
						index: true,
						loader: (each) => {
							loaded += 1;
							return home(each);
						},
					},
				],
			},
		]);
		const request = new Request("http://127.0.0.1:3000/");
		const asked = async (session: Session) =>
			(await handler.query(request, {
				requestContext: contextOf(session),
				...(names === undefined
					? {}
					: { filterMatchesToLoad: (match) => names.includes(match.route.id) }),
				generateMiddlewareResponse: async (query) => {
					await query(request);
					return new Response(null, { status: 204 });
				},
			})) as Response;
		const refused = await asked(null);
		expect(refused.status, String(names)).toBe(302);
		expect(refused.headers.get("location")).toBe(urls.signIn());
		expect(loaded).toBe(0);
		expect((await asked(ada)).status).toBe(204);
		expect(loaded).toBe(1);
	}
});

test("the home page reads the signed-in email through the caller", async () => {
	expect(await home(args(ada))).toEqual({ email: "ada@example.com" });
});

test("the home page renders its heading and the email", () => {
	const Stub = createRoutesStub([
		{ id: "home", path: "/", Component: HomePage, loader: () => null },
	]);
	const html = renderToString(
		<Stub
			initialEntries={["/"]}
			hydrationData={{ loaderData: { home: { email: "ada@example.com" } } }}
		/>,
	);
	expect(html).toContain("<h1>Home</h1>");
	expect(html).toContain("ada@example.com");
});

test("the home page, signed-in, is kept by no cache", () => {
	expect(homeHeaders()).toEqual({ "Cache-Control": PRIVATE });
});

test("handleError logs no 404, and any other error", () => {
	const logged = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		const request = {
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
		handleError(missing, request);
		expect(logged).not.toHaveBeenCalled();
		const failure = new Error("the loader failed");
		handleError(failure, request);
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
