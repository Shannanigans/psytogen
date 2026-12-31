import {
	type CallToolResult,
	McpServer,
	type StandardSchemaWithJSON,
	WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server";
import { type Calling, ipOf, said } from "@psytogen/flow";
import { nameTools, TooManyRequests, wordsOf } from "@psytogen/runtime";
import { Cause, Effect, Exit } from "effect";
import type { FastifyInstance } from "fastify";
import { requireSession } from "../../modules/Auth/hooks.ts";
import { callingOf, ran } from "../../providers/offers/offers.ts";
import {
	headersOf,
	NO_URL,
	requestUrl,
	sendResponse,
} from "../../providers/offers/request.ts";
import {
	answered,
	errorLine,
	needsSignIn,
} from "../../providers/procedures/trpc.ts";
import { annotationsOf, type Tool, tools } from "./tools.ts";
// psytogen:hook-imports

export function mcpErrorLine(
	tool: string,
	service: string,
	failure: unknown,
	user: string | undefined,
): string {
	return `mcp: tool ${tool} (service ${service}) failed: ${errorLine(failure)}; ${user === undefined ? "no user" : `user ${user}`}\n`;
}

function text(value: string, error = false): CallToolResult {
	return {
		content: [{ type: "text", text: value }],
		...(error ? { isError: true } : {}),
	};
}

export async function answer(
	tool: Tool,
	calling: Calling,
	input: unknown,
	signIn = false,
): Promise<CallToolResult> {
	const exit = await Effect.runPromiseExit(
		ran(tool.service, input, calling, signIn),
	);
	if (Exit.isSuccess(exit)) return text(JSON.stringify(exit.value));
	const refusal = Cause.findErrorOption(exit.cause);
	if (refusal._tag === "Some") return text(said(refusal.value), true);
	const failure = Cause.squash(exit.cause);
	if (failure instanceof TooManyRequests) {
		return text(wordsOf(failure), true);
	}
	process.stderr.write(
		mcpErrorLine(tool.name, tool.service.name, failure, calling.user?.id),
	);
	return text(answered("the server failed this call", 500), true);
}

export function mountMcp(
	app: FastifyInstance,
	served: readonly Tool[] = tools,
): void {
	nameTools(served);
	app.route({
		method: "POST",
		url: "/mcp",
		onRequest: [requireSession],
		// psytogen:hooks
		handler: async (request, reply) => {
			const url = requestUrl(request);
			if (url === undefined) return reply.code(400).send(NO_URL);
			const session = await request.server.sessions.getSession(request);
			const address = ipOf(request);
			const server = new McpServer({ name: "mcp", version: "0.0.0" });
			for (const tool of served) {
				server.registerTool(
					tool.name,
					{
						description: tool.service.description,
						inputSchema: tool.service
							.input as unknown as StandardSchemaWithJSON,
						annotations: annotationsOf(tool),
					},
					(input) =>
						answer(
							tool,
							callingOf("mcp", session, address),
							input,
							needsSignIn(request),
						),
				);
			}
			const transport = new WebStandardStreamableHTTPServerTransport({
				sessionIdGenerator: undefined,
				enableJsonResponse: true,
			});
			await server.connect(transport);
			const response = await transport.handleRequest(
				new Request(url, {
					method: request.method,
					headers: headersOf(request.headers),
					body: JSON.stringify(request.body),
				}),
				{ parsedBody: request.body },
			);
			return sendResponse(
				reply,
				response,
				response.body === null ? null : await response.text(),
			);
		},
	});
}
