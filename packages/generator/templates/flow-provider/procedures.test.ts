import {
	type AnyFlow,
	Caller,
	type Calling,
	continueAs,
	FlowContext,
	flow,
	inboxOf,
	ipOf,
	memoryStore,
	partyOf,
	refuse,
	runFlow,
	type Store,
	service,
	shown,
	stage,
	started,
	startFlow,
	startIdProblem,
	step,
	threadOf,
	type WaitAnswer,
	wait,
	waitFor,
} from "@psytogen/flow";
import {
	capped,
	type FollowEvent,
	register,
	type Tracked,
	UNCOUNTED,
	useAddressCaps,
	useSignalBytes,
} from "@psytogen/runtime";
import { Effect, Option, Schema, Stream, Struct } from "effect";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { called, callerOn, TEST_ADDRESS } from "../../../test/callers.ts";
import {
	ran,
	serve,
	serveStream,
	useFlowStore,
	useFlows,
} from "../../providers/offers/offers.ts";
import { publicProcedure, router } from "../../providers/procedures/trpc.ts";
import { watchFlow } from "./follow.ts";
import * as limits from "./limits.ts";
import { begin, starterOf } from "./registry.ts";
import { signal } from "./services/signal.ts";

const MODULE = "Sample";
const FLOW = "sample";

const NAME = `${MODULE}.${FLOW}`;

const BYTES = 1024;

const sample = flow(
	NAME,
	(input) =>
		Effect.gen(function* () {
			yield* step("create", Effect.succeed({ result: 1 }));
			yield* wait("pause", "1 millis");
			return { id: input.id };
		}),
	{
		version: "1",
		input: Schema.Struct({ id: Schema.String }),
		waits: { retry: { answer: "anyone" } },
	},
);

const mayFollow = (
	_caller: Calling,
	_flow: { readonly starter: string | undefined },
): boolean => true;

const FROM = Schema.optional(
	Schema.Struct({
		page: Schema.String,
		entity: Schema.optional(Schema.String),
	}),
);

const startOfFlow = (name: string, cut?: ReadonlyArray<string>) =>
	service({
		name,
		description: "Begins the sample flow for its caller.",
		input: Schema.Struct({
			id: Schema.String.check(Schema.isMinLength(1)),
			from: FROM,
		}),
		run: ({ id, from }) =>
			Effect.gen(function* () {
				const caller = yield* Caller;
				const problem = startIdProblem(`${NAME}:${id}`);
				if (problem !== undefined) {
					return yield* refuse(
						`the id "${shown(id)}" cannot be a flow's: ${problem}`,
						"start it under an id of another form",
						"invalid",
					);
				}
				const started = yield* begin(NAME, { id }, partyOf(caller), {
					from,
					cut,
				});
				return { id: `${NAME}:${id}`, started };
			}),
	});

const sampleStart = startOfFlow("sampleStart");
const cutStart = startOfFlow("cutStart", ["get"]);

const sampleSignal = service({
	name: "sampleSignal",
	description: "Sends the sample a signal.",
	input: signal.input.mapFields(Struct.omit(["flow"])),
	run: (input) =>
		Effect.gen(function* () {
			return yield* signal.run({ ...input, flow: NAME });
		}),
});

const sampleFollow = service({
	name: "sampleFollow",
	description: "Follows the sample.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			const started = yield* starterOf(NAME, id);
			if (!mayFollow(caller, { starter: started?.by })) {
				return yield* refuse(
					`${NAME}:${id}: you may not follow it`,
					"follow one you may follow",
				);
			}
			return Stream.flatMap(
				yield* watchFlow(NAME, id),
				({ starter, events }) =>
					mayFollow(caller, { starter })
						? events(caller)
						: Stream.drain(events(caller)),
			);
		}),
});

const moduleRouter = router({
	sampleStart: publicProcedure
		.input(sampleStart.input)
		.mutation(serve(sampleStart)),
	cutStart: publicProcedure.input(cutStart.input).mutation(serve(cutStart)),
	sampleFollow: publicProcedure
		.input(sampleFollow.input)
		.subscription(serveStream(sampleFollow)),
	sampleSignal: publicProcedure
		.input(sampleSignal.input)
		.mutation(serve(sampleSignal)),
});

type Start = (input: {
	id: string;
	from?: { page: string; entity?: string; tools?: string[] };
}) => Promise<unknown>;

