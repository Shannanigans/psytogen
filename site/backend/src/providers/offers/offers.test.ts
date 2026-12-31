import { createHmac } from "node:crypto";
import { Readable } from "node:stream";
import {
	Caller,
	flow,
	ipOf,
	JournalStore,
	memoryStore,
	type RefusalKind,
	refuse,
	runService,
	type Store,
	type StoreReads,
	service,
	stage,
	stageMessage,
	userParty,
} from "@psytogen/flow";
import {
	download,
	readOnce,
	TooManyRequests,
	Tracked,
	webhook,
} from "@psytogen/runtime";
import { tracked } from "@trpc/server";
import { Effect, Redacted, Schema, Stream } from "effect";
import Fastify from "fastify";
import { describe, expect, test, vi } from "vitest";
import { called, callerOn } from "../../../test/callers.ts";
import {
	handle,
	ran,
	receive,
	serve,
	serveStream,
	useFlowStore,
	useFlows,
} from "./offers.ts";

let runs = 0;

const echo = service({
	name: "echo",
	description: "Answers the id it is given.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			runs += 1;
			const caller = yield* Caller;
			return { id, by: caller.user?.id ?? null };
		}),
});

const refusing = service({
	name: "refusing",
	description: "Refuses every caller.",
	input: Schema.Struct({ id: Schema.String }),
	run: () =>
		Effect.gen(function* () {
			return yield* refuse("nobody may", "ask someone else");
		}),
});

const refusingAs = (kind: RefusalKind | undefined) =>
	service({
		name: "refusing",
		description: "Refuses every caller.",
		input: Schema.Struct({ id: Schema.String }),
		run: () =>
			Effect.gen(function* () {
				return yield* refuse("nobody may", "ask someone else", kind);
			}),
	});

const making = service({
	name: "making",
	description: "Writes an entity's first fact.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			return yield* stage({
				entityId: `Probe:${id}`,
				facts: [{ type: "Made" }],
				fence: "new",
			});
		}),
});

const reading = service({
	name: "reading",
	description: "Counts one entity's facts.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const store: StoreReads = yield* JournalStore;
			return (yield* Effect.orDie(store.load(id))).length;
		}),
});

const asked = service({
	name: "asked",
	description: "Asks what kind of store it runs on.",
	input: Schema.Struct({ id: Schema.String }),
	run: () =>
		Effect.gen(function* () {
			const store: StoreReads = yield* JournalStore;
			return "sql" in store;
		}),
});

let staleRuns = 0;

const staleRequests: unknown[] = [];

const stale = service({
	name: "stale",
	description: "Writes once, at seq 1.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			staleRuns += 1;
			staleRequests.push(yield* Caller);
			if (staleRuns === 1) {
				yield* stage({ entityId: id, facts: [{ type: "noted" }], after: 0 });
			}
			return staleRuns;
		}),
});

const ticking = service({
	name: "ticking",
	description: "Sends 1, then waits.",
	input: Schema.Struct({}),
	run: () => Effect.succeed(Stream.concat(Stream.make(1), Stream.never)),
});

async function routed(
	handler: ReturnType<typeof handle>,
	path: string,
	method: "GET" | "POST",
	url: string,
	payload?: object,
) {
	const app = Fastify();
	app.decorate("sessions", {
		getSession: async () => ({ user: { id: "u-1", role: null } }),
	});
	app.route({ method, url: path, handler });
	try {
		const response = await app.inject({
			method,
			url,
			...(payload === undefined ? {} : { payload }),
		});
		return { status: response.statusCode, body: response.json() };
	} finally {
		await app.close();
	}
}

