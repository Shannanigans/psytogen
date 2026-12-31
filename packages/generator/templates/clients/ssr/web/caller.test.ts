import { TooManyRequests } from "@psytogen/runtime";
import { TRPCError } from "@trpc/server";
import type { FastifyRequest } from "fastify";
import { afterEach, expect, test, vi } from "vitest";
import {
	RefusalError,
	type Session,
	tooManyCalls,
} from "../../../providers/procedures/trpc.ts";
import { appRouter } from "../../trpc/appRouter.ts";
import { contextFor, throwRefusal } from "./caller.ts";

afterEach(() => {
	vi.restoreAllMocks();
});

const ada: Session = { user: { id: "1", role: null } };

for (const [name, headers, session] of [
	["the cookie's", { cookie: "session=ada" }, ada],
	["none, without a cookie", {}, null],
] as const) {
	test(`a page's caller is the router's own, its context the session the server's reader answers, ${name}, the visitor's address and the source page`, async () => {
		const getSession = vi.fn(async (request: FastifyRequest) =>
			request.headers.cookie === "session=ada" ? ada : null,
		);
		const createCaller = vi.spyOn(appRouter, "createCaller");
		const request = {
			headers,
			ip: "203.0.113.9",
			server: { sessions: { getSession } },
		} as unknown as FastifyRequest;
		const page = await contextFor(request);
		expect(page.session).toBe(session);
		expect(getSession.mock.calls).toEqual([[request]]);
		expect(createCaller.mock.calls).toEqual([
			[
				{ session, ip: "203.0.113.9", source: "page" },
				{ onError: throwRefusal },
			],
		]);
		expect(page.caller).toBe(createCaller.mock.results[0]?.value);
	});
}

test("a refused call throws the refusal's status, words and wait, and a failure of the server's own goes on as it is", async () => {
	const thrown = (error: TRPCError) => {
		try {
			throwRefusal({ error });
		} catch (answer) {
			return answer as Response;
		}
	};
	for (const [error, status, statusText, wait] of [
		[tooManyCalls(new TooManyRequests("no", 9)), 429, "Too Many Requests", "9"],
		[
			new RefusalError({ code: "SERVICE_UNAVAILABLE", message: "no" }),
			503,
			"Service Unavailable",
			null,
		],
	] as const) {
		const answer = thrown(error);
		expect(answer).toMatchObject({ status, statusText });
		expect(answer?.headers.get("retry-after")).toBe(wait);
		expect(await answer?.json()).toEqual({ message: "no" });
	}
	const secret = new TRPCError({
		code: "INTERNAL_SERVER_ERROR",
		message: "a host",
	});
	expect(thrown(secret)).toBeUndefined();
});
