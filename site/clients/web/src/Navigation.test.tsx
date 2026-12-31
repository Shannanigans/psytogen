import { urls } from "@site/backend/paths/web";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { expect, test } from "vitest";
import { Navigation } from "./Navigation.tsx";

function linksAt(path: string) {
	const Stub = createRoutesStub([{ path: "*", Component: Navigation }]);
	const html = renderToString(<Stub initialEntries={[path]} />);
	const nav = html.slice(html.indexOf("<nav"), html.indexOf("</nav>"));
	return [...nav.matchAll(/<a ([^>]*)>([^<]*)<\/a>/g)].map(
		([, attributes = "", text]) => ({
			text,
			href: /href="([^"]*)"/.exec(attributes)?.[1],
			current: attributes.includes('aria-current="page"'),
		}),
	);
}

test.each([
	[urls.home(), "Psytogen"],
	[urls.start(), "Start"],
	[urls.harness(), "Harness"],
	[urls.observatory(), "Observatory"],
	[urls.docs(), "Docs"],
	[urls.future(), "Future"],
	[`${urls.harness()}/`, "Harness"],
	["/docs/threads", "Docs"],
	["/docs/threads/", "Docs"],
	[urls.docevents(), "Docs"],
	[`${urls.docs()}/`, "Docs"],
])(
	"at %s the navigation lists the six sections and marks %s alone",
	(path, current) => {
		const links = linksAt(path);
		expect(links.map(({ text, href }) => [text, href])).toEqual([
			["Psytogen", urls.home()],
			["Start", urls.start()],
			["Harness", urls.harness()],
			["Observatory", urls.observatory()],
			["Docs", urls.docs()],
			["Future", urls.future()],
		]);
		expect(
			links.filter((link) => link.current).map((link) => link.text),
		).toEqual([current]);
	},
);

test("a path that only begins with a section's letters marks nothing", () => {
	expect(linksAt("/docsy").filter((link) => link.current)).toEqual([]);
});
