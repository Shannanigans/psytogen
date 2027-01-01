import { urls } from "@site/backend/paths/web";

export interface DocPage {
	readonly path: string;
	readonly title: string;
	readonly says: string;
}

export const VOCABULARY_PAGE: DocPage = {
	path: urls.docvocab(),
	title: "Vocabulary",
	says: "What Psytogen's words mean, each taken from the place in its reference that says so.",
};

export const DOC_PAGES: readonly DocPage[] = [
	{
		path: urls.docevents(),
		title: "The event store",
		says: "Psytogen records each change to an entity as a fact, so you can find out how it came to be what it is.",
	},
	{
		path: urls.docreadmodel(),
		title: "Read models",
		says: "Your pages can list and search your data from tables that are built from its facts, and you choose how each one is kept up to date.",
	},
	{
		path: urls.docagents(),
		title: "Agents and delegates",
		says: "An admin sets up each agent, its behaviour is code, and a person approves the tools that you choose.",
	},
	{
		path: urls.docevals(),
		title: "Evals",
		says: "You can run a recorded run again after a change and compare the result with the one that you accepted.",
	},
	{
		path: urls.docmodels(),
		title: "Models",
		says: "You can change the model without changing the code that asks it, see what each answer cost, and let agents search your documents.",
	},
];

/** The section Durable flows, in the order it is read. */
export const FLOW_PAGES: readonly DocPage[] = [
	{
		path: urls.docflows(),
		title: "Writing a flow",
		says: "You add a flow, read its code step by step, run it and see its trace. Then the server is stopped partway, and the flow carries on.",
	},
	{
		path: urls.doclifecycle(),
		title: "The states of a flow",
		says: "This page shows every state a started flow can be in, what moves it to the next, and which command to use when it needs you.",
	},
	{
		path: urls.docguarantees(),
		title: "What is guaranteed",
		says: "Temporal's pages say what durable execution promises. This page tests those sentences on Psytogen's engine and gives each result.",
	},
	{
		path: urls.docwaits(),
		title: "Time and messages",
		says: "A flow can wait for a time or for a person, and it can repeat a job. This page shows how, and what each wait gives back.",
	},
	{
		path: urls.docthreads(),
		title: "Child flows and long histories",
		says: "A flow can start another and wait for its end, do work once, and go on for a long time by closing into its next segment.",
	},
	{
		path: urls.docchanging(),
		title: "Flow migration",
		says: "This page shows what to do when a flow's code changes while started runs of it are open, in the order a deploy asks for it.",
	},
];

export const LIVE_PAGES: readonly DocPage[] = [
	{
		path: urls.docsignin(),
		title: "Auth",
		says: "A new project has sign-up, sign-in and password reset, and a person proves their address before they get in.",
	},
	{
		path: urls.docpersonal(),
		title: "GDPR support",
		says: "A command lets your project answer a person who asks for their data or asks to be erased.",
	},
	{
		path: urls.docdeploying(),
		title: "Deployment",
		says: "A plan can stop a deploy before it changes anything, and the old version goes on serving when a step fails.",
	},
	{
		path: urls.docbackups(),
		title: "Backups",
		says: "Your project copies its database each day under a key that you make, and one command puts a copy back.",
	},
	{
		path: urls.docwatching(),
		title: "Telemetry",
		says: "You can see whether your server is well, what it is doing and what any one run of a flow did.",
	},
];

const EVERY_PAGE = [
	VOCABULARY_PAGE,
	...DOC_PAGES,
	...FLOW_PAGES,
	...LIVE_PAGES,
];

export function docPage(path: string): DocPage {
	const page = EVERY_PAGE.find((candidate) => candidate.path === path);
	if (page === undefined) throw new Error(`${path}: no documentation page`);
	return page;
}
