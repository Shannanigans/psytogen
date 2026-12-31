import { type AddressInfo, connect, type Socket } from "node:net";
import {
	Caller,
	flow,
	ipOf,
	memoryStore,
	partyOf,
	refuse,
	type Store,
	service,
	startIdProblem,
} from "@psytogen/flow";
import { capped, TooManyRequests, useAddressCaps } from "@psytogen/runtime";
import { fastifyTRPCPlugin } from "@trpc/server/adapters/fastify";
import { Cause, Effect, Exit, Schema } from "effect";
import Fastify, { type FastifyRequest } from "fastify";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import * as limits from "../../modules/Journal/limits.ts";
import { begin } from "../../modules/Journal/registry.ts";
import { trustProxy } from "../../providers/env/env.ts";
import {
	handle,
	serve,
	useFlowStore,
	useFlows,
} from "../../providers/offers/offers.ts";
import {
	createContext,
	publicProcedure,
	router,
} from "../../providers/procedures/trpc.ts";

const NAME = "Address.count";

const definition = flow(NAME, () => Effect.succeed("done"), {
	version: "1",
	input: Schema.Struct({ id: Schema.String }),
});

const sources: string[] = [];

const starting = service({
	name: "starting",
	description: "Begins this file's flow for its caller.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			sources.push(caller.source);
			const problem = startIdProblem(`${NAME}:${id}`);
			if (problem !== undefined) return yield* refuse(problem, "another id");
			const started = yield* begin(NAME, { id }, partyOf(caller));
			return { id: `${NAME}:${id}`, started };
		}),
});

let store: Store;
let next = 0;

beforeEach(() => {
	next = 0;
	sources.length = 0;
	store = memoryStore();
	useFlowStore(capped(store, limits));
	useFlows([definition]);
	useAddressCaps({
		starts: 3,
		signals: limits.NONE,
		window: limits.NONE,
		addresses: limits.NONE,
	});
});

afterEach(() => {
	useFlowStore(undefined);
	useFlows(undefined);
	useAddressCaps(undefined);
	vi.unstubAllEnvs();
});

const written = async () => {
	let count = 0;
	for (let each = 1; each <= next; each += 1) {
		count += (await Effect.runPromise(store.load(`${NAME}:id-${each}`))).length;
	}
	return count;
};

