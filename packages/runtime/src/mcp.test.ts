import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Effect, Exit, Option, Redacted, Schema } from "effect";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
	MCP_KEPT_BYTES,
	MCP_MOST_BYTES,
	type McpServer,
	mcpCall,
	mcpDrift,
	mcpTools,
} from "./mcp.js";

const TOKEN = "fake-token-0123456789";
const KEY = "fake-query-key-9876";

type Answer = (params: Record<string, unknown>, path: string) => unknown;

const TOOLS: Record<string, Answer> = {
	echo: (params) => ({
		content: [{ type: "text", text: JSON.stringify(params.arguments) }],
	}),
	open: (params) => ({
		content: [{ type: "text", text: JSON.stringify(params.arguments) }],
	}),
	failing: (_, path) => ({
		content: [{ type: "text", text: `refused with ${TOKEN}\nat ${path}` }],
		isError: true,
	}),
	leaky: (_, path) => ({
		content: [{ type: "text", text: `${TOKEN} at ${path}` }],
	}),
	large: () => ({
		content: [{ type: "text", text: "é".repeat(MCP_KEPT_BYTES) }],
	}),
	huge: () => ({
		content: [{ type: "text", text: "x".repeat(MCP_MOST_BYTES) }],
	}),
	slow: () =>
		new Promise((answer) => setTimeout(() => answer({ content: [] }), 2000)),
};

let server: Server;
let elsewhere: Server;
let base = "";
let url = "";
let other = "";
const seen: string[] = [];
const reachedElsewhere: string[] = [];
const closed: string[] = [];
let sessions = 0;

const listen = async (each: Server) => {
	await new Promise<void>((listening) =>
		each.listen(0, "127.0.0.1", listening),
	);
	return `http://127.0.0.1:${(each.address() as AddressInfo).port}`;
};

