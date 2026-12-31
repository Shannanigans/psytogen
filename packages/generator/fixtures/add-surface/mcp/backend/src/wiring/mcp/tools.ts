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
import { find as orderFind } from "../../modules/Order/services/find.ts";
import { get as orderGet } from "../../modules/Order/services/get.ts";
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
	tool({ name: "order_getTool", service: orderGet, approval: true }),
	tool({ name: "order_findTool", service: orderFind, approval: true }),
	// psytogen:tools
];
