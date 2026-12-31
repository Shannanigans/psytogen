import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { urls } from "@site/backend/paths/web";
import type { ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, test } from "vitest";
import { SAMPLES } from "../docs/samples.ts";

import FuturePage from "./FuturePage.tsx";
import HarnessPage from "./HarnessPage.tsx";
import HomePage from "./HomePage.tsx";
import ObservatoryPage from "./ObservatoryPage.tsx";

const LIMIT = 150;

const PRINTED = new Set(
	Object.values(SAMPLES).map((sample) => sample.trimEnd()),
);

const HERE = fileURLToPath(new URL(".", import.meta.url));
const SRC = join(HERE, "..");

const PAGES: readonly {
	path: string;
	Component: ComponentType;
	file: string;
	ids: readonly string[];
}[] = [
	{
		path: urls.home(),
		Component: HomePage,
		file: "HomePage.tsx",
		ids: ["what-psytogen-is", "why", "advantages", "features", "the-tools"],
	},
	{
		path: urls.harness(),
		Component: HarnessPage,
		file: "HarnessPage.tsx",
		ids: [
			"coding-agent",
			"execution",
			"agents",
			"models",
			"knowing-what-happened",
			"data",
		],
	},
	{
		path: urls.observatory(),
		Component: ObservatoryPage,
		file: "ObservatoryPage.tsx",
		ids: ["the-map", "the-check", "the-diff", "the-observatory-page"],
	},
	{
		path: urls.future(),
		Component: FuturePage,
		file: "FuturePage.tsx",
		ids: [
			"the-operations-service",
			"constellation-mode",
			"more-from-one-reading",
		],
	},
];

function mainOf(path: string, Component: ComponentType): string {
	const Stub = createRoutesStub([{ path, Component }]);
	const html = renderToString(<Stub initialEntries={[path]} />);
	return html.slice(html.indexOf("<main"), html.lastIndexOf("</main>"));
}

function textOf(html: string): string {
	return html
		.replace(/<!--[\s\S]*?-->/g, "")
		.replace(/<[^>]+>/g, "")
		.replace(/&#x27;/g, "'")
		.replace(/&quot;/g, '"')
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&amp;/g, "&");
}

function paragraphs(html: string): string[] {
	return [...html.matchAll(/<p[\s>][\s\S]*?<\/p>/g)].map(([p]) => textOf(p));
}

function words(html: string): number {
	return paragraphs(html)
		.join(" ")
		.split(/\s+/)
		.filter((word) => word !== "").length;
}

function subsections(main: string): { before: string; cut: string[] } {
	const [before = "", ...rest] = main.split(/(?=<h2[\s>])/);
	return { before, cut: rest };
}

function idOf(subsection: string): string | undefined {
	return /^<h2[^>]*\sid="([^"]*)"/.exec(subsection)?.[1];
}

const RENDERED = PAGES.map((page) => ({
	...page,
	main: mainOf(page.path, page.Component),
}));

const COUNTED = RENDERED.flatMap(({ path, main }) => {
	const { before, cut } = subsections(main);
	return [
		...(path === urls.home()
			? [{ path, id: "section 01", words: words(before) }]
			: []),
		...cut.map((subsection) => ({
			path,
			id: `#${idOf(subsection)}`,
			words: words(subsection),
		})),
	];
});

describe(`each subsection's prose is at most ${LIMIT} words`, () => {
	test("nineteen subsections are counted", () => {
		expect(COUNTED).toHaveLength(19);
	});
	for (const { path, id, words: count } of COUNTED) {
		test(`${path} ${id}: ${count} words`, () => {
			expect(count).toBeLessThanOrEqual(LIMIT);
		});
	}
});

describe("the headings", () => {
	for (const { path, main, ids } of RENDERED) {
		test(`${path}: its <h2>s carry ${ids.join(", ")}, and no other page's`, () => {
			expect(subsections(main).cut.map(idOf)).toEqual(ids);
			for (const other of RENDERED.filter((page) => page.path !== path)) {
				for (const id of ids) {
					expect(other.main).not.toMatch(new RegExp(`<h2[^>]*\\sid="${id}"`));
				}
			}
		});
	}
});

test("/future says in its first sentence that nothing on it is built", () => {
	const future = RENDERED.find(({ path }) => path === urls.future());
	const [first = ""] = paragraphs(future?.main ?? "");
	expect(first.split(". ")[0]).toBe("Nothing on this page is built");
});

test("/future says nothing of a machine", () => {
	const future = RENDERED.find(({ path }) => path === urls.future());
	expect(textOf(future?.main ?? "")).not.toMatch(/machine/i);
});

