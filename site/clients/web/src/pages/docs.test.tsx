import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { urls } from "@site/backend/paths/web";
import type { ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, test } from "vitest";
import { excerpt } from "../docs/excerpt.ts";
import { DOC_PAGES, LIVE_PAGES } from "../docs/pages.ts";
import DocagentsPage from "./DocagentsPage.tsx";
import DocevalsPage from "./DocevalsPage.tsx";
import DoceventsPage from "./DoceventsPage.tsx";
import DocflowsPage from "./DocflowsPage.tsx";
import DocmodelsPage from "./DocmodelsPage.tsx";
import DocreadmodelPage from "./DocreadmodelPage.tsx";
import DocsPage from "./DocsPage.tsx";
import DocthreadsPage from "./DocthreadsPage.tsx";
import DocwaitsPage from "./DocwaitsPage.tsx";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const SRC = join(HERE, "..");
const CLI = join(SRC, "..", "..", "..", "node_modules", "@psytogen", "cli");

const SUBSECTIONS = [
	{ id: "what-it-is", most: 150 },
	{ id: "how-it-works", most: 250 },
	{ id: "what-you-write", most: 150 },
	{ id: "in-this-site", most: 150 },
	{ id: "what-you-can-see", most: 100 },
	{ id: "reference", most: 0 },
] as const;

interface Shown {
	readonly file: string;
	readonly name: string;
}

const PAGES: Readonly<
	Record<
		string,
		{ Component: ComponentType; file: string; shows: readonly Shown[] }
	>
> = {
	[urls.docevents()]: {
		Component: DoceventsPage,
		file: "DoceventsPage.tsx",
		shows: [
			{ file: "backend/src/modules/Waitlist/facts.ts", name: "fact" },
			{ file: "backend/src/modules/Waitlist/state.ts", name: "apply" },
		],
	},
	[urls.docreadmodel()]: {
		Component: DocreadmodelPage,
		file: "DocreadmodelPage.tsx",
		shows: [],
	},
	[urls.docflows()]: {
		Component: DocflowsPage,
		file: "DocflowsPage.tsx",
		shows: [
			{
				file: "backend/src/modules/Waitlist/services/join.ts",
				name: "step",
			},
		],
	},
	[urls.docwaits()]: {
		Component: DocwaitsPage,
		file: "DocwaitsPage.tsx",
		shows: [],
	},
	[urls.docagents()]: {
		Component: DocagentsPage,
		file: "DocagentsPage.tsx",
		shows: [],
	},
	[urls.docthreads()]: {
		Component: DocthreadsPage,
		file: "DocthreadsPage.tsx",
		shows: [],
	},
	[urls.docevals()]: {
		Component: DocevalsPage,
		file: "DocevalsPage.tsx",
		shows: [],
	},
	[urls.docmodels()]: {
		Component: DocmodelsPage,
		file: "DocmodelsPage.tsx",
		shows: [],
	},
};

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

function elements(html: string, open: RegExp, tag: string): string[] {
	const found: string[] = [];
	for (const match of html.matchAll(open)) {
		const end = html.indexOf(`</${tag}>`, match.index);
		found.push(html.slice(match.index, end + tag.length + 3));
	}
	return found;
}

const paragraphsOf = (html: string) => elements(html, /<p[\s>]/g, "p");

const sequencesOf = (html: string) =>
	elements(html, /<ol class="sequence"/g, "ol");

const itemsOf = (html: string) => elements(html, /<li[\s>]/g, "li");

function wordsIn(texts: readonly string[]): number {
	return texts
		.map(textOf)
		.join(" ")
		.split(/\s+/)
		.filter((word) => word !== "").length;
}

function wordsOf(subsection: string): number {
	return wordsIn([
		...paragraphsOf(subsection),
		...sequencesOf(subsection).flatMap(itemsOf),
	]);
}

function subsections(main: string): { before: string; cut: string[] } {
	const [before = "", ...rest] = main.split(/(?=<h2[\s>])/);
	return { before, cut: rest };
}

function idOf(subsection: string): string | undefined {
	return /^<h2[^>]*\sid="([^"]*)"/.exec(subsection)?.[1];
}

