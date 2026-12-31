import { urls } from "@site/backend/paths/web";
import type { ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, test } from "vitest";
import { type Entry, VOCABULARY, WORDS } from "../docs/words.ts";
import DocagentsPage from "./DocagentsPage.tsx";
import DocbackupsPage from "./DocbackupsPage.tsx";
import DocchangingPage from "./DocchangingPage.tsx";
import DocdeployingPage from "./DocdeployingPage.tsx";
import DocevalsPage from "./DocevalsPage.tsx";
import DoceventsPage from "./DoceventsPage.tsx";
import DocflowsPage from "./DocflowsPage.tsx";
import DocmodelsPage from "./DocmodelsPage.tsx";
import DocpersonalPage from "./DocpersonalPage.tsx";
import DocreadmodelPage from "./DocreadmodelPage.tsx";
import DocsigninPage from "./DocsigninPage.tsx";
import DocsPage from "./DocsPage.tsx";
import DocthreadsPage from "./DocthreadsPage.tsx";
import DocvocabPage from "./DocvocabPage.tsx";
import DocwaitsPage from "./DocwaitsPage.tsx";
import DocwatchingPage from "./DocwatchingPage.tsx";
import FuturePage from "./FuturePage.tsx";
import GivesPage from "./GivesPage.tsx";
import HarnessPage from "./HarnessPage.tsx";
import HomePage from "./HomePage.tsx";
import ObservatoryPage from "./ObservatoryPage.tsx";
import ReadingPage from "./ReadingPage.tsx";
import StartPage from "./StartPage.tsx";
import YoursPage from "./YoursPage.tsx";

const MOST_WORDS = 40;
const MOST_IN_AN_ENTRY = 45;

const PAGES: Readonly<Record<string, ComponentType>> = {
	[urls.home()]: HomePage,
	[urls.harness()]: HarnessPage,
	[urls.observatory()]: ObservatoryPage,
	[urls.future()]: FuturePage,
	[urls.docs()]: DocsPage,
	[urls.docevents()]: DoceventsPage,
	[urls.docreadmodel()]: DocreadmodelPage,
	[urls.docflows()]: DocflowsPage,
	[urls.docwaits()]: DocwaitsPage,
	[urls.docagents()]: DocagentsPage,
	[urls.docthreads()]: DocthreadsPage,
	[urls.docevals()]: DocevalsPage,
	[urls.docmodels()]: DocmodelsPage,
	[urls.docchanging()]: DocchangingPage,
	[urls.docsignin()]: DocsigninPage,
	[urls.docpersonal()]: DocpersonalPage,
	[urls.docdeploying()]: DocdeployingPage,
	[urls.docbackups()]: DocbackupsPage,
	[urls.docwatching()]: DocwatchingPage,
	[urls.gives()]: GivesPage,
	[urls.reading()]: ReadingPage,
	[urls.yours()]: YoursPage,
	[urls.start()]: StartPage,
};

const ORDINARY: Readonly<Record<string, readonly string[]>> = {
	[urls.future()]: ["two steps below", "furthest step"],
	[urls.docflows()]: ["Node's modules"],
	[urls.docwaits()]: ["runs a check"],
	[urls.docdeploying()]: [
		"script's steps",
		"a step fails",
		"the steps succeed",
	],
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

function proseOf(main: string): string[] {
	const parts = [...main.matchAll(/<p[\s>]|<ol class="sequence"/g)].flatMap(
		(match) =>
			match[0].startsWith("<ol")
				? elements(
						elements(
							main.slice(match.index),
							/<ol class="sequence"/g,
							"ol",
						)[0] ?? "",
						/<li[\s>]/g,
						"li",
					)
				: elements(main.slice(match.index), /<p[\s>]/g, "p").slice(0, 1),
	);
	return parts;
}

interface Run {
	readonly text: string;
	readonly to?: string;
}

function runsOf(html: string): Run[] {
	const runs: Run[] = [];
	const link =
		/<a [^>]*href="\/docs\/vocabulary#([^"]*)"[^>]*>([\s\S]*?)<\/a>|<a [\s\S]*?<\/a>|<code>[\s\S]*?<\/code>/g;
	let at = 0;
	for (const match of html.matchAll(link)) {
		runs.push({ text: textOf(html.slice(at, match.index)) });
		if (match[1] !== undefined)
			runs.push({ text: textOf(match[2] ?? ""), to: match[1] });
		at = match.index + match[0].length;
	}
	runs.push({ text: textOf(html.slice(at)) });
	return runs;
}

const FORMS = WORDS.flatMap((entry) =>
	entry.forms.map((form) => ({ form, entry })),
).sort((a, b) => b.form.length - a.form.length);

const USE = new RegExp(
	`(?<![\\w'-])(${FORMS.map(({ form }) => form.replace(/ /g, "\\s+")).join("|")})(?:'s)?(?![\\w-])`,
	"gi",
);

function entryOf(form: string): Entry {
	const found = FORMS.find(
		(candidate) =>
			candidate.form.toLowerCase() === form.toLowerCase().replace(/\s+/g, " "),
	);
	if (found === undefined) throw new Error(`${form}: no word`);
	return found.entry;
}

