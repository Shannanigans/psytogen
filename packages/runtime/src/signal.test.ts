import {
	type AnyFlow,
	type Calling,
	FlowContext,
	flow,
	hasRole,
	holderOf,
	inboxOf,
	ipOf,
	JournalStore,
	memoryStore,
	NoSuchWait,
	type Refusal,
	runFlow,
	runService,
	type Service,
	type ServiceInput,
	type ServiceNeeds,
	type Store,
	type StoreReads,
	service,
	stage,
	stageSignal,
	started,
	startFlow,
	step,
	threadOf,
	userParty,
	type WaitAnswer,
	type Writes,
	waitFor,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import {
	admitSignal,
	SignalInput,
	type SignalJournal,
	useSignalBytes,
} from "./signal.js";

const NAME = "Sample.sample";

const BYTES = 1024;

const JOURNAL_BYTES = 2048;

let flows: readonly AnyFlow[] = [];
let current: Store = memoryStore();

const useFlows = (list: readonly AnyFlow[]): void => {
	flows = list;
};

const useFlowStore = (store: Store): void => {
	current = store;
};

const registered = (name: string): AnyFlow => {
	const found = flows.find((each) => each.name === name);
	if (found === undefined) throw new Error(`no flow ${name} is registered`);
	return found;
};

const journal: SignalJournal<JournalStore | Writes> = {
	maxBytes: JOURNAL_BYTES,
	holding: (name, id) =>
		Effect.gen(function* () {
			const store: StoreReads = yield* JournalStore;
			const first = `${name}:${id}`;
			const holder = yield* Effect.orDie(holderOf(store, first));
			if (holder === first) {
				return { id: holder, definition: registered(name) };
			}
			const row = yield* Effect.orDie(store.instance(holder));
			if (row === undefined) {
				return yield* Effect.die(new Error(`${holder} is no flow`));
			}
			return { id: holder, definition: registered(row.flow) };
		}),
	send: (definition, id, name, payload, options) =>
		stageSignal(definition, id, name, payload, options),
};

const signal = service({
	name: "signal",
	description: "Sends the flow a signal.",
	input: Schema.Struct({ flow: Schema.String, ...SignalInput.fields }),
	run: (input) =>
		Effect.gen(function* () {
			return yield* admitSignal(input, journal);
		}),
});

const answered = (refusal: Refusal) => ({
	kind: refusal.kind ?? "forbidden",
	message: `${refusal.reason}; next: ${refusal.next}`,
});

type User = { readonly id: string; readonly role?: string | null } | null;

type Signal = (input: {
	id: string;
	name: string;
	payload: unknown;
	key?: string;
	by?: string;
}) => Promise<unknown>;

const AT = ipOf({ ip: "192.0.2.1" });

const callerOf = (source: Calling["source"], user: User): Calling =>
	source === "agent" || source === "step" || source === "command"
		? { source, user: user ?? undefined }
		: { source, user: user ?? undefined, address: AT };

function signalAs(user: User, source: Calling["source"] = "trpc"): Signal {
	return (input) =>
		Effect.runPromise(
			Schema.decodeUnknownEffect(signal.input)({ ...input, flow: NAME }).pipe(
				Effect.mapError((issue) => ({
					kind: "invalid",
					message: String(issue),
				})),
				Effect.flatMap((decoded) =>
					runService(signal, decoded, callerOf(source, user), current).pipe(
						Effect.mapError((failed) =>
							"reason" in failed ? answered(failed) : failed,
						),
					),
				),
			),
		);
}

const ran = <S extends ServiceInput, O, R extends ServiceNeeds>(
	svc: Service<S, O, R>,
	input: S["Type"],
	calling: Calling,
) => Effect.runPromise(runService(svc, input, calling, current));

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
	by?: string,
): Promise<void> {
	await Effect.runPromise(
		startFlow(store, {
			flow: definition,
			id: `${NAME}:${id}`,
			input: { id } as never,
			...(by === undefined ? {} : { by: userParty(by) }),
		}),
	);
}

const held = (store: Store, id: string) =>
	Effect.runPromise(
		store.append([
			{
				entityId: id,
				after: 1,
				facts: [
					{ type: "run_failed", worker: "test", error: "Boom" },
					{
						type: "flow_held",
						reason: "failures",
						failures: 5,
						error: "Boom",
						inbox: 0,
						worker: "test",
					},
				],
			},
		]),
	);