beforeAll(async () => {
	server = createServer((request, response) => {
		let body = "";
		request.on("data", (chunk) => {
			body += chunk;
		});
		request.on("end", async () => {
			const path = String(request.url);
			const mode = path.split("?")[0]?.split("/")[1];
			seen.push(
				`${request.method} ${mode} ${String(request.headers.authorization)} ${body}`,
			);
			if (request.method === "DELETE") {
				closed.push(String(request.headers["mcp-session-id"]));
				return response.writeHead(200).end();
			}
			if (mode === "away" || mode === "here") {
				const to = mode === "away" ? `${other}/mcp` : "/moved";
				return response.writeHead(307, { location: to }).end();
			}
			if (mode === "locked") {
				return response
					.writeHead(401, {
						"www-authenticate": `Bearer resource_metadata="${other}/.well-known/oauth-protected-resource"`,
					})
					.end();
			}
			const message = JSON.parse(body) as {
				id?: number;
				method: string;
				params: Record<string, unknown>;
			};
			if (
				message.id === undefined ||
				(mode === "accepted" && message.method === "tools/call")
			) {
				return response.writeHead(202).end();
			}
			const session =
				message.method !== "initialize"
					? undefined
					: mode === "sessions"
						? `s${++sessions}`
						: mode === "ended"
							? "ended"
							: undefined;
			const result =
				message.method === "initialize"
					? {
							protocolVersion: "2025-06-18",
							capabilities: { tools: {} },
							serverInfo: { name: "stub", version: "1.0.0" },
						}
					: message.method === "tools/list"
						? mode === "endless"
							? {
									tools: [],
									nextCursor: `${Number(message.params?.cursor ?? 0) + 1}`,
								}
							: message.params?.cursor === undefined
								? {
										tools: [
											{
												name: "echo",
												description: "Echoes its text.",
												inputSchema: {
													type: "object",
													properties: { text: { type: "string" } },
													required: ["text"],
												},
											},
										],
										nextCursor: "2",
									}
								: {
										tools: [
											{
												name: "failing",
												description: "Fails.",
												inputSchema: { type: "object" },
											},
										],
									}
						: mode === "sessions"
							? {
									content: [
										{
											type: "text",
											text: String(request.headers["mcp-session-id"]),
										},
									],
								}
							: await TOOLS[String(message.params.name)]?.(
									message.params,
									path,
								);
			const answer = JSON.stringify({ jsonrpc: "2.0", id: message.id, result });
			if (
				message.method === "tools/call" &&
				(mode === "asks" || mode === "lists")
			) {
				response.writeHead(200, { "content-type": "text/event-stream" });
				response.write(
					`data: ${JSON.stringify({ jsonrpc: "2.0", id: "a1", method: mode === "asks" ? "ping" : "tools/list" })}\n\n`,
				);
				return setTimeout(() => response.end(`data: ${answer}\n\n`), 50);
			}
			if (message.method === "tools/call" && mode === "ended") {
				return response.writeHead(500).end();
			}
			if (message.method === "tools/call" && mode === "batch") {
				response.writeHead(200, { "content-type": "application/json" });
				return response.end("[]");
			}
			if (message.method === "tools/call" && mode === "primed") {
				response.writeHead(200, { "content-type": "text/event-stream" });
				return response.end("id: e1\ndata:\n\n");
			}
			if (message.method === "tools/call" && mode === "garbled") {
				response.writeHead(200, { "content-type": "text/event-stream" });
				return response.write("data: {not json\n\n");
			}
			if (message.method === "tools/call" && mode === "flood") {
				response.writeHead(200, { "content-type": "text/event-stream" });
				const timer = setInterval(
					() => response.write(`: ${"f".repeat(65_536)}\n\n`),
					5,
				);
				return response.on("close", () => clearInterval(timer));
			}
			if (message.params?.name === "erring") {
				response.writeHead(200, { "content-type": "application/json" });
				return response.end(
					JSON.stringify({
						jsonrpc: "2.0",
						id: message.id,
						error: {
							code: -32000,
							message: `bad bearer ${TOKEN} at ${path}\u0007${"z".repeat(5000)}`,
						},
					}),
				);
			}
			if (message.params?.name === "open") {
				response.writeHead(200, { "content-type": "text/event-stream" });
				return response.write(`data: ${answer}\n\n`);
			}
			response.writeHead(200, {
				"content-type": "application/json",
				...(session === undefined ? {} : { "mcp-session-id": session }),
			});
			response.end(answer);
		});
	});
	elsewhere = createServer((request, response) => {
		reachedElsewhere.push(`${request.method} ${request.url}`);
		response.writeHead(200).end("{}");
	});
	base = await listen(server);
	url = `${base}/mcp`;
	other = await listen(elsewhere);
});

afterAll(() => {
	for (const each of [server, elsewhere]) {
		each.closeAllConnections();
		each.close();
	}
});

const at =
	(mode = "mcp"): (() => McpServer) =>
	() => ({
		url: Redacted.make(`${base}/${mode}?key=${KEY}`),
		token: Option.some(Redacted.make(TOKEN)),
	});
const reached = at();

const refusalOf = async (effect: Effect.Effect<unknown, unknown>) => {
	const exit = await Effect.runPromiseExit(effect);
	if (Exit.isSuccess(exit)) throw new Error("it answered");
	return JSON.stringify(exit.cause);
};

