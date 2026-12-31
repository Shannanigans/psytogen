import {
	type AnyFlow,
	Caller,
	type Calling,
	continueAs,
	FlowContext,
	flow,
	inboxOf,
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
	userParty,
	type WaitAnswer,
	wait,
	waitFor,
} from "@psytogen/flow";
import {
	type FollowEvent,
	register,
	type Tracked,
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
import {
	protectedProcedure,
	publicProcedure,
	router,
} from "../../providers/procedures/trpc.ts";
import { watchFlow } from "./follow.ts";
import { MAX_SIGNAL_BYTES, NONE } from "./limits.ts";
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
		waits: { retry: { answer: "role:admin" } },
	},
);

const mayFollow = (
	caller: Calling,
	flow: { readonly starter: string | undefined },
): boolean =>
	caller.user !== undefined &&
	(caller.user.role === "admin" || userParty(caller.user.id) === flow.starter);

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
	sampleStart: protectedProcedure
		.input(sampleStart.input)
		.mutation(serve(sampleStart)),
	cutStart: protectedProcedure.input(cutStart.input).mutation(serve(cutStart)),
	sampleFollow: protectedProcedure
		.input(sampleFollow.input)
		.subscription(serveStream(sampleFollow)),
	sampleSignal: publicProcedure
		.input(sampleSignal.input)
		.mutation(serve(sampleSignal)),
});

type Session = Exclude<
	Parameters<typeof moduleRouter.createCaller>[0],
	(...args: never[]) => unknown
>["session"];

function signedIn(id = "user", role: string | null = null): Session {
	return { user: { id, role } };
}

type Start = (input: {
	id: string;
	from?: { page: string; entity?: string; tools?: string[] };
}) => Promise<unknown>;

function startAs(session: Session, name = `${FLOW}Start`): Start {
	const caller = moduleRouter.createCaller(
		called(session),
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
	test("refuses a caller with no session", async () => {
		useFlowStore(memoryStore());
		await expect(startAs(null)({ id: "one" })).rejects.toMatchObject({
			code: "UNAUTHORIZED",
		});
	});

	test("starts the flow once for a signed-in caller", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const start = startAs(signedIn());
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
			by: "user:user",
		});
	});

	test("refuses an empty id BAD_REQUEST before anything is read, recording nothing", async () => {
		await expect(startAs(signedIn())({ id: "" })).rejects.toMatchObject({
			code: "BAD_REQUEST",
		});
		const store = memoryStore();
		useFlowStore(store);
		await expect(startAs(signedIn())({ id: "" })).rejects.toMatchObject({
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
				regrets: protectedProcedure
					.input(regrets.input)
					.mutation(serve(regrets)),
			}).createCaller(called(signedIn())) as unknown as Record<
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
		await expect(startAs(signedIn())({ id: "x/inbox" })).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: `the id "x/inbox" cannot be a flow's: it ends /inbox, a flow's inbox; next: start it under an id of another form`,
		});
		expect(await Effect.runPromise(store.load(`${NAME}:x/inbox`))).toEqual([]);
	});

	test("records who started it: flow_started.by is the session's user id, kept on a second start", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await startAs(signedIn("ada"))({ id: "one" });
		await startAs(signedIn("bob"))({ id: "one" });
		const facts = await Effect.runPromise(store.load(`${NAME}:one`));
		expect(facts.map((fact) => fact.payload.by)).toEqual(["user:ada"]);
	});

	test("records where it was started from beside the input, never in it", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const from = { page: "/orders/:id", entity: "one" };
		await expect(
			startAs(signedIn())({ id: "one", from: { ...from, tools: ["get"] } }),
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
			by: "user:user",
		});
	});

	test("records the cut the service's code gives beside the input, never the client's", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const from = { page: "/orders/:id", entity: "one" };
		await expect(
			startAs(signedIn(), "cutStart")({ id: "one", from }),
		).resolves.toEqual({ id: `${NAME}:one`, started: true });
		const facts = await Effect.runPromise(store.load(`${NAME}:one`));
		expect(facts[0]?.payload).toEqual({
			type: "flow_started",
			flow: NAME,
			input: { id: "one" },
			version: "1",
			from,
			by: "user:user",
			cut: ["get"],
		});
		const client = startAs(signedIn()) as (input: unknown) => Promise<unknown>;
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
			by: "user:user",
		});
		expect(Object.hasOwn(second[0]?.payload ?? {}, "cut")).toBe(false);
	});

	test("a service a typed call offers that begins the flow is run for the session's user, the flow's start it stages landing in its commit by them; its refusal FORBIDDEN with its words, nothing recorded", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const beginning = service({
			name: "beginning",
			description: "Begins the flow for an admin.",
			input: Schema.Struct({ id: Schema.String }),
			run: ({ id }) =>
				Effect.gen(function* () {
					const caller = yield* Caller;
					if (caller.user?.role !== "admin") {
						return yield* refuse("only an admin begins it", "ask one to");
					}
					return {
						begun: yield* Effect.orDie(begin(NAME, { id }, partyOf(caller))),
					};
				}),
		});
		const as = (session: Session) =>
			(
				router({
					beginning: protectedProcedure
						.input(beginning.input)
						.mutation(serve(beginning)),
				}).createCaller(called(session)) as unknown as Record<
					string,
					(input: { id: string }) => Promise<unknown>
				>
			).beginning?.({ id: "one" });
		await expect(as(signedIn("ada"))).rejects.toMatchObject({
			code: "FORBIDDEN",
			message: "only an admin begins it; next: ask one to",
		});
		expect(await Effect.runPromise(store.load(`${NAME}:one`))).toEqual([]);
		await expect(as(signedIn("root", "admin"))).resolves.toEqual({
			begun: true,
		});
		expect(
			(await Effect.runPromise(store.load(`${NAME}:one`))).map(
				(fact) => fact.payload,
			),
		).toEqual([
			{
				type: "flow_started",
				flow: NAME,
				input: { id: "one" },
				version: "1",
				by: "user:root",
			},
		]);
	});
});

