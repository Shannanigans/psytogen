import { readFileSync } from "node:fs";
import { urls } from "@site/backend/paths/web";
import type { ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { expect, test, vi } from "vitest";
import { handleError, keepErrorsPrivate } from "./entry.server.tsx";
import * as ConfirmRoute from "./pages/ConfirmPage.tsx";
import * as DocagentsRoute from "./pages/DocagentsPage.tsx";
import * as DocbackupsRoute from "./pages/DocbackupsPage.tsx";
import * as DocchangingRoute from "./pages/DocchangingPage.tsx";
import * as DocdeployingRoute from "./pages/DocdeployingPage.tsx";
import * as DocevalsRoute from "./pages/DocevalsPage.tsx";
import * as DoceventsRoute from "./pages/DoceventsPage.tsx";
import * as DocflowsRoute from "./pages/DocflowsPage.tsx";
import * as DocguaranteesRoute from "./pages/DocguaranteesPage.tsx";
import * as DoclifecycleRoute from "./pages/DoclifecyclePage.tsx";
import * as DocmodelsRoute from "./pages/DocmodelsPage.tsx";
import * as DocpersonalRoute from "./pages/DocpersonalPage.tsx";
import * as DocreadmodelRoute from "./pages/DocreadmodelPage.tsx";
import * as DocrootRoute from "./pages/DocrootPage.tsx";
import * as DocsigninRoute from "./pages/DocsigninPage.tsx";
import * as DocsRoute from "./pages/DocsPage.tsx";
import * as DocthreadsRoute from "./pages/DocthreadsPage.tsx";
import * as DocvocabRoute from "./pages/DocvocabPage.tsx";
import * as DocwaitsRoute from "./pages/DocwaitsPage.tsx";
import * as DocwatchingRoute from "./pages/DocwatchingPage.tsx";
import * as FutureRoute from "./pages/FuturePage.tsx";
import * as GivesRoute from "./pages/GivesPage.tsx";
import * as HarnessRoute from "./pages/HarnessPage.tsx";
import HomePage, {
	headers as homeHeaders,
	meta as homeMeta,
} from "./pages/HomePage.tsx";
import * as LeaveRoute from "./pages/LeavePage.tsx";
import * as MailinglistRoute from "./pages/MailinglistPage.tsx";
import * as ObservatoryRoute from "./pages/ObservatoryPage.tsx";
import * as PrivacyRoute from "./pages/PrivacyPage.tsx";
import * as ReadingRoute from "./pages/ReadingPage.tsx";
import * as StartRoute from "./pages/StartPage.tsx";
import * as YoursRoute from "./pages/YoursPage.tsx";
// psytogen:page-imports
import { EXPERIMENTAL, Layout } from "./root.tsx";
import routes from "./routes.ts";
import { PRIVATE } from "./seo/site.ts";
import { THEME_SCRIPT } from "./Theme.tsx";
import { siteTokensCss } from "./tokens.ts";

const PAGES: Readonly<Record<string, ComponentType>> = {
	[urls.home()]: HomePage,
	[urls.harness()]: HarnessRoute.default,
	[urls.mailinglist()]: MailinglistRoute.default,
	[urls.confirm()]: ConfirmRoute.default,
	[urls.leave()]: LeaveRoute.default,
	[urls.observatory()]: ObservatoryRoute.default,
	[urls.future()]: FutureRoute.default,
	[urls.docs()]: DocsRoute.default,
	[urls.docroot()]: DocrootRoute.default,
	[urls.docevents()]: DoceventsRoute.default,
	[urls.docreadmodel()]: DocreadmodelRoute.default,
	[urls.docflows()]: DocflowsRoute.default,
	[urls.docwaits()]: DocwaitsRoute.default,
	[urls.docagents()]: DocagentsRoute.default,
	[urls.docthreads()]: DocthreadsRoute.default,
	[urls.docevals()]: DocevalsRoute.default,
	[urls.docmodels()]: DocmodelsRoute.default,
	[urls.docvocab()]: DocvocabRoute.default,
	[urls.docchanging()]: DocchangingRoute.default,
	[urls.docsignin()]: DocsigninRoute.default,
	[urls.docpersonal()]: DocpersonalRoute.default,
	[urls.docdeploying()]: DocdeployingRoute.default,
	[urls.docbackups()]: DocbackupsRoute.default,
	[urls.docwatching()]: DocwatchingRoute.default,
	[urls.doclifecycle()]: DoclifecycleRoute.default,
	[urls.docguarantees()]: DocguaranteesRoute.default,
	[urls.privacy()]: PrivacyRoute.default,
	[urls.gives()]: GivesRoute.default,
	[urls.reading()]: ReadingRoute.default,
	[urls.yours()]: YoursRoute.default,
	[urls.start()]: StartRoute.default,
};

const PRIVACY = {
	version: 1,
	from: "2027-01-01",
	text: readFileSync(
		new URL(
			"../../../backend/src/modules/Policies/policies/privacy/1.md",
			import.meta.url,
		),
		"utf8",
	),
};

/** React warns that the stub router gives the client's entry no address. */
const STUB_WARNING = /^An empty string \(""\) was passed to the %s attribute/;

function inLayout(path: string, Page: ComponentType): string {
	const Stub = createRoutesStub([
		{
			id: "page",
			path,
			loader: () => PRIVACY,
			Component: () => (
				<Layout>
					<Page />
				</Layout>
			),
		},
	]);
	const errors = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		const html = renderToString(
			<Stub
				initialEntries={[path]}
				hydrationData={{ loaderData: { page: PRIVACY } }}
			/>,
		);
		for (const [message, attribute] of errors.mock.calls) {
			expect(String(message)).toMatch(STUB_WARNING);
			expect(attribute).toBe("href");
		}
		return html;
	} finally {
		errors.mockRestore();
	}
}