describe("the offers", () => {
	test("a typed call's context names who calls and the address they call from", () => {
		const call: Parameters<ReturnType<typeof serve>>[0] = {
			input: { id: "x" },
			// @ts-expect-error a call made without an address
			ctx: { session: null },
		};
		expect(call.ctx.session).toBeNull();
	});

	test("a route's input that does not decode is answered 400 and the service does not run", async () => {
		runs = 0;
		const { status } = await routed(handle(echo), "/echo", "POST", "/echo", {
			id: 5,
		});
		expect(status).toBe(400);
		expect(runs).toBe(0);
	});

	test("a route's refusal is answered 403 with its reason and what to do next", async () => {
		expect(await routed(handle(refusing), "/r/:id", "GET", "/r/x")).toEqual({
			status: 403,
			body: { message: "nobody may; next: ask someone else" },
		});
	});

	test("a route given a type sends its answer as that document, kept as its cache says; a refusal as any route's, kept by none", async () => {
		const named = service({
			name: "named",
			description: "Answers who asked, as XML.",
			input: Schema.Struct({}),
			run: () =>
				Effect.gen(function* () {
					return `<by>${(yield* Caller).user?.id ?? "nobody"}</by>`;
				}),
		});
		const app = Fastify();
		app.decorate("sessions", {
			getSession: async () => ({ user: { id: "u-1", role: null } }),
		});
		app.route({
			method: "GET",
			url: "/d",
			handler: handle(named, { type: "application/xml", cache: "public" }),
		});
		app.route({
			method: "GET",
			url: "/r/:id",
			handler: handle(refusing, { type: "application/xml", cache: "public" }),
		});
		try {
			const sent = async (url: string) => {
				const response = await app.inject({ method: "GET", url });
				return [
					response.statusCode,
					response.headers["content-type"],
					response.headers["cache-control"],
					response.body,
				];
			};
			expect(await sent("/d")).toEqual([
				200,
				"application/xml",
				"public",
				"<by>u-1</by>",
			]);
			expect(await sent("/r/x")).toEqual([
				403,
				"application/json; charset=utf-8",
				undefined,
				JSON.stringify({ message: "nobody may; next: ask someone else" }),
			]);
		} finally {
			await app.close();
		}
	});

	test("a route sends a file its service answers to be saved, whole and as it is read, holding a place among the caller's follows until it is sent, one past the cap refused 429 and its body closed; no typed call takes such a service", async () => {
		const bodies: Readable[] = [];
		const file = service({
			name: "file",
			description: "Answers a file.",
			input: Schema.Struct({}),
			run: () =>
				Effect.sync(() => {
					const body = Readable.from([Buffer.from("ab"), Buffer.from("cd")]);
					bodies.push(body);
					return download(body, {
						type: "text/html",
						size: 4,
						name: "a.html",
					});
				}),
		});
		// @ts-expect-error a stream is offered by a subscription or a route alone
		serve(file);
		let open = 0;
		const app = Fastify();
		app.decorate("sessions", {
			getSession: async () => null,
			hold: () => {
				if (open === 1) throw new TooManyRequests("one is open");
				open += 1;
				return {
					time: undefined,
					release: () => {
						open -= 1;
					},
				};
			},
		});
		app.get("/f", handle(file));
		const answer = await app.inject("/f");
		expect([answer.statusCode, answer.body]).toEqual([200, "abcd"]);
		expect(answer.headers).toMatchObject({
			"content-type": "text/html",
			"content-length": "4",
			"content-disposition": 'attachment; filename="a.html"',
			"x-content-type-options": "nosniff",
			"cache-control": "private, no-store",
		});
		await vi.waitFor(() => expect(open).toBe(0));

		open = 1;
		const past = await app.inject("/f");
		expect([past.statusCode, past.json()]).toEqual([
			429,
			{ message: "one is open" },
		]);
		expect(bodies.map((each) => each.destroyed)).toEqual([true, true]);
		await app.close();
	});

	test("a file whose caller left before it was ready is closed unread and gives its place back", async () => {
		const body = new Readable({ read: () => {} });
		const asked = Promise.withResolvers<void>();
		const ready = Promise.withResolvers<void>();
		const file = service({
			name: "file",
			description: "Answers a file once it is ready.",
			input: Schema.Struct({}),
			run: () =>
				Effect.promise(async () => {
					asked.resolve();
					await ready.promise;
					return download(body, { type: "text/plain", size: 4, name: "a" });
				}),
		});
		const release = vi.fn();
		const left = Promise.withResolvers<void>();
		const app = Fastify();
		app.decorate("sessions", {
			getSession: async () => null,
			hold: () => ({ time: undefined, release }),
		});
		app.addHook("onRequest", async (_request, reply) => {
			reply.raw.once("close", left.resolve);
		});
		app.get("/f", handle(file));
		const base = await app.listen({ port: 0, host: "127.0.0.1" });
		const leaving = new AbortController();
		const sent = fetch(`${base}/f`, { signal: leaving.signal });
		await asked.promise;
		leaving.abort();
		await expect(sent).rejects.toMatchObject({ name: "AbortError" });
		await left.promise;
		ready.resolve();
		await vi.waitFor(() => {
			expect(body.destroyed).toBe(true);
			expect(release).toHaveBeenCalledTimes(1);
		});
		await app.close();
	});

	test("a route's path id is the one handed on, whatever id its query or body names", async () => {
		expect(await routed(handle(echo), "/e/:id", "GET", "/e/x?id=y")).toEqual({
			status: 200,
			body: { id: "x", by: "u-1" },
		});
		expect(
			await routed(handle(echo), "/e/:id", "POST", "/e/x", { id: "z" }),
		).toEqual({
			status: 200,
			body: { id: "x", by: "u-1" },
		});
	});

	test("a typed call's refusal is FORBIDDEN with its reason and what to do next", async () => {
		await expect(
			serve(refusing)({ input: { id: "x" }, ctx: called() }),
		).rejects.toMatchObject({
			code: "FORBIDDEN",
			message: "nobody may; next: ask someone else",
		});
	});

	test("a run past one of the journal's caps is answered in each form in the cap's words for its caller, the engineer's one line of the log: a typed call TOO_MANY_REQUESTS, a route 429", async () => {
		const past =
			"too many requests came from your network; next: try again in 9 seconds";
		const log = vi.spyOn(console, "error").mockReturnValue(undefined);
		const capped = service({
			name: "capped",
			description: "Is refused past a cap.",
			input: Schema.Struct({}),
			run: () =>
				Effect.die(new TooManyRequests(past, 9, "raise CAP in limits.ts")),
		});
		await expect(
			serve(capped)({ input: {}, ctx: called() }),
		).rejects.toMatchObject({
			code: "TOO_MANY_REQUESTS",
			message: past,
		});
		expect(await routed(handle(capped), "/c", "POST", "/c", {})).toEqual({
			status: 429,
			body: { message: past },
		});
		expect(log.mock.calls).toEqual([["refused: raise CAP in limits.ts"]]);
		log.mockRestore();
	});

	test("a subscription's stream ends when its call's signal aborts; a streaming service is offered by a subscription alone", async () => {
		// @ts-expect-error a stream is offered by a subscription (serveStream) alone
		serve(ticking);
		// @ts-expect-error a stream is offered by a subscription (serveStream) alone
		handle(ticking);
		const controller = new AbortController();
		const events = serveStream(ticking)({
			input: {},
			ctx: called(),
			signal: controller.signal,
		})[Symbol.asyncIterator]();
		expect(await events.next()).toEqual({ value: 1, done: false });
		controller.abort();
		expect(await events.next()).toEqual({ value: undefined, done: true });
	});

	test("a stream a request holds is cut at its time, neither finished nor failed, whether it sends, is silent or waits to begin, and gives its place back; one past the cap is refused 429 and sent nothing", async () => {
		const quiet = (run: Effect.Effect<Stream.Stream<Tracked<number>>>) =>
			service({
				name: "quiet",
				description: "Sends what it is given, then nothing.",
				input: Schema.Struct({}),
				run: () => run,
			});
		let open = 0;
		const hold = () => {
			if (open === 1) throw new TooManyRequests("one is open");
			open += 1;
			return {
				time: "50 millis" as const,
				release: () => {
					open -= 1;
				},
				drop: () => {},
			};
		};
		const ctx = { ...called(), hold };
		const sending = Stream.concat(
			Stream.make(new Tracked("at-1", 1)),
			Stream.never,
		);
		for (const [run, sent] of [
			[Effect.succeed(sending), 1],
			[Effect.never, 0],
		] as const) {
			const events = serveStream(quiet(run))({ input: {}, ctx })[
				Symbol.asyncIterator
			]();
			if (sent === 1)
				expect(await events.next()).toEqual({
					value: tracked("at-1", 1),
					done: false,
				});
			const next = events.next();
			next.catch(() => {});
			await vi.waitFor(() => expect(open).toBe(1));
			await expect(
				serveStream(quiet(run))({ input: {}, ctx })
					[Symbol.asyncIterator]()
					.next(),
			).rejects.toMatchObject({
				code: "TOO_MANY_REQUESTS",
				message: "one is open",
			});
			await expect(next).rejects.toMatchObject({ name: "AbortError" });
			expect(open).toBe(0);
		}
	});

	test("a stream whose caller stops reading has its connection closed 10 seconds after its time", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		try {
			const release = vi.fn();
			const drop = vi.fn();
			const hold = () => ({ time: "1 minute" as const, release, drop });
			const events = serveStream(
				service({
					name: "many",
					description: "Sends without end.",
					input: Schema.Struct({}),
					run: () => Effect.succeed(Stream.forever(Stream.make(1))),
				}),
			)({ input: {}, ctx: { ...called(), hold } })[Symbol.asyncIterator]();
			await events.next();
			await vi.advanceTimersByTimeAsync(69_000);
			expect(drop).not.toHaveBeenCalled();
			await vi.advanceTimersByTimeAsync(1_000);
			expect(drop).toHaveBeenCalledOnce();
			await events.return?.();
			expect(release).toHaveBeenCalledOnce();
		} finally {
			vi.useRealTimers();
		}
	});

	test("a commit that went stale on a record is a conflict, its service run once, whatever the record's id ends with; one that went stale on a flow's inbox is run again, as the one request the caps count once", async () => {
		const store = memoryStore();
		for (const id of ["Note:1", "Note:x/inbox", "Order.fulfil:1/inbox"]) {
			await Effect.runPromise(
				store.append([{ entityId: id, facts: [{ type: "noted" }], after: 0 }]),
			);
		}
		useFlowStore(store);
		useFlows([
			flow("Order.fulfil", () => Effect.void, {
				version: "1",
				input: Schema.Struct({ id: Schema.String }),
			}),
		]);
		try {
			for (const id of ["Note:1", "Note:x/inbox"]) {
				staleRuns = 0;
				await expect(
					serve(stale)({ input: { id }, ctx: called() }),
				).rejects.toMatchObject({
					code: "CONFLICT",
					message:
						"what this call read changed before its writes landed; next: call it again",
				});
				expect(staleRuns).toBe(1);
			}
			staleRuns = 0;
			staleRequests.length = 0;
			await expect(
				serve(stale)({
					input: { id: "Order.fulfil:1/inbox" },
					ctx: called(null, ipOf({ ip: "192.0.2.1" })),
				}),
			).resolves.toBe(2);
			expect(staleRequests[0]).toMatchObject({ address: "192.0.2.1" });
			expect(staleRequests[1]).toBe(staleRequests[0]);
		} finally {
			useFlowStore(undefined);
			useFlows(undefined);
		}
	});

	test("a route reads the session through the server's reader, by its request, when its service first asks who is calling: a commit gone stale on a flow's inbox runs it again on the same read, as the same caller; a service that asks no one reads none", async () => {
		const store = memoryStore();
		await Effect.runPromise(
			store.append([
				{
					entityId: "Order.fulfil:2/inbox",
					facts: [{ type: "noted" }],
					after: 0,
				},
			]),
		);
		useFlowStore(store);
		useFlows([
			flow("Order.fulfil", () => Effect.void, {
				version: "1",
				input: Schema.Struct({ id: Schema.String }),
			}),
		]);
		let reads = 0;
		const seen: unknown[] = [];
		const twice = service({
			name: "twice",
			description: "Asks who is calling, and writes at seq 1 on its first run.",
			input: Schema.Struct({ id: Schema.String }),
			run: ({ id }) =>
				Effect.gen(function* () {
					seen.push(yield* Caller);
					if (seen.length === 1) {
						yield* stage({
							entityId: id,
							facts: [{ type: "noted" }],
							after: 0,
						});
					}
					return seen.length;
				}),
		});
		const app = Fastify();
		app.decorate("sessions", {
			getSession: readOnce(async () => {
				reads += 1;
				return { user: { id: "u-1", role: null } };
			}),
		});
		app.route({ method: "POST", url: "/twice", handler: handle(twice) });
		app.route({ method: "POST", url: "/silent", handler: handle(refusing) });
		try {
			const answered = await app.inject({
				method: "POST",
				url: "/twice",
				payload: { id: "Order.fulfil:2/inbox" },
			});
			expect(answered.json()).toBe(2);
			expect(seen[0]).toMatchObject({ source: "http", user: { id: "u-1" } });
			expect(seen[1]).toBe(seen[0]);
			expect(reads).toBe(1);
			const silent = await app.inject({
				method: "POST",
				url: "/silent",
				payload: { id: "x" },
			});
			expect(silent.statusCode).toBe(403);
			expect(reads).toBe(1);
		} finally {
			await app.close();
			useFlowStore(undefined);
			useFlows(undefined);
		}
	});

	test("with no store set, a service touching none is answered and one reading the journal fails as the server's error", async () => {
		useFlowStore(undefined);
		await expect(
			serve(echo)({ input: { id: "x" }, ctx: called() }),
		).resolves.toEqual({ id: "x", by: null });
		await expect(
			serve(reading)({ input: { id: "x" }, ctx: called() }),
		).rejects.toThrow("no flow store");
		await expect(
			serve(asked)({ input: { id: "x" }, ctx: called() }),
		).rejects.toThrow("no flow store");
	});

	test("each refusal is answered by its kind: a typed call's code and a route's status, one naming none or a kind outside the five as forbidden", async () => {
		const said = "nobody may; next: ask someone else";
		const answers = {
			none: ["FORBIDDEN", 403],
			forbidden: ["FORBIDDEN", 403],
			"not found": ["NOT_FOUND", 404],
			conflict: ["CONFLICT", 409],
			invalid: ["BAD_REQUEST", 400],
			unavailable: ["SERVICE_UNAVAILABLE", 503],
			toString: ["FORBIDDEN", 403],
		} as const;
		for (const [named, [code, status]] of Object.entries(answers)) {
			const svc = refusingAs(
				named === "none" ? undefined : (named as RefusalKind),
			);
			await expect(
				serve(svc)({ input: { id: "x" }, ctx: called() }),
				named,
			).rejects.toMatchObject({ code, message: said });
			expect(await routed(handle(svc), "/r/:id", "GET", "/r/x"), named).toEqual(
				{ status, body: { message: said } },
			);
		}
	});

	test("a write another landed first is a conflict on each surface, in the same words, and nothing of it lands", async () => {
		const store = memoryStore();
		await Effect.runPromise(
			store.append([
				{ entityId: "Probe:x", facts: [{ type: "Made" }], after: 0 },
			]),
		);
		useFlowStore(store);
		try {
			const said =
				"what this call read changed before its writes landed; next: call it again";
			await expect(
				serve(making)({ input: { id: "x" }, ctx: called() }),
			).rejects.toMatchObject({ code: "CONFLICT", message: said });
			expect(await routed(handle(making), "/m/:id", "POST", "/m/x")).toEqual({
				status: 409,
				body: { message: said },
			});
			expect(await Effect.runPromise(store.load("Probe:x"))).toHaveLength(1);
		} finally {
			useFlowStore(undefined);
		}
	});
});