type Followed = AsyncIterable<Tracked<FollowEvent>>;

type Follow = (input: { id: string }) => Promise<Followed>;

function followAs(session: Session, signal?: AbortSignal): Follow {
	const caller = moduleRouter.createCaller(
		called(session),
		signal === undefined ? {} : { signal },
	) as unknown as Record<string, Follow>;
	const follow = caller[`${FLOW}Follow`];
	if (follow === undefined) throw new Error(`no procedure ${FLOW}Follow`);
	return follow;
}

async function drain(events: Followed, seen: FollowEvent[]): Promise<void> {
	for await (const { data } of events) seen.push(data);
}

const REFUSAL_MS = 1000;

async function refusedOrFirst(
	follow: (signal: AbortSignal) => Promise<Followed>,
	seen: FollowEvent[],
): Promise<void> {
	const leave = new AbortController();
	const bound = setTimeout(() => leave.abort(), REFUSAL_MS);
	try {
		for await (const { data } of await follow(leave.signal)) {
			seen.push(data);
			leave.abort();
		}
	} finally {
		clearTimeout(bound);
	}
}

async function followed(id: string): Promise<void> {
	while (!register.flows().includes(id)) {
		await new Promise((resolve) => setTimeout(resolve, 1));
	}
}

describe(`${NAME}'s follow procedure`, () => {
	test("refuses a caller with no session", async () => {
		useFlowStore(memoryStore());
		await expect(followAs(null)({ id: "one" })).rejects.toMatchObject({
			code: "UNAUTHORIZED",
		});
	});

	test("the starter's or an admin's: another user is refused FORBIDDEN, sent no event and holding nothing; the starter and a user holding admin are answered", async () => {
		useFlowStore(memoryStore());
		const id = `${NAME}:one`;
		await startAs(signedIn("ada"))({ id: "one" });
		const refused: FollowEvent[] = [];
		await expect(
			refusedOrFirst(
				(signal) => followAs(signedIn("bob"), signal)({ id: "one" }),
				refused,
			),
		).rejects.toMatchObject({ code: "FORBIDDEN" });
		expect(refused).toEqual([]);
		expect(register.flows()).toEqual([]);
		for (const session of [signedIn("ada"), signedIn("root", "admin")]) {
			const leave = new AbortController();
			const seen: FollowEvent[] = [];
			const done = drain(
				await followAs(session, leave.signal)({ id: "one" }),
				seen,
			);
			await followed(id);
			while (seen.length === 0) {
				await new Promise((resolve) => setTimeout(resolve, 1));
			}
			leave.abort();
			await done;
			expect(seen.filter((event) => event.type !== "state")).toEqual([
				{ type: "started", flow: id, seq: 1 },
			]);
		}
	});

	test("an id no flow holds and one another user's holds are refused alike, FORBIDDEN in the same words, neither waited for; a user holding admin waits for the first and is sent its start", async () => {
		useFlowStore(memoryStore());
		await startAs(signedIn("ada"))({ id: "held" });
		for (const id of ["held", "absent"]) {
			const seen: FollowEvent[] = [];
			await expect(
				refusedOrFirst(
					(signal) => followAs(signedIn("bob"), signal)({ id }),
					seen,
				),
				id,
			).rejects.toMatchObject({
				code: "FORBIDDEN",
				message: `${NAME}:${id}: you may not follow it; next: follow one you may follow`,
			});
			expect(seen).toEqual([]);
		}
		expect(register.flows()).toEqual([]);
		const seen: FollowEvent[] = [];
		const done = refusedOrFirst(
			(signal) => followAs(signedIn("root", "admin"), signal)({ id: "absent" }),
			seen,
		);
		await new Promise((resolve) => setTimeout(resolve, 10));
		await startAs(signedIn("ada"))({ id: "absent" });
		await done;
		expect(seen[0]).toMatchObject({ type: "started" });
	});

	test("an id no start from outside may take is never waited for: another user following a started flow's inbox, thread, child or next segment is refused FORBIDDEN at once, before anything lands there, having been sent nothing", async () => {
		useFlowStore(memoryStore());
		await startAs(signedIn("ada"))({ id: "one" });
		for (const id of ["one/inbox", "one/thread", "one~1", "one#2"]) {
			const seen: FollowEvent[] = [];
			await expect(
				refusedOrFirst(
					(signal) => followAs(signedIn("bob"), signal)({ id }),
					seen,
				),
				id,
			).rejects.toMatchObject({ code: "FORBIDDEN" });
			expect(seen).toEqual([]);
		}
		expect(register.flows()).toEqual([]);
	});

	test("stops when the caller leaves while it waits for the flow to start, sending nothing and holding nothing", async () => {
		useFlowStore(memoryStore());
		const leave = new AbortController();
		const seen: FollowEvent[] = [];
		const done = drain(
			await followAs(signedIn("root", "admin"), leave.signal)({ id: "two" }),
			seen,
		);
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

function signalAs(session: Session): Signal {
	const caller = moduleRouter.createCaller(
		called(session),
	) as unknown as Record<string, Signal>;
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

const approval = approvalFlow("signed-in");

describe(`${NAME}'s signal procedure`, () => {
	test("records the signal on the inbox of the flow's id for the entity alone, for a signed-in caller", async () => {
		const base = memoryStore();
		await begun(base, approval);
		const { store, written } = watched(base);
		useFlowStore(store);
		useFlows([approval]);
		await expect(
			signalAs(signedIn())({
				id: "one",
				name: "approval",
				payload: { ok: true },
			}),
		).resolves.toEqual({ id: `${NAME}:one` });
		expect(written).toEqual([inboxOf(`${NAME}:one`)]);
		const inbox = await Effect.runPromise(store.load(inboxOf(`${NAME}:one`)));
		expect(inbox.map((fact) => fact.payload)).toEqual([
			{
				type: "message_received",
				name: "approval",
				payload: { ok: true },
				from: "user:user",
			},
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
		const send = signalAs(signedIn());
		const call = (payload: unknown) => ({
			id: "one",
			name: "approval",
			payload,
		});
		const most = ((bound: number | typeof NONE) => bound)(MAX_SIGNAL_BYTES);
		const heavy = "x".repeat(2 * 1024 * 1024);
		let sent = 0;
		if (most === NONE) {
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
			waits: { reply: { answer: "signed-in", payload: Schema.Unknown } },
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
					reply: { answer: "signed-in", payload: Schema.Unknown },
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
			runFlow(handing, {
				store,
				id,
				input: undefined,
				worker: "test",
				by: "user:user",
			}),
		);
		await expect(
			signalAs(signedIn("ada"))({
				id: "one",
				name: "reply",
				payload: { ok: true },
			}),
		).resolves.toEqual({ id: holder });
		await expect(
			signalAs(signedIn("ada"))({ id: "one", name: "note", payload: {} }),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
		stale = true;
		await expect(
			signalAs(signedIn("bob"))({
				id: "one",
				name: "reply",
				payload: { ok: false },
			}),
		).resolves.toEqual({ id: holder });
		expect(stale).toBe(false);
		expect(await Effect.runPromise(base.load(inboxOf(id)))).toEqual([]);
		const leave = new AbortController();
		const done = drain(
			await followAs(signedIn(), leave.signal)({ id: "one" }),
			[],
		);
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
				waits: { reply: { answer: "signed-in", payload: Schema.Unknown } },
			},
		);
		useFlows([segmented]);
		await startAs(signedIn())({ id: "one" });
		const seen: FollowEvent[] = [];
		const done = drain(await followAs(signedIn())({ id: "one" }), seen);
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
			signalAs(signedIn())({ id: "one", name: "reply", payload: { ok: true } }),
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
	test("whatever surface runs it, the rule is the service's, asked of the caller and the starter the flow's first fact records: another user is refused with the module's words on each, sent nothing and holding nothing; the starter and an admin are answered the flow's events", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await startAs(signedIn("ada"))({ id: "one" });
		const id = `${NAME}:one`;
		for (const source of ["trpc", "http", "mcp", "command"] as const) {
			await expect(
				Effect.runPromise(
					ran(
						sampleFollow,
						{ id: "one" },
						callerOn(source, { id: "bob", role: null }),
					),
				),
				source,
			).rejects.toEqual({
				reason: `${id}: you may not follow it`,
				next: "follow one you may follow",
			});
		}
		expect(register.flows()).toEqual([]);
		for (const user of [{ id: "ada" }, { id: "root", role: "admin" }]) {
			const events = await Effect.runPromise(
				ran(
					sampleFollow,
					{ id: "one" },
					{ source: "http", address: TEST_ADDRESS, user },
				),
			);
			const first = await Effect.runPromise(Stream.runHead(events));
			expect(Option.getOrUndefined(first)?.data, user.id).toEqual({
				type: "started",
				flow: id,
				seq: 1,
			});
		}
	});

	test("a flow started with no starter is an admin's alone: its starter, read from its first fact, admits no other user", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await begun(store, sample);
		const id = `${NAME}:one`;
		const follow = (user: { id: string; role?: string | null }) =>
			Effect.runPromise(
				ran(
					sampleFollow,
					{ id: "one" },
					{ source: "trpc", address: TEST_ADDRESS, user },
				),
			);
		await expect(follow({ id: "ada", role: null })).rejects.toMatchObject({
			reason: `${id}: you may not follow it`,
		});
		const first = await Effect.runPromise(
			Stream.runHead(await follow({ id: "root", role: "admin" })),
		);
		expect(Option.getOrUndefined(first)?.data).toEqual({
			type: "started",
			flow: id,
			seq: 1,
		});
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
					signalAs(signedIn())({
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
			user: { id: "user" },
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
			from: "user:user",
		});
		expect(signalled?.recordedAt).toBe(note?.recordedAt);
	});

	test("whatever surface offers it, the waits' rule is the service's: a caller its answer does not admit is refused on each, one it admits recorded", async () => {
		const base = memoryStore();
		await begun(base, approval);
		const { store, written } = watched(base);
		useFlowStore(store);
		useFlows([approval]);
		const input = { id: "one", name: "approval", payload: { ok: true } };
		for (const source of ["trpc", "http", "mcp", "command"] as const) {
			await expect(
				Effect.runPromise(
					ran(sampleSignal, input, callerOn(source, undefined)),
				),
				source,
			).rejects.toMatchObject({
				reason: `${NAME}'s wait "approval" is answered by signed-in, and nobody is signed in`,
			});
		}
		expect(written).toEqual([]);
		for (const source of ["http", "mcp"] as const) {
			await expect(
				Effect.runPromise(
					ran(sampleSignal, input, callerOn(source, { id: "ada" })),
				),
			).resolves.toEqual({ id: `${NAME}:one` });
		}
		expect(written).toEqual([inboxOf(`${NAME}:one`), inboxOf(`${NAME}:one`)]);
	});
});