test("every page routes.ts routes is in this test's table", () => {
	const paths = routes.map(({ path }) => path);
	expect(paths.toSorted()).toEqual(Object.keys(PAGES).toSorted());
});

test.each(Object.entries(PAGES))(
	"%s says once, in the layout, that Psytogen is experimental",
	(path, Page) => {
		const html = inLayout(path, Page);
		expect(html).toContain("<main");
		expect(html.split(EXPERIMENTAL)).toHaveLength(2);
	},
);

test.each(Object.entries(PAGES))(
	"%s names a chosen theme in its head, once, then holds both themes' colours, before its body",
	(path, Page) => {
		const html = inLayout(path, Page);
		const script = `<script>${THEME_SCRIPT}</script>`;
		expect(html.split(script)).toHaveLength(2);
		const [head = ""] = html.split("</head>");
		const colours = head.replaceAll("&quot;", '"').indexOf(siteTokensCss());
		expect(colours).toBeGreaterThan(head.indexOf(script));
		expect(head.indexOf(script)).toBeGreaterThan(0);
	},
);

test("the home page renders its heading", () => {
	const Stub = createRoutesStub([{ path: urls.home(), Component: HomePage }]);
	expect(renderToString(<Stub initialEntries={[urls.home()]} />)).toContain(
		"<h1><span>Agents get harnesses, </span><span>engineers get observatories.</span></h1>",
	);
});

test("the home page's meta", () => {
	const location = { pathname: "/", search: "" };
	expect(homeMeta({ location })).toContainEqual({
		title: "Psytogen: harnesses for agents, observatories for engineers",
	});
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
	keepErrorsPrivate(500, set);
	expect(set.get("Cache-Control")).toBe(PRIVATE);
});
test("the harness page renders its heading", () => {
	const Component = HarnessRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>Harness: coding agents</h1>");
});

test("the harness page's meta and headers", () => {
	const location = { pathname: "/", search: "" };
	const tags = HarnessRoute.meta({ location });
	expect(tags).toContainEqual({
		title: "Psytogen: the harness, tools for agents",
	});
});
test("the observatory page renders its heading", () => {
	const Component = ObservatoryRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>Observatory: engineer</h1>");
});

test("the observatory page's meta and headers", () => {
	const location = { pathname: "/", search: "" };
	const tags = ObservatoryRoute.meta({ location });
	expect(tags).toContainEqual({
		title: "Psytogen: the observatory, tools for engineers",
	});
});
test("the future page renders its heading", () => {
	const Component = FutureRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>What comes next</h1>");
});

test("the future page's meta and headers", () => {
	const location = { pathname: "/", search: "" };
	const tags = FutureRoute.meta({ location });
	expect(tags).toContainEqual({ title: "Psytogen: future" });
});
test("the documentation's first page renders its heading", () => {
	const Component = DocsRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>Features supported</h1>");
});

test("the documentation's first page's meta", () => {
	const location = { pathname: "/", search: "" };
	const tags = DocsRoute.meta({ location });
	expect(tags).toContainEqual({ title: "Psytogen: features supported" });
});
test("the event store page renders its heading", () => {
	const Component = DoceventsRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>The event store</h1>");
});

test("the event store page's meta", () => {
	const location = { pathname: "/", search: "" };
	const tags = DoceventsRoute.meta({ location });
	expect(tags).toContainEqual({ title: "Psytogen: the event store" });
});
test("the read models page renders its heading", () => {
	const Component = DocreadmodelRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>Read models</h1>");
});

test("the read models page's meta", () => {
	const location = { pathname: "/", search: "" };
	const tags = DocreadmodelRoute.meta({ location });
	expect(tags).toContainEqual({ title: "Psytogen: read models" });
});
test("the durable flows page renders its heading", () => {
	const Component = DocflowsRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>Writing a flow</h1>");
});