function startOf(name = `${FLOW}Start`, ip?: string): Start {
	const caller = moduleRouter.createCaller(
		called(null, ip === undefined ? undefined : ipOf({ ip })),
	) as unknown as Record<string, Start>;
	const start = caller[name];
	if (start === undefined) throw new Error(`no procedure ${name}`);
	return start;
}

beforeEach(() => {
	useFlows([sample]);
	useSignalBytes({ maxBytes: BYTES });
});

afterEach(() => {
	useFlowStore(undefined);
	useFlows(undefined);
	useSignalBytes(undefined);
});

describe(`${NAME}'s start procedure`, () => {
	test("starts the flow once, for anyone", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const start = startOf();
		await expect(start({ id: "one" })).resolves.toEqual({
			id: `${NAME}:one`,
			started: true,
		});
		await expect(start({ id: "one" })).resolves.toEqual({
			id: `${NAME}:one`,
			started: false,
		});
		const facts = await Effect.runPromise(store.load(`${NAME}:one`));
		expect(facts.map((fact) => fact.kind)).toEqual(["flow_started"]);
		expect(facts[0]?.payload).toEqual({
			type: "flow_started",
			flow: NAME,
			input: { id: "one" },
			version: "1",
		});
	});

	test("refuses an empty id BAD_REQUEST before anything is read, recording nothing", async () => {
		await expect(startOf()({ id: "" })).rejects.toMatchObject({
			code: "BAD_REQUEST",
		});
		const store = memoryStore();
		useFlowStore(store);
		await expect(startOf()({ id: "" })).rejects.toMatchObject({
			code: "BAD_REQUEST",
		});
		expect(await Effect.runPromise(store.load(`${NAME}:`))).toEqual([]);
	});

	test("a start is staged in its service's commit: a service that begins the flow and then refuses lands nothing", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const regrets = service({
			name: "regrets",
			description: "Begins the flow, then refuses.",
			input: Schema.Struct({ id: Schema.String }),
			run: ({ id }) =>
				Effect.gen(function* () {
					yield* Effect.orDie(begin(NAME, { id }, undefined));
					return yield* refuse("not now", "ask later");
				}),
		});
		const regret = (
			router({
				regrets: publicProcedure.input(regrets.input).mutation(serve(regrets)),
			}).createCaller(called()) as unknown as Record<
				string,
				(input: { id: string }) => Promise<unknown>
			>
		).regrets;
		await expect(regret?.({ id: "one" })).rejects.toMatchObject({
			code: "FORBIDDEN",
			message: "not now; next: ask later",
		});
		expect(await Effect.runPromise(store.load(`${NAME}:one`))).toEqual([]);
	});

	test("refuses an id no flow may be started at BAD_REQUEST, naming it and why, recording nothing", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await expect(startOf()({ id: "x/inbox" })).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: `the id "x/inbox" cannot be a flow's: it ends /inbox, a flow's inbox; next: start it under an id of another form`,
		});
		expect(await Effect.runPromise(store.load(`${NAME}:x/inbox`))).toEqual([]);
	});

	test("records where it was started from beside the input, never in it", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const from = { page: "/orders/:id", entity: "one" };
		await expect(
			startOf()({ id: "one", from: { ...from, tools: ["get"] } }),
		).resolves.toEqual({
			id: `${NAME}:one`,
			started: true,
		});
		const facts = await Effect.runPromise(store.load(`${NAME}:one`));
		expect(facts[0]?.payload).toEqual({
			type: "flow_started",
			flow: NAME,
			input: { id: "one" },
			version: "1",
			from,
		});
	});

	test("records the cut the service's code gives beside the input, never the client's", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const from = { page: "/orders/:id", entity: "one" };
		await expect(startOf("cutStart")({ id: "one", from })).resolves.toEqual({
			id: `${NAME}:one`,
			started: true,
		});
		const facts = await Effect.runPromise(store.load(`${NAME}:one`));
		expect(facts[0]?.payload).toEqual({
			type: "flow_started",
			flow: NAME,
			input: { id: "one" },
			version: "1",
			from,
			cut: ["get"],
		});
		const client = startOf() as (input: unknown) => Promise<unknown>;
		await client({
			id: "two",
			from: { ...from, cut: ["refund"] },
			cut: ["refund"],
		});
		const second = await Effect.runPromise(store.load(`${NAME}:two`));
		expect(second[0]?.payload).toEqual({
			type: "flow_started",
			flow: NAME,
			input: { id: "two" },
			version: "1",
			from,
		});
		expect(Object.hasOwn(second[0]?.payload ?? {}, "cut")).toBe(false);
	});

	test("on the server's store a request's start is counted by its address where it is written, whatever offers it: the flow's start and a typed call offering a service that begins the flow share one count; a call refused before it writes is not counted; one past the cap is refused TOO_MANY_REQUESTS, nothing written; a start no request makes is never counted", async () => {
		const store = memoryStore();
		useFlowStore(capped(store, limits));
		useAddressCaps({ ...UNCOUNTED, starts: 3 });
		try {
			const beginning = service({
				name: "beginning",
				description: "Begins the flow, refusing the id kept.",
				input: Schema.Struct({ id: Schema.String }),
				run: ({ id }) =>
					Effect.gen(function* () {
						yield* Caller;
						if (id === "kept") {
							return yield* refuse("the id kept is not begun", "give another");
						}
						return {
							begun: yield* Effect.orDie(begin(NAME, { id }, undefined)),
						};
					}),
			});
			const typed = (
				router({
					beginning: publicProcedure
						.input(beginning.input)
						.mutation(serve(beginning)),
				}).createCaller(
					called(null, ipOf({ ip: "192.0.2.1" })),
				) as unknown as Record<
					string,
					(input: { id: string }) => Promise<unknown>
				>
			).beginning;
			if (typed === undefined) throw new Error("no procedure beginning");
			const facts = async (id: string) =>
				(await Effect.runPromise(store.load(`${NAME}:${id}`))).map(
					(fact) => fact.payload,
				);
			await expect(typed({ id: "kept" })).rejects.toMatchObject({
				code: "FORBIDDEN",
				message: "the id kept is not begun; next: give another",
			});
			expect(await facts("kept")).toEqual([]);
			await expect(typed({ id: "one" })).resolves.toEqual({ begun: true });
			expect(await facts("one")).toEqual([
				{
					type: "flow_started",
					flow: NAME,
					input: { id: "one" },
					version: "1",
				},
			]);
			await expect(typed({ id: "two" })).resolves.toEqual({ begun: true });
			await expect(
				startOf(`${FLOW}Start`, "192.0.2.1")({ id: "three" }),
			).resolves.toEqual({ id: `${NAME}:three`, started: true });
			await expect(typed({ id: "four" })).rejects.toMatchObject({
				code: "TOO_MANY_REQUESTS",
			});
			await expect(
				startOf(`${FLOW}Start`, "192.0.2.1")({ id: "six" }),
			).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
			for (const id of ["four", "six"]) {
				expect(await facts(id)).toEqual([]);
			}
			await expect(
				Effect.runPromise(
					startFlow(capped(store, limits), {
						flow: sample,
						id: `${NAME}:seven`,
						input: { id: "seven" },
					}),
				),
			).resolves.toBe(true);
		} finally {
			useAddressCaps(undefined);
		}
	});
});

