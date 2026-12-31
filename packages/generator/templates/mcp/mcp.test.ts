import { Caller, refuse, service, Writes } from "@psytogen/flow";
import { TooManyRequests } from "@psytogen/runtime";
import { Effect, Schema } from "effect";
import Fastify from "fastify";
import { describe, expect, test, vi } from "vitest";
import { NO_URL } from "../../providers/offers/request.ts";
import { answered, type Session } from "../../providers/procedures/trpc.ts";
import { mountMcp } from "./mcp.ts";
import { annotationsOf, type Tool, tool, tools } from "./tools.ts";

const ada: Session = { user: { id: "1", role: null } };

const whoami = service({
	name: "whoami",
	description: "Answers who is calling.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			return { id: caller.user?.id ?? null, source: caller.source };
		}),
});

const year = service({
	name: "year",
	description: "Answers the year of a date.",
	input: Schema.Struct({ at: Schema.DateFromString }),
	run: ({ at }) => Effect.succeed({ year: at.getUTCFullYear() }),
});

const whence = service({
	name: "whence",
	description: "Answers the address the call came from.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			return { ip: caller.address ?? null };
		}),
});

const closed = service({
	name: "closed",
	description: "Refuses every caller.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			return yield* refuse("it is closed", "come back tomorrow");
		}),
});

const HEADERS = {
	"content-type": "application/json",
	accept: "application/json, text/event-stream",
};

function serverFor(served: readonly Tool[] = tools) {
	const app = Fastify();
	app.decorate("sessions", { getSession: async () => ada });
	mountMcp(app, served);
	return app;
}

async function rpc(
	method: string,
	params: object = {},
	served?: readonly Tool[],
	remoteAddress = "127.0.0.1",
) {
	const app = serverFor(served);
	try {
		const response = await app.inject({
			method: "POST",
			url: "/mcp",
			remoteAddress,
			headers: HEADERS,
			payload: { jsonrpc: "2.0", id: 1, method, params },
		});
		return { status: response.statusCode, body: response.body };
	} finally {
		await app.close();
	}
}

async function called(
	name: string,
	input: object,
	served: readonly Tool[],
	remoteAddress?: string,
) {
	const { status, body } = await rpc(
		"tools/call",
		{ name, arguments: input },
		served,
		remoteAddress,
	);
	expect(status).toBe(200);
	return JSON.parse(body).result;
}