test("the durable flows page's meta", () => {
	const location = { pathname: "/", search: "" };
	const tags = DocflowsRoute.meta({ location });
	expect(tags).toContainEqual({ title: "Psytogen: writing a flow" });
});
test("the waits page renders its heading", () => {
	const Component = DocwaitsRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>Time and messages</h1>");
});

test("the waits page's meta", () => {
	const location = { pathname: "/", search: "" };
	const tags = DocwaitsRoute.meta({ location });
	expect(tags).toContainEqual({ title: "Psytogen: time and messages" });
});
test("the agents and delegates page renders its heading", () => {
	const Component = DocagentsRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>Agents and delegates</h1>");
});

test("the agents and delegates page's meta", () => {
	const location = { pathname: "/", search: "" };
	const tags = DocagentsRoute.meta({ location });
	expect(tags).toContainEqual({ title: "Psytogen: agents and delegates" });
});
test("the threads page renders its heading", () => {
	const Component = DocthreadsRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain(
		"<h1>Child flows and long histories</h1>",
	);
});

test("the threads page's meta", () => {
	const location = { pathname: "/", search: "" };
	const tags = DocthreadsRoute.meta({ location });
	expect(tags).toContainEqual({
		title: "Psytogen: child flows and long histories",
	});
});
test("the evals page renders its heading", () => {
	const Component = DocevalsRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>Evals</h1>");
});

test("the evals page's meta", () => {
	const location = { pathname: "/", search: "" };
	const tags = DocevalsRoute.meta({ location });
	expect(tags).toContainEqual({ title: "Psytogen: evals" });
});
test("the models page renders its heading", () => {
	const Component = DocmodelsRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>Models</h1>");
});

test("the models page's meta", () => {
	const location = { pathname: "/", search: "" };
	const tags = DocmodelsRoute.meta({ location });
	expect(tags).toContainEqual({ title: "Psytogen: models" });
});
test("the vocabulary page renders its heading", () => {
	const Component = DocvocabRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>Vocabulary</h1>");
});

test("the vocabulary page's meta", () => {
	const location = { pathname: "/", search: "" };
	const tags = DocvocabRoute.meta({ location });
	expect(tags).toContainEqual({ title: "Psytogen: vocabulary" });
});
test("the docchanging page renders its heading", () => {
	const Component = DocchangingRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>Flow migration</h1>");
});

test("the docchanging page's meta and headers", () => {
	const location = { pathname: "/", search: "" };
	const tags = DocchangingRoute.meta({ location });
	expect(tags).toContainEqual({ title: "Psytogen: flow migration" });
});
test("the docsignin page renders its heading", () => {
	const Component = DocsigninRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>Auth</h1>");
});

test("the docsignin page's meta and headers", () => {
	const location = { pathname: "/", search: "" };
	const tags = DocsigninRoute.meta({ location });
	expect(tags).toContainEqual({ title: "Psytogen: auth" });
});
test("the docpersonal page renders its heading", () => {
	const Component = DocpersonalRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>GDPR support</h1>");
});

test("the docpersonal page's meta and headers", () => {
	const location = { pathname: "/", search: "" };
	const tags = DocpersonalRoute.meta({ location });
	expect(tags).toContainEqual({ title: "Psytogen: GDPR support" });
});
test("the docdeploying page renders its heading", () => {
	const Component = DocdeployingRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>Deployment</h1>");
});

test("the docdeploying page's meta and headers", () => {
	const location = { pathname: "/", search: "" };
	const tags = DocdeployingRoute.meta({ location });
	expect(tags).toContainEqual({ title: "Psytogen: deployment" });
});
test("the docbackups page renders its heading", () => {
	const Component = DocbackupsRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>Backups</h1>");
});

test("the docbackups page's meta and headers", () => {
	const location = { pathname: "/", search: "" };
	const tags = DocbackupsRoute.meta({ location });
	expect(tags).toContainEqual({ title: "Psytogen: backups" });
});
test("the docwatching page renders its heading", () => {
	const Component = DocwatchingRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>Telemetry</h1>");
});