type Followed = AsyncIterable<Tracked<FollowEvent>>;

type Follow = (input: { id: string }) => Promise<Followed>;

function followOf(signal?: AbortSignal): Follow {
	const caller = moduleRouter.createCaller(
		called(),
		signal === undefined ? {} : { signal },
	) as unknown as Record<string, Follow>;
	const follow = caller[`${FLOW}Follow`];
	if (follow === undefined) throw new Error(`no procedure ${FLOW}Follow`);
	return follow;
}

async function drain(events: Followed, seen: FollowEvent[]): Promise<void> {
	for await (const { data } of events) seen.push(data);
}

async function followed(id: string): Promise<void> {
	while (!register.flows().includes(id)) {
		await new Promise((resolve) => setTimeout(resolve, 1));
	}
}

describe(`${NAME}'s follow procedure`, () => {
	test("stops when the caller leaves while it waits for the flow to start, sending nothing and holding nothing", async () => {
		useFlowStore(memoryStore());
		const leave = new AbortController();
		const seen: FollowEvent[] = [];
		const done = drain(await followOf(leave.signal)({ id: "two" }), seen);
		await new Promise((resolve) => setTimeout(resolve, 10));
		leave.abort();
		await done;
		expect(seen).toEqual([]);
		expect(register.flows()).toEqual([]);
	});
});

type Signal = (input: {
	id: string;
	name: string;
	payload?: unknown;
	key?: string;
}) => Promise<unknown>;

