import type { Client } from "@modelcontextprotocol/client";
import type { Refusal } from "@psytogen/flow";
import { Effect, Option, Redacted, Schema } from "effect";

export interface McpServer {
	readonly url: Redacted.Redacted<string>;
	readonly token: Option.Option<Redacted.Redacted<string>>;
}

export interface McpListed {
	readonly name: string;
	readonly description: string;
	readonly inputSchema: unknown;
}

export const MCP_WITHIN = 60_000;

export const MCP_MOST_BYTES = 1024 * 1024;

export const MCP_KEPT_BYTES = 64 * 1024;

const TOLD = 200;
const PAGES = 20;
const AGAIN = "tell the person it is unavailable now, or try again later";

class Failed {
	constructor(
		readonly what: string,
		readonly next = AGAIN,
	) {}
}

type Call = {
	readonly client: Client;
	readonly options: { readonly signal: AbortSignal; readonly timeout: number };
	readonly secrets: readonly string[];
};

const scrubbed = (text: string, secrets: readonly string[]): string =>
	secrets.reduce(
		(each, secret) =>
			secret.length === 0 ? each : each.split(secret).join("<redacted>"),
		text,
	);

const told = (text: string, secrets: readonly string[]): string => {
	const plain = scrubbed(text, secrets).replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ");
	const points = [...plain];
	return points.length > TOLD ? `${points.slice(0, TOLD).join("")}…` : plain;
};

const kept = (text: string): string => {
	const bytes = Buffer.from(text, "utf8");
	if (bytes.length <= MCP_KEPT_BYTES) return text;
	const head = new TextDecoder()
		.decode(bytes.subarray(0, MCP_KEPT_BYTES))
		.replace(/�$/u, "");
	return `${head}\n[cut: the server answered ${bytes.length} bytes, the first ${MCP_KEPT_BYTES} kept]`;
};

const objectOf = (value: unknown): Record<string, unknown> | undefined =>
	typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;

function urlOf(server: McpServer): URL {
	let url: URL;
	try {
		url = new URL(Redacted.value(server.url));
	} catch {
		throw new Failed("is refused: its URL is not a URL");
	}
	if (url.protocol !== "https:" && url.protocol !== "http:") {
		throw new Failed("is refused: its URL is neither https nor http");
	}
	if (url.username !== "" || url.password !== "") {
		throw new Failed(
			"is refused: its URL holds a user or a password; set its token instead",
		);
	}
	return url;
}

const capped = (
	body: ReadableStream<Uint8Array>,
	stop: (failed: Failed) => Failed,
): ReadableStream<Uint8Array> => {
	const reader = body.getReader();
	let size = 0;
	return new ReadableStream({
		async pull(controller) {
			const read = await reader.read().catch(() => undefined);
			if (read === undefined) {
				return controller.error(stop(new Failed("broke off its answer")));
			}
			if (read.done) return controller.close();
			size += read.value.byteLength;
			if (size > MCP_MOST_BYTES) {
				controller.error(
					stop(new Failed(`answered more than ${MCP_MOST_BYTES} bytes`)),
				);
				return reader.cancel().catch(() => {});
			}
			controller.enqueue(read.value);
		},
		cancel: (reason) => reader.cancel(reason),
	});
};

function within<A>(
	label: string,
	what: string,
	server: () => McpServer,
	work: (call: Call) => Promise<A>,
	timeout = MCP_WITHIN,
): Effect.Effect<A, Refusal> {
	return Effect.tryPromise({
		try: async (interrupted) => {
			let reached: McpServer;
			try {
				reached = server();
			} catch (error) {
				throw new Failed(
					`is not set up: ${told(error instanceof Error ? error.message : String(error), [])}`,
					"tell the person; the project's engineers set it in .env (.env.example names it)",
				);
			}
			const url = urlOf(reached);
			const token = Option.map(reached.token, Redacted.value);
			const secrets = [
				...(Option.isSome(token) ? [token.value] : []),
				url.href,
				`${url.pathname}${url.search}`,
				url.search,
				url.pathname,
			].filter((secret) => secret.length > 1);
			const sdk = await import("@modelcontextprotocol/client").catch(() => {
				throw new Failed(
					"is not set up: @modelcontextprotocol/client is not installed",
					"tell the person; the project's engineers run pnpm install",
				);
			});
			const ended = AbortSignal.timeout(timeout);
			const bounded = AbortSignal.any([interrupted, ended]);
			const stopped = new AbortController();
			const signal = AbortSignal.any([bounded, stopped.signal]);
			let failed: Failed | undefined;
			const stop = (each: Failed): Failed => {
				failed ??= each;
				stopped.abort();
				return each;
			};
			const failedOf = (error: unknown): Failed =>
				error instanceof Failed
					? error
					: error instanceof sdk.ProtocolError
						? new Failed(`answered an error: ${told(error.message, secrets)}`)
						: error instanceof sdk.SdkError &&
								error.code === sdk.SdkErrorCode.ListPaginationExceeded
							? new Failed(`listed more than ${PAGES} pages of tools`)
							: error instanceof TypeError
								? new Failed("could not be reached")
								: new Failed("answered what is not MCP");
			const transport = new sdk.StreamableHTTPClientTransport(url, {
				requestInit: {
					headers: Option.isSome(token)
						? { authorization: `Bearer ${token.value}` }
						: {},
				},
				reconnectionScheduler: () => {
					stop(new Failed("answered no result"));
				},
				fetch: async (input, init) => {
					const method = init?.method ?? "GET";
					if (
						String(input) !== url.href ||
						(method !== "POST" && method !== "DELETE")
					) {
						return new Response(null, { status: 405 });
					}
					const sent =
						typeof init?.body === "string"
							? objectOf(JSON.parse(init.body))
							: undefined;
					if (method === "POST" && typeof sent?.method !== "string") {
						throw stop(new Failed("sent a request of its own, never answered"));
					}
					const response = await fetch(input, {
						...init,
						redirect: "error",
						signal: AbortSignal.any([
							...(init?.signal ? [init.signal] : []),
							method === "DELETE" ? bounded : signal,
						]),
					});
					if (!response.ok) {
						await response.body?.cancel().catch(() => {});
						throw stop(new Failed(`answered HTTP ${response.status}`));
					}
					if (response.status === 202 && sent?.id !== undefined) {
						await response.body?.cancel().catch(() => {});
						throw stop(new Failed("answered no result"));
					}
					if (response.body === null) return response;
					const body = capped(response.body, stop);
					const type = response.headers.get("content-type") ?? "";
					if (!type.toLowerCase().startsWith("application/json")) {
						return new Response(body, response);
					}
					const text = await new Response(body).text();
					if (text.trimStart().startsWith("[")) {
						throw stop(new Failed("answered what is not MCP"));
					}
					return new Response(text, response);
				},
			});
			const client = new sdk.Client(
				{ name: "psytogen", version: "0.0.0" },
				{ listMaxPages: PAGES },
			);
			client.onerror = (error) => stop(failedOf(error));
			try {
				await client.connect(transport, { signal, timeout });
				return await work({ client, options: { signal, timeout }, secrets });
			} catch (error) {
				if (ended.aborted) {
					throw new Failed(`timed out after ${timeout / 1000} seconds`);
				}
				throw failed ?? failedOf(error);
			} finally {
				await transport.terminateSession().catch(() => {});
				await client.close().catch(() => {});
			}
		},
		catch: (error): Refusal => ({
			reason: `${label}: ${what} ${error instanceof Failed ? error.what : "failed"}`,
			next: error instanceof Failed ? error.next : AGAIN,
			kind: "unavailable",
		}),
	});
}