test("the home page renders no link to a path under /docs but a word's entry on the vocabulary page and the list of pages about a live project", () => {
	const home = RENDERED.find(({ path }) => path === urls.home());
	expect(home?.main).toBeDefined();
	expect(home?.main).toMatch(/href="\/docs\/vocabulary#/);
	expect(home?.main).not.toMatch(/href="\/docs(?!\/vocabulary#)[/"]/);
	expect(home?.main).toContain('href="/docs#once-it-is-live"');
});

test("the home page's section 02 states no number in the prose of its two parts", () => {
	const home = RENDERED.find(({ path }) => path === urls.home());
	const { cut } = subsections(home?.main ?? "");
	const parts = cut.filter((part) =>
		["why", "advantages"].includes(idOf(part) ?? ""),
	);
	expect(parts).toHaveLength(2);
	for (const part of parts)
		expect(paragraphs(part).join(" ")).not.toMatch(/[0-9]/);
});

test("each specimen of a command's output typed into a page says it is an illustration", () => {
	for (const { path, main } of RENDERED) {
		for (const [figure] of main.matchAll(/<figure[\s\S]*?<\/figure>/g)) {
			if (!figure.includes("<pre")) continue;
			const [, shown = ""] = /<pre[^>]*>([\s\S]*?)<\/pre>/.exec(figure) ?? [];
			if (PRINTED.has(textOf(shown))) continue;
			const caption = /<figcaption[^>]*>([\s\S]*?)<\/figcaption>/.exec(figure);
			expect(textOf(caption?.[1] ?? ""), path).toContain("illustration");
		}
	}
});

test("each reference file a page names is in the installed @psytogen/cli's reference", () => {
	const cli = join(SRC, "..", "..", "..", "node_modules", "@psytogen", "cli");
	const named = RENDERED.flatMap(({ main }) =>
		[...main.matchAll(/<code>(packages\/cli\/reference\/[^<]+)<\/code>/g)].map(
			([, path = ""]) => path,
		),
	);
	expect(named.length).toBeGreaterThan(0);
	for (const path of named)
		expect(
			existsSync(join(cli, path.replace(/^packages\/cli\//, ""))),
			path,
		).toBe(true);
});

describe("the pages' sources", () => {
	const SOURCES = [
		...PAGES.map(({ file }) => join(HERE, file)),
		...["GivesPage", "ReadingPage", "StartPage", "YoursPage"].map((name) =>
			join(HERE, `${name}.tsx`),
		),
		join(SRC, "docs/GuidePage.tsx"),
		join(SRC, "docs/guides.ts"),
		join(SRC, "features.ts"),
		join(SRC, "FeatureRows.tsx"),
		join(SRC, "Navigation.tsx"),
		join(SRC, "Reference.tsx"),
		join(SRC, "root.tsx"),
	];
	const read = (file: string) => readFileSync(file, "utf8");

	test("name no option of a command but --help, --all and Docker's --wait, and no custom property outside var(", () => {
		for (const file of SOURCES) {
			const source = read(file);
			for (const match of source.matchAll(/--[a-z][a-z-]*/g)) {
				const inVar = source.slice(0, match.index).endsWith("var(");
				expect(
					["--help", "--all", "--wait"].includes(match[0]) || inVar,
					`${file}: ${match[0]}`,
				).toBe(true);
			}
		}
	});

	test("say nothing of an exit code", () => {
		for (const file of SOURCES)
			expect(read(file), file).not.toMatch(/exit code/i);
	});

	test("write no repository's address: it is the source's base alone", () => {
		for (const file of SOURCES) {
			const source = read(file);
			expect(source, file).not.toContain("http://");
			expect(source, file).not.toContain("https://");
			expect(source, file).not.toContain("github.com");
		}
	});

	test("the stylesheet and every .tsx under src write no colour", () => {
		const tsx = (dir: string): string[] =>
			readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
				entry.isDirectory()
					? tsx(join(dir, entry.name))
					: entry.name.endsWith(".tsx")
						? [join(dir, entry.name)]
						: [],
			);
		const files = [join(SRC, "site.css"), ...tsx(SRC)];
		expect(files.length).toBeGreaterThan(5);
		for (const file of files) {
			const source = read(file);
			for (const colour of [
				/#[0-9a-fA-F]{3,8}\b/,
				/rgba?\(/,
				/hsla?\(/,
				/oklch\(/,
				/lab\(/,
			]) {
				expect(source, `${file}: ${colour}`).not.toMatch(colour);
			}
		}
	});
});