function signalOf(): Signal {
	const caller = moduleRouter.createCaller(called()) as unknown as Record<
		string,
		Signal
	>;
	const signal = caller[`${FLOW}Signal`];
	if (signal === undefined) throw new Error(`no procedure ${FLOW}Signal`);
	return signal;
}

function watched(store: Store): { store: Store; written: string[] } {
	const written: string[] = [];
	return {
		store: {
			...store,
			append: (writes, options) => {
				written.push(...writes.map((write) => write.entityId));
				return store.append(writes, options);
			},
		},
		written,
	};
}

async function begun(
	store: Store,
	definition: AnyFlow,
	id = "one",
): Promise<void> {
	await Effect.runPromise(
		startFlow(store, {
			flow: definition,
			id: `${NAME}:${id}`,
			input: { id } as never,
		}),
	);
}

function approvalFlow(answer: WaitAnswer) {
	return flow(NAME, () => waitFor<{ ok: boolean }>("approval"), {
		version: "1",
		input: Schema.Struct({ id: Schema.String }),
		waits: { approval: { answer, payload: Schema.Unknown } },
	});
}

const approval = approvalFlow("anyone");

describe(`${NAME}'s signal procedure`, () => {
	test("records the signal on the inbox of the flow's id for the entity alone, for anyone", async () => {
		const base = memoryStore();
		await begun(base, approval);
		const { store, written } = watched(base);
		useFlowStore(store);
		useFlows([approval]);
		await expect(
			signalOf()({ id: "one", name: "approval", payload: { ok: true } }),
		).resolves.toEqual({ id: `${NAME}:one` });
		expect(written).toEqual([inboxOf(`${NAME}:one`)]);
		const inbox = await Effect.runPromise(store.load(inboxOf(`${NAME}:one`)));
		expect(inbox.map((fact) => fact.payload)).toEqual([
			{ type: "message_received", name: "approval", payload: { ok: true } },
		]);
	});

	test("with no bound of a test's own a signal is held to the journal's MAX_SIGNAL_BYTES, whatever it holds: a signal over it is refused, naming it, and where it is NONE no weight is", async () => {
		const base = memoryStore();
		await begun(base, approval);
		const { store, written } = watched(base);
		useFlowStore(store);
		useFlows([approval]);
		useSignalBytes(undefined);
		const id = `${NAME}:one`;
		const send = signalOf();
		const call = (payload: unknown) => ({
			id: "one",
			name: "approval",
			payload,
		});
		const most = ((bound: number | typeof limits.NONE) => bound)(
			limits.MAX_SIGNAL_BYTES,
		);
		const heavy = "x".repeat(2 * 1024 * 1024);
		let sent = 0;
		if (most === limits.NONE) {
			await expect(send(call(heavy))).resolves.toEqual({ id });
			sent += 1;
		} else if (most <= heavy.length) {
			await expect(
				send(call("x".repeat(Math.max(0, most)))),
			).rejects.toMatchObject({
				code: "BAD_REQUEST",
				message: `a signal's payload and key weigh ${Math.max(0, most) + 2} bytes as JSON together, and the most is ${most}; next: keep what is larger in a record and send its id`,
			});
		}
		expect(written).toHaveLength(sent);
	});

	test("a flow that handed its thread on: a signal for it reaches the holder on the holder's waits, read once more when the flow ended after the first read; its follow follows the holder", async () => {
		const holder = `${NAME}Next:one`;
		const next = flow(`${NAME}Next`, () => waitFor<{ ok: boolean }>("reply"), {
			version: "1",
			input: Schema.Undefined,
			waits: { reply: { answer: "anyone", payload: Schema.Unknown } },
		});
		const handing = flow(
			NAME,
			() =>
				step(
					"hand",
					Effect.gen(function* () {
						const { id, store } = yield* FlowContext;
						const thread = threadOf(id);
						yield* started(next, holder, undefined);
						yield* stage({
							entityId: thread,
							after: yield* store.highest(thread),
							facts: [{ type: "thread_held", flow: holder }],
						});
						return { result: holder };
					}),
				),
			{
				version: "1",
				input: Schema.Undefined,
				waits: {
					reply: { answer: "anyone", payload: Schema.Unknown },
					note: { answer: "anyone", payload: Schema.Unknown },
				},
			},
		);
		const base = memoryStore();
		let stale = false;
		const store: Store = {
			...base,
			load: (entityId, range) => {
				if (stale && entityId === threadOf(`${NAME}:one`)) {
					stale = false;
					return Effect.succeed([]);
				}
				return base.load(entityId, range);
			},
		};
		useFlowStore(store);
		useFlows([handing, next]);
		const id = `${NAME}:one`;
		await Effect.runPromise(
			runFlow(handing, { store, id, input: undefined, worker: "test" }),
		);
		await expect(
			signalOf()({
				id: "one",
				name: "reply",
				payload: { ok: true },
			}),
		).resolves.toEqual({ id: holder });
		await expect(
			signalOf()({ id: "one", name: "note", payload: {} }),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
		stale = true;
		await expect(
			signalOf()({
				id: "one",
				name: "reply",
				payload: { ok: false },
			}),
		).resolves.toEqual({ id: holder });
		expect(stale).toBe(false);
		expect(await Effect.runPromise(base.load(inboxOf(id)))).toEqual([]);
		const leave = new AbortController();
		const done = drain(await followOf(leave.signal)({ id: "one" }), []);
		for (let tick = 0; tick < 100 && register.flows().length === 0; tick++) {
			await new Promise((resolve) => setTimeout(resolve, 1));
		}
		expect(register.flows()).toEqual([holder]);
		leave.abort();
		await done;
		expect(
			await Effect.runPromise(
				Effect.result(
					runFlow(next, {
						store,
						id: holder,
						input: undefined,
						worker: "test",
					}),
				),
			),
		).toMatchObject({ _tag: "Success", success: { ok: true } });
	});
});

describe(`${NAME}'s follow and signal across a close`, () => {
	test("a conversation closed into its next segment (continueAs): its follow goes on into the segment, each event naming its flow, ending after the segment's flow_completed; a signal for the entity reaches the segment", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const id = `${NAME}:one`;
		const next = `${id}#2`;
		const segmented = flow(
			NAME,
			(input) =>
				Effect.gen(function* () {
					if (input?.segment === 2) {
						return yield* waitFor<{ ok: boolean }>("reply");
					}
					return yield* step("close", continueAs({ segment: 2 }));
				}),
			{
				version: "1",
				input: Schema.Union([
					Schema.Struct({ segment: Schema.optional(Schema.Number) }),
					Schema.Undefined,
				]),
				waits: { reply: { answer: "anyone", payload: Schema.Unknown } },
			},
		);
		useFlows([segmented]);
		await startOf()({ id: "one" });
		const seen: FollowEvent[] = [];
		const done = drain(await followOf()({ id: "one" }), seen);
		await followed(id);
		await Effect.runPromise(
			runFlow(segmented, { store, id, input: undefined, worker: "test" }),
		);
		await Effect.runPromise(
			Effect.result(
				runFlow(segmented, {
					store,
					id: next,
					input: undefined,
					worker: "test",
				}),
			),
		);
		await expect(
			signalOf()({ id: "one", name: "reply", payload: { ok: true } }),
		).resolves.toEqual({ id: next });
		await Effect.runPromise(
			runFlow(segmented, { store, id: next, input: undefined, worker: "test" }),
		);
		await done;
		expect(
			seen.flatMap((event) =>
				event.type === "progress" || event.type === "state"
					? []
					: [`${event.flow} ${event.type}`],
			),
		).toEqual([`${id} started`, `${id} step`, `${id} step`, `${next} started`]);
		expect(
			[id, next].map(
				(flow) =>
					seen.findLast(
						(event) => event.type === "state" && event.flow === flow,
					) as { state: string; end?: string } | undefined,
			),
		).toMatchObject([
			{ state: "closed", end: "closed" },
			{ state: "completed", end: "completed" },
		]);
		expect(register.flows()).toEqual([]);
	});
});

