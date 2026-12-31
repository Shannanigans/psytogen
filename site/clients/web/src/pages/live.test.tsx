import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, test } from "vitest";
import { LIVE_SECTIONS } from "../docs/LivePage.tsx";
import { LIVE_PAGES } from "../docs/pages.ts";
import { SAMPLES as PRINTED } from "../docs/samples.ts";
import DocbackupsPage from "./DocbackupsPage.tsx";
import DocchangingPage from "./DocchangingPage.tsx";
import DocdeployingPage from "./DocdeployingPage.tsx";
import DocpersonalPage from "./DocpersonalPage.tsx";
import DocsigninPage from "./DocsigninPage.tsx";
import DocwatchingPage from "./DocwatchingPage.tsx";
import GivesPage from "./GivesPage.tsx";
import HomePage from "./HomePage.tsx";
import ObservatoryPage from "./ObservatoryPage.tsx";
import ReadingPage from "./ReadingPage.tsx";
import StartPage from "./StartPage.tsx";
import YoursPage from "./YoursPage.tsx";

const { changeDiff: CHANGE_DIFF } = PRINTED;
const MOST_WORDS = 550;
const HERE = fileURLToPath(new URL(".", import.meta.url));
const SAMPLES = join(HERE, "..", "docs", "samples");
const CLI = join(HERE, "../../../../node_modules/@psytogen/cli");

const COMPONENTS: readonly ComponentType[] = [
	DocchangingPage,
	DocsigninPage,
	DocpersonalPage,
	DocdeployingPage,
	DocbackupsPage,
	DocwatchingPage,
];

const textOf = (html: string) =>
	html
		.replace(/<!--[\s\S]*?-->/g, "")
		.replace(/<[^>]+>/g, "")
		.replace(/&#x27;/g, "'")
		.replace(/&quot;/g, '"')
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&amp;/g, "&");

const htmlOf = (Component: ComponentType) => {
	const Stub = createRoutesStub([{ path: "*", Component }]);
	return renderToString(<Stub />);
};

const PAGES = LIVE_PAGES.map((page, at) => ({
	...page,
	html: htmlOf(COMPONENTS[at] as ComponentType),
}));

const GUIDES = [
	HomePage,
	ObservatoryPage,
	GivesPage,
	ReadingPage,
	YoursPage,
	StartPage,
];

const shown = [...PAGES.map(({ html }) => html), ...GUIDES.map(htmlOf)].flatMap(
	(html) =>
		[
			...html.matchAll(
				/<pre class="(?:wrapped|columns|code)">([\s\S]*?)<\/pre>/g,
			),
		].map(([, sample = ""]) => textOf(sample)),
);

describe.each(PAGES)("$path", ({ title, html }) => {
	test("is its title, then its sections in order", () => {
		expect(textOf(/<h1>[\s\S]*?<\/h1>/.exec(html)?.[0] ?? "")).toBe(title);
		const ids = [...html.matchAll(/<h2 id="([^"]*)"/g)].map(([, id]) => id);
		expect(ids).toEqual(LIVE_SECTIONS.map(({ id }) => id));
	});

	test(`is read in a few minutes: at most ${MOST_WORDS} words but its samples`, () => {
		const main = html.slice(html.indexOf("</nav>"));
		const prose = textOf(main.replace(/<figure[\s\S]*?<\/figure>/g, " "));
		expect(prose.split(/\s+/).length).toBeLessThanOrEqual(MOST_WORDS);
	});

	test("shows a sample, and names files the installed reference holds", () => {
		expect(html).toContain('<pre class="wrapped">');
		const named = [
			...html.matchAll(/<code>packages\/cli\/(reference\/[^<]+)<\/code>/g),
		].map(([, file = ""]) => file);
		expect(named.length).toBeGreaterThan(0);
		for (const file of named)
			expect(existsSync(join(CLI, file)), file).toBe(true);
	});
});

test("each sample is shown whole and once, but the diff two pages show, and holds no path of the machine it was run on and no address but that machine's", () => {
	const samples = readdirSync(SAMPLES).map((file) =>
		readFileSync(join(SAMPLES, file), "utf8").trimEnd(),
	);
	expect(shown.toSorted()).toEqual(
		[...samples, CHANGE_DIFF.trimEnd()].toSorted(),
	);
	for (const sample of samples) {
		expect(sample).not.toMatch(/\/(Users|home)\//);
		expect(sample).not.toMatch(/https?:\/\/(?!(?:127\.0\.0\.1|localhost):)/);
	}
});