const textOf = (result: Awaited<ReturnType<Client["callTool"]>>): string =>
	result.content.length > 0
		? result.content
				.map((part) =>
					part.type === "text" ? part.text : `[${part.type} not read]`,
				)
				.join("\n")
		: result.structuredContent === undefined
			? ""
			: JSON.stringify(result.structuredContent);

export const mcpCall = (
	server: () => McpServer,
	label: string,
	tool: string,
	input: unknown,
	timeout = MCP_WITHIN,
): Effect.Effect<{ readonly text: string }, Refusal> =>
	within(
		label,
		`the tool ${tool}`,
		server,
		async (call) => {
			const result = await call.client.callTool(
				{ name: tool, arguments: input as Record<string, unknown> },
				call.options,
			);
			const text = scrubbed(textOf(result), call.secrets);
			if (result.isError === true) {
				throw new Failed(`answered an error: ${told(text, [])}`);
			}
			return { text: kept(text) };
		},
		timeout,
	);

export const mcpTools = (
	server: () => McpServer,
	label: string,
	timeout = MCP_WITHIN,
): Effect.Effect<readonly McpListed[], Refusal> =>
	within(
		label,
		"listing its tools",
		server,
		async (call) =>
			(await call.client.listTools(undefined, call.options)).tools.map(
				(tool) => ({
					name: tool.name,
					description: tool.description ?? "",
					inputSchema: tool.inputSchema,
				}),
			),
		timeout,
	);

const typeOf = (schema: unknown): string => {
	const object = objectOf(schema) ?? {};
	const types = (Array.isArray(object.type) ? object.type : [object.type])
		.filter((type) => typeof type === "string" && type !== "null")
		.map(String);
	if (types[0] !== undefined) return types[0];
	const members = [object.anyOf, object.oneOf].find(Array.isArray) ?? [];
	return members.map(typeOf).find((type: string) => type !== "any") ?? "any";
};

const shapeOf = (schema: unknown): string => {
	const object = objectOf(schema) ?? {};
	const properties = objectOf(object.properties) ?? {};
	const required = new Set(
		Array.isArray(object.required) ? object.required.map(String) : [],
	);
	return Object.entries(properties)
		.map(
			([name, each]) =>
				`${name}${required.has(name) ? "" : "?"}: ${typeOf(each)}`,
		)
		.sort()
		.join(", ");
};

export const mcpDrift = (
	listed: readonly McpListed[],
	tool: string,
	offered: {
		readonly description: string;
		readonly input: Schema.Codec<unknown, unknown, never, never>;
	},
): readonly string[] => {
	const server = listed.find((each) => each.name === tool);
	if (server === undefined) {
		return [
			`${tool}: the server lists no such tool; it lists ${listed.map((each) => each.name).join(", ") || "none"}`,
		];
	}
	const ours = Schema.toJsonSchemaDocument(offered.input).schema;
	return [
		...(server.description === offered.description
			? []
			: [
					`${tool}: its description differs from the server's, ${JSON.stringify(server.description)}`,
				]),
		...(shapeOf(server.inputSchema) === shapeOf(ours)
			? []
			: [
					`${tool}: its input (${shapeOf(ours)}) differs from the server's (${shapeOf(server.inputSchema)}), ${JSON.stringify(server.inputSchema)}`,
				]),
	];
};
