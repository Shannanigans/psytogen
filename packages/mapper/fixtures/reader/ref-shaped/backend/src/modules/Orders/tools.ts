type AgentTool = { name: string; run: () => string };

function defineTool(spec: AgentTool): AgentTool {
	return spec;
}

export const ordersAgentTools = [
	defineTool({ name: "orders_agent_lookup", run: () => "found" }),
];
