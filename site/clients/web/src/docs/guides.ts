import { urls } from "@site/backend/paths/web";

export const GUIDES = [
	{
		path: urls.gives(),
		title: "What consolidation gives",
		says: "Six things that follow when every layer of a project knows the others, each with output to look at.",
	},
	{
		path: urls.reading(),
		title: "Reading what an agent wrote",
		says: "One branch, from the first command an engineer runs on it to the last.",
	},
	{
		path: urls.yours(),
		title: "What is fixed and what is yours",
		says: "Which parts of the stack are chosen for you, and which you write an adapter for.",
	},
	{
		path: urls.start(),
		title: "Start a project",
		says: "From nothing to a running project, then a module, a flow and a page.",
	},
] as const;

export type Guide = (typeof GUIDES)[number];
