import { urls } from "@site/backend/paths/web";

export interface Feature {
	readonly name: string;
	readonly says: string;
	readonly docs?: readonly [string] | readonly [string, string];
}

export const CODING_AGENT: readonly Feature[] = [
	{
		name: "Commands that write",
		says: "There is a command for each part, such as a module, a flow, a page or an agent type. It writes the code and its declaration.",
	},
	{
		name: "A briefing",
		says: "Each project tells Claude, Gemini, Copilot or another coding agent how to work in it, and each command explains itself with `--help`.",
	},
	{
		name: "Gates it can run",
		says: "The check, the tests and the evals each pass or fail, and the lint rules refuse unsafe calls in a flow.",
	},
];

const durableExecution: Feature = {
	name: "Durable execution",
	says: "A flow records each step in Postgres, and after a crash it carries on from the last one.",
	docs: [urls.docflows()],
};
const orchestration: Feature = {
	name: "Orchestration",
	says: "A flow can start other flows and wait for them, repeat a job, or start when a fact is recorded.",
	docs: [urls.docflows()],
};
const agents: Feature = {
	name: "Agents",
	says: "Agents can hold long conversations, remember earlier days, stay always on and delegate tasks.",
	docs: [urls.docagents()],
};
const toolSupport: Feature = {
	name: "Tool support",
	says: "Your agents use your services as tools, and outside agents can use them over MCP.",
	docs: [urls.docagents()],
};
const humanInTheLoop: Feature = {
	name: "Human in the loop",
	says: "A tool can need approval, and a flow can wait days for an answer.",
	docs: [urls.docwaits()],
};
const models: Feature = {
	name: "Models",
	says: "We supply adapters for Google and xAI, and you can write others. We have never run xAI's on its real models.",
	docs: [urls.docmodels()],
};
const tokenAndCostTracking: Feature = {
	name: "Token and cost tracking",
	says: "Each call records its tokens and price, a budget stops a conversation, and a limit holds how many conversations a person can start in a day.",
	docs: [urls.docmodels()],
};
const tracing: Feature = {
	name: "Tracing",
	says: "A trace is made from the recorded steps, and your server can send it to your own collector by OpenTelemetry's protocol.",
	docs: [urls.docflows()],
};
const evals: Feature = {
	name: "Evals",
	says: "You can run a recording again after a change and compare verdicts.",
	docs: [urls.docevals()],
};
const rag: Feature = {
	name: "RAG",
	says: "Agents can search your documents, and they find only what the person may read.",
	docs: [urls.docmodels()],
};
const realTimeStreaming: Feature = {
	name: "Real-time streaming",
	says: "Answers stream to the page as the model writes them.",
	docs: [urls.docthreads(), urls.docreadmodel()],
};
const eventSourcedEntities: Feature = {
	name: "Event-sourced entities with read models",
	says: "Each change is a recorded fact, and your pages read tables built from the facts.",
	docs: [urls.docevents(), urls.docreadmodel()],
};
const agentWorkspace: Feature = {
	name: "Agent workspace",
	says: "An agent knows which page a message came from, and it uses only that page's tools.",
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
