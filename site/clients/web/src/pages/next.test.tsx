import { urls } from "@site/backend/paths/web";
import type { ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { expect, test } from "vitest";
import { DocumentationRail } from "../Navigation.tsx";
import routes from "../routes.ts";
import { SECTIONS } from "../sections.ts";

const pages = import.meta.glob<{ default: ComponentType }>("./*Page.tsx", {
	eager: true,
});

function drawn(path: string, Component: ComponentType): string {
	const Stub = createRoutesStub([{ path: "*", Component }]);
	return renderToString(<Stub initialEntries={[path]} />);
}

function page(path: string): string {
	const file = routes.find((route) => route.path === path)?.file ?? "";
	const Component = pages[file.replace("./pages/", "./")]?.default;
	if (Component === undefined) throw new Error(`${path}: no page is routed`);
	return drawn(path, Component);
}

const titleOn = (html: string) => /<h1[^>]*>([^<]*)<\/h1>/.exec(html)?.[1];

const linksIn = (html: string) =>
	[...html.matchAll(/<a [^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map(
		([, to = "", text]) => ({ to, text }),
	);

function besideOf(html: string, which: "Previous" | "Next") {
	const foot = html.slice(
		html.lastIndexOf('aria-label="Previous and next page"'),
	);
	const [link] = linksIn(foot.split(`>${which}</span>`)[1] ?? "");
	return link;
}

/** The rail as drawn at each section, opened: its own line, then the pages it holds. */
const inTheRail = SECTIONS.filter(({ to }) => !to.includes("#")).flatMap(
	({ to, holds = [] }) =>
		[...new Set([to, ...holds])].map((path) => {
			const line = linksIn(drawn(path, DocumentationRail)).findLast(
				(each) => each.to === path,
			);
			return { to: path, text: line?.text };
		}),
);

test("each documentation page's previous and next are its neighbours in the rail, each said by the title of the page it opens", () => {
	expect(inTheRail.map(({ to }) => to)).toContain(urls.docevents());
	for (const [i, { to }] of inTheRail.entries()) {
		const html = page(to);
		expect(besideOf(html, "Previous"), to).toEqual(inTheRail[i - 1]);
		expect(besideOf(html, "Next"), to).toEqual(inTheRail[i + 1]);
		expect(titleOn(html), to).toBe(inTheRail[i]?.text);
	}
});

test("the page after Vocabulary is Features supported", () => {
	expect(besideOf(page(urls.docvocab()), "Next")).toEqual({
		to: urls.docs(),
		text: "Features supported",
	});
});
