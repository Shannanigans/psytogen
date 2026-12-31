import {
	type FastifyTRPCPluginOptions,
	fastifyTRPCPlugin,
} from "@trpc/server/adapters/fastify";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { libraryAnswer, librarySession } from "../../../test/users.ts";
import {
	createContext,
	publicProcedure,
	router,
} from "../../providers/procedures/trpc.ts";
import type { Auth } from "./auth.ts";
import { sendRenewed, sessionsOf } from "./sessions.ts";

const ada = librarySession("1", "admin");

function fake() {
	const calls: Headers[] = [];
	const auth = {
		api: {
			getSession: async ({ headers }: { headers: Headers }) => {
				calls.push(headers);
				return libraryAnswer(ada);
			},
		},
	} as unknown as Pick<Auth, "api">;
	return { sessions: sessionsOf(auth), calls };
}

function request(
	method: string,
	headers: Record<string, string>,
	url = "/trpc/order.create?batch=1",
): FastifyRequest {
	return { method, url, headers } as unknown as FastifyRequest;
}

const COOKIE = "better-auth.session_token=one";
const EVIL = "http://evil.example";
const DOCUMENT = { "sec-fetch-dest": "document" };
const TRUSTED = { origin: "https://admin.example.com" };

beforeEach(() => {
	vi.stubEnv("NODE_ENV", "development");
	vi.stubEnv("BETTER_AUTH_URL", "https://app.example.com");
	vi.stubEnv("BETTER_AUTH_TRUSTED_ORIGINS", "https://admin.example.com");
	vi.stubEnv("PORT", "4000");
});

