import Fastify from "fastify";
import { expect, test } from "vitest";
import { mountRefusals } from "./refusal.ts";

const BROWSER = "text/html,application/xhtml+xml,*/*;q=0.8";

function served() {
	const app = Fastify();
	mountRefusals(app);
	if (app.refusal)
		app.refusal.draw = (status, wait) => `<p>${status} ${wait}</p>`;
	app.addHook("onRequest", async (request, reply) => {
		if (!request.url.includes("capped")) return;
		reply.header("retry-after", 9);
		return reply.code(429).send({ message: "past the cap" });
	});
	app.route({
		method: "GET",
		url: "/health/capped",
		handler: async () => ({}),
	});
	app.setNotFoundHandler(async (request, reply) => {
		if (request.url === "/fails") throw new Error("a host");
		if (request.url === "/drawn")
			return reply.code(404).type("text/html").send("the site's own");
		return { shown: true };
	});
	return app;
}

test("a browser refused a page is answered one, with the refusal's status and wait", async () => {
	const app = served();
	const asked = (url: string) =>
		app.inject({ url, headers: { accept: BROWSER } });
	const capped = await asked("/capped");
	expect(capped.statusCode).toBe(429);
	expect(capped.headers["retry-after"]).toBe("9");
	expect(capped.headers["content-type"]).toBe("text/html; charset=utf-8");
	expect(capped.headers["cache-control"]).toBe("private, no-store");
	expect(capped.body).toBe("<p>429 9</p>");
	const failed = await asked("/fails");
	expect([failed.statusCode, failed.body]).toEqual([
		500,
		"<p>500 undefined</p>",
	]);
	expect((await asked("/drawn")).body).toBe("the site's own");
	expect((await asked("/open")).json()).toEqual({ shown: true });
});

test("any other caller, and a browser at an address with a route of its own, is answered as before", async () => {
	const app = served();
	for (const [url, accept] of [
		["/capped", "*/*"],
		["/capped", "application/json"],
		["/health/capped", BROWSER],
	] as const) {
		const answer = await app.inject({ url, headers: { accept } });
		expect(answer.statusCode).toBe(429);
		expect(answer.json()).toEqual({ message: "past the cap" });
	}
});