function usesOf(path: string, main: string) {
	const uses: { entry: Entry; linked: string | undefined; text: string }[] = [];
	for (const piece of proseOf(main)) {
		for (const run of runsOf(piece)) {
			let text = run.text;
			for (const phrase of ORDINARY[path] ?? [])
				text = text.replaceAll(phrase, " ".repeat(phrase.length));
			for (const match of text.matchAll(USE)) {
				uses.push({
					entry: entryOf(match[1] ?? ""),
					linked: run.to,
					text: match[0],
				});
			}
		}
	}
	return uses;
}

const pathOf = (page: string) => page.split("#")[0];

describe("the vocabulary", () => {
	test(`holds at most ${MOST_WORDS} words, each id once`, () => {
		expect(WORDS.length).toBeLessThanOrEqual(MOST_WORDS);
		const ids = [
			...VOCABULARY.map(({ id }) => id),
			...WORDS.map(({ id }) => id),
		];
		expect(new Set(ids).size).toBe(ids.length);
	});

	for (const entry of WORDS) {
		const sentences = entry.says.split(/(?<=[.?!])\s+(?=[A-Z`])/);
		const count = entry.says.split(/\s+/).length;
		test(`${entry.id}: ${sentences.length} sentences, ${count} words, at most two and ${MOST_IN_AN_ENTRY}`, () => {
			expect(sentences.length).toBeLessThanOrEqual(2);
			expect(count).toBeLessThanOrEqual(MOST_IN_AN_ENTRY);
		});
	}

	test("each word the home page's terms define has an entry", () => {
		const home = mainOf(urls.home(), HomePage);
		const [terms = ""] = elements(home, /<dl class="terms">/g, "dl");
		const defined = [
			...terms.matchAll(/<span class="bright">([^<]*)<\/span>/g),
		].map(([, word = ""]) => word);
		expect(defined.length).toBeGreaterThan(0);
		for (const word of defined)
			expect(
				WORDS.map((entry) => entry.word),
				word,
			).toContain(word);
	});
});

describe("/docs/vocabulary", () => {
	const main = mainOf(urls.docvocab(), DocvocabPage);

	test("draws each group under its <h2>, and each word in its group, in order, as a <dt> under the word's id", () => {
		const groups = main.split(/(?=<h2[\s>])/).slice(1);
		expect(
			groups.map((group) => /^<h2[^>]*\sid="([^"]*)"/.exec(group)?.[1]),
		).toEqual(VOCABULARY.map(({ id }) => id));
		VOCABULARY.forEach(({ words }, at) => {
			const drawn = [
				...(groups[at] ?? "").matchAll(
					/<div class="feature" id="([^"]*)"><dt>([^<]*)<\/dt>/g,
				),
			].map(([, id, word]) => ({ id, word }));
			expect(drawn).toEqual(words.map(({ id, word }) => ({ id, word })));
		});
	});

	test("each word's sentence is drawn, and its page is a link whose text is that page's <h1>, to an id the page holds", () => {
		for (const entry of WORDS) {
			const [row = ""] = elements(
				main,
				new RegExp(`<div class="feature" id="${entry.id}">`, "g"),
				"div",
			);
			expect(textOf(row), entry.id).toContain(entry.says.replaceAll("`", ""));
			if (entry.page === undefined) {
				expect(row, entry.id).not.toContain("<a ");
				continue;
			}
			const link = /<a [^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/.exec(row);
			expect(link?.[1], entry.id).toBe(entry.page);
			const [path = "", anchor] = entry.page.split("#");
			const page = PAGES[path];
			expect(page, entry.page).toBeDefined();
			const target = mainOf(path, page as ComponentType);
			expect(target, entry.page).toContain(`<h1>${link?.[2]}</h1>`);
			if (anchor !== undefined)
				expect(target, entry.page).toContain(`id="${anchor}"`);
		}
	});

	test("holds no link to its own words", () => {
		expect(main).not.toMatch(/href="\/docs\/vocabulary#/);
	});
});

describe("each word's first use on a page links to its entry", () => {
	for (const [path, Component] of Object.entries(PAGES)) {
		const main = mainOf(path, Component);
		const uses = usesOf(path, main);
		test(`${path}: ${new Set(uses.map(({ entry }) => entry.id)).size} words used, each linked at its first use alone, none whose page this is`, () => {
			const seen = new Set<string>();
			for (const { entry, linked, text } of uses) {
				const own = entry.page !== undefined && pathOf(entry.page) === path;
				const first = !seen.has(entry.id);
				seen.add(entry.id);
				const expected = first && !own ? entry.id : undefined;
				expect(linked, `${entry.id} at "${text}"`).toBe(expected);
			}
			for (const [, id = ""] of main.matchAll(
				/href="\/docs\/vocabulary#([^"]*)"/g,
			))
				expect(
					WORDS.map((entry) => entry.id),
					id,
				).toContain(id);
		});

		test(`${path}: each link to a word keeps the spaces around it`, () => {
			for (const match of main.matchAll(
				/<a [^>]*href="\/docs\/vocabulary#[^>]*>[^<]*<\/a>/g,
			)) {
				const before = main.slice(Math.max(0, match.index - 60), match.index);
				const after = main.slice(
					match.index + match[0].length,
					match.index + match[0].length + 60,
				);
				const near = textOf(
					main.slice(match.index - 30, match.index + match[0].length + 30),
				);
				expect(before, near).toMatch(/(?:[\s(]|<(?:p|li)(?:\s[^>]*)?>)$/);
				expect(after, near).toMatch(/^(?:[\s.,;:)&]|<\/(?:p|li)>)/);
			}
		});
	}
});
