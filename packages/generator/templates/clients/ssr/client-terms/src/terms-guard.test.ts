import { urls } from "@{{name}}/backend/paths/{{client}}";
import {
	createStaticHandler,
	type LoaderFunctionArgs,
	RouterContextProvider,
} from "react-router";
import { expect, test } from "vitest";
import { middleware } from "./components/AuthRequiredRoute.tsx";
import { type Caller, callerContext, sessionContext } from "./context.ts";
import { loader as acceptLoader } from "./pages/AcceptPage.tsx";
import { askedAt } from "./terms.ts";

type Owed = Awaited<ReturnType<Caller["acceptance"]["owed"]>>;

const answer = (asks?: "acceptance" | "consent"): Owed => ({
	owed:
		asks === undefined
			? []
			: [{ policy: "terms", asks, version: 1, again: false }],
	stopped: asks === "acceptance",
	policies: [],
});

function contextOf(owed: Owed): RouterContextProvider {
	const context = new RouterContextProvider();
	context.set(sessionContext, { user: { id: "1", role: null } });
	context.set(callerContext, {
		acceptance: { owed: async () => owed },
	} as unknown as Caller);
	return context;
}

async function asked(path: string, owed: Owed, cookie?: string) {
	let loaded = false;
	const page = { id: "page", path: "*" };
	const loader = () => {
		loaded = true;
		return null;
	};
	const handler = createStaticHandler([
		{ id: "guard", middleware, children: [{ ...page, loader }] },
	]);
	const request = new Request(`http://127.0.0.1:3000${path}`, {
		headers: cookie === undefined ? {} : { cookie },
	});
	const response = (await handler.query(request, {
		requestContext: contextOf(owed),
		generateMiddlewareResponse: async (query) => {
			await query(request);
			return new Response(null, { status: 204 });
		},
	})) as Response;
	return { to: response.headers.get("location"), loaded };
}

test("whoever owes terms is sent to the page that asks before any loader runs", async () => {
	const path = "/somewhere?a=1";
	expect(await asked(path, answer("acceptance"))).toEqual({
		to: askedAt(path),
		loaded: false,
	});
	expect(await asked(path, answer())).toEqual({ to: null, loaded: true });
});

test("whoever owes a consent alone is sent there until the page has been shown, and a key's request never", async () => {
	const owed = answer("consent");
	expect(await asked("/somewhere", owed, "theme=dark")).toEqual({
		to: askedAt("/somewhere"),
		loaded: false,
	});
	for (const cookie of ["theme=dark; consent_asked=1", undefined]) {
		expect(await asked("/other", owed, cookie)).toEqual({
			to: null,
			loaded: true,
		});
	}
});

test("the page that asks is not sent to itself", async () => {
	expect(await asked(urls.accept(), answer("acceptance"))).toEqual({
		to: null,
		loaded: true,
	});
});

test("the page that asks sends on whoever owes nothing", async () => {
	const load = (owed: Owed) =>
		acceptLoader({
			context: contextOf(owed),
			request: new Request(`http://127.0.0.1:3000${askedAt("/somewhere")}`),
		} as unknown as LoaderFunctionArgs).catch((thrown: unknown) => thrown);
	const { owed } = answer("acceptance");
	expect(await load(answer("acceptance"))).toEqual(owed);
	const sent = (await load(answer())) as Response;
	expect(sent.headers.get("location")).toBe("/somewhere");
});
