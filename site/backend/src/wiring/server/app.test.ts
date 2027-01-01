import http, { get } from "node:http";
import { type AddressInfo, connect } from "node:net";
import { PassThrough } from "node:stream";
import { useHealthStore, useRequestCaps } from "@psytogen/runtime";
import { TRPCError } from "@trpc/server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { Effect } from "effect";
import { afterEach, describe, expect, test, vi } from "vitest";
import { called } from "../../../test/callers.ts";
import { testApp } from "../../../test/server.ts";
import {
	answered,
	errorLine,
	publicProcedure,
	RefusalError,
	router,
} from "../../providers/procedures/trpc.ts";
import {
	hidden,
	MAX_PARAM_LENGTH,
	originForm,
	REQUEST_TIMEOUT,
	trpcErrorLine,
} from "./app.ts";
import { HEADERS } from "./security.ts";

afterEach(() => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
	useRequestCaps(undefined);
	useHealthStore(undefined);
});

const ANSWERING = { clock: Effect.succeed(0) };

async function seen(app: ReturnType<typeof testApp>) {
	app.route({
		method: "GET",
		url: "/seen",
		handler: async (request) => ({
			ip: request.ip,
			protocol: request.protocol,
			host: request.host,
		}),
	});
	const response = await app.inject({
		method: "GET",
		url: "/seen",
		headers: {
			"x-forwarded-for": "203.0.113.9",
			"x-forwarded-proto": "https",
			"x-forwarded-host": "example.com",
		},
	});
	return response.json();
}

const TARGETS: ReadonlyArray<readonly [string, string]> = [
	["/order/1?x=2", "/order/1?x=2"],
	["//evil.example/about", "//evil.example/about"],
	["http://evil.example/about?x=1", "/about?x=1"],
	["HTTPS://EVIL.EXAMPLE", "/"],
	["http://ada:pw@evil.example/x", "/x"],
	["ftp://evil.example/x", "ftp://evil.example/x"],
	["evil.example/about", "evil.example/about"],
	["*", "*"],
];

async function bodyAt(
	app: ReturnType<typeof testApp>,
	target: string,
): Promise<string> {
	const { port } = app.server.address() as AddressInfo;
	return new Promise((resolve, reject) => {
		get({ host: "127.0.0.1", port, path: target }, (response) => {
			let body = "";
			response.on("data", (chunk) => {
				body += chunk;
			});
			response.on("end", () => resolve(body));
		}).on("error", reject);
	});
}

test("originForm: an absolute-form target is its path and query, any other as sent", () => {
	for (const [target, routed] of TARGETS) {
		expect(originForm({ url: target }), target).toBe(routed);
	}
});

