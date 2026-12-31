import { urls } from "@site/backend/paths/web";

export interface Entry {
	readonly id: string;
	readonly word: string;
	readonly says: string;
	readonly page?: string;
	readonly forms: readonly string[];
}

export interface Group {
	readonly id: string;
	readonly title: string;
	readonly words: readonly Entry[];
}

export const VOCABULARY = [
	{
		id: "the-two-sides",
		title: "The two sides",
		words: [
			{
				id: "harness",
				word: "Harness",
				says: "What an agent works inside: everything around the model that makes its work dependable. Psytogen has two: its command line, for the coding agent that builds a project, and the runtime a project's engineers define for the agents it runs.",
				page: urls.harness(),
				forms: ["harness", "harnesses"],
			},
			{
				id: "observatory",
				word: "Observatory",
				says: "The place an engineer watches an agentic system from, read from its code and its journal, never from a description someone has to keep up to date. Psytogen's is four tools: the map, the check, the diff and the observatory page.",
				page: urls.observatory(),
				forms: ["observatory", "observatories"],
			},
		],
	},
	{
		id: "what-a-project-keeps",
		title: "What a project keeps",
		words: [
			{
				id: "entity",
				word: "Entity",
				says: "One thing the system keeps track of, such as an order or an entry on a waitlist, stored under an id. What it holds now, its state, is worked out from its facts.",
				page: urls.docevents(),
				forms: ["entity", "entities"],
			},
			{
				id: "fact",
				word: "Fact",
				says: "A record of something that happened to an entity, added to one table in the order it happened and never rewritten, though a person's text can be emptied out of it. An entity's facts are its history: this is event sourcing.",
				page: urls.docevents(),
				forms: ["fact", "facts"],
			},
			{
				id: "module",
				word: "Module",
				says: "One part of a project, in a directory of its own: an entity, the rules that change it, and the surfaces, flows and tables that belong to it. Every table of a project belongs to one module.",
				page: `${urls.docevents()}#what-you-write`,
				forms: ["module", "modules"],
			},
			{
				id: "read-model",
				word: "Read model",
				says: "An entity's facts folded into a shape made for reading, usually a row of a table that a page can query across many entities. It can be thrown away and built again from the facts.",
				page: urls.docreadmodel(),
				forms: ["read model", "read models"],
			},
			{
				id: "surface",
				word: "Surface",
				says: "A way into the system: an HTTP route, a tRPC procedure, a command, or a tool, offered to outside agents over MCP or to the project's own. Each belongs to a module, which declares it.",
				forms: ["surface", "surfaces"],
			},
			{
				id: "declaration",
				word: "Declaration",
				says: "What a project states about itself that its code cannot say, such as which module a surface belongs to or which tools a page may use. What the code states is read from the code and never declared a second time.",
				page: `${urls.observatory()}#the-check`,
				forms: ["declaration", "declarations"],
			},
		],
	},
	{
		id: "how-work-runs",
		title: "How work runs",
		words: [
			{
				id: "flow",
				word: "Flow",
				says: "A function whose steps are recorded, so it can stop partway and carry on after a crash, a deploy or a long wait without running a finished step again. The worker, a loop in the project's own server, runs it.",
				page: urls.docflows(),
				forms: ["flow", "flows"],
			},
			{
				id: "step",
				word: "Step",
				says: "One recorded piece of a flow's work, such as a call to another service or a write to the database. Once its result is recorded, a run that resumes gets the result back instead of doing the work again.",
				page: urls.docflows(),
				forms: ["step", "steps"],
			},
			{
				id: "journal",
				word: "Journal",
				says: "The record of everything a flow has done, each step and the facts it wrote, kept as facts in the same table as every entity's history. The observatory reads what the system is doing from it.",
				page: urls.docflows(),
				forms: ["journal", "journals"],
			},
			{
				id: "wait",
				word: "Wait",
				says: "A point where a flow stops until a timer ends or a signal comes. While it waits nothing of it runs, so it can wait minutes or days.",
				page: urls.docwaits(),
				forms: ["wait", "waits", "waiting"],
			},
			{
				id: "signal",
				word: "Signal",
				says: "A named message sent to one flow, such as a person's answer from a page of the project. A wait that names it takes it.",
				page: urls.docwaits(),
				forms: ["signal", "signals"],
			},
			{
				id: "child-flow",
				word: "Child flow",
				says: "A flow that a step of another flow starts. It reports back to its parent as a signal, which a wait in the parent takes.",
				page: `${urls.docflows()}#how-it-works`,
				forms: ["child flow", "child flows"],
			},
			{
				id: "instance",
				word: "Instance",
				says: "One started run of a flow, open until it ends. It is only ever run by the version of the flow it began under, unless a migration carries it to a newer one.",
				page: urls.docchanging(),
				forms: ["instance", "instances"],
			},
		],
	},
	{
		id: "agents",
		title: "Agents",
		words: [
			{
				id: "kind",
				word: "Agent type",
				says: "The code of how an agent behaves: one flow that holds a conversation and asks a model at each message. Which agents exist, each with its persona, model and tools, is data an admin records.",
				page: urls.docagents(),
				forms: ["agent type", "agent types"],
			},
			{
				id: "delegate",
				word: "Delegate",
				says: "Another agent an agent may hand a task to; what other systems call a subagent. In a generated agent type it starts as a child flow once the person approves, and reports back.",
				page: urls.docagents(),
				forms: ["delegate", "delegates"],
			},
			{
				id: "port",
				word: "Port",
				says: "An interface through which a project's code asks something outside it, such as a model or the sending of email, so that the code names no provider. An adapter behind it speaks to the provider, and in tests a scripted one can take its place.",
				page: urls.docmodels(),
				forms: ["port", "ports"],
			},
			{
				id: "corpus",
				word: "Corpus",
				says: "A module of a project's own documents, each split into pieces kept with their text and embeddings in the project's Postgres. Retrieval finds the pieces near a question, by meaning and by words at once, for a model to read.",
				page: urls.docmodels(),
				forms: ["corpus"],
			},
			{
				id: "eval",
				word: "Eval",
				says: "A test of a flow against its own past: a recorded run, cut at a named point and run forward under a named change, its verdict compared with the one committed beside it. Evals run only when asked.",
				page: urls.docevals(),
				forms: ["eval", "evals"],
			},
		],
	},
	{
		id: "what-an-engineer-watches",
		title: "What an engineer watches",
		words: [
			{
				id: "map",
				word: "Map",
				says: "What `psytogen map` draws from the code: a project's modules, surfaces, pages, flows, tables, and who may access what. Nobody draws it and nobody keeps it up to date; it is read again each time.",
				page: `${urls.observatory()}#the-map`,
				forms: ["map", "maps"],
			},
			{
				id: "check",
				word: "Check",
				says: "What `psytogen check` does: it compares the code with the project's declaration and fails on each difference, named with its file. A coding agent runs it to know its work still fits.",
				page: `${urls.observatory()}#the-check`,
				forms: ["check"],
			},
			{
				id: "diff",
				word: "Diff",
				says: "What `psytogen diff` does: it compares the map at two commits, so a branch is reviewed as what it adds, a surface, a page, a flow that now waits for a person, before any code is read.",
				page: `${urls.observatory()}#the-diff`,
				forms: ["diff"],
			},
			{
				id: "observatory-page",
				word: "Observatory page",
				says: "What `psytogen view` serves: the map as a page on this machine, with the project's database beside it, so the flows running, waiting for a person and failing show too.",
				page: `${urls.observatory()}#the-observatory-page`,
				forms: ["observatory page"],
			},
			{
				id: "plan",
				word: "Plan",
				says: "What `psytogen plan` makes before a deploy: the new code held against the database in use. It stops the deploy where open flows or facts would have no code to read them, or a flow with open runs changed and its version did not.",
				page: urls.docdeploying(),
				forms: ["plan"],
			},
		],
	},
	{
		id: "not-built-yet",
		title: "Not built yet",
		words: [
			{
				id: "operations-service",
				word: "Operations service",
				says: "Not built: a separate service, to be granted read access to projects that are deployed, which reads their journals and shows an engineer which flows run, wait or failed, and what they cost.",
				page: `${urls.future()}#the-operations-service`,
				forms: ["operations service"],
			},
			{
				id: "constellation",
				word: "Constellation mode",
				says: "Not built: several connected Psytogen applications drawn together on one map, showing which calls which and where a flow in one waits on another.",
				page: `${urls.future()}#constellation-mode`,
				forms: ["constellation", "constellation mode"],
			},
		],
	},
] as const satisfies readonly Group[];

export type WordId = (typeof VOCABULARY)[number]["words"][number]["id"];

export const WORDS: readonly Entry[] = VOCABULARY.flatMap(
	(group: Group) => group.words,
);