const RENDERED = DOC_PAGES.map((page) => {
	const own = PAGES[page.path];
	if (own === undefined) throw new Error(`${page.path}: no page in this test`);
	const main = mainOf(page.path, own.Component);
	const { before, cut } = subsections(main);
	return {
		...page,
		...own,
		main,
		before,
		by: Object.fromEntries(
			cut.map((subsection) => [idOf(subsection) ?? "", subsection]),
		),
		ids: cut.map(idOf),
	};
});

test("each documentation page in the list has a page in this test", () => {
	expect(DOC_PAGES.map(({ path }) => path)).toEqual(Object.keys(PAGES));
});

for (const page of RENDERED) {
	describe(page.path, () => {
		test("its <h1> is its title", () => {
			expect(page.before).toContain(`<h1>${page.title}</h1>`);
		});

		test(`its <h2>s carry ${SUBSECTIONS.map(({ id }) => id).join(", ")}, in order`, () => {
			expect(page.ids).toEqual(SUBSECTIONS.map(({ id }) => id));
		});

		test("nothing before its first <h2> is a paragraph", () => {
			expect(paragraphsOf(page.before)).toEqual([]);
		});

		for (const { id, most } of SUBSECTIONS) {
			const count = wordsOf(page.by[id] ?? "");
			test(`#${id}: ${count} words, at most ${most}`, () => {
				expect(count).toBeLessThanOrEqual(most);
			});
		}

		test("#how-it-works: one diagram, with a named image and a caption, then one numbered sequence of five to eight steps", () => {
			const how = page.by["how-it-works"] ?? "";
			const figures = elements(how, /<figure[\s>]/g, "figure");
			expect(figures).toHaveLength(1);
			const [diagram = ""] = figures;
			expect(diagram).toMatch(/^<figure class="diagram">/);
			expect(diagram).toMatch(/<figcaption[^>]*>Diagram · /);
			const label = /<svg role="img" aria-label="([^"]*)"/.exec(diagram)?.[1];
			expect(label?.trim()).toBeTruthy();
			const sequences = sequencesOf(how);
			expect(sequences).toHaveLength(1);
			const [sequence = ""] = sequences;
			expect(how.indexOf(sequence)).toBeGreaterThan(how.indexOf(diagram));
			const steps = itemsOf(sequence).length;
			expect(steps).toBeGreaterThanOrEqual(5);
			expect(steps).toBeLessThanOrEqual(8);
		});

		if (page.shows.length > 0) {
			test(`#in-this-site: at most one paragraph, then ${page.shows.length === 1 ? "its excerpt" : "its excerpts"}, each the site's source as its markers cut it`, () => {
				const site = page.by["in-this-site"] ?? "";
				expect(paragraphsOf(site).length).toBeLessThanOrEqual(1);
				const figures = elements(site, /<figure[\s>]/g, "figure");
				expect(figures).toHaveLength(page.shows.length);
				page.shows.forEach(({ file, name }, at) => {
					const figure = figures[at] ?? "";
					expect(figure).toMatch(/^<figure class="specimen">/);
					const caption = /<figcaption[^>]*>([\s\S]*?)<\/figcaption>/.exec(
						figure,
					)?.[1];
					expect(textOf(caption ?? "")).toBe(`TypeScript · ${file}`);
					const pre = /<pre class="code">([\s\S]*?)<\/pre>/.exec(figure)?.[1];
					expect(textOf(pre ?? "")).toBe(excerpt(file, name));
				});
			});
		} else {
			test("#in-this-site: one paragraph, saying this site holds none, and no figure", () => {
				const site = page.by["in-this-site"] ?? "";
				expect(paragraphsOf(site)).toHaveLength(1);
				expect(site).not.toContain("<figure");
			});
		}

		test("#reference: no paragraph, and at least one file named", () => {
			const reference = page.by.reference ?? "";
			expect(paragraphsOf(reference)).toEqual([]);
			expect(reference).toContain("<code>packages/cli/reference/");
		});
	});
}

test("/docs holds each command and each topic of the installed reference once and no other, and links every documentation page", () => {
	const main = mainOf(urls.docs(), DocsPage);
	const listed = (directory: string) =>
		readdirSync(join(CLI, "reference", directory))
			.filter((file) => file.endsWith(".md"))
			.map((file) => file.slice(0, -".md".length));
	const linked = [...main.matchAll(/<dt><a [^>]*?href="([^"]*)"/g)].map(
		([, href = ""]) => href.replace(/^https:.*\/reference\//, ""),
	);
	expect(linked.toSorted()).toEqual(
		[
			...listed("commands").map((name) => `${urls.docroot()}#${name}`),
			...listed("topics").map((name) => `topics/${name}.md`),
		].toSorted(),
	);
	for (const { path } of [...DOC_PAGES, ...LIVE_PAGES])
		expect(main).toContain(`href="${path}"`);
});