function approvalFlow(answer: WaitAnswer) {
	return flow(NAME, () => waitFor<{ ok: boolean }>("approval"), {
		version: "1",
		input: Schema.Union([
			Schema.Struct({ id: Schema.String }),
			Schema.Undefined,
		]),
		waits: {
			approval: { answer, payload: Schema.Unknown },
			retry: { answer: "role:admin" },
		},
	});
}

const approval = approvalFlow("signed-in");

const signedIn = (id = "user", role: string | null = null): User => ({
	id,
	role,
});

beforeEach(() => {
	useSignalBytes({ maxBytes: BYTES });
});

afterEach(() => {
	useFlows([]);
	useFlowStore(memoryStore());
	useSignalBytes(undefined);
});

describe(`${NAME}'s signal`, () => {
	test("a wait answered signed-in refuses a caller with no session, writing nothing", async () => {
		const { store, written } = watched(memoryStore());
		useFlowStore(store);
		useFlows([approval]);
		await expect(
			signalAs(null)({ id: "one", name: "approval", payload: {} }),
		).rejects.toMatchObject({
			kind: "forbidden",
			message: `${NAME}'s wait "approval" is answered by signed-in, and nobody is signed in; next: sign in first`,
		});
		expect(written).toEqual([]);
	});

	test("a wait answered anyone takes a caller with no session: recorded with no by", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const anyone = approvalFlow("anyone");
		useFlows([anyone]);
		await begun(store, anyone);
		await expect(
			signalAs(null)({ id: "one", name: "approval", payload: { ok: true } }),
		).resolves.toEqual({ id: `${NAME}:one` });
		const inbox = await Effect.runPromise(store.load(inboxOf(`${NAME}:one`)));
		expect(inbox.map((fact) => fact.payload)).toEqual([
			{ type: "message_received", name: "approval", payload: { ok: true } },
		]);
	});

	test("a flow never started for the entity is refused, naming it, writing nothing", async () => {
		const { store, written } = watched(memoryStore());
		useFlowStore(store);
		useFlows([approval]);
		await expect(
			signalAs(signedIn())({ id: "none", name: "approval", payload: {} }),
		).rejects.toMatchObject({
			kind: "not found",
			message: `no flow ${NAME}:none; next: signal a flow that was started`,
		});
		expect(written).toEqual([]);
	});

	test("refuses a name the flow's waits do not list, and a payload its wait's schema does not read, in the schema's words, writing nothing", async () => {
		const { store, written } = watched(memoryStore());
		useFlowStore(store);
		useFlows([approval]);
		await expect(
			signalAs(signedIn())({ id: "one", name: "pause", payload: {} }),
		).rejects.toMatchObject({
			kind: "invalid",
			message: `no wait "pause" on ${NAME}; next: name a wait the flow lists in its waits`,
		});
		useFlows([
			flow(NAME, () => waitFor("approval"), {
				version: "1",
				input: Schema.Null,
				waits: {
					approval: {
						answer: "anyone",
						payload: Schema.Struct({ ok: Schema.Boolean }),
					},
				},
			}),
		]);
		await expect(
			signalAs(signedIn())({
				id: "one",
				name: "approval",
				payload: { ok: "yes" },
			}),
		).rejects.toMatchObject({
			kind: "invalid",
			message: `${NAME}'s wait "approval" does not read the payload: ok: Expected boolean; next: send a payload the wait's schema reads`,
		});
		const racing = service({
			name: "signal",
			description:
				"Sends the flow a signal through a journal whose waits moved.",
			input: signal.input,
			run: (input) =>
				Effect.gen(function* () {
					return yield* admitSignal(input, {
						...journal,
						send: () =>
							Effect.fail(new NoSuchWait({ flow: NAME, name: input.name })),
					});
				}),
		});
		await expect(
			ran(
				racing,
				{ flow: NAME, id: "one", name: "approval", payload: { ok: true } },
				callerOf("trpc", { id: "ada" }),
			),
		).rejects.toEqual({
			reason: `no wait "approval" on ${NAME}`,
			next: "name a wait the flow lists in its waits",
			kind: "invalid",
		});
		expect(written).toEqual([]);
	});

	test("a wait answered by its starter: another user is refused, writing nothing; the starter's signal is recorded", async () => {
		const { store, written } = watched(memoryStore());
		useFlowStore(store);
		const own = approvalFlow("starter");
		useFlows([own]);
		await begun(store, own, "one", "ada");
		await expect(
			signalAs(signedIn("bob"))({ id: "one", name: "approval", payload: {} }),
		).rejects.toMatchObject({
			kind: "forbidden",
			message: `${NAME}'s wait "approval" is answered by its starter, the user who started it; next: sign in as the user who started it`,
		});
		expect(written).toEqual([`${NAME}:one`]);
		await expect(
			signalAs(signedIn("ada"))({ id: "one", name: "approval", payload: {} }),
		).resolves.toEqual({ id: `${NAME}:one` });
	});

	test("a wait answered by a role: a user without it is refused, one holding it recorded", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const admin = approvalFlow("role:admin");
		useFlows([admin]);
		await begun(store, admin);
		await expect(
			signalAs(signedIn("ada"))({ id: "one", name: "approval", payload: {} }),
		).rejects.toMatchObject({
			kind: "forbidden",
			message: `${NAME}'s wait "approval" is answered by role:admin; next: sign in as a user holding the role admin`,
		});
		await expect(
			signalAs(signedIn("root", "admin"))({
				id: "one",
				name: "approval",
				payload: {},
			}),
		).resolves.toEqual({ id: `${NAME}:one` });
	});

	test("the flow's own retry, once the worker holds it, is an admin's: a caller with no session, its starter and another user are refused, writing nothing; a user holding admin is recorded on its inbox", async () => {
		const { store, written } = watched(memoryStore());
		useFlowStore(store);
		useFlows([approval]);
		const id = `${NAME}:one`;
		await begun(store, approval, "one", "ada");
		await held(store, id);
		written.length = 0;
		const retry = { id: "one", name: "retry", payload: {} };
		await expect(signalAs(null)(retry)).rejects.toMatchObject({
			kind: "forbidden",
		});
		for (const user of ["ada", "bob"]) {
			await expect(signalAs(signedIn(user))(retry), user).rejects.toMatchObject(
				{
					kind: "forbidden",
					message: `${NAME}'s wait "retry" is answered by role:admin; next: sign in as a user holding the role admin`,
				},
			);
		}
		expect(written).toEqual([]);
		await expect(signalAs(signedIn("root", "admin"))(retry)).resolves.toEqual({
			id,
		});
		const inbox = await Effect.runPromise(store.load(inboxOf(id)));
		expect(inbox.map((fact) => fact.payload)).toEqual([
			{
				type: "message_received",
				name: "retry",
				payload: {},
				from: "user:root",
			},
		]);
	});

	test("a signal's payload and key weigh at most the journal's bound as JSON together, here the test's: one at the bound is recorded; one byte more, two-byte characters past it, a key past it and a payload nested too deeply to weigh are refused, before the flow or its waits are asked, nothing appended", async () => {
		const base = memoryStore();
		await begun(base, approval);
		const { store, written } = watched(base);
		useFlowStore(store);
		useFlows([approval]);
		const id = `${NAME}:one`;
		const send = signalAs(signedIn());
		await expect(
			send({
				id: "one",
				name: "approval",
				payload: "x".repeat(BYTES - 2),
			}),
		).resolves.toEqual({ id });
		await expect(
			send({
				id: "one",
				name: "approval",
				payload: "x".repeat(BYTES - 1),
			}),
		).rejects.toMatchObject({
			kind: "invalid",
			message: `a signal's payload and key weigh ${BYTES + 1} bytes as JSON together, and the most is ${BYTES}; next: keep what is larger in a record and send its id`,
		});
		await expect(
			send({
				id: "one",
				name: "approval",
				payload: "é".repeat(BYTES / 2),
			}),
		).rejects.toMatchObject({ kind: "invalid" });
		await expect(
			send({
				id: "one",
				name: "approval",
				payload: {},
				key: "k".repeat(BYTES),
			}),
		).rejects.toMatchObject({ kind: "invalid" });
		const oversize = "x".repeat(BYTES);
		for (const [entity, name] of [
			["none", "approval"],
			["one", "pause"],
		] as const) {
			await expect(
				send({ id: entity, name, payload: oversize }),
				`${entity} ${name}`,
			).rejects.toMatchObject({
				kind: "invalid",
				message: expect.stringContaining("bytes as JSON together"),
			});
		}
		let deep: unknown[] = [];
		for (let depth = 0; depth < 100_000; depth++) deep = [deep];
		await expect(
			send({ id: "one", name: "approval", payload: deep }),
		).rejects.toMatchObject({
			kind: "invalid",
			message:
				"a signal's payload nests too deeply to be weighed as JSON; next: send a payload nested less deeply",
		});
		expect(written).toEqual([inboxOf(id)]);
	});

	test("with no bound of a test's own a signal is held to the bound the journal hands, naming it; a bound of NONE refuses no weight, and a payload nested too deeply still; a bound that is no whole number of bytes of at least 0 stops every signal, naming the fix", async () => {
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
		await expect(send(call("x".repeat(JOURNAL_BYTES)))).rejects.toMatchObject({
			kind: "invalid",
			message: `a signal's payload and key weigh ${JOURNAL_BYTES + 2} bytes as JSON together, and the most is ${JOURNAL_BYTES}; next: keep what is larger in a record and send its id`,
		});
		expect(written).toEqual([]);
		const heavy = "x".repeat(2 * 1024 * 1024);
		useSignalBytes({ maxBytes: undefined });
		await expect(send(call(heavy))).resolves.toEqual({ id });
		expect(written).toHaveLength(1);
		let deep: unknown[] = [];
		for (let depth = 0; depth < 100_000; depth++) deep = [deep];
		await expect(send(call(deep))).rejects.toMatchObject({
			kind: "invalid",
			message:
				"a signal's payload nests too deeply to be weighed as JSON; next: send a payload nested less deeply",
		});
		expect(written).toHaveLength(1);
		for (const most of [Number.NaN, -1, 1.5, Number.POSITIVE_INFINITY]) {
			useSignalBytes({ maxBytes: most });
			await expect(send(call({})), String(most)).rejects.toThrow(
				`the most a signal may weigh is ${most}, no whole number of bytes of at least 0; next: set MAX_SIGNAL_BYTES to one, or NONE`,
			);
		}
		expect(written).toHaveLength(1);
	});

	test("a retry to a flow that is not held is refused, naming its state, nothing appended: no run would take it; once the flow is held it is recorded, and sent again under its key once the flow has resumed it is answered as the first; one to a flow never started is still refused as never started, and to one that completed as ended; for a retry answered starter, another user is refused as not its starter first", async () => {
		const resumable = flow(NAME, () => waitFor<{ ok: boolean }>("approval"), {
			version: "1",
			input: Schema.Struct({ id: Schema.String }),
			waits: {
				approval: { answer: "signed-in", payload: Schema.Unknown },
				retry: { answer: "signed-in" },
			},
		});
		const base = memoryStore();
		await begun(base, resumable);
		const { store, written } = watched(base);
		useFlowStore(store);
		useFlows([resumable]);
		const id = `${NAME}:one`;
		const send = signalAs(signedIn());
		const retry = { id: "one", name: "retry", payload: {} };
		await expect(send(retry)).rejects.toMatchObject({
			kind: "conflict",
			message: `${id} is not held (open); next: send retry once the flow is held: a retry resumes a held flow`,
		});
		expect(written).toEqual([]);
		await held(base, id);
		await expect(send({ ...retry, key: "r-1" })).resolves.toEqual({ id });
		await Effect.runPromise(
			Effect.flip(
				runFlow(resumable, {
					store: base,
					id,
					input: { id: "one" },
					worker: "test",
				}),
			),
		);
		written.length = 0;
		await expect(send({ ...retry, key: "r-1" })).resolves.toEqual({ id });
		await expect(send(retry)).rejects.toMatchObject({
			kind: "conflict",
			message: `${id} is not held (waiting); next: send retry once the flow is held: a retry resumes a held flow`,
		});
		expect(written).toEqual([]);
		await expect(send({ ...retry, id: "none" })).rejects.toMatchObject({
			kind: "not found",
		});
		const two = `${NAME}:two`;
		await begun(base, resumable, "two");
		await expect(
			send({ id: "two", name: "approval", payload: { ok: true } }),
		).resolves.toEqual({ id: two });
		await Effect.runPromise(
			runFlow(resumable, {
				store: base,
				id: two,
				input: { id: "two" },
				worker: "test",
			}),
		);
		await expect(send({ ...retry, id: "two" })).rejects.toMatchObject({
			kind: "conflict",
			message: `${two} has completed: no wait of it will take a signal; next: signal a flow that has not ended`,
		});
		const three = `${NAME}:three`;
		const own = flow(NAME, () => waitFor("approval"), {
			version: "1",
			input: Schema.Struct({ id: Schema.String }),
			waits: {
				approval: { answer: "starter", payload: Schema.Unknown },
				retry: { answer: "starter" },
			},
		});
		useFlows([own]);
		await begun(base, own, "three", "ada");
		await expect(
			signalAs(signedIn("bob"))({ ...retry, id: "three" }),
		).rejects.toMatchObject({
			kind: "forbidden",
			message: `${NAME}'s wait "retry" is answered by its starter, the user who started it; next: sign in as the user who started it`,
		});
		await expect(
			signalAs(signedIn("ada"))({ ...retry, id: "three" }),
		).rejects.toMatchObject({
			kind: "conflict",
			message: `${three} is not held (open); next: send retry once the flow is held: a retry resumes a held flow`,
		});
		expect(await Effect.runPromise(base.load(inboxOf(three)))).toEqual([]);
	});

	test("a report from a service: a wait answered role:service refuses a person and records the service's signal; a wait answered flow refuses a signed-in person and a caller with no session, naming a step's report, nothing appended", async () => {
		const base = memoryStore();
		const reporting = flow(NAME, () => waitFor("done"), {
			version: "1",
			input: Schema.Struct({ id: Schema.String }),
			waits: {
				report: { answer: "role:service", payload: Schema.Unknown },
				done: { answer: "flow", payload: Schema.Unknown },
			},
		});
		await begun(base, reporting);
		const { store, written } = watched(base);
		useFlowStore(store);
		useFlows([reporting]);
		const person = signalAs(signedIn("ada"));
		await expect(
			person({ id: "one", name: "report", payload: {} }),
		).rejects.toMatchObject({ kind: "forbidden" });
		await expect(
			person({ id: "one", name: "done", payload: {} }),
		).rejects.toMatchObject({ kind: "invalid" });
		await expect(
			signalAs(null)({ id: "one", name: "done", payload: {} }),
		).rejects.toMatchObject({
			kind: "invalid",
			message: `${NAME}'s wait "done" is answered by flow, a step's report; next: leave it to the step that reports; a signal never answers it`,
		});
		expect(written).toEqual([]);
		await expect(
			signalAs(signedIn("billing", "service"))({
				id: "one",
				name: "report",
				payload: { paid: true },
			}),
		).resolves.toEqual({ id: `${NAME}:one` });
		const inbox = await Effect.runPromise(store.load(inboxOf(`${NAME}:one`)));
		expect(inbox.map((fact) => fact.payload)).toEqual([
			{
				type: "message_received",
				name: "report",
				payload: { paid: true },
				from: "user:billing",
			},
		]);
	});

	test("answers the flow's wait of its name: the flow completes with the payload", async () => {
		const store = memoryStore();
		useFlowStore(store);
		useFlows([approval]);
		const id = `${NAME}:one`;
		const run = () =>
			Effect.runPromise(
				Effect.result(
					runFlow(approval, {
						store,
						id,
						input: { id: "two" },
						worker: "test",
					}),
				),
			);
		expect(await run()).toMatchObject({
			_tag: "Failure",
			failure: { _tag: "Waiting" },
		});
		await signalAs(signedIn())({
			id: "one",
			name: "approval",
			payload: { ok: true },
		});
		expect(await run()).toMatchObject({
			_tag: "Success",
			success: { ok: true },
		});
		const facts = await Effect.runPromise(store.load(id));
		expect(facts.map((fact) => fact.kind)).toEqual([
			"flow_started",
			"wait_started",
			"wait_ended",
			"flow_completed",
		]);
	});

	test("a flow that has completed is refused, naming its id and its end, its inbox unchanged", async () => {
		const store = memoryStore();
		useFlowStore(store);
		useFlows([approval]);
		const id = `${NAME}:one`;
		await begun(store, approval);
		await signalAs(signedIn())({
			id: "one",
			name: "approval",
			payload: { ok: true },
		});
		await Effect.runPromise(
			runFlow(approval, { store, id, input: undefined, worker: "test" }),
		);
		const inbox = await Effect.runPromise(store.load(inboxOf(id)));
		await expect(
			signalAs(signedIn())({ id: "one", name: "approval", payload: {} }),
		).rejects.toMatchObject({
			kind: "conflict",
			message: `${id} has completed: no wait of it will take a signal; next: signal a flow that has not ended`,
		});
		expect(await Effect.runPromise(store.load(inboxOf(id)))).toEqual(inbox);
	});

	test("a signal sent twice with one key: the retry is answered as the first and never reaches the inbox; the key under another payload, or from another user, is refused, naming it", async () => {
		const store = memoryStore();
		useFlowStore(store);
		useFlows([approval]);
		await begun(store, approval);
		const id = `${NAME}:one`;
		const send = (user: User, payload: unknown) =>
			signalAs(user)({
				id: "one",
				name: "approval",
				payload,
				key: "reply-1",
			});
		for (const attempt of ["first", "retry"]) {
			await expect(send(signedIn(), { ok: true }), attempt).resolves.toEqual({
				id,
			});
		}
		for (const [user, payload] of [
			[signedIn(), { ok: false }],
			[signedIn("bob"), { ok: true }],
		] as const) {
			await expect(send(user, payload)).rejects.toMatchObject({
				kind: "invalid",
				message: `the key "reply-1" names another signal on ${id}; next: give each signal a key of its own`,
			});
		}
		const inbox = await Effect.runPromise(store.load(inboxOf(id)));
		expect(inbox.map((fact) => fact.payload)).toEqual([
			{
				type: "message_received",
				name: "approval",
				payload: { ok: true },
				from: "user:user",
				key: "reply-1",
			},
		]);
	});

	test("a flow that handed its thread on: a signal for it reaches the holder on the holder's waits, read once more when the flow ended after the first read", async () => {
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
		).rejects.toMatchObject({ kind: "invalid" });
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

	test("a service stating its own rule for a control signal is admitted by that rule in place of the wait's answer, for end and retry alone: an admin who did not start the flow ends it, the starter the rule refuses is refused, nothing appended; the signal service, stating none, is held to the wait's answer; a rule stated for an ordinary wait, the message wait or by an agent's tool is refused whoever calls", async () => {
		const { store, written } = watched(memoryStore());
		useFlowStore(store);
		const own = flow(NAME, () => waitFor("approval"), {
			version: "1",
			input: Schema.Struct({ id: Schema.String }),
			waits: {
				end: { answer: "starter", payload: Schema.Struct({}) },
				approval: { answer: "starter", payload: Schema.Unknown },
				message: { answer: "flow", payload: Schema.Unknown },
			},
		});
		useFlows([own]);
		await begun(store, own, "one", "ada");
		const byRule = service({
			name: "byRule",
			description: "Sends the flow a signal an admin's rule admits.",
			input: signal.input,
			run: (input) => admitSignal(input, journal, { admits: hasRole("admin") }),
		});
		const sent = (name: string) => ({
			flow: NAME,
			id: "one",
			name,
			payload: {},
		});
		const ada = callerOf("trpc", { id: "ada" });
		const root = callerOf("trpc", { id: "root", role: "admin" });
		await expect(ran(byRule, sent("end"), ada)).rejects.toEqual({
			reason: `${NAME}'s wait "end" is sent by a service whose rule does not admit this caller`,
			next: "ask a caller the service's rule admits",
		});
		for (const caller of [ada, root]) {
			await expect(ran(byRule, sent("approval"), caller)).rejects.toEqual({
				reason: `${NAME}'s wait "approval" is no control signal, so it is answered by starter whichever service sends it`,
				next: "send it with no rule of the service's; a service states its own only for end or retry",
				kind: "invalid",
			});
		}
		await expect(ran(byRule, sent("message"), root)).rejects.toMatchObject({
			reason: `${NAME}'s wait "message" takes the messages sent to the flow's party`,
			kind: "invalid",
		});
		await expect(
			ran(
				byRule,
				sent("end"),
				callerOf("agent", { id: "root", role: "admin" }),
			),
		).rejects.toMatchObject({
			reason:
				"a wait is answered by a person or a flow's step, never by an agent's tool",
		});
		expect(written).toEqual([`${NAME}:one`]);
		for (const user of [signedIn("root", "admin"), signedIn("bob")]) {
			await expect(
				signalAs(user)({ id: "one", name: "end", payload: {} }),
			).rejects.toMatchObject({ kind: "forbidden" });
		}
		await expect(ran(byRule, sent("end"), root)).resolves.toEqual({
			id: `${NAME}:one`,
		});
		await expect(
			ran(byRule, sent("end"), callerOf("trpc", { id: "eve", role: "admin" })),
		).resolves.toEqual({ id: `${NAME}:one` });
		await expect(
			signalAs(signedIn("ada"))({ id: "one", name: "end", payload: {} }),
		).resolves.toEqual({ id: `${NAME}:one` });
		const inbox = await Effect.runPromise(store.load(inboxOf(`${NAME}:one`)));
		expect(inbox.map((fact) => fact.payload.from)).toEqual([
			"user:root",
			"user:eve",
			"user:ada",
		]);
	});
});

