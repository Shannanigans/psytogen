import { McpServer } from "@modelcontextprotocol/server";
import type { FastifyInstance } from "fastify";
import { tools } from "./tools.ts";

export function mountMcp(app: FastifyInstance): void {
	const names = tools.map((t) => t.name);
	app.route({
		method: "POST",
		url: "/mcp",
		handler: async () => {
			const server = new McpServer({ name: "ref-shaped", version: "0.0.0" });
			return { server: server.constructor.name, tools: names };
		},
	});
}