describe("mcpCall", () => {
	test("answers a tool's text, sending the token as a bearer, the token and the URL never in it", async () => {
		const answer = await Effect.runPromise(
			mcpCall(reached, "Docs.wiki", "echo", { text: "hi" }),
		);
		expect(answer).toEqual({ text: '{"text":"hi"}' });
		expect(seen.at(-1)).toContain(`Bearer ${TOKEN}`);
		expect(
			await Effect.runPromise(mcpCall(reached, "Docs.wiki", "leaky", {})),
		).toEqual({ text: "<redacted> at <redacted>" });
	});

	test("a tool's error and a server's are unavailable in bounded words, the token and the URL never in them", async () => {
		const words = await refusalOf(mcpCall(reached, "Docs.wiki", "failing", {}));
		expect(words).toContain(
			"Docs.wiki: the tool failing answered an error: refused with <redacted> at <redacted>",
		);
		expect(words).toContain('"kind":"unavailable"');
		const erring = await refusalOf(mcpCall(reached, "Docs.wiki", "erring", {}));
		expect(erring).toContain(
			"Docs.wiki: the tool erring answered an error: bad bearer <redacted> at <redacted> zzz",
		);
		expect(erring).toMatch(/z{150}…"/);
		expect(erring).not.toMatch(/z{200}/);
		for (const secret of [TOKEN, KEY, url, "\\u0007"]) {
			expect(words).not.toContain(secret);
			expect(erring).not.toContain(secret);
		}
	});

	test("an answer on a stream the server leaves open is read, and a URL holding a user or neither https nor http is refused", async () => {
		expect(
			await Effect.runPromise(
				mcpCall(reached, "Docs.wiki", "open", { text: "hi" }, 2000),
			),
		).toEqual({ text: '{"text":"hi"}' });
		const named = await refusalOf(
			mcpCall(
				() => ({
					url: Redacted.make(url.replace("//", `//ada:${KEY}@`)),
					token: Option.none(),
				}),
				"Docs.wiki",
				"echo",
				{},
			),
		);
		expect(named).toContain(
			"Docs.wiki: the tool echo is refused: its URL holds a user or a password",
		);
		expect(named).not.toContain(KEY);
		expect(
			await refusalOf(
				mcpCall(
					() => ({
						url: Redacted.make(url.replace("http:", "ftp:")),
						token: Option.none(),
					}),
					"Docs.wiki",
					"echo",
					{},
				),
			),
		).toContain(
			"Docs.wiki: the tool echo is refused: its URL is neither https nor http",
		);
	});

	test("an answer past the kept bytes is cut, and one past the most read fails, a stream that never ends too", async () => {
		const answer = await Effect.runPromise(
			mcpCall(reached, "Docs.wiki", "large", {}),
		);
		expect(Buffer.byteLength(answer.text)).toBeLessThan(MCP_KEPT_BYTES + 100);
		expect(answer.text).toMatch(
			/\[cut: the server answered 131072 bytes, the first 65536 kept\]$/,
		);
		expect(
			await refusalOf(mcpCall(reached, "Docs.wiki", "huge", {})),
		).toContain(`the tool huge answered more than ${MCP_MOST_BYTES} bytes`);
		const started = Date.now();
		expect(
			await refusalOf(mcpCall(at("flood"), "Docs.wiki", "echo", {}, 5000)),
		).toContain(`the tool echo answered more than ${MCP_MOST_BYTES} bytes`);
		expect(Date.now() - started).toBeLessThan(4000);
	});

	test("a call past its time fails in words", async () => {
		expect(
			await refusalOf(mcpCall(reached, "Docs.wiki", "slow", {}, 300)),
		).toContain("Docs.wiki: the tool slow timed out after 0.3 seconds");
	});

	test("a server not set up, not reached, answering what is not MCP or no result fails at once, naming neither its URL nor its token", async () => {
		const started = Date.now();
		for (const [mode, words] of [
			["garbled", "answered what is not MCP"],
			["batch", "answered what is not MCP"],
			["primed", "answered no result"],
			["accepted", "answered no result"],
		]) {
			expect(
				await refusalOf(mcpCall(at(mode), "Docs.wiki", "echo", {}, 5000)),
			).toContain(`Docs.wiki: the tool echo ${words}`);
		}
		expect(Date.now() - started).toBeLessThan(4000);
		const unset = await refusalOf(
			mcpCall(
				() => {
					throw new Error("DOCS_WIKI_MCP_URL is not set.");
				},
				"Docs.wiki",
				"echo",
				{},
			),
		);
		expect(unset).toContain(
			"Docs.wiki: the tool echo is not set up: DOCS_WIKI_MCP_URL is not set.",
		);
		const closed = await refusalOf(
			mcpCall(
				() => ({
					url: Redacted.make(`http://127.0.0.1:1/${TOKEN}`),
					token: Option.some(Redacted.make(TOKEN)),
				}),
				"Docs.wiki",
				"echo",
				{},
			),
		);
		expect(closed).toContain("Docs.wiki: the tool echo could not be reached");
		expect(closed).not.toContain(TOKEN);
	});

	test("nothing but the call leaves: no redirect is followed, no authorization server is asked, no stream is opened, and the server's own request is never answered", async () => {
		for (const path of ["away", "here"]) {
			expect(
				await refusalOf(mcpCall(at(path), "Docs.wiki", "echo", {})),
			).toContain("Docs.wiki: the tool echo could not be reached");
		}
		expect(
			await refusalOf(mcpCall(at("locked"), "Docs.wiki", "echo", {})),
		).toContain("Docs.wiki: the tool echo answered HTTP 401");
		for (const mode of ["asks", "lists"]) {
			expect(
				await refusalOf(mcpCall(at(mode), "Docs.wiki", "echo", {})),
			).toContain(
				"Docs.wiki: the tool echo sent a request of its own, never answered",
			);
			expect(
				seen
					.filter((each) => each.startsWith(`POST ${mode} `))
					.map((each) => JSON.parse(each.slice(each.indexOf("{"))).method),
			).toEqual(["initialize", "notifications/initialized", "tools/call"]);
		}
		expect(reachedElsewhere).toEqual([]);
		expect(seen.filter((each) => each.startsWith("GET"))).toEqual([]);
		expect(seen.filter((each) => each.includes(" moved "))).toEqual([]);
	});

	test("twenty calls at once hold twenty sessions, each closed, and a failed call's session is closed too", async () => {
		const answers = await Promise.all(
			Array.from({ length: 20 }, () =>
				Effect.runPromise(mcpCall(at("sessions"), "Docs.wiki", "echo", {})),
			),
		);
		const held = answers.map((each) => each.text);
		expect(new Set(held).size).toBe(20);
		expect([...closed].sort()).toEqual([...held].sort());
		expect(
			await refusalOf(mcpCall(at("ended"), "Docs.wiki", "echo", {})),
		).toContain("Docs.wiki: the tool echo answered HTTP 500");
		expect(closed.at(-1)).toBe("ended");
	});
});

describe("mcpTools and mcpDrift", () => {
	test("every page is listed by its cursor, at most twenty, and a drift names each tool's difference", async () => {
		const listed = await Effect.runPromise(mcpTools(reached, "Docs.wiki"));
		expect(listed.map((each) => each.name)).toEqual(["echo", "failing"]);
		expect(await refusalOf(mcpTools(at("endless"), "Docs.wiki"))).toContain(
			"Docs.wiki: listing its tools listed more than 20 pages of tools",
		);
		const input = Schema.Struct({ text: Schema.String });
		expect(
			mcpDrift(listed, "echo", { description: "Echoes its text.", input }),
		).toEqual([]);
		expect(
			mcpDrift(listed, "echo", {
				description: "Echoes.",
				input: Schema.Struct({ text: Schema.optional(Schema.String) }),
			}),
		).toEqual([
			'echo: its description differs from the server\'s, "Echoes its text."',
			'echo: its input (text?: string) differs from the server\'s (text: string), {"type":"object","properties":{"text":{"type":"string"}},"required":["text"]}',
		]);
		expect(mcpDrift(listed, "gone", { description: "", input })).toEqual([
			"gone: the server lists no such tool; it lists echo, failing",
		]);
	});
});