describe("POST /mcp", () => {
	test("a Host that is not a host alone: 400 with one line, and no tool is named", async () => {
		const app = serverFor();
		try {
			for (const host of ["two words", "[", "example.com:99999"]) {
				const response = await app.inject({
					method: "POST",
					url: "/mcp",
					headers: { ...HEADERS, host },
					payload: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
				});
				expect(response.statusCode, host).toBe(400);
				expect(response.body, host).toBe(NO_URL);
			}
		} finally {
			await app.close();
		}
	});

	test("tools/list names every tool of tools.ts, each with its service's description and its annotations", async () => {
		const { status, body } = await rpc("tools/list");
		expect(status).toBe(200);
		const listed = JSON.parse(body).result.tools.map(
			(each: { name: string; description: string; annotations: unknown }) => [
				each.name,
				each.description,
				each.annotations,
			],
		);
		expect(listed).toEqual(
			tools.map((each) => [
				each.name,
				each.service.description,
				annotationsOf(each),
			]),
		);
		const writing = service({
			name: "writing",
			description: "Writes.",
			input: Schema.Struct({}),
			run: () =>
				Effect.gen(function* () {
					yield* Writes;
					return {};
				}),
		});
		expect(annotationsOf(tool({ name: "reads", service: whoami }))).toEqual({
			readOnlyHint: true,
		});
		expect(
			annotationsOf(tool({ name: "acts", service: writing, approval: true })),
		).toEqual({ readOnlyHint: false, destructiveHint: true });
		expect(
			annotationsOf(tool({ name: "keeps", service: writing, approval: false })),
		).toEqual({ readOnlyHint: false, destructiveHint: false });
		// @ts-expect-error a tool over a writing service states its approval
		void tool({ name: "unmarked", service: writing });
	});

	test("a tool runs its service for the session's user, from MCP", async () => {
		const me = tool({ name: "me", service: whoami });
		expect(await called("me", {}, [me])).toEqual({
			content: [
				{ type: "text", text: JSON.stringify({ id: "1", source: "mcp" }) },
			],
		});
	});

	test("a tool's service runs as a request from the request's address, which the journal's store counts", async () => {
		expect(
			await called(
				"whence",
				{},
				[tool({ name: "whence", service: whence })],
				"192.0.2.7",
			),
		).toEqual({ content: [{ type: "text", text: '{"ip":"192.0.2.7"}' }] });
	});

	test("each tool call of a request is a caller of its own, a batch's too, so the journal's store counts each", async () => {
		const seen: unknown[] = [];
		const noting = service({
			name: "noting",
			description: "Notes who is calling.",
			input: Schema.Struct({}),
			run: () =>
				Effect.gen(function* () {
					seen.push(yield* Caller);
					return {};
				}),
		});
		const app = serverFor([tool({ name: "noting", service: noting })]);
		try {
			const call = (id: number) => ({
				jsonrpc: "2.0",
				id,
				method: "tools/call",
				params: { name: "noting", arguments: {} },
			});
			const response = await app.inject({
				method: "POST",
				url: "/mcp",
				headers: HEADERS,
				payload: [call(1), call(2)],
			});
			expect(response.statusCode).toBe(200);
			expect(seen).toHaveLength(2);
			expect(seen[1]).not.toBe(seen[0]);
		} finally {
			await app.close();
		}
	});

	test("a service's refusal is answered an error, its reason and what to do next, whatever its kind", async () => {
		for (const kind of [
			undefined,
			"forbidden",
			"not found",
			"conflict",
			"invalid",
			"unavailable",
		] as const) {
			const shut = tool({
				name: "shut",
				service: service({
					...closed,
					input: Schema.Struct({}),
					run: () =>
						Effect.gen(function* () {
							return yield* refuse("it is closed", "come back tomorrow", kind);
						}),
				}),
			});
			expect(await called("shut", {}, [shut]), String(kind)).toEqual({
				content: [
					{ type: "text", text: "it is closed; next: come back tomorrow" },
				],
				isError: true,
			});
		}
	});

	test("a date sent as a string is decoded once, by the service's schema, and answered", async () => {
		const when = tool({ name: "when", service: year });
		expect(
			await called("when", { at: "2026-11-19T00:00:00.000Z" }, [when]),
		).toEqual({
			content: [{ type: "text", text: JSON.stringify({ year: 2026 }) }],
		});
	});

	test("a call past the journal's caps is answered an error in the cap's words, never as the server's failure", async () => {
		const past =
			"you have started this 3 times in the last day; next: try again in a day";
		const capped = service({
			name: "capped",
			description: "Is refused past a cap.",
			input: Schema.Struct({}),
			run: () => Effect.die(new TooManyRequests(past)),
		});
		const full = tool({ name: "full", service: capped });
		expect(await called("full", {}, [full])).toEqual({
			content: [{ type: "text", text: past }],
			isError: true,
		});
	});

	test("a service that fails on the server answers the message `answered` gives a 500, in production and outside it, marked an error, and is one stderr line", async () => {
		const broke = service({
			name: "broke",
			description: "Fails on the server.",
			input: Schema.Struct({}),
			run: () => Effect.die(new Error("disk full at /var/lib/x")),
		});
		const fails = tool({ name: "fails", service: broke });
		const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);
		const mode = process.env.NODE_ENV;
		try {
			for (const env of ["development", "production"]) {
				process.env.NODE_ENV = env;
				expect(await called("fails", {}, [fails])).toEqual({
					content: [
						{
							type: "text",
							text: answered("the server failed this call", 500),
						},
					],
					isError: true,
				});
			}
			const line =
				'mcp: tool fails (service broke) failed: "disk full at /var/lib/x"; user 1\n';
			expect(stderr.mock.calls).toEqual([[line], [line]]);
		} finally {
			if (mode === undefined) delete process.env.NODE_ENV;
			else process.env.NODE_ENV = mode;
			stderr.mockRestore();
		}
	});
});