test("the docwatching page's meta and headers", () => {
	const location = { pathname: "/", search: "" };
	const tags = DocwatchingRoute.meta({ location });
	expect(tags).toContainEqual({
		title: "Psytogen: telemetry",
	});
});
test("the privacy page shows every paragraph and heading of its policy, its day and its links", () => {
	const html = inLayout(urls.privacy(), PrivacyRoute.default);
	expect(html).toContain("<h1>What this site keeps about you</h1>");
	expect(html).toContain(">1 January 2027</time>");
	expect(html).toContain('<a href="mailto:privacy@psytogen.com">');
	expect(html).toContain('<a href="https://railway.com/legal/privacy">');
	const main = html
		.slice(html.indexOf("<main"), html.indexOf("</main>"))
		.replace(/<[^>]+>/g, "")
		.replaceAll("&#x27;", "'");
	const blocks = PRIVACY.text.trim().split(/\n\n/);
	expect(blocks.length).toBeGreaterThan(1);
	for (const each of blocks)
		expect(main).toContain(
			each.replace(/^## /, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"),
		);
});

test("the privacy page's meta and headers", () => {
	const location = { pathname: "/", search: "" };
	const tags = PrivacyRoute.meta({ location });
	expect(tags).toContainEqual({
		title: "Psytogen: what this site keeps about you",
	});
	expect(PrivacyRoute.headers()["Cache-Control"]).not.toContain("stale");
});
test("the gives page renders its heading", () => {
	const Component = GivesRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>Consolidation benefits</h1>");
});

test("the gives page's meta and headers", () => {
	const location = { pathname: "/", search: "" };
	const tags = GivesRoute.meta({ location });
	expect(tags).toContainEqual({ title: "Psytogen: consolidation benefits" });
});
test("the reading page renders its heading", () => {
	const Component = ReadingRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain(
		"<h1>Reading what an agent wrote</h1>",
	);
});

test("the reading page's meta and headers", () => {
	const location = { pathname: "/", search: "" };
	const tags = ReadingRoute.meta({ location });
	expect(tags).toContainEqual({
		title: "Psytogen: reading what an agent wrote",
	});
});
test("the yours page renders its heading", () => {
	const Component = YoursRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain(
		"<h1>What is fixed and what is yours</h1>",
	);
});

test("the yours page's meta and headers", () => {
	const location = { pathname: "/", search: "" };
	const tags = YoursRoute.meta({ location });
	expect(tags).toContainEqual({
		title: "Psytogen: what is fixed and what is yours",
	});
});
test("the start page renders its heading", () => {
	const Component = StartRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>Start a project</h1>");
});

test("the start page's meta and headers", () => {
	const location = { pathname: "/", search: "" };
	const tags = StartRoute.meta({ location });
	expect(tags).toContainEqual({ title: "Psytogen: start a project" });
});
test("the docroot page renders its heading", () => {
	const Component = DocrootRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain('<h1 class="unseen">Root</h1>');
});

test("the docroot page's meta and headers", () => {
	const location = { pathname: "/", search: "" };
	const tags = DocrootRoute.meta({ location });
	expect(tags).toContainEqual({
		title: "Psytogen: every command and the files it writes",
	});
});
test("the doclifecycle page renders its heading", () => {
	const Component = DoclifecycleRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>The states of a flow</h1>");
});

test("the doclifecycle page's meta and headers", () => {
	const location = { pathname: "/", search: "" };
	const tags = DoclifecycleRoute.meta({ location });
	expect(tags).toContainEqual({ title: "Psytogen: the states of a flow" });
});
test("the docguarantees page renders its heading", () => {
	const Component = DocguaranteesRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>What is guaranteed</h1>");
});

test("the docguarantees page's meta and headers", () => {
	const location = { pathname: "/", search: "" };
	const tags = DocguaranteesRoute.meta({ location });
	expect(tags).toContainEqual({ title: "Psytogen: what is guaranteed" });
});
test("the mailinglist page renders its heading", () => {
	const Component = MailinglistRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain(
		">Get Psytogen&#x27;s news by email</h2>",
	);
});

test("the mailinglist page's meta and headers", () => {
	const location = { pathname: "/", search: "" };
	const tags = MailinglistRoute.meta({ location });
	expect(tags).toContainEqual({ title: "Psytogen: the mailing list" });
	expect(MailinglistRoute.headers()).toHaveProperty("Cache-Control");
});
test("the confirm page renders its heading", () => {
	const Component = ConfirmRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>Confirm your address</h1>");
});

test("the confirm page's meta and headers", () => {
	const location = { pathname: "/", search: "" };
	const tags = ConfirmRoute.meta({ location });
	expect(tags).toContainEqual({ title: "Psytogen: confirm your address" });
	expect(ConfirmRoute.headers()).toHaveProperty("Cache-Control");
});
test("the leave page renders its heading", () => {
	const Component = LeaveRoute.default;
	const Stub = createRoutesStub([{ path: "*", Component }]);
	expect(renderToString(<Stub />)).toContain("<h1>Take your address off</h1>");
});

test("the leave page's meta and headers", () => {
	const location = { pathname: "/", search: "" };
	const tags = LeaveRoute.meta({ location });
	expect(tags).toContainEqual({ title: "Psytogen: take your address off" });
	expect(LeaveRoute.headers()).toHaveProperty("Cache-Control");
});
// psytogen:page-tests