const SECRET = `whsec_${Buffer.from("a-fake-secret-for-this-test").toString("base64")}`;

const forwarding = service({
	name: "forwarding",
	description: "Hands an outside system's message to the person it names.",
	input: Schema.Struct({
		key: Schema.String,
		source: Schema.String,
		user: Schema.String,
		text: Schema.String,
	}),
	run: (input) =>
		stageMessage(
			userParty(input.user),
			"paid",
			{ text: input.text },
			{ key: input.key },
		).pipe(
			Effect.asVoid,
			Effect.catchTag("KeyReused", (reused) =>
				refuse(reused.message, "send another delivery id", "conflict"),
			),
		),
});

const limits = (signals: number | undefined, bytes: number) => ({
	FLOWS: {},
	ADDRESS_WINDOW: "1 hour" as const,
	ADDRESS_STARTS: undefined,
	ADDRESS_SIGNALS: signals,
	ADDRESSES: undefined,
	MAX_SIGNAL_BYTES: bytes,
});

async function received(
	signals: number | undefined,
	calls: readonly {
		body: string;
		id: string;
		seconds?: number;
		secret?: string;
	}[],
	bytes = 256,
) {
	const store = memoryStore();
	useFlowStore(store);
	const app = Fastify();
	const hook = webhook("Order.stripe", {
		scheme: "standard",
		secret: () => Redacted.make(SECRET),
		limits: limits(signals, bytes),
	});
	app.register(receive("/order/stripe", hook, forwarding));
	try {
		const statuses: number[] = [];
		for (const call of calls) {
			const seconds = call.seconds ?? Math.floor(Date.now() / 1000);
			const key = (call.secret ?? SECRET).slice("whsec_".length);
			const signature = createHmac("sha256", Buffer.from(key, "base64"))
				.update(`${call.id}.${seconds}.${call.body}`)
				.digest("base64");
			const response = await app.inject({
				method: "POST",
				url: "/order/stripe",
				headers: {
					"content-type": "application/json",
					"webhook-id": call.id,
					"webhook-timestamp": String(seconds),
					"webhook-signature": `v1,${signature}`,
				},
				payload: call.body,
			});
			statuses.push(response.statusCode);
		}
		const messages = await Effect.runPromise(store.load("user:ada/inbox"));
		return {
			statuses,
			messages: messages.map(({ payload }) => ({
				from: payload.from,
				key: payload.key,
			})),
		};
	} finally {
		await app.close();
		useFlowStore(undefined);
	}
}