describe("the address a request is counted under, through the server", () => {
	const served = (read?: (request: FastifyRequest) => Promise<void>) => {
		const app = Fastify({ trustProxy: trustProxy() });
		if (read !== undefined) app.addHook("preHandler", read);
		(
			app as unknown as { decorate(name: string, value: unknown): void }
		).decorate("sessions", { getSession: async () => null });
		app.route({ method: "POST", url: "/begin", handler: handle(starting) });
		app.register(fastifyTRPCPlugin, {
			prefix: "/trpc",
			trpcOptions: {
				router: router({
					begin: publicProcedure
						.input(starting.input)
						.mutation(serve(starting)),
				}),
				createContext,
			},
		});
		return app;
	};

	const send = async (
		app: ReturnType<typeof served>,
		remote: string,
		forwarded?: string,
	) => {
		next += 1;
		const response = await app.inject({
			method: "POST",
			url: "/trpc/begin",
			remoteAddress: remote,
			headers: forwarded === undefined ? {} : { "x-forwarded-for": forwarded },
			payload: { id: `id-${next}` },
		});
		return response.statusCode;
	};

	const routed = async (app: ReturnType<typeof served>, remote: string) => {
		next += 1;
		const response = await app.inject({
			method: "POST",
			url: "/begin",
			remoteAddress: remote,
			payload: { id: `id-${next}` },
		});
		return response.statusCode;
	};

	test("a route offering the service is counted by the connection's address with the typed call: the one past the cap is answered 429 on either, nothing written", async () => {
		vi.stubEnv("TRUST_PROXY", "");
		const app = served();
		try {
			const statuses = [
				await send(app, "198.51.100.7"),
				await routed(app, "198.51.100.7"),
				await send(app, "198.51.100.7"),
				await routed(app, "198.51.100.7"),
				await send(app, "198.51.100.7"),
			];
			expect(statuses).toEqual([200, 200, 200, 429, 429]);
			expect(await written()).toBe(3);
		} finally {
			await app.close();
		}
	});

	test("with TRUST_PROXY unset the connection's address is counted and a forwarded one changes nothing: every visitor behind one proxy shares its count; the one past the cap is answered 429", async () => {
		vi.stubEnv("TRUST_PROXY", "");
		const app = served();
		try {
			const statuses = [
				await send(app, "198.51.100.7", "203.0.113.1"),
				await send(app, "198.51.100.7", "203.0.113.2"),
				await send(app, "198.51.100.7", "203.0.113.3"),
				await send(app, "198.51.100.7", "203.0.113.4"),
				await send(app, "198.51.100.8", "203.0.113.1"),
			];
			expect(statuses).toEqual([200, 200, 200, 429, 200]);
			expect(await written()).toBe(4);
		} finally {
			await app.close();
		}
	});

	test("with TRUST_PROXY naming the proxy, two visitors behind it are counted apart, each up to the cap; a forwarded address a connection that is not the proxy's sends is ignored", async () => {
		vi.stubEnv("TRUST_PROXY", "198.51.100.7");
		const app = served();
		try {
			for (const visitor of ["203.0.113.1", "203.0.113.2"]) {
				const statuses = [];
				for (let each = 0; each < 4; each += 1) {
					statuses.push(await send(app, "198.51.100.7", visitor));
				}
				expect(statuses).toEqual([200, 200, 200, 429]);
			}
			const forged = [];
			for (let each = 0; each < 4; each += 1) {
				forged.push(await send(app, "192.0.2.50", `203.0.113.${50 + each}`));
			}
			expect(forged).toEqual([200, 200, 200, 429]);
		} finally {
			await app.close();
		}
	});

	test("with TRUST_PROXY=true the leftmost forwarded address is counted, which a caller writes itself unless the proxy replaces the header: text that is no address shares one count", async () => {
		vi.stubEnv("TRUST_PROXY", "true");
		const app = served();
		try {
			expect(await send(app, "198.51.100.7", "203.0.113.1")).toBe(200);
			expect(await send(app, "198.51.100.7", "203.0.113.2")).toBe(200);
			const statuses = [];
			for (const text of ["one", "two", "three", "four"]) {
				statuses.push(await send(app, "198.51.100.7", text));
			}
			expect(statuses).toEqual([200, 200, 200, 429]);
		} finally {
			await app.close();
		}
	});

	test("a start whose caller resets its connection once the request is read, its address gone before the surface reads it, is refused TooManyRequests on the typed call and on the route, nothing written; a whole request after it is taken", async () => {
		vi.stubEnv("TRUST_PROXY", "");
		const outcomes: string[] = [];
		const counted = capped(store, limits);
		useFlowStore({
			...counted,
			append: (writes, options) =>
				counted.append(writes, options).pipe(
					Effect.onExit((exit) =>
						Effect.sync(() => {
							outcomes.push(
								Exit.isSuccess(exit)
									? "written"
									: Cause.squash(exit.cause) instanceof TooManyRequests
										? "refused"
										: "failed",
							);
						}),
					),
				),
		});
		let caller: Socket | undefined;
		const app = served(async (request) => {
			if (caller === undefined) return;
			const closed = new Promise((resolve) =>
				request.raw.socket.once("close", resolve),
			);
			caller.resetAndDestroy();
			caller = undefined;
			await closed;
		});
		try {
			await app.listen({ port: 0, host: "127.0.0.1" });
			const { port } = app.server.address() as AddressInfo;
			for (const url of ["/trpc/begin", "/begin", "/trpc/begin", "/begin"]) {
				next += 1;
				const body = JSON.stringify({ id: `id-${next}` });
				const before = outcomes.length;
				const socket = connect(port, "127.0.0.1", () => {
					socket.write(
						`POST ${url} HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
					);
				});
				socket.on("error", () => {});
				caller = socket;
				await vi.waitFor(() => expect(outcomes).toHaveLength(before + 1));
			}
			expect(outcomes).toEqual(["refused", "refused", "refused", "refused"]);
			expect(await written()).toBe(0);
			expect(await send(app, "198.51.100.7")).toBe(200);
			expect(await written()).toBe(1);
		} finally {
			await app.close();
		}
	});
});

test("a server-rendered page's loader, calling in this process with its visitor's address and the source page, is counted by that address as a typed call is: the one past the cap refused TOO_MANY_REQUESTS, nothing written", async () => {
	const pages = router({
		begin: publicProcedure.input(starting.input).mutation(serve(starting)),
	});
	const answers: string[] = [];
	for (const ip of [
		"198.51.100.7",
		"198.51.100.7",
		"198.51.100.7",
		"198.51.100.7",
		"198.51.100.8",
	]) {
		next += 1;
		const context = {
			session: null,
			ip: ipOf({ ip }),
			source: "page" as const,
		};
		answers.push(
			await pages
				.createCaller(context)
				.begin({ id: `id-${next}` })
				.then(
					() => "started",
					(error: { code?: string }) => String(error.code),
				),
		);
	}
	expect(answers).toEqual([
		"started",
		"started",
		"started",
		"TOO_MANY_REQUESTS",
		"started",
	]);
	expect(await written()).toBe(4);
	expect(new Set(sources)).toEqual(new Set(["page"]));
});
