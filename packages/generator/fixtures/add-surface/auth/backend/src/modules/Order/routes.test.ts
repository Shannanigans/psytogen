import Fastify, { type HTTPMethods } from "fastify";
import { describe, expect, test } from "vitest";
import { libraryAnswer, librarySession } from "../../../test/users.ts";
import type { Auth } from "../Auth/auth.ts";
import { sessionsOf } from "../Auth/sessions.ts";
import { registerRoutes } from "./routes.ts";

type Session = ReturnType<typeof librarySession> | null;

export function sessionWith(role: string | null): Session {
	return librarySession("1", role);
}

function statusFor({ method, url }: { method: HTTPMethods; url: string }) {
	return async (session: Session, origin?: string): Promise<number> => {
		const app = Fastify();
		const auth = { api: { getSession: async () => libraryAnswer(session) } };
		app.decorate("sessions", sessionsOf(auth as unknown as Pick<Auth, "api">));
		registerRoutes(app);
		const response = await app.inject({
			method,
			url,
			headers: origin === undefined ? {} : { cookie: "session=one", origin },
		});
		await app.close();
		return response.statusCode;
	};
}

describe("the module's routes, each called as its access says", () => {
	test("status answers by its access", async () => {
		const call = statusFor({
			method: "GET",
			url: "/order/status",
		});
		expect(await call(null)).toBe(401);
		expect(await call(sessionWith(null))).toBe(200);
	});
	test("purge answers by its access", async () => {
		const call = statusFor({
			method: "POST",
			url: "/order/purge",
		});
		expect(await call(null)).toBe(401);
		expect(await call(sessionWith(null))).toBe(403);
		expect(await call(sessionWith("admin"))).toBe(200);
		expect(await call(sessionWith("admin"), "http://evil.example")).toBe(401);
	});
	test("ping answers by its access", async () => {
		const call = statusFor({
			method: "GET",
			url: "/order/ping",
		});
		expect(await call(null)).toBe(200);
		expect(await call(sessionWith(null))).toBe(200);
	});
	// psytogen:tests
});
