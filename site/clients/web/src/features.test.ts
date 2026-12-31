import { urls } from "@site/backend/paths/web";
import { expect, test } from "vitest";
import { DOC_PAGES, LIVE_PAGES } from "./docs/pages.ts";
import {
	CODING_AGENT,
	GROUPS,
	OBSERVATORY,
	ONCE_LIVE,
	PROJECT_AGENTS,
} from "./features.ts";

test("the harness page's five groups hold each feature of a project's agents once", () => {
	const grouped = Object.values(GROUPS).flat();
	expect(grouped).toHaveLength(PROJECT_AGENTS.length);
	expect(new Set(grouped)).toEqual(new Set(PROJECT_AGENTS));
});

const NAMED: Readonly<Record<string, readonly string[]>> = {
	"Durable execution": [urls.docflows()],
	Orchestration: [urls.docflows()],
	Agents: [urls.docagents()],
	"Tool support": [urls.docagents()],
	"Human in the loop": [urls.docwaits()],
	Models: [urls.docmodels()],
	"Token and cost tracking": [urls.docmodels()],
	Tracing: [urls.docflows()],
	Evals: [urls.docevals()],
	RAG: [urls.docmodels()],
	"Real-time streaming": [urls.docthreads(), urls.docreadmodel()],
	"Event-sourced entities with read models": [
		urls.docevents(),
		urls.docreadmodel(),
	],
	"Agent workspace": [urls.docagents()],
};

test("each feature of a project's agents names one or two documentation pages that explain it, each a page that exists", () => {
	const paths = new Set(DOC_PAGES.map(({ path }) => path));
	expect(Object.keys(NAMED)).toHaveLength(PROJECT_AGENTS.length);
	for (const feature of PROJECT_AGENTS) {
		const named = NAMED[feature.name];
		expect(named, `${feature.name} is in this test's table`).toBeDefined();
		expect(feature.docs, feature.name).toEqual(named);
		expect(feature.docs?.length ?? 0, feature.name).toBeGreaterThanOrEqual(1);
		expect(feature.docs?.length ?? 0, feature.name).toBeLessThanOrEqual(2);
		for (const path of feature.docs ?? [])
			expect(paths.has(path), `${feature.name}: ${path}`).toBe(true);
	}
});

test("no feature of the coding agent's harness or the observatory names a documentation page", () => {
	for (const feature of [...CODING_AGENT, ...OBSERVATORY])
		expect(feature.docs, feature.name).toBeUndefined();
});

test("each documentation page is named by at least one feature", () => {
	const named = new Set(PROJECT_AGENTS.flatMap(({ docs }) => docs ?? []));
	for (const { path } of DOC_PAGES) expect(named.has(path), path).toBe(true);
});

test("the features of a live project name its pages, each once, in the pages' order", () => {
	expect(ONCE_LIVE.map(({ docs }) => docs)).toEqual(
		LIVE_PAGES.map(({ path }) => [path]),
	);
});
