import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { urls } from "@site/backend/paths/web";
import type { ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, test } from "vitest";
import { SAMPLES } from "../docs/samples.ts";
import { CHANGE, DIFF, START } from "../hero/map.ts";
import { marked } from "../marked.ts";
import { STEPS } from "../walk/steps.ts";

import FuturePage from "./FuturePage.tsx";
import HarnessPage from "./HarnessPage.tsx";
import HomePage from "./HomePage.tsx";
import ObservatoryPage from "./ObservatoryPage.tsx";
import StartPage from "./StartPage.tsx";

const LIMIT = 150;

const PRINTED = new Set(
	Object.values(SAMPLES).map((sample) => marked(sample.trimEnd())),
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
		ids: ["the-map", "the-check", "the-diff", "the-observatory-page", "evals"],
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
	const { cut } = subsections(main);
	return cut.map((subsection) => ({
		path,
		id: `#${idOf(subsection)}`,
		words: words(subsection),
	}));
});

describe(`each subsection's prose is at most ${LIMIT} words`, () => {
	test("fourteen subsections are counted", () => {
		expect(COUNTED).toHaveLength(14);
	});
	for (const { path, id, words: count } of COUNTED) {
		test(`${path} ${id}: ${count} words`, () => {
			expect(count).toBeLessThanOrEqual(LIMIT);
		});
	}
});

test("/observatory names every screen that the installed observatory has, in its order", () => {
	const printed = spawnSync(
		process.execPath,
		[join(SRC, "../../../scripts/screens.mjs")],
		{ encoding: "utf8" },
	);
	expect(printed.stderr).toBe("");
	const page = RENDERED.find(({ path }) => path === urls.observatory());
	const named = [...(page?.main ?? "").matchAll(/<dt>([^<]*)<\/dt>/g)];
	expect(named.map(([, name]) => name)).toEqual(
		printed.stdout.trimEnd().split("\n"),
	);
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

const STARTED = words(mainOf(urls.start(), StartPage));

test(`/start holds ${STARTED} words of prose, at most ${LIMIT}`, () => {
	expect(STARTED).toBeGreaterThan(0);
	expect(STARTED).toBeLessThanOrEqual(LIMIT);
});

const HOME = mainOf(urls.home(), HomePage)
	.replace(/<section class="join"[\s\S]*?<\/section>/, " ")
	.replace(/<svg[\s\S]*?<\/svg>/g, " ")
	.replace(/<span class="s-\w+">([^<]*)<\/span>/g, "$1")
	.replace(
		/<\/(?:p|div|dt|dd|span|button|code|h1|h2|h3|li|figcaption)>/g,
		"$& ",
	);

const onOneLine = (text: string) => text.replace(/\s+/g, " ").trim();

const SHOWN = [
	CHANGE.before.join(" "),
	...CHANGE.lines.map((line) => line.slice(1)),
	`$ psytogen ${DIFF.command}`,
	...DIFF.lines,
	START,
	CHANGE.file,
	...STEPS.flatMap(({ file, code }) => [file, code]),
].map(onOneLine);

const ownWords = (html: string) =>
	SHOWN.reduce(
		(text, sample) => text.replace(sample, " "),
		onOneLine(textOf(html)),
	)
		.split(" ")
		.filter((word) => /\w/.test(word)).length;

const ARTICLE = /<article[\s\S]*?<\/article>/g;
const AROUND = ownWords(HOME.replace(ARTICLE, " "));
const LONGEST = Math.max(...(HOME.match(ARTICLE) ?? []).map(ownWords));

test(`the home page shows ${AROUND + LONGEST} words of its own at once, at most 230: all it says but the code, the paths and the output it quotes, with the longest step of the walk, ${LONGEST} words, at most 60`, () => {
	expect(LONGEST).toBeGreaterThan(0);
	expect(LONGEST).toBeLessThanOrEqual(60);
	expect(AROUND + LONGEST).toBeLessThanOrEqual(230);
});

test("the home page, before any script runs, says the change, what the diff printed, the command to start and the code of every step of the walk", () => {
	for (const said of SHOWN) expect(onOneLine(textOf(HOME))).toContain(said);
});

test("each sample of a command's output typed into a page says it is an illustration", () => {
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

	test("every stylesheet and every .tsx under src write no colour", () => {
		const drawn = (dir: string): string[] =>
			readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
				entry.isDirectory()
					? drawn(join(dir, entry.name))
					: /\.(tsx|css)$/.test(entry.name)
						? [join(dir, entry.name)]
						: [],
			);
		const files = drawn(SRC);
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