test("the printed features and vocabulary are what the installed reference says today, and it defines no word they lack", () => {
	const site = join(SRC, "..", "..", "..");
	const checked = spawnSync(
		process.execPath,
		[join(site, "scripts/passages.mjs"), "check"],
		{ encoding: "utf8" },
	);
	expect(checked.stderr).toBe("");
	expect(checked.status).toBe(0);
});

test("/docs/threads explains a close as compaction, says a summary is written by default and may be replaced, and its diagram's label says the same", () => {
	const threads = RENDERED.find(({ path }) => path === urls.docthreads());
	const text = textOf(threads?.main ?? "");
	expect(text).toContain("compaction");
	expect(text).toContain(
		"a summary of the conversation so far and the last RECENT messages",
	);
	expect(text).toContain("A summary is written by default and may be replaced");
	expect(text).toContain(
		"holds the conversation for a person rather than forget",
	);
	expect(text).not.toContain("no summary:");
	expect(text).toContain("a summary and the last few messages · by default");
	expect(threads?.main).toContain(
		"the summary is written by default, and a project may replace how",
	);
});

test("/docs/durable-flows says in its first section that the worker runs a flow", () => {
	const flows = RENDERED.find(({ path }) => path === urls.docflows());
	expect(textOf(flows?.by["what-it-is"] ?? "")).toContain(
		"the worker, a loop in the project's own server, picks it up and runs it",
	);
});

test("/docs/read-models gives each of the four ways a read model is kept a step of its own, in the order its diagram draws them", () => {
	const models = RENDERED.find(({ path }) => path === urls.docreadmodel());
	const [sequence = ""] = sequencesOf(models?.by["how-it-works"] ?? "");
	const ways = itemsOf(sequence).flatMap((item) => {
		const way = /^<li><code>([^<]*)<\/code>:/.exec(item)?.[1];
		return way === undefined ? [] : [way];
	});
	expect(ways).toEqual(["inline", "after", "snapshot", "on-read"]);
});

describe("the documentation's sources", () => {
	const files = (dir: string): string[] =>
		readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
			entry.isDirectory()
				? files(join(dir, entry.name))
				: [join(dir, entry.name)],
		);
	const DIAGRAMS = files(join(SRC, "docs", "diagrams"));
	const SOURCES = [
		join(HERE, "DocsPage.tsx"),
		join(HERE, "DocvocabPage.tsx"),
		...Object.values(PAGES).map(({ file }) => join(HERE, file)),
		...files(join(SRC, "docs")).filter(
			(file) => !file.startsWith(join(SRC, "docs", "samples", "/")),
		),
	];
	const read = (file: string) => readFileSync(file, "utf8");

	test("a diagram for each page, each a component of its own", () => {
		expect(DIAGRAMS).toHaveLength(RENDERED.length);
	});

	test("name no option of a command, and no custom property outside var(", () => {
		for (const file of SOURCES) {
			const source = read(file);
			for (const match of source.matchAll(/--[a-zA-Z]/g)) {
				const inVar = source.slice(0, match.index).endsWith("var(");
				expect(inVar, `${file}: ${match[0]}`).toBe(true);
			}
		}
	});

	test("say nothing of an exit code", () => {
		for (const file of SOURCES)
			expect(read(file), file).not.toMatch(/exit code/i);
	});

	test("write no repository's address", () => {
		for (const file of SOURCES) {
			const source = read(file);
			expect(source, file).not.toContain("http://");
			expect(source, file).not.toContain("https://");
			expect(source, file).not.toContain("github.com");
		}
	});

	test("each diagram's source, and its frame's, writes no colour attribute and no <style>", () => {
		for (const file of [...DIAGRAMS, join(SRC, "docs", "Diagram.tsx")]) {
			const source = read(file);
			for (const attribute of [
				/\bfill=/,
				/\bstroke=/,
				/\bstyle=/,
				/\bcolor=/,
				/<style/,
			]) {
				expect(source, `${file}: ${attribute}`).not.toMatch(attribute);
			}
		}
	});
});