describe("a call handed over with no context at all, as a caller made in the process hands one", () => {
	test("a start is recorded with no by; a signal to a wait answered anyone is recorded, sent again with its key answered as the first, and the key under another payload refused, naming it", async () => {
		const store = memoryStore();
		useFlowStore(store);
		useFlows([approval]);
		const id = `${NAME}:one`;
		await expect(startOf()({ id: "one" })).resolves.toEqual({
			id,
			started: true,
		});
		const facts = await Effect.runPromise(store.load(id));
		expect(facts[0]?.payload).toEqual({
			type: "flow_started",
			flow: NAME,
			input: { id: "one" },
			version: "1",
		});
		const send = (payload: unknown) =>
			serve(sampleSignal)({
				input: { id: "one", name: "approval", payload, key: "reply-1" },
				ctx: called(),
			});
		for (const attempt of ["first", "retry"]) {
			await expect(send({ ok: true }), attempt).resolves.toEqual({ id });
		}
		await expect(send({ ok: false })).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: `the key "reply-1" names another signal on ${id}; next: give each signal a key of its own`,
		});
		const inbox = await Effect.runPromise(store.load(inboxOf(id)));
		expect(inbox.map((fact) => fact.payload)).toEqual([
			{
				type: "message_received",
				name: "approval",
				payload: { ok: true },
				key: "reply-1",
			},
		]);
	});
});