describe("buildApp", () => {
	test("answers under the server's security: every header of security.ts on GET /health", async () => {
		const app = testApp();
		try {
			const response = await app.inject({ method: "GET", url: "/health" });
			for (const [name, value] of Object.entries(HEADERS)) {
				expect(response.headers[name], name).toBe(value);
			}
		} finally {
			await app.close();
		}
	});

	test("GET /health is refused 503 until the database has answered, then answered 200, with the database gone too, its log alone saying what is wrong", async () => {
		const app = testApp();
		try {
			const health = async () => {
				const response = await app.inject({ method: "GET", url: "/health" });
				return [response.statusCode, response.json()];
			};
			expect(await health()).toEqual([
				503,
				{
					message:
						"the server is starting and serves nobody yet; next: ask again in a few seconds",
				},
			]);
			useHealthStore(ANSWERING);
			expect(await health()).toEqual([200, { state: "ready" }]);
			const log = vi.spyOn(console, "error").mockReturnValue();
			useHealthStore({ clock: Effect.die(new Error("db.internal is gone")) });
			expect(await health()).toEqual([200, { state: "degraded" }]);
			expect(log.mock.calls).toEqual([
				[
					expect.stringMatching(
						/^health: the database: since \S+Z: db\.internal is gone$/,
					),
				],
			]);
		} finally {
			await app.close();
		}
	});

	test("answers GET and HEAD /health 200 while the session reader fails: its service asks no caller, so no session is read", async () => {
		useHealthStore(ANSWERING);
		const app = testApp();
		try {
			const getSession = vi
				.spyOn(app.sessions, "getSession")
				.mockRejectedValue(new Error("down"));
			for (const method of ["GET", "HEAD"] as const) {
				const response = await app.inject({
					method,
					url: "/health",
					headers: { cookie: "better-auth.session_token=one" },
				});
				expect(response.statusCode, method).toBe(200);
			}
			expect(getSession).not.toHaveBeenCalled();
		} finally {
			await app.close();
		}
	});

	test("decorates the session reader and not a sign-in library itself", async () => {
		const app = testApp();
		try {
			expect(typeof app.sessions.getSession).toBe("function");
			expect(app.hasDecorator("auth")).toBe(false);
		} finally {
			await app.close();
		}
	});

	test("routes an absolute-form request by its path, the host every handler reads the request's own", async () => {
		const app = testApp();
		app.route({
			method: "GET",
			url: "/target",
			handler: async (request) => ({ url: request.url, host: request.host }),
		});
		await app.listen({ port: 0, host: "127.0.0.1" });
		try {
			const { port } = app.server.address() as AddressInfo;
			expect(
				JSON.parse(await bodyAt(app, "http://evil.example/target?x=1")),
			).toEqual({ url: "/target?x=1", host: `127.0.0.1:${port}` });
		} finally {
			await app.close();
		}
	});

	test("answers an unknown tRPC procedure 404, its error's data without the server's stack", async () => {
		const app = testApp();
		try {
			const response = await app.inject({
				method: "GET",
				url: "/trpc/missing",
			});
			expect(response.statusCode).toBe(404);
			expect(response.json().error.data).toEqual({
				code: "NOT_FOUND",
				httpStatus: 404,
				path: "missing",
			});
		} finally {
			await app.close();
		}
	});

	test("routes a batch whose joined names pass 100 characters: eight unknown calls each answered NOT_FOUND, not one 414", async () => {
		const app = testApp();
		try {
			const names = Array(8).fill("missing.call1").join(",");
			const response = await app.inject({
				method: "GET",
				url: `/trpc/${names}?batch=1&input=%7B%7D`,
			});
			expect(response.statusCode).toBe(404);
			const answers = response.json() as {
				error: { data: { code: string; path: string } };
			}[];
			expect(answers.map((answer) => answer.error.data.code)).toEqual(
				Array(8).fill("NOT_FOUND"),
			);
			expect(answers.map((answer) => answer.error.data.path)).toEqual(
				Array(8).fill("missing.call1"),
			);
		} finally {
			await app.close();
		}
	});

	test("refuses a path parameter over MAX_PARAM_LENGTH characters: 414, FST_ERR_MAX_PARAM_LENGTH", async () => {
		const app = testApp();
		try {
			const response = await app.inject({
				method: "GET",
				url: `/trpc/${"a".repeat(MAX_PARAM_LENGTH + 1)}`,
			});
			expect(response.statusCode).toBe(414);
			expect(response.json().code).toBe("FST_ERR_MAX_PARAM_LENGTH");
		} finally {
			await app.close();
		}
	});

	test("one count holds every kind of request an address sends: each past it is answered 429 with Retry-After and the count's words, a typed call's in its own form, a batch counted as its calls, the cap named in the log alone; another address is answered, and so is GET /health, never counted", async () => {
		useRequestCaps({
			address: 3,
			account: 3,
			window: "1 minute",
			follows: undefined,
			followTime: undefined,
		});
		useHealthStore(ANSWERING);
		const written = vi.spyOn(process.stderr, "write");
		const log = vi.spyOn(console, "error").mockReturnValue(undefined);
		const batch = "/trpc/missing.a,missing.b,missing.c?batch=1&input=%7B%7D";
		for (const [method, url] of [
			["GET", "/trpc/missing.a"],
			["GET", "/%74rpc/missing.a"],
			["GET", "/nothing-here"],
			["POST", "/mcp"],
			["POST", "/api/auth/sign-out"],
		] as const) {
			const app = testApp();
			try {
				const send = (at: string, remoteAddress: string) =>
					app.inject({
						method: at === url ? method : "GET",
						url: at,
						remoteAddress,
					});
				expect((await send(batch, "198.51.100.7")).statusCode, url).toBe(404);
				const past = await send(url, "198.51.100.7");
				expect(past.statusCode, url).toBe(429);
				expect(Number(past.headers["retry-after"]), url).toBeGreaterThan(0);
				const body = past.json();
				expect((body.error ?? body).message, url).toMatch(
					/^too many requests came from your network without signing in; next: try again in \d+ seconds?$/,
				);
				expect(body.error?.data.code, url).toBe(
					url.includes("missing") ? "TOO_MANY_REQUESTS" : undefined,
				);
				expect((await send("/health", "198.51.100.7")).statusCode).toBe(200);
				expect((await send("/missing", "198.51.100.8")).statusCode).toBe(404);
				expect(written, url).not.toHaveBeenCalled();
			} finally {
				await app.close();
			}
		}
		expect(log.mock.calls).toEqual([
			[expect.stringContaining("ADDRESS_REQUESTS in backend/")],
		]);
		log.mockRestore();
	});

	test.each([
		["development", [200, 200, 200, 200, 200, 429]],
		["production", [200, 200, 429, 429, 429, 429]],
		["test", [200, 200, 429, 429, 429, 429]],
		["prodution", [200, 200, 429, 429, 429, 429]],
	])(
		"what a scope's middleware answers is not counted in development alone, what it passes on is, and the server's own routes are: NODE_ENV=%s, a cap of 2",
		async (env, statuses) => {
			useRequestCaps({
				address: 2,
				account: 2,
				window: "1 minute",
				follows: undefined,
				followTime: undefined,
			});
			vi.spyOn(console, "error").mockReturnValue(undefined);
			const app = testApp();
			vi.stubEnv("NODE_ENV", env);
			app.register(async (scope) => {
				scope.addHook("onRequest", async (request, reply) => {
					if (request.url === "/file") return reply.send("");
				});
				scope.countPassedOn(scope);
				for (const url of ["/file", "/passed"])
					scope.route({ method: "GET", url, handler: async () => "" });
			});
			try {
				const answers = async (urls: readonly string[], from: string) => {
					const codes: number[] = [];
					for (const url of urls)
						codes.push(
							(await app.inject({ url, remoteAddress: from })).statusCode,
						);
					return codes;
				};
				const files = ["/file", "/file", "/file"];
				const passed = ["/passed", "/passed", "/passed"];
				expect(await answers([...files, ...passed], "198.51.100.7")).toEqual(
					statuses,
				);
				const typed = new Array(3).fill("/trpc/missing.a");
				expect(await answers(typed, "198.51.100.8")).toEqual([404, 404, 429]);
			} finally {
				await app.close();
			}
		},
	);

	test("a typed call another site's page sends is refused 403, however its path is spelt; one of the project's own, one typed in and one no browser sends is answered, and so is a route's", async () => {
		useHealthStore(ANSWERING);
		const app = testApp();
		try {
			for (const [url, site, status] of [
				["/trpc/missing", "cross-site", 403],
				["/%74rpc/missing", "cross-site", 403],
				["/trpc/missing", "same-site", 403],
				["/trpc/missing", "same-origin", 404],
				["/trpc/missing", "none", 404],
				["/trpc/missing", undefined, 404],
				["/health", "cross-site", 200],
			] as const) {
				const response = await app.inject({
					method: "GET",
					url,
					headers: site === undefined ? {} : { "sec-fetch-site": site },
				});
				expect(response.statusCode, `${url} ${site}`).toBe(status);
			}
		} finally {
			await app.close();
		}
	});

	test("destroys every open connection on close: forceCloseConnections, so an open subscription never holds the server's close", async () => {
		const app = testApp();
		try {
			expect(app.initialConfig.forceCloseConnections).toBe(true);
		} finally {
			await app.close();
		}
	});

	test("a request still arriving at REQUEST_TIMEOUT is answered 408 and cut off, while a stream open longer goes on", async () => {
		const create = http.createServer;
		vi.spyOn(http, "createServer").mockImplementation(((
			options: http.ServerOptions,
			handler: http.RequestListener,
		) =>
			create(
				{ ...options, connectionsCheckingInterval: 50 },
				handler,
			)) as typeof http.createServer);
		const app = testApp();
		const events = new PassThrough();
		app.get("/held", (_request, reply) => reply.send(events));
		app.post("/slow", async () => "whole");
		try {
			expect(app.server.requestTimeout).toBe(REQUEST_TIMEOUT);
			app.server.requestTimeout = 300;
			app.server.headersTimeout = 300;
			await app.listen({ host: "127.0.0.1", port: 0 });
			events.write("first,");
			const held = bodyAt(app, "/held");
			await vi.waitFor(() => expect(events.readableFlowing).toBe(true));
			const { port } = app.server.address() as AddressInfo;
			const cut = await new Promise<string>((resolve, reject) => {
				let answer = "";
				const socket = connect(port, "127.0.0.1", () =>
					socket.write(
						"POST /slow HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n{",
					),
				);
				socket.on("data", (chunk) => {
					answer += chunk;
				});
				socket.on("error", reject);
				socket.on("close", () => resolve(answer));
			});
			expect(cut).toMatch(/^HTTP\/1\.1 408 /);
			events.end("last");
			expect(await held).toBe("first,last");
		} finally {
			await app.close();
		}
	});

	test("with TRUST_PROXY=true the forwarded address, scheme and host are the visitor's", async () => {
		vi.stubEnv("TRUST_PROXY", "true");
		const app = testApp();
		try {
			expect(await seen(app)).toEqual({
				ip: "203.0.113.9",
				protocol: "https",
				host: "example.com",
			});
		} finally {
			await app.close();
		}
	});

	test("without TRUST_PROXY the forwarded headers are ignored: the connection's own", async () => {
		vi.stubEnv("TRUST_PROXY", undefined);
		const app = testApp();
		try {
			expect(await seen(app)).toEqual({
				ip: "127.0.0.1",
				protocol: "http",
				host: "localhost:80",
			});
		} finally {
			await app.close();
		}
	});

	test("a route that throws is one stderr line naming the method, the path without its query, the status answered and the error's first line", async () => {
		const app = testApp();
		app.route({
			method: "GET",
			url: "/boom",
			handler: async () => {
				throw new Error("boom\nsecond");
			},
		});
		app.route({
			method: "GET",
			url: "/down",
			handler: async (_request, reply) => {
				reply.code(503);
				throw new Error("down");
			},
		});
		try {
			const written = vi
				.spyOn(process.stderr, "write")
				.mockImplementation(() => true);
			const boom = await app.inject({
				method: "GET",
				url: "/boom?token=abc",
			});
			expect(boom.statusCode).toBe(500);
			const down = await app.inject({ method: "GET", url: "/down" });
			expect(down.statusCode).toBe(503);
			expect(written.mock.calls).toEqual([
				['http: GET /boom failed 500: "boom"\n'],
				['http: GET /down failed 503: "down"\n'],
			]);
		} finally {
			await app.close();
		}
	});

	test("a route's error is answered with what hidden gives for it, in production and outside it, and as Fastify answers it where hidden gives nothing; the stderr line is the same either way", async () => {
		const app = testApp();
		const boom = new Error("boom at /var/data");
		const bad = Object.assign(new Error("bad id"), { statusCode: 400 });
		app.route({
			method: "GET",
			url: "/boom",
			handler: async () => {
				throw boom;
			},
		});
		app.route({
			method: "GET",
			url: "/bad",
			handler: async () => {
				throw bad;
			},
		});
		const text = "text at /var/data";
		app.route({
			method: "GET",
			url: "/text",
			handler: async () => {
				throw text;
			},
		});
		try {
			const written = vi
				.spyOn(process.stderr, "write")
				.mockImplementation(() => true);
			for (const mode of ["development", "production"]) {
				vi.stubEnv("NODE_ENV", mode);
				for (const [url, error, status, name] of [
					["/boom", boom, 500, "Internal Server Error"],
					["/bad", bad, 400, "Bad Request"],
				] as const) {
					const response = await app.inject({ method: "GET", url });
					expect(response.statusCode, `${mode} ${url}`).toBe(status);
					expect(response.json(), `${mode} ${url}`).toEqual(
						hidden(error, 200) ?? {
							statusCode: status,
							error: name,
							message: error.message,
						},
					);
				}
				const response = await app.inject({ method: "GET", url: "/text" });
				const answer = hidden(text, 200);
				expect(response.statusCode, `${mode} /text`).toBe(
					answer?.statusCode ?? 500,
				);
				if (answer === undefined)
					expect(response.body, `${mode} /text`).toBe(text);
				else expect(response.json(), `${mode} /text`).toEqual(answer);
			}
			expect(written.mock.calls).toEqual([
				['http: GET /boom failed 500: "boom at /var/data"\n'],
				['http: GET /text failed 500: "text at /var/data"\n'],
				['http: GET /boom failed 500: "boom at /var/data"\n'],
				['http: GET /text failed 500: "text at /var/data"\n'],
			]);
		} finally {
			await app.close();
		}
	});

	test("a tRPC call's error is answered with the message answered gives for it, in production and outside it, and a service's refusal with its words whatever its code", async () => {
		const probe = router({
			boom: publicProcedure.query(() => {
				throw new Error("boom at /var/data");
			}),
			bad: publicProcedure.query(() => {
				throw new TRPCError({ code: "BAD_REQUEST", message: "bad id" });
			}),
			down: publicProcedure.query(() => {
				throw new RefusalError({
					code: "SERVICE_UNAVAILABLE",
					message: "down; next: try later",
				});
			}),
		});
		for (const mode of ["development", "production"]) {
			vi.stubEnv("NODE_ENV", mode);
			for (const [path, message, status] of [
				["boom", "boom at /var/data", 500],
				["bad", "bad id", 400],
				["down", "down; next: try later", 503],
			] as const) {
				const response = await fetchRequestHandler({
					endpoint: "/trpc",
					req: new Request(`http://localhost/trpc/${path}`),
					router: probe,
					createContext: () => called(),
				});
				expect(response.status, `${mode} ${path}`).toBe(status);
				const body = (await response.json()) as {
					error: { message: string };
				};
				expect(body.error.message, `${mode} ${path}`).toBe(
					path === "down" ? message : answered(message, status),
				);
			}
		}
	});

	test("a 500's message is answered under NODE_ENV=development alone: hidden and answered ask the environment", () => {
		for (const [mode, kept] of [
			["development", true],
			["test", false],
			["prodution", false],
		] as const) {
			vi.stubEnv("NODE_ENV", mode);
			expect(answered("at /var/data", 500), mode).toBe(
				kept ? "at /var/data" : "",
			);
			expect(hidden(new Error("at /var/data"), 500) === undefined, mode).toBe(
				kept,
			);
		}
	});

	test("a caller's own error writes nothing: an unknown procedure and a route's error answered 400 or 404", async () => {
		const app = testApp();
		app.route({
			method: "GET",
			url: "/bad",
			handler: async () => {
				throw Object.assign(new Error("bad"), { statusCode: 400 });
			},
		});
		app.route({
			method: "GET",
			url: "/gone",
			handler: async () => {
				throw Object.assign(new Error("gone"), { status: 404 });
			},
		});
		app.route({
			method: "GET",
			url: "/unset",
			handler: async (_request, reply) => {
				reply.code(404);
				throw new Error("unset");
			},
		});
		try {
			const written = vi
				.spyOn(process.stderr, "write")
				.mockImplementation(() => true);
			for (const [url, status] of [
				["/trpc/missing", 404],
				["/bad", 400],
				["/gone", 404],
				["/unset", 404],
			] as const) {
				const response = await app.inject({ method: "GET", url });
				expect(response.statusCode, url).toBe(status);
			}
			expect(written).not.toHaveBeenCalled();
		} finally {
			await app.close();
		}
	});

	test("errorLine is the error's message, or its name where it has none, then its causes', a repeat once, the first line alone, cut at 300 and written as a JSON string", () => {
		const failed = Object.assign(new Error(""), {
			name: "StoreError",
			cause: Object.assign(new Error("Query failed"), {
				cause: Object.assign(new Error("Query failed"), {
					cause: new Error('bad "id"\u0000\nmore'),
				}),
			}),
		});
		expect(errorLine(failed)).toBe(
			'"StoreError: Query failed: bad \\"id\\"\\u0000"',
		);
		expect(errorLine(new Error("x".repeat(400)))).toBe(`"${"x".repeat(300)}"`);
		expect(errorLine("plain")).toBe('"plain"');
		expect(errorLine(undefined)).toBe('""');
	});

	test("trpcErrorLine names the call, the code, the error and the user for an error answered 500 or more, and nothing for a caller's own or a service's refusal", () => {
		const failed = new TRPCError({
			code: "INTERNAL_SERVER_ERROR",
			cause: new Error("x"),
		});
		expect(trpcErrorLine(failed, "mutation", "a.b", "u-1")).toBe(
			'trpc: mutation a.b failed INTERNAL_SERVER_ERROR: "x"; user u-1\n',
		);
		expect(trpcErrorLine(failed, "mutation", "a.b", undefined)).toBe(
			'trpc: mutation a.b failed INTERNAL_SERVER_ERROR: "x"; no user\n',
		);
		expect(
			trpcErrorLine(
				new TRPCError({ code: "FORBIDDEN" }),
				"query",
				"a.b",
				"u-1",
			),
		).toBeUndefined();
		expect(
			trpcErrorLine(
				new RefusalError({ code: "SERVICE_UNAVAILABLE", message: "down" }),
				"query",
				"a.b",
				"u-1",
			),
		).toBeUndefined();
		expect(trpcErrorLine(failed, "query", undefined, undefined)).toBe(
			'trpc: query an unknown path failed INTERNAL_SERVER_ERROR: "x"; no user\n',
		);
	});
});
