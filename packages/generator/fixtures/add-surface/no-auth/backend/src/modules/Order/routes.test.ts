import Fastify, { type HTTPMethods } from "fastify";
import { describe, expect, test } from "vitest";
import { NO_SESSIONS } from "../../providers/procedures/trpc.ts";
import { registerRoutes } from "./routes.ts";

function statusFor({ method, url }: { method: HTTPMethods; url: string }) {
	return async (): Promise<number> => {
		const app = Fastify();
		app.decorate("sessions", NO_SESSIONS);
		registerRoutes(app);
		const response = await app.inject({ method, url });
		await app.close();
		return response.statusCode;
	};
}

describe("the module's routes, each called as its access says", () => {
	test("ping answers by its access", async () => {
		const call = statusFor({
			method: "GET",
			url: "/order/ping",
		});
		expect(await call()).toBe(200);
	});
	// psytogen:tests
});
