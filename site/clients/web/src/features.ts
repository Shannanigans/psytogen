import { urls } from "@site/backend/paths/web";

export interface Feature {
	readonly name: string;
	readonly says: string;
	readonly docs?: readonly [string] | readonly [string, string];
}

export const CODING_AGENT: readonly Feature[] = [
	{
		name: "Commands that write",
		says: "`psytogen new` writes a project and the `add` commands grow it: a module, a surface, a flow, a page, an agent type. Each writes the code, its declaration and its tests together.",
	},
	{
		name: "A briefing",
		says: "Every project is written with a briefing for its coding agent and a way of working, for whichever coding tool the team uses.",
	},
	{
		name: "Reference in the command",
		says: "Each command prints its usage with `--help` and its whole reference with `--help --all`, so the agent reads the rules where it works.",
	},
	{
		name: "Gates it can run",
		says: "The check, the tests and the evals each end in a verdict a program can read, so an agent knows when its work is done.",
	},
];

const durableExecution: Feature = {
	name: "Durable execution",
	says: "Flows record each step in Postgres and resume from the last one after a crash.",
	docs: [urls.docflows()],
};
const orchestration: Feature = {
	name: "Orchestration",
	says: "Child flows, signals, timers and waits.",
	docs: [urls.docflows()],
};
const agents: Feature = {
	name: "Agents",
	says: "Agent types, long-running conversations, agents that are always on, and delegation to other agents.",
	docs: [urls.docagents()],
};
const toolSupport: Feature = {
	name: "Tool support",
	says: "An agent's tool runs as a recorded step. A project's services can also be offered to outside agents, over the protocol MCP.",
	docs: [urls.docagents()],
};
const humanInTheLoop: Feature = {
	name: "Human in the loop",
	says: "A tool can require approval, and a flow can wait days for a person.",
	docs: [urls.docwaits()],
};
const models: Feature = {
	name: "Models",
	says: "One interface, and an adapter for each provider: Google's and xAI's are supplied, xAI's never yet run against its models, and you can write another.",
	docs: [urls.docmodels()],
};
const tokenAndCostTracking: Feature = {
	name: "Token and cost tracking",
	says: "Every model call records what it used and its price, a budget stops a conversation, and a wrong price can be put right.",
	docs: [urls.docmodels()],
};
const tracing: Feature = {
	name: "Tracing",
	says: "Read from the recorded steps instead of added instrumentation, and exportable as OpenTelemetry.",
	docs: [urls.docflows()],
};
const evals: Feature = {
	name: "Evals",
	says: "Run a recorded run forward again from a named point, and compare its verdict with the accepted one.",
	docs: [urls.docevals()],
};
const rag: Feature = {
	name: "RAG",
	says: "A corpus, embeddings and retrieval on pgvector.",
	docs: [urls.docmodels()],
};
const realTimeStreaming: Feature = {
	name: "Real-time streaming",
	says: "Model output streams to the client, and pages reload when an agent changes the data.",
	docs: [urls.docthreads(), urls.docreadmodel()],
};
const eventSourcedEntities: Feature = {
	name: "Event-sourced entities with read models",
	says: "Every change is recorded as a fact, with read models built from them.",
	docs: [urls.docevents(), urls.docreadmodel()],
};
const agentWorkspace: Feature = {
	name: "Agent workspace",
	says: "The client tells the agent which page and record the person has open, and the agent can use only that page's tools.",
	docs: [urls.docagents()],
};

export const PROJECT_AGENTS: readonly Feature[] = [
	durableExecution,
	orchestration,
	agents,
	toolSupport,
	humanInTheLoop,
	models,
	tokenAndCostTracking,
	tracing,
	evals,
	rag,
	realTimeStreaming,
	eventSourcedEntities,
	agentWorkspace,
];

export const GROUPS = {
	execution: [durableExecution, orchestration, humanInTheLoop],
	agents: [agents, toolSupport, agentWorkspace],
	models: [models, tokenAndCostTracking, realTimeStreaming],
	knowingWhatHappened: [tracing, evals],
	data: [eventSourcedEntities, rag],
} as const satisfies Readonly<Record<string, readonly Feature[]>>;

export const ONCE_LIVE: readonly Feature[] = [
	{
		name: "Changing a flow",
		says: "Each run of a flow keeps to the version it began under, and a deploy stops when a changed flow has open runs and nobody has said what becomes of them.",
		docs: [urls.docchanging()],
	},
	{
		name: "Signing in",
		says: "Accounts by email address and password, the address proved before it signs in, and a forgotten password replaced by a link.",
		docs: [urls.docsignin()],
	},
	{
		name: "A person's data",
		says: "One command adds what a project needs to hand a person their data, or to erase them.",
		docs: [urls.docpersonal()],
	},
	{
		name: "Deploying",
		says: "An image, the steps before a version goes live, and five commands. Railway's adapter is supplied, and you can write another host's.",
		docs: [urls.docdeploying()],
	},
	{
		name: "Copies and restores",
		says: "The database copied each day, sealed with your own key, and put back by one command.",
		docs: [urls.docbackups()],
	},
	{
		name: "Watching",
		says: "Its health at one address, metrics and traces sent to a collector you name, and each run read back from its record.",
		docs: [urls.docwatching()],
	},
];

export const OBSERVATORY: readonly Feature[] = [
	{
		name: "The map",
		says: "Read from the code: modules, API surfaces, pages, flows, tables, and who may access what.",
	},
	{
		name: "The check",
		says: "Fails when the code drifts from its declared structure.",
	},
	{
		name: "The diff",
		says: "The map compared between two commits, so a branch is reviewed as what was added before any code is read.",
	},
	{
		name: "The observatory page",
		says: "The map as a page on your own machine, with the flows that run, wait or fail in the database you point it at.",
	},
];
