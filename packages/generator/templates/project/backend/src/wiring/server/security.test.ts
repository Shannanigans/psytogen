// Written out, never read from `security.ts`: a default changed by accident fails here.

import Fastify from "fastify";
import { expect, test } from "vitest";
import { contentSecurityPolicy } from "../../providers/csp/csp.ts";
import { HEADERS, mountSecurity } from "./security.ts";

const OTHER = "http://evil.example";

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
	return app;
}

test("no other origin is allowed: a preflight and a call from one name no origin; a call with no Origin is answered", async () => {
	const app = server();
	try {
		const preflight = await app.inject({
			method: "OPTIONS",
			url: "/trpc/thing",
			headers: {
				origin: OTHER,
				"access-control-request-method": "POST",
				"access-control-request-headers": "content-type",
			},
		});
		expect(preflight.headers["access-control-allow-origin"]).toBeUndefined();
		for (const headers of [{ origin: OTHER }, {}]) {
			const response = await app.inject({
				method: "POST",
				url: "/trpc/thing",
				headers,
			});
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

test("every answer carries the headers, a 404 too", async () => {
	const app = server();
	try {
		for (const url of ["/health", "/nothing-here"]) {
			const response = await app.inject({ method: "GET", url });
			for (const [name, value] of Object.entries(HEADERS)) {
				expect(response.headers[name], `${url} ${name}`).toBe(value);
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
