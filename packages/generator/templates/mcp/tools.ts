import type { ToolAnnotations } from "@modelcontextprotocol/server";
import type {
	AgentToolOptions,
	Sends,
	Service,
	ServiceInput,
	ServiceNeeds,
	Whole,
	Writes,
} from "@psytogen/flow";
// psytogen:imports

// biome-ignore lint/suspicious/noExplicitAny: a tool offers a service of any schema
export type AnyService = Service<any, unknown, ServiceNeeds>;

export type Tool = {
	readonly name: string;
	readonly service: AnyService;
	readonly approval?: boolean;
};

type Approval<R> = Writes extends R
	? AgentToolOptions
	: Sends extends R
		? AgentToolOptions
		: Partial<AgentToolOptions>;

export function tool<S extends ServiceInput, O, R extends ServiceNeeds>(
	definition: {
		readonly name: string;
		readonly service: Whole<S, O, R>;
	} & Approval<R>,
): Tool {
	return definition;
}

export function annotationsOf(tool: Tool): ToolAnnotations {
	return tool.approval === undefined
		? { readOnlyHint: true }
		: { readOnlyHint: false, destructiveHint: tool.approval };
}

export const tools: Tool[] = [
	// psytogen:tools
];