test("with no gate registered a signed-in person's call asks the store nothing its service does not, and runs as them", async () => {
	const touched = (
		run: (store: Store) => Effect.Effect<unknown, unknown>,
	): Promise<[unknown, PropertyKey[]]> => {
		const asked: PropertyKey[] = [];
		const store = new Proxy(memoryStore(), {
			get: (held, key) => {
				asked.push(key);
				return Reflect.get(held, key);
			},
		});
		useFlowStore(store);
		return Effect.runPromise(run(store)).then((answer) => [answer, asked]);
	};
	const ada = callerOn("trpc", { id: "ada" });
	try {
		const alone = await touched((store) =>
			runService(echo, { id: "a" }, ada, store),
		);
		for (const signIn of [false, true]) {
			expect(await touched(() => ran(echo, { id: "a" }, ada, signIn))).toEqual(
				alone,
			);
		}
		expect(alone[0]).toEqual({ id: "a", by: "ada" });
	} finally {
		useFlowStore(undefined);
	}
});

describe("a webhook's route", () => {
	const paid = '{"source":"acct_1","user":"ada","text":"paid"}';

	test("a call its webhook proves writes one message from the outside party, under its delivery id, and its repeat writes nothing", async () => {
		expect(
			await received(undefined, [
				{ body: paid, id: "msg_1" },
				{ body: paid, id: "msg_1" },
				{ body: paid.replace("acct_1", "acct_2"), id: "msg_1" },
			]),
		).toEqual({
			statuses: [200, 200, 409],
			messages: [
				{ from: "outside:Order.stripe/acct_1", key: "Order.stripe@msg_1" },
			],
		});
	});

	test("a call signed with another secret, one stale, one too large and one past its address's count each write nothing", async () => {
		const other = `whsec_${Buffer.from("another-fake-secret").toString("base64")}`;
		expect(
			await received(3, [
				{ body: paid, id: "msg_1", secret: other },
				{ body: paid, id: "msg_2", seconds: 1_000_000_000 },
				{ body: `${paid}${" ".repeat(300)}`, id: "msg_3" },
				{ body: paid, id: "msg_4" },
			]),
		).toEqual({ statuses: [401, 401, 413, 429], messages: [] });
	});

	test("with MAX_SIGNAL_BYTES at 0 every call is refused 413, an empty body's too, nothing written", async () => {
		expect(
			await received(
				undefined,
				[
					{ body: paid, id: "msg_1" },
					{ body: "", id: "msg_2" },
				],
				0,
			),
		).toEqual({ statuses: [413, 413], messages: [] });
	});
});
