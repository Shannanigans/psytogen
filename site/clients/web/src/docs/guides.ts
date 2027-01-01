import { urls } from "@site/backend/paths/web";

export const GUIDES = [
	{
		path: urls.gives(),
		title: "Consolidation benefits",
		says: "Every project is built one way, and this page shows what you get from that, with real output.",
	},
	{
		path: urls.reading(),
		title: "Reading what an agent wrote",
		says: "An engineer reviews an agent's branch with three commands.",
	},
	{
		path: urls.yours(),
		title: "What is fixed and what is yours",
		says: "Psytogen chooses some parts of the stack for you, and you choose the rest.",
	},
	{
		path: urls.start(),
		title: "Start a project",
		says: "You write a new project, start it, and add a module, a flow and a page.",
	},
] as const;

export type Guide = (typeof GUIDES)[number];
