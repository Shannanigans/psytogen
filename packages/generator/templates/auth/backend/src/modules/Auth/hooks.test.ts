import { Caller, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import Fastify from "fastify";
import { describe, expect, test, vi } from "vitest";
import { libraryAnswer, librarySession } from "../../../test/users.ts";
import { handle } from "../../providers/offers/offers.ts";
import { NOT_SIGNED_IN } from "../../providers/procedures/trpc.ts";
import type { Auth } from "./auth.ts";
import { requireSession } from "./hooks.ts";
import { sessionsOf } from "./sessions.ts";

const whoCalls = service({
	name: "whoCalls",
	description: "Answers who is calling.",
	input: Schema.Struct({}),
	run: () =>
		Effect.map(Caller, (caller) => ({ user: caller.user?.id ?? null })),
});

function hooked(getSession: () => Promise<unknown>) {
	const app = Fastify();
	app.decorate(
		"sessions",
		sessionsOf({ api: { getSession } } as unknown as Pick<Auth, "api">),
	);
	app.route({
		method: "GET",
		url: "/who",
		onRequest: [requireSession],
		handler: handle(whoCalls),
	});
	return app;
}

const asked = (app: ReturnType<typeof hooked>) =>
	app.inject({
		method: "GET",
		url: "/who",
		headers: { cookie: "better-auth.session_token=one" },
	});

describe("requireSession", () => {
	test("with no session the route is answered 401, in words, and its service never runs", async () => {
		const getSession = vi.fn().mockResolvedValue(libraryAnswer(null));
		const app = hooked(getSession);
		try {
			const response = await asked(app);
			expect(response.statusCode).toBe(401);
			expect(response.json()).toEqual({
				error: "UNAUTHORIZED",
				message: NOT_SIGNED_IN,
			});
			expect(getSession).toHaveBeenCalledTimes(1);
		} finally {
			await app.close();
		}
	});

	test("a hooked route's gate and the service it runs see one read of the session: a session ended between them is still the one the gate admitted", async () => {
		const getSession = vi
			.fn()
			.mockResolvedValueOnce(libraryAnswer(librarySession("1", null)))
			.mockResolvedValue(libraryAnswer(null));
		const app = hooked(getSession);
		try {
			const response = await asked(app);
			expect(response.statusCode).toBe(200);
			expect(response.json()).toEqual({ user: "1" });
			expect(getSession).toHaveBeenCalledTimes(1);
		} finally {
			await app.close();
		}
	});
});
