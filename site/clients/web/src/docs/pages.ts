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
		says: "Every change to an entity is a fact added to one table, and its state is those facts read in order.",
	},
	{
		path: urls.docreadmodel(),
		title: "Read models",
		says: "An entity's facts folded into a shape made for reading, kept in one of four ways.",
	},
	{
		path: urls.docagents(),
		title: "Agents and delegates",
		says: "Which agents exist is data an admin records, how each behaves is code, and an agent hands a task to another only once the person approves.",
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

/** The section Durable flows, in the order it is read. */
export const FLOW_PAGES: readonly DocPage[] = [
	{
		path: urls.docflows(),
		title: "Writing a flow",
		says: "A flow from nothing to its trace: the command that adds it, its code read step by step, a run, and a server stopped partway.",
	},
	{
		path: urls.doclifecycle(),
		title: "The states of a flow",
		says: "Every state a started flow can be in, what moves it from one to the next, and the command for each that needs you.",
	},
	{
		path: urls.docguarantees(),
		title: "What is guaranteed",
		says: "What Temporal's pages promise of durable execution, sentence by sentence, each tested on Psytogen's engine, with the result.",
	},
	{
		path: urls.docwaits(),
		title: "Time and messages",
		says: "How a flow waits for a time or for a person, repeats a job, and what each wait gives back.",
	},
	{
		path: urls.docthreads(),
		title: "Child flows and long histories",
		says: "A flow that starts another and waits for its end, work done once, and a long flow or conversation closing into its next segment.",
	},
	{
		path: urls.docchanging(),
		title: "Flow migration",
		says: "What to do when a flow's code changes while started runs of it are open, in the order a deploy asks for it.",
	},
];

export const LIVE_PAGES: readonly DocPage[] = [
	{
		path: urls.docsignin(),
		title: "Auth",
		says: "The accounts a generated project has: an address is proved before it signs in, and a forgotten password is replaced by a link.",
	},
	{
		path: urls.docpersonal(),
		title: "GDPR support",
		says: "What a project can do when a person asks for their data, or asks to be erased, once a command has added it.",
	},
	{
		path: urls.docdeploying(),
		title: "Deployment",
		says: "The steps between a commit and a live version: a plan that can stop it, a short pause, and what serves when a step fails.",
	},
	{
		path: urls.docbackups(),
		title: "Backups",
		says: "The database copied each day under a key you make: how a copy is put back, what it does not hold, and who stays erased.",
	},
	{
		path: urls.docwatching(),
		title: "Telemetry",
		says: "Whether it is well, what it is doing now, and what one run of a flow did: health, metrics, traces and the observatory page.",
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