function together(store: Store): Store {
	let waiting = 0;
	let release: () => void = () => {};
	const both = new Promise<void>((resolve) => {
		release = resolve;
	});
	return {
		...store,
		append: (writes, options) =>
			Effect.flatMap(
				Effect.promise(() => {
					waiting += 1;
					if (waiting === 2) release();
					return waiting <= 2 ? both : Promise.resolve();
				}),
				() => store.append(writes, options),
			),
	};
}

describe(`${NAME}'s follow as a service`, () => {
	test("whatever surface runs it, every caller is answered the flow's events, the project having no sessions", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await startOf()({ id: "one" });
		for (const source of ["trpc", "http", "mcp", "command"] as const) {
			const events = await Effect.runPromise(
				ran(sampleFollow, { id: "one" }, callerOn(source, undefined)),
			);
			const first = await Effect.runPromise(Stream.runHead(events));
			expect(Option.getOrUndefined(first)?.data, source).toEqual({
				type: "started",
				flow: `${NAME}:one`,
				seq: 1,
			});
		}
		expect(register.flows()).toEqual([]);
	});
});

describe(`${NAME}'s signal as a service`, () => {
	test("two presses at once under one key are one signal, each answered; under two keys, or none, two signals", async () => {
		const id = `${NAME}:one`;
		const landed = async (keys: readonly (string | undefined)[]) => {
			const base = memoryStore();
			await begun(base, approval);
			useFlowStore(together(base));
			const answers = await Promise.all(
				keys.map((key) =>
					signalOf()({
						id: "one",
						name: "approval",
						payload: { ok: true },
						...(key === undefined ? {} : { key }),
					}),
				),
			);
			expect(answers, keys.join()).toEqual([{ id }, { id }]);
			return (await Effect.runPromise(base.load(inboxOf(id)))).length;
		};
		useFlows([approval]);
		expect(await landed(["press", "press"])).toBe(1);
		expect(await landed(["a", "b"])).toBe(2);
		expect(await landed([undefined, undefined])).toBe(2);
	});

	test("a service that sends the flow a signal and then refuses commits nothing; one that sends it beside a write of its own commits both in one append", async () => {
		const base = memoryStore();
		await begun(base, approval);
		useFlowStore(base);
		useFlows([approval]);
		const noted = service({
			name: "noted",
			description: "Sends the approval and notes it.",
			input: Schema.Struct({ refused: Schema.Boolean }),
			run: ({ refused }) =>
				Effect.gen(function* () {
					yield* sampleSignal.run({
						id: "one",
						name: "approval",
						payload: { ok: true },
					});
					if (refused) return yield* refuse("not now", "ask again later");
					yield* stage({
						entityId: "Note:one",
						facts: [{ type: "noted" }],
						fence: "new",
					});
					return "noted";
				}),
		});
		const calling = {
			source: "trpc",
			address: TEST_ADDRESS,
			user: undefined,
		} as const;
		const id = `${NAME}:one`;
		await expect(
			Effect.runPromise(ran(noted, { refused: true }, calling)),
		).rejects.toMatchObject({ reason: "not now" });
		expect(await Effect.runPromise(base.load(inboxOf(id)))).toEqual([]);
		await expect(
			Effect.runPromise(ran(noted, { refused: false }, calling)),
		).resolves.toBe("noted");
		const [signalled] = await Effect.runPromise(base.load(inboxOf(id)));
		const [note] = await Effect.runPromise(base.load("Note:one"));
		expect(signalled?.payload).toEqual({
			type: "message_received",
			name: "approval",
			payload: { ok: true },
		});
		expect(signalled?.recordedAt).toBe(note?.recordedAt);
	});
});
