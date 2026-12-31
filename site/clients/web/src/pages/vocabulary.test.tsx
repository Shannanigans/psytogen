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
import DocguaranteesPage from "./DocguaranteesPage.tsx";
import DoclifecyclePage from "./DoclifecyclePage.tsx";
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

/** The words other pages link at their first use, each in its forms, and the page that is about it. */
const LINKED: Readonly<
	Record<string, { readonly forms: readonly string[]; readonly own?: string }>
> = {
	entity: { forms: ["entity", "entities"], own: urls.docevents() },
	"read-model": {
		forms: ["read model", "read models"],
		own: urls.docreadmodel(),
	},
	surface: { forms: ["surface", "surfaces"] },
	declaration: {
		forms: ["declaration", "declarations"],
		own: urls.observatory(),
	},
	flow: { forms: ["flow", "flows"] },
	step: { forms: ["step", "steps"] },
	instance: { forms: ["instance", "instances"] },
	kind: { forms: ["agent type", "agent types"], own: urls.docagents() },
	delegate: { forms: ["delegate", "delegates"], own: urls.docagents() },
	port: { forms: ["port", "ports"], own: urls.docmodels() },
	corpus: { forms: ["corpus"], own: urls.docmodels() },
	eval: { forms: ["eval", "evals"], own: urls.docevals() },
	map: { forms: ["map", "maps"], own: urls.observatory() },
	check: { forms: ["check"], own: urls.observatory() },
	diff: { forms: ["diff"], own: urls.observatory() },
	"observatory-page": {
		forms: ["observatory page"],
		own: urls.observatory(),
	},
	plan: { forms: ["plan"], own: urls.docdeploying() },
};

const PAGES: Readonly<Record<string, ComponentType>> = {
	[urls.home()]: HomePage,
	[urls.harness()]: HarnessPage,
	[urls.observatory()]: ObservatoryPage,
	[urls.future()]: FuturePage,
	[urls.docs()]: DocsPage,
	[urls.docevents()]: DoceventsPage,
	[urls.docreadmodel()]: DocreadmodelPage,
	[urls.docflows()]: DocflowsPage,
	[urls.doclifecycle()]: DoclifecyclePage,
	[urls.docguarantees()]: DocguaranteesPage,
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
	(LINKED[entry.id]?.forms ?? []).map((form) => ({ form, entry })),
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

test("the page draws every word printed from the reference, its sentence, and a link to where the reference says it", () => {
	const main = mainOf(urls.docvocab(), DocvocabPage);
	const ids = [...VOCABULARY, ...WORDS].map(({ id }) => id);
	expect(new Set(ids).size).toBe(ids.length);
	for (const { id, word, says, file } of WORDS) {
		const [row = ""] = elements(
			main,
			new RegExp(`<div class="feature" id="${id}">`, "g"),
			"div",
		);
		expect(textOf(row), id).toContain(word.replaceAll("`", ""));
		expect(textOf(row), id).toContain(says.replaceAll("`", ""));
		expect(row, id).toContain(
			file.startsWith("commands/")
				? `href="${urls.docroot()}#${file.slice("commands/".length, -".md".length)}"`
				: `/packages/cli/reference/${file}`,
		);
	}
});

describe("each word's first use on a page links to its entry", () => {
	for (const [path, Component] of Object.entries(PAGES)) {
		const main = mainOf(path, Component);
		const uses = usesOf(path, main);
		test(`${path}: ${new Set(uses.map(({ entry }) => entry.id)).size} words used, each linked at its first use alone, none whose page this is`, () => {
			const seen = new Set<string>();
			for (const { entry, linked, text } of uses) {
				const own = LINKED[entry.id]?.own === path;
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
