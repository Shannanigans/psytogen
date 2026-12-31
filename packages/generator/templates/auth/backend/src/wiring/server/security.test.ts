// Written out, never read from `security.ts`: a default changed by accident fails here.

import Fastify from "fastify";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { contentSecurityPolicy } from "../../providers/csp/csp.ts";
import { corsAllows, HEADERS, mountSecurity } from "./security.ts";

const TRUSTED = "http://localhost:5173";
const OTHER = "http://evil.example";

beforeEach(() => vi.stubEnv("BETTER_AUTH_TRUSTED_ORIGINS", TRUSTED));
afterEach(() => vi.unstubAllEnvs());

function server() {
	const app = Fastify();
	mountSecurity(app);
	app.route({
		method: "POST",
		url: "/trpc/thing",
		handler: async () => ({ ok: true }),
	});
	app.route({
		method: "GET",
		url: "/health",
		handler: async () => ({ ok: true }),
	});
	app.route({
		method: "GET",
		url: "/page",
		handler: async (_request, reply) => {
			reply.header(
				"content-security-policy",
				contentSecurityPolicy({ nonce: "n" }),
			);
			return "page";
		},
	});
	return app;
}

const preflight = (origin: string) => ({
	method: "OPTIONS" as const,
	url: "/trpc/thing",
	headers: {
		origin,
		"access-control-request-method": "POST",
		"access-control-request-headers": "content-type",
	},
});

test("a preflight from a trusted origin is answered 204, naming that origin, credentials, the methods and headers", async () => {
	const app = server();
	try {
		const response = await app.inject(preflight(TRUSTED));
		expect(response.statusCode).toBe(204);
		expect(response.headers).toMatchObject({
			"access-control-allow-origin": TRUSTED,
			"access-control-allow-credentials": "true",
			"access-control-allow-methods": "GET, HEAD, POST, PUT, PATCH, DELETE",
			"access-control-allow-headers": "content-type, authorization",
		});
	} finally {
		await app.close();
	}
});

test("a preflight from an origin not trusted names no origin, so the browser sends nothing", async () => {
	const app = server();
	try {
		const response = await app.inject(preflight(OTHER));
		expect(response.headers["access-control-allow-origin"]).toBeUndefined();
		expect(
			response.headers["access-control-allow-credentials"],
		).toBeUndefined();
	} finally {
		await app.close();
	}
});

test("a call from a trusted origin is answered with its origin and credentials; one from another, or with no Origin, with neither", async () => {
	const app = server();
	try {
		const call = (headers: Record<string, string>) =>
			app.inject({ method: "POST", url: "/trpc/thing", headers });
		const trusted = await call({ origin: TRUSTED });
		expect(trusted.statusCode).toBe(200);
		expect(trusted.headers["access-control-allow-origin"]).toBe(TRUSTED);
		expect(trusted.headers["access-control-allow-credentials"]).toBe("true");
		for (const headers of [{ origin: OTHER }, {}]) {
			const response = await call(headers);
			expect(response.statusCode).toBe(200);
			expect(response.headers["access-control-allow-origin"]).toBeUndefined();
			expect(
				response.headers["access-control-allow-credentials"],
			).toBeUndefined();
		}
	} finally {
		await app.close();
	}
});

test("the allowed origins are the trusted ones, read when asked", () => {
	vi.stubEnv("BETTER_AUTH_TRUSTED_ORIGINS", "http://a.example");
	expect(corsAllows("http://a.example")).toBe(true);
	expect(corsAllows("http://b.example")).toBe(false);
	vi.stubEnv("BETTER_AUTH_TRUSTED_ORIGINS", "http://b.example");
	expect(corsAllows("http://a.example")).toBe(false);
	expect(corsAllows("http://b.example")).toBe(true);
	expect(corsAllows(undefined)).toBe(false);
});

test("every answer carries the headers, a 404 too, and a route's own policy is kept", async () => {
	const app = server();
	try {
		for (const url of ["/health", "/nothing-here"]) {
			const response = await app.inject({ method: "GET", url });
			for (const [name, value] of Object.entries(HEADERS)) {
				expect(response.headers[name], `${url} ${name}`).toBe(value);
			}
		}
		const page = await app.inject({ method: "GET", url: "/page" });
		expect(page.headers["content-security-policy"]).toBe(
			contentSecurityPolicy({ nonce: "n" }),
		);
		for (const [name, value] of Object.entries(HEADERS)) {
			if (name !== "content-security-policy") {
				expect(page.headers[name], name).toBe(value);
			}
		}
	} finally {
		await app.close();
	}
});

test("the headers: the content-security policy, nosniff, same-origin and DENY", () => {
	expect(HEADERS).toEqual({
		"content-security-policy": contentSecurityPolicy(),
		"x-content-type-options": "nosniff",
		"referrer-policy": "same-origin",
		"x-frame-options": "DENY",
	});
});
