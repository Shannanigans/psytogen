import { APIError } from "better-auth/api";
import Fastify from "fastify";
import { describe, expect, test, vi } from "vitest";
import { NO_URL } from "../../providers/offers/request.ts";
import { type Auth, CLIENT_IP } from "./auth.ts";
import { mountAuth, NO_ADDRESS } from "./handler.ts";

function mounted(trustProxy: boolean, closed = false) {
	const handler = vi.fn(
		async (_request: Request) =>
			new Response('{"ok":true}', {
				headers: { "content-type": "application/json" },
			}),
	);
	const app = Fastify({ trustProxy });
	if (closed)
		app.addHook("onRequest", async (request) => {
			Object.defineProperty(request.raw.socket, "remoteAddress", {
				value: undefined,
			});
		});
	const requestPasswordReset = vi.fn(
		async (_asked: { readonly body: unknown }): Promise<unknown> => undefined,
	);
	mountAuth(app, { handler, api: { requestPasswordReset } } as unknown as Auth);
	return { app, handler, requestPasswordReset };
}

async function handed(trustProxy: boolean): Promise<Request> {
	const { app, handler } = mounted(trustProxy);
	try {
		const response = await app.inject({
			method: "GET",
			url: "/api/auth/ok",
			headers: {
				"x-forwarded-for": "203.0.113.9",
				"x-forwarded-proto": "https",
				"x-forwarded-host": "example.com",
				[CLIENT_IP]: "198.51.100.1",
			},
		});
		expect(response.statusCode).toBe(200);
		return handler.mock.calls[0]?.[0] as Request;
	} finally {
		await app.close();
	}
}

describe("mountAuth", () => {
	test("behind a trusted proxy better-auth gets the forwarded URL and address, a client's own CLIENT_IP replaced", async () => {
		const request = await handed(true);
		expect(request.url).toBe("https://example.com/api/auth/ok");
		expect(request.headers.get(CLIENT_IP)).toBe("203.0.113.9");
	});

	test("with no proxy trusted better-auth gets the connection's URL and address, a client's own CLIENT_IP replaced", async () => {
		const request = await handed(false);
		expect(request.url).toBe("http://localhost/api/auth/ok");
		expect(request.headers.get(CLIENT_IP)).toBe("127.0.0.1");
	});

	test("who is signed in is answered from better-auth's one read of them, though the day they were last active cannot be kept", async () => {
		const written = vi
			.spyOn(process.stderr, "write")
			.mockImplementation(() => true);
		const { app, handler } = mounted(false);
		const user = { id: "1", lastActive: "2020-01-02T00:00:00.000Z" };
		handler.mockResolvedValue(Response.json({ user }));
		try {
			const response = await app.inject({
				method: "GET",
				url: "/api/auth/get-session",
			});
			expect(response.statusCode).toBe(200);
			expect(response.json()).toEqual({ user });
			expect(handler).toHaveBeenCalledTimes(1);
			expect(written).toHaveBeenCalledTimes(1);
		} finally {
			written.mockRestore();
			await app.close();
		}
	});

	test("a Host that is not a host alone is answered 400 with one line, and better-auth is never asked", async () => {
		const { app, handler } = mounted(false);
		try {
			for (const host of ["two words", "[", "example.com:99999"]) {
				const response = await app.inject({
					method: "GET",
					url: "/api/auth/ok",
					headers: { host },
				});
				expect(response.statusCode, host).toBe(400);
				expect(response.body, host).toBe(NO_URL);
			}
			expect(handler).not.toHaveBeenCalled();
		} finally {
			await app.close();
		}
	});

	test("a connection that closed before its address was read is answered 400 with one line, and better-auth is never asked", async () => {
		const { app, handler } = mounted(false, true);
		try {
			const response = await app.inject({ method: "GET", url: "/api/auth/ok" });
			expect(response.statusCode).toBe(400);
			expect(response.body).toBe(NO_ADDRESS);
			expect(handler).not.toHaveBeenCalled();
		} finally {
			await app.close();
		}
	});

	test("a reset asked for is answered as for an address nobody holds, its own looked for after and not waited for, and not at all where the library refuses it", async () => {
		const { app, handler, requestPasswordReset } = mounted(false);
		const { promise, resolve } = Promise.withResolvers<void>();
		requestPasswordReset.mockReturnValueOnce(promise);
		const payload = { email: "ada@example.com", redirectTo: "/reset-password" };
		const ask = () =>
			app.inject({
				method: "POST",
				url: "/api/auth/request-password-reset",
				payload,
			});
		try {
			handler.mockResolvedValueOnce(new Response(null, { status: 429 }));
			expect((await ask()).statusCode).toBe(429);
			expect(requestPasswordReset).not.toHaveBeenCalled();
			expect((await ask()).statusCode).toBe(200);
			expect(await handler.mock.calls[1]?.[0].json()).toEqual({
				...payload,
				email: "ada@example.com.invalid",
			});
			expect(requestPasswordReset).toHaveBeenCalledOnce();
			expect(requestPasswordReset.mock.calls[0]?.[0].body).toEqual(payload);
		} finally {
			resolve();
			await app.close();
		}
	});

	test("a reset that could not be looked for is told of in the log, one the library refuses is not", async () => {
		const logged = vi.spyOn(console, "error").mockReturnValue();
		const { app, requestPasswordReset } = mounted(false);
		requestPasswordReset
			.mockRejectedValueOnce(new APIError("BAD_REQUEST"))
			.mockRejectedValueOnce(new Error("the database is away"));
		try {
			for (const email of ["ada@example", "ada@example.com"])
				await app.inject({
					method: "POST",
					url: "/api/auth/request-password-reset",
					payload: { email },
				});
			await vi.waitFor(() => expect(logged).toHaveBeenCalled());
			expect(logged.mock.calls).toEqual([
				[expect.stringContaining("not asked for: the database is away")],
			]);
		} finally {
			logged.mockRestore();
			await app.close();
		}
	});
});