afterEach(() => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

describe("sessionsOf(auth).getSession", () => {
	test("a request's session is read once, every later reader of that request answered the same read, another request read again", async () => {
		const { sessions, calls } = fake();
		const one = request("GET", { cookie: COOKIE });
		const first = sessions.getSession(one);
		expect(sessions.getSession(one)).toBe(first);
		expect(await first).toStrictEqual({ user: { id: "1", role: "admin" } });
		expect(calls).toHaveLength(1);
		await sessions.getSession(request("GET", { cookie: COOKIE }));
		expect(calls).toHaveLength(2);
	});

	test("a person last active on another day is answered though today cannot be kept, a line each time it is tried", async () => {
		const written = vi
			.spyOn(process.stderr, "write")
			.mockImplementation(() => true);
		const at = new Date(Date.now() - 86_400_000);
		const quiet = { ...ada, user: { ...ada.user, lastActive: at } };
		const sessions = sessionsOf({
			api: { getSession: async () => libraryAnswer(quiet) },
		} as unknown as Pick<Auth, "api">);
		for (const _ of [1, 2])
			expect(
				await sessions.getSession({
					...request("GET", { cookie: COOKIE }),
					ip: "198.51.100.1",
				} as FastifyRequest),
			).toStrictEqual({ user: { id: "1", role: "admin" } });
		const line =
			"auth: the day user 1 was last active is not kept, and is tried again at their next request: no flow store: the server has not opened its store\n";
		expect(written.mock.calls).toEqual([[line], [line]]);
	});

	test("a POST with the cookie from an untrusted origin: null, better-auth not asked, one stderr line naming the origin and the path", async () => {
		const written = vi
			.spyOn(process.stderr, "write")
			.mockImplementation(() => true);
		const { sessions, calls } = fake();
		expect(
			await sessions.getSession(
				request("POST", { cookie: COOKIE, origin: EVIL }),
			),
		).toBeNull();
		expect(calls).toHaveLength(0);
		expect(written.mock.calls).toEqual([
			[
				"auth: the session cookie on POST /trpc/order.create is not honoured: the origin http://evil.example is not trusted; list it in BETTER_AUTH_TRUSTED_ORIGINS\n",
			],
		]);
	});

	test("Origin: null is not trusted", async () => {
		vi.spyOn(process.stderr, "write").mockImplementation(() => true);
		const { sessions, calls } = fake();
		expect(
			await sessions.getSession(
				request("POST", { cookie: COOKIE, origin: "null" }),
			),
		).toBeNull();
		expect(calls).toHaveLength(0);
	});

	test("a bearer token beside a cookie from an untrusted origin is not read either", async () => {
		vi.spyOn(process.stderr, "write").mockImplementation(() => true);
		const { sessions, calls } = fake();
		const headers = { cookie: COOKIE, origin: EVIL, authorization: "Bearer t" };
		expect(await sessions.getSession(request("POST", headers))).toBeNull();
		expect(calls).toHaveLength(0);
	});

	for (const [name, more, page, asked] of [
		["a route", {}, false, 0],
		["a route, by a link followed", DOCUMENT, false, 0],
		["a page, by a link followed", DOCUMENT, true, 1],
		["a page's address, as a picture's", {}, true, 0],
		["a route, from an origin trusted", TRUSTED, false, 1],
	] as const) {
		test(`the cookie on a GET another site's page made, to ${name}: ${asked === 1 ? "handed to better-auth" : "no session"}`, async () => {
			for (const site of ["cross-site", "same-site"]) {
				const { sessions, calls } = fake();
				const read = request("GET", {
					cookie: COOKIE,
					"sec-fetch-site": site,
					...more,
				});
				await sessions.getSession({ ...read, is404: page } as FastifyRequest);
				expect(calls).toHaveLength(asked);
			}
		});
	}

	test("an unheld bearer with no cookie and no store is no session, better-auth never asked", async () => {
		const { sessions, calls } = fake();
		const headers = { authorization: "Bearer not-a-real-key" };
		expect(await sessions.getSession(request("POST", headers))).toBeNull();
		expect(calls).toHaveLength(0);
	});

	for (const [name, method, headers] of [
		[
			"the base URL's origin",
			"POST",
			{ cookie: COOKIE, origin: "https://app.example.com" },
		],
		[
			"an origin of BETTER_AUTH_TRUSTED_ORIGINS",
			"POST",
			{ cookie: COOKIE, origin: "https://admin.example.com" },
		],
		["no Origin", "POST", { cookie: COOKIE }],
		["no cookie", "POST", { origin: EVIL }],
		["a GET", "GET", { cookie: COOKIE, origin: EVIL }],
		[
			"in development, the server's own address under localhost",
			"POST",
			{ cookie: COOKIE, origin: "http://localhost:4000" },
		],
		[
			"in development, the server's own address under 127.0.0.1",
			"POST",
			{ cookie: COOKIE, origin: "http://127.0.0.1:4000" },
		],
	] as const) {
		test(`${name}: handed to better-auth, its headers as given`, async () => {
			const { sessions, calls } = fake();
			expect(await sessions.getSession(request(method, headers))).toStrictEqual(
				{
					user: { id: "1", role: "admin" },
				},
			);
			expect(calls).toHaveLength(1);
			for (const [key, value] of Object.entries(headers)) {
				expect(calls[0]?.get(key)).toBe(value);
			}
		});
	}

	test("under production the server's own address is not trusted", async () => {
		vi.stubEnv("NODE_ENV", "production");
		vi.spyOn(process.stderr, "write").mockImplementation(() => true);
		const { sessions, calls } = fake();
		expect(
			await sessions.getSession(
				request("POST", { cookie: COOKIE, origin: "http://localhost:4000" }),
			),
		).toBeNull();
		expect(calls).toHaveLength(0);
	});
});

describe("sendRenewed", () => {
	const RENEWED = "better-auth.session_token=one; Max-Age=604800; HttpOnly";
	const OWN = "better-auth.session_token=; Max-Age=0";
	const THEME = "theme=dark";

	const served = async (session: typeof ada | null, path: string) => {
		const answer = libraryAnswer(
			session,
			new Headers({ "set-cookie": RENEWED }),
		);
		const sessions = sessionsOf({
			api: { getSession: async () => answer },
		} as unknown as Pick<Auth, "api">);
		const app = Fastify();
		app.decorate("sessions", sessions);
		app.addHook("onSend", sendRenewed);
		const appRouter = router({
			follow: publicProcedure.subscription(async function* () {
				yield 1;
			}),
			ask: publicProcedure.query(() => 1),
		});
		app.register(fastifyTRPCPlugin, {
			prefix: "/trpc",
			trpcOptions: {
				router: appRouter,
				createContext,
				responseMeta: ({ type }) =>
					type === "query"
						? { headers: { "cache-control": "public, max-age=60" } }
						: {},
			} satisfies FastifyTRPCPluginOptions<typeof appRouter>["trpcOptions"],
		});
		const route = (
			url: string,
			headers: (reply: FastifyReply) => FastifyReply,
		) =>
			app.get(url, async (request, reply) => {
				await request.server.sessions.getSession(request);
				return headers(reply).send("ok");
			});
		route("/shared", (reply) =>
			reply.header("cache-control", "public, s-maxage=300"),
		);
		route("/own", (reply) => reply.header("cache-control", "private"));
		route("/theme", (reply) => reply.header("set-cookie", THEME));
		route("/out", (reply) => reply.header("set-cookie", OWN));
		app.get("/fetched", async (request) => {
			await request.server.sessions.getSession(request);
			return fetch("data:,ok");
		});
		try {
			const { headers, statusCode } = await app.inject({
				url: path,
				headers: { cookie: COOKIE },
			});
			expect(statusCode).toBe(200);
			return [headers["set-cookie"], headers["cache-control"]];
		} finally {
			await app.close();
		}
	};

	const NOWHERE = "no-store, no-transform";

	for (const [name, path, cookies, cache] of [
		["a follow's stream, as it opens", "/trpc/follow", [RENEWED], NOWHERE],
		["a typed call sent to be shared", "/trpc/ask", [RENEWED], NOWHERE],
		["a route sent to be shared", "/shared", [RENEWED], NOWHERE],
		["a route kept private", "/own", [RENEWED], "private"],
		["a route answering what it fetched", "/fetched", [RENEWED], NOWHERE],
		["one setting another cookie", "/theme", [RENEWED, THEME], NOWHERE],
		["a sign-out, whose own is sent alone", "/out", [OWN], NOWHERE],
	] as const) {
		test(`a session renewed as it is read sends its cookie as the library gave it, and no shared cache keeps the answer: ${name}`, async () => {
			expect(await served(ada, path)).toEqual([cookies, cache]);
		});
	}

	test("what the library sets where it finds no session is not sent, and the answer is shared as it was", async () => {
		expect(await served(null, "/shared")).toEqual([
			undefined,
			"public, s-maxage=300",
		]);
	});
});