describe(`${NAME}'s signal as a service`, () => {
	test("the sender recorded is the caller, never a field of the input or of the payload", async () => {
		const store = memoryStore();
		useFlowStore(store);
		useFlows([approval]);
		await begun(store, approval);
		const input = {
			id: "one",
			name: "approval",
			payload: { by: "ada" },
			by: "ada",
		};
		await expect(signalAs(signedIn("bob"))(input)).resolves.toEqual({
			id: `${NAME}:one`,
		});
		const inbox = await Effect.runPromise(store.load(inboxOf(`${NAME}:one`)));
		expect(inbox.map((fact) => fact.payload.from)).toEqual(["user:bob"]);
	});

	test("an empty key is refused at the decode, before anything is read, nothing written", async () => {
		const base = memoryStore();
		await begun(base, approval);
		const { store, written } = watched(base);
		useFlowStore(store);
		useFlows([approval]);
		const refused = await signalAs(signedIn())({
			id: "one",
			name: "approval",
			payload: {},
			key: "",
		}).then(
			() => undefined,
			(error: unknown) => error,
		);
		expect(refused).toMatchObject({
			kind: "invalid",
			message: expect.stringContaining("is empty"),
		});
		expect(refused).not.toMatchObject({
			message: expect.stringContaining("; next:"),
		});
		expect(written).toEqual([]);
	});

	test("run by another service with no decode, an empty key is refused by the signal's own run as the decode refuses it, invalid, nothing written", async () => {
		const base = memoryStore();
		await begun(base, approval);
		const { store, written } = watched(base);
		useFlowStore(store);
		useFlows([approval]);
		const relay = service({
			name: "relay",
			description: "Sends the sample the approval under the id and key given.",
			input: Schema.Struct({ id: Schema.String, key: Schema.String }),
			run: ({ id, key }) =>
				Effect.gen(function* () {
					return yield* signal.run({
						flow: NAME,
						id,
						name: "approval",
						payload: {},
						key,
					});
				}),
		});
		await expect(
			ran(relay, { id: "one", key: "" }, callerOf("trpc", { id: "ada" })),
		).rejects.toMatchObject({
			reason: "a signal's key is empty",
			next: "send the signal with a key of one character or more, or with none",
			kind: "invalid",
		});
		expect(written).toEqual([]);
	});

	test("an agent's tool is refused, whoever it acts for, on a flow started or never started, nothing written: a wait is answered by a person or a flow's step", async () => {
		const open = approvalFlow("anyone");
		const base = memoryStore();
		await begun(base, open);
		const { store, written } = watched(base);
		useFlowStore(store);
		useFlows([open]);
		for (const id of ["one", "never-started"]) {
			await expect(
				ran(
					signal,
					{ flow: NAME, id, name: "approval", payload: { ok: true } },
					{ source: "agent", user: { id: "root", role: "admin" } },
				),
				id,
			).rejects.toEqual({
				reason:
					"a wait is answered by a person or a flow's step, never by an agent's tool",
				next: "ask the person to answer it",
			});
		}
		expect(written).toEqual([]);
		await expect(
			signalAs(null)({ id: "one", name: "approval", payload: { ok: true } }),
		).resolves.toEqual({ id: `${NAME}:one` });
	});
});
