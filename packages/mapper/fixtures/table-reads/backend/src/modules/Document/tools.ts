import { tool } from "@psytogen/flow";

export const searchTool = (limit: number) =>
	tool({
		name: "search",
		description: `Searches the chunks, at most ${limit}.`,
		input: {},
		run: () => [],
	});

export const pairTool = (first: boolean) =>
	first
		? tool({ name: "left", description: "Left.", input: {}, run: () => [] })
		: tool({ name: "right", description: "Right.", input: {}, run: () => [] });
