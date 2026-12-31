import { urls } from "@site/backend/paths/web";

export interface DocPage {
	readonly path: string;
	readonly title: string;
	readonly says: string;
}

export const VOCABULARY_PAGE: DocPage = {
	path: urls.docvocab(),
	title: "Vocabulary",
	says: "Each of Psytogen's own words in a sentence or two, in the order a newcomer meets them, with the page that says more.",
};

export const DOC_PAGES: readonly DocPage[] = [
	{
		path: urls.docevents(),
		title: "The event store",
		says: "Every change to an entity is a fact added to one table, and its state is those facts read in order.",
	},
	{
		path: urls.docreadmodel(),
		title: "Read models",
		says: "An entity's facts folded into a shape made for reading, kept in one of four ways.",
	},
	{
		path: urls.docflows(),
		title: "Durable flows",
		says: "Code whose steps are recorded, so that after a crash it carries on without running a finished step again.",
	},
	{
		path: urls.docwaits(),
		title: "Waits",
		says: "A flow stopping until a timer ends or a signal comes, such as a person's answer.",
	},
	{
		path: urls.docagents(),
		title: "Agents and subagents",
		says: "Which agents exist is data an admin records, how each behaves is code, and an agent hands a task to another only once the person approves.",
	},
	{
		path: urls.docthreads(),
		title: "Threads",
		says: "One conversation carried across segments, each closing into the next with a summary and the last few messages.",
	},
	{
		path: urls.docevals(),
		title: "Evals",
		says: "A recorded run cut at a named point and run forward under a change, its verdict compared with the committed one.",
	},
	{
		path: urls.docmodels(),
		title: "Models",
		says: "The model behind one interface, the cost of each answer recorded against a budget, and retrieval over documents on Postgres.",
	},
];

export const LIVE_PAGES: readonly DocPage[] = [
	{
		path: urls.docchanging(),
		title: "Changing a flow",
		says: "A flow's code is changed while started runs of it are still open: its version, what stops a deploy, and how the open ones cross.",
	},
	{
		path: urls.docsignin(),
		title: "Signing in",
		says: "The accounts a generated project has: an address is proved before it signs in, and a forgotten password is replaced by a link.",
	},
	{
		path: urls.docpersonal(),
		title: "A person's data",
		says: "What a project can do when a person asks for their data, or asks to be erased, once a command has added it.",
	},
	{
		path: urls.docdeploying(),
		title: "Deploying",
		says: "The steps between a commit and a live version: a plan that can stop it, a short pause, and what serves when a step fails.",
	},
	{
		path: urls.docbackups(),
		title: "Copies and restores",
		says: "The database copied each day under a key you make: how a copy is put back, what it does not hold, and who stays erased.",
	},
	{
		path: urls.docwatching(),
		title: "Watching a running project",
		says: "Whether it is well, what it is doing now, and what one run of a flow did: health, metrics, traces and the observatory page.",
	},
];

const EVERY_PAGE = [...DOC_PAGES, ...LIVE_PAGES];

export function docPage(path: string): DocPage {
	const page = EVERY_PAGE.find((candidate) => candidate.path === path);
	if (page === undefined) throw new Error(`${path}: no documentation page`);
	return page;
}
