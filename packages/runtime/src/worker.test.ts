import {
	type AnyFlow,
	flow,
	ipOf,
	memoryStore,
	NO_STEP_TIMEOUT,
	type PostgresStore,
	postgresStore,
	type Store,
	type WaitAnswer,
	waitFor,
} from "@psytogen/flow";
import type { RequiredTable } from "@psytogen/flow/schema";
import { Effect, Schema } from "effect";
import { afterEach, expect, test, vi } from "vitest";
import { useAddressCaps } from "./caps.js";
import type { Registration } from "./registration.js";
import {
	keepRunning,
	type Limits,
	mountWorker,
	onEvent,
	required,
	standingOf,
	standingStarts,
	stepTimeoutOf,
	unanswerable,
	unresumable,
	type WorkerHost,
} from "./worker.js";

const SEAM = vi.hoisted(
	(): RequiredTable => ({
		name: "seam",
		columns: [{ name: "id", type: "text", nullable: false }],
		primaryKey: ["id"],
		unique: [],
		indexes: [],
	}),
);

vi.mock("@psytogen/flow/schema", async (original) => {
	const actual = await original<typeof import("@psytogen/flow/schema")>();
	return {
		...actual,
		requiredTables: { ...actual.requiredTables, seam: SEAM },
	};
});

const LIMITS: Limits = {
	STEP_TIMEOUT: undefined,
	FLOWS: {},
	ADDRESS_WINDOW: "1 hour",
	ADDRESS_STARTS: undefined,
	ADDRESS_SIGNALS: undefined,
	ADDRESSES: 100_000,
};

afterEach(() => useAddressCaps(undefined));

const host = (sessions: boolean): WorkerHost => ({
	sessions,
	closing: () => {},
	close: () => {},
});

const mount = (registrations: readonly Registration[], at: WorkerHost) =>
	mountWorker(registrations, at, {
		open: () =>
			postgresStore("postgres://u:p@[bad/db").pipe(
				Effect.map((store) => ({ store })),
			),
		mismatchLines: (mismatch) => [mismatch.message],
		limits: LIMITS,
		worker: "test",
	});

const registered = (...flows: AnyFlow[]): Registration[] => [
	{
		flows,
		inline: [],
		followers: [],
		tables: [],
		rebuilds: {},
	},
];

const reviewed = (name: string, answer: WaitAnswer) =>
	flow(name, () => waitFor("review"), {
		version: "1",
		input: Schema.Null,
		waits: {
			review: { answer, payload: Schema.Unknown },
			retry: { answer: "anyone" },
		},
	});

test("unanswerable: every wait not answered anyone, flow by flow, in order", () => {
	const mixed = flow("Order.pack", () => waitFor("x"), {
		version: "1",
		input: Schema.Null,
		waits: {
			x: { answer: "starter", payload: Schema.Unknown },
			y: { answer: "anyone", payload: Schema.Unknown },
			z: { answer: "role:admin", payload: Schema.Unknown },
		},
	});
	expect(
		unanswerable([
			reviewed("Order.ship", "anyone"),
			reviewed("Order.bill", "signed-in"),
			mixed,
		]),
	).toEqual([
		{ flow: "Order.bill", wait: "review", answer: "signed-in" },
		{ flow: "Order.pack", wait: "x", answer: "starter" },
		{ flow: "Order.pack", wait: "z", answer: "role:admin" },
	]);
});

test("mountWorker without sessions refuses a wait only a session can answer, naming the first; anyone mounts", async () => {
	expect(() =>
		mount(registered(reviewed("Order.ship", "signed-in")), host(false)),
	).toThrow(
		`Order.ship's wait "review" is answered by signed-in; this project has no sessions: answer it anyone, or add auth`,
	);
	await expect(
		mount(registered(reviewed("Order.ship", "anyone")), host(false)),
	).rejects.toThrow();
});

test("a wait answered flow needs no session: unanswerable passes it beside a signed-in one it lists, and mountWorker without sessions mounts a flow listing one", async () => {
	const reported = flow("Order.ship", () => waitFor("done"), {
		version: "1",
		input: Schema.Null,
		waits: {
			done: { answer: "flow", payload: Schema.Unknown },
			review: { answer: "signed-in", payload: Schema.Unknown },
		},
	});
	expect(unanswerable([reported])).toEqual([
		{ flow: "Order.ship", wait: "review", answer: "signed-in" },
	]);
	await expect(
		mount(registered(reviewed("Order.ship", "flow")), host(false)),
	).rejects.toThrow();
});

test("mountWorker refuses, mounting nothing, a flow that lists no retry, naming the first, with or without sessions", () => {
	const stranded = flow("Order.pack", () => waitFor("review"), {
		version: "1",
		input: Schema.Null,
		waits: { review: { answer: "anyone", payload: Schema.Unknown } },
	});
	for (const sessions of [false, true]) {
		expect(() =>
			mount(
				registered(reviewed("Order.ship", "anyone"), stranded),
				host(sessions),
			),
		).toThrow(
			`Order.pack lists no wait "retry": a held run of it could never be resumed; list retry in its waits with who may answer it`,
		);
	}
	expect(unresumable([reviewed("Order.ship", "anyone")])).toBeUndefined();
});

test("mountWorker refuses a flow whose retry is answered flow, which no signal answers", () => {
	const reported = flow("Order.ship", () => waitFor("review"), {
		version: "1",
		input: Schema.Null,
		waits: {
			review: { answer: "anyone", payload: Schema.Unknown },
			retry: { answer: "flow" },
		},
	});
	expect(() => mount(registered(reported), host(false))).toThrow(
		`Order.ship lists retry answered "flow", which no signal answers: a held run of it could never be resumed`,
	);
});

test("mountWorker with sessions mounts a flow whatever its waits are answered by", async () => {
	const closing = vi.fn();
	const mounted = mount(registered(reviewed("Order.ship", "starter")), {
		...host(true),
		closing,
	});
	expect(mounted).toBeInstanceOf(Promise);
	expect(closing).toHaveBeenCalledOnce();
	await expect(mounted).rejects.toThrow();
});

test("mountWorker refuses, mounting nothing, a registration listed twice or a flow's name registered twice", () => {
	const [order] = registered(reviewed("Order.ship", "anyone"));
	const once = order as Registration;
	expect(() => mount([once, once], host(false))).toThrow(
		"a registration is listed twice in backend/src/wiring/worker/registrations.ts: list each module's once",
	);
	expect(() =>
		mount([once, ...registered(reviewed("Order.ship", "anyone"))], host(false)),
	).toThrow(
		"the flow Order.ship is registered twice: one module's registration lists each of its flows once",
	);
});

test("a flow listed standing is started for nobody at its standing id; a name no flow has is refused", () => {
	const walk = flow("Order.walk", () => Effect.void, {
		version: "1",
		input: Schema.Struct({}),
		waits: { retry: { answer: "anyone" } },
	});
	const [own] = registered(walk);
	const standing = (name: string) => [
		{ ...own, standing: [name] } as Registration,
	];
	expect(standingStarts(standingOf(standing("Order.walk"), [walk]))).toEqual([
		{ flow: walk, id: "Order.walk:standing", input: {} },
	]);
	expect(() => mount(standing("Order.gone"), host(false))).toThrow(
		"a registration lists Order.gone in standing and no module's flows hold it: list it in flows too",
	);
});

test("mountWorker refuses, mounting nothing, a MAX_FILE_BYTES more than MAX_ASK_FILE_BYTES, naming both; equal, either NONE or either absent, it mounts", async () => {
	const withFiles = (files: Partial<Limits>) =>
		mountWorker(registered(reviewed("Order.ship", "anyone")), host(false), {
			open: () => Effect.fail(new Error("opened")),
			mismatchLines: () => [],
			limits: { ...LIMITS, ...files },
			worker: "test",
		});
	expect(() =>
		withFiles({ MAX_FILE_BYTES: 11, MAX_ASK_FILE_BYTES: 10 }),
	).toThrow(
		"MAX_FILE_BYTES, 11, is more than MAX_ASK_FILE_BYTES, 10: a file kept that large would never be sent to an agent type's model; next: set MAX_ASK_FILE_BYTES to at least MAX_FILE_BYTES, or MAX_FILE_BYTES to at most it: as generated, both in backend/src/modules/Journal/limits.ts",
	);
	expect(() => withFiles({ MAX_FILE_BYTES: 1, MAX_ASK_FILE_BYTES: 0 })).toThrow(
		"MAX_FILE_BYTES, 1, is more than MAX_ASK_FILE_BYTES, 0",
	);
	for (const files of [
		{ MAX_FILE_BYTES: 10, MAX_ASK_FILE_BYTES: 10 },
		{ MAX_FILE_BYTES: 0, MAX_ASK_FILE_BYTES: 0 },
		{ MAX_FILE_BYTES: undefined, MAX_ASK_FILE_BYTES: 10 },
		{ MAX_FILE_BYTES: 11, MAX_ASK_FILE_BYTES: undefined },
		{ MAX_FILE_BYTES: 11 },
		{ MAX_ASK_FILE_BYTES: 10 },
	]) {
		await expect(withFiles(files), JSON.stringify(files)).rejects.toThrow(
			"opened",
		);
	}
});

test("the tables it verifies: every table the engine requires, a second given by this file alone among them, then each registration's", () => {
	const [order] = registered();
	const tables = required([
		{ ...(order as Registration), tables: ["order_totals"] },
	]).map((table) => table.name);
	expect(tables).toEqual([
		"facts",
		"instances",
		"open_requests",
		"person_streams",
		"person_marks",
		"model_costs",
		"seam",
		"order_totals",
	]);
});

test("a hold after five failed runs is one stderr line naming the count and the error", () => {
	const printed = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		onEvent({
			type: "flow-held",
			id: "Order.ship:1",
			reason: "failures",
			failures: 5,
			error: "Boom",
		});
		expect(printed.mock.calls).toEqual([
			[
				"flow Order.ship:1 held after 5 failed runs: Boom; signal retry to resume",
			],
		]);
	} finally {
		printed.mockRestore();
	}
});

test("a failure or a hold of a standing flow, whichever segment, says its work waits, and one that is over what begins it again; another flow's does not", () => {
	const printed = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		for (const id of ["Order.walk:standing#3", "Order.walk:standings"])
			for (const event of [
				{ type: "flow-failed", id, error: "Boom" },
				{ type: "flow-failed", id, error: "Boom", over: true },
				{ type: "flow-held", id, reason: "body", failures: 1, error: "Boom" },
			] as const)
				onEvent(event, ["Order.walk:standing"]);
		const waits =
			"; nothing does this standing flow's work until it runs again";
		expect(printed.mock.calls.flat()).toEqual([
			`flow Order.walk:standing#3 failed: Boom${waits}`,
			`flow Order.walk:standing#3 failed: Boom${waits}; next: psytogen migrate Order.walk:standing#3 --apply --by user:<id>`,
			`flow Order.walk:standing#3 held: Boom${waits}`,
			"flow Order.walk:standings failed: Boom",
			"flow Order.walk:standings failed: Boom",
			"flow Order.walk:standings held: Boom",
		]);
	} finally {
		printed.mockRestore();
	}
});

test("a step run again after a stale write is one stderr line naming the flow and the step, with no failed and nothing of the entity written", () => {
	const printed = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		onEvent({ type: "flow-conflicted", id: "Order.ship:1", step: "create" });
		expect(printed.mock.calls).toEqual([
			[
				"flow Order.ship:1 step create conflicted: its write was stale; the step runs again at the next sweep",
			],
		]);
		expect(String(printed.mock.calls[0]?.[0])).not.toContain("failed");
	} finally {
		printed.mockRestore();
	}
});

test("an instance due that this worker does not run is one stderr line: of another version, both versions and the two ways on; an outside party's delivery, how it is registered", () => {
	const printed = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		const unrun = { type: "flow-unrun", version: "1" } as const;
		onEvent({
			...unrun,
			id: "Order.ship:1",
			flow: "Order.ship",
			runs: ["2", "3"],
		});
		onEvent({
			...unrun,
			id: "outside:Sms.send/+1",
			flow: "Sms.send",
			runs: [],
		});
		expect(printed.mock.calls).toEqual([
			[
				'flow Order.ship:1 was started at version "1" of Order.ship, and this worker runs version "2", "3": each instance of "1" is left to a worker that runs it; next: keep one running until they end, or, where this version is the newer, write how they cross (psytogen add migration Order.ship --from 1) and carry them on (psytogen migrate Order.ship --apply), or end each (psytogen end <flow id> --reason <text>)',
			],
			[
				'flow outside:Sms.send/+1: no flow this worker runs delivers to it, so its messages wait; next: register deliveryFlow("Sms.send", <its gateway>, { waits }) in its module\'s flows',
			],
		]);
	} finally {
		printed.mockRestore();
	}
});

test("a definition hold is one stderr line naming the recorded choice, no count", () => {
	const printed = vi.spyOn(console, "error").mockImplementation(() => {});
	const error =
		"the definition no longer honours a recorded choice (act: refund, not offered); next: run the definition the choice was recorded under, then signal retry";
	try {
		onEvent({
			type: "flow-held",
			id: "Order.ship:1",
			reason: "definition",
			failures: 1,
			error,
		});
		expect(printed.mock.calls).toEqual([[`flow Order.ship:1 held: ${error}`]]);
	} finally {
		printed.mockRestore();
	}
});

test("a hold for the body's mistake or a step's used-up attempts is one stderr line naming the error, no count", () => {
	const printed = vi.spyOn(console, "error").mockImplementation(() => {});
	const body = `wait "go" is not listed in Order.ship's waits; next: list it with who may answer it`;
	const step =
		'step "create" failed after 1 attempt: boom; next: correct what made it fail, then signal retry to give the step its attempts afresh where a worker held the flow, or, where the step\'s final: true ended it, bring it back at this step with psytogen migrate and its id, or start the work again under another id';
	try {
		onEvent({
			type: "flow-held",
			id: "Order.ship:1",
			reason: "body",
			failures: 1,
			error: body,
		});
		onEvent({
			type: "flow-held",
			id: "Order.ship:2",
			reason: "step",
			failures: 1,
			error: step,
		});
		expect(printed.mock.calls).toEqual([
			[`flow Order.ship:1 held: ${body}`],
			[`flow Order.ship:2 held: ${step}`],
		]);
	} finally {
		printed.mockRestore();
	}
});

test("a failed run whose failure could not be recorded is one stderr line saying so, naming the error and when it is tried again", () => {
	const printed = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		onEvent({
			type: "flow-unrecorded",
			id: "Order.ship:1",
			error: "Boom",
			failures: 6,
			retry: 32_000,
		});
		expect(printed.mock.calls).toEqual([
			[
				"flow Order.ship:1 failed and its failure could not be recorded: Boom; tried again in 32 s",
			],
		]);
	} finally {
		printed.mockRestore();
	}
});

test("a sweep that cannot read the journal is one stderr line for as many as fail alike, saying since when", () => {
	const printed = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		for (const consecutive of [1, 2])
			onEvent({
				type: "sweep-failed",
				error: "connection refused",
				consecutive,
			});
		expect(printed.mock.calls).toEqual([
			[
				expect.stringMatching(
					/^health: the worker: since \S+Z: the sweep cannot read the journal: connection refused; tried again every 2 s$/,
				),
			],
		]);
	} finally {
		printed.mockRestore();
	}
});

test("a call with a missing token count is one stderr line naming the flow, the step, the model and the count", () => {
	const printed = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		onEvent({
			type: "count-missing",
			id: "Order.ship:1",
			step: "turn-1",
			model: "gemini-3.1-flash-lite",
			missing: ["input"],
		});
		onEvent({
			type: "count-missing",
			id: "Order.ship:2",
			step: "ask",
			model: "gemini-3.1-flash-lite",
			missing: ["input", "output"],
		});
		expect(printed.mock.calls).toEqual([
			[
				"flow Order.ship:1 step turn-1: gemini-3.1-flash-lite gave no input token count; it is recorded as 0, so the call's cost is understated",
			],
			[
				"flow Order.ship:2 step ask: gemini-3.1-flash-lite gave no input or output token count; it is recorded as 0, so the call's cost is understated",
			],
		]);
	} finally {
		printed.mockRestore();
	}
});

test("a call its adapter gave no price for is one stderr line naming the flow, the step, the adapter, the model and what to do", () => {
	const printed = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		onEvent({
			type: "call-unpriced",
			id: "Order.ship:1",
			step: "turn-1",
			adapter: "model.xai",
			model: "grok-4.3",
		});
		expect(printed.mock.calls).toEqual([
			[
				"flow Order.ship:1 step turn-1: the rate model.xai gives for grok-4.3 answered no price, so the call is recorded with none and a budget that counts it asks no model; next: mend the rate, then psytogen reprice Order.ship:1 --apply --reason <text>",
			],
		]);
	} finally {
		printed.mockRestore();
	}
});

test("a write the database does not answer is one stderr line naming the flow, the step, how long and where to look, and one more once it is answered", () => {
	const printed = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		const id = "Order.ship:1";
		onEvent({ type: "write-unanswered", id, step: "charge", waited: 30_004 });
		onEvent({ type: "write-answered", id, step: "charge", waited: 41_900 });
		onEvent({ type: "write-unanswered", id, waited: 30_000 });
		expect(printed.mock.calls.flat()).toEqual([
			"flow Order.ship:1 step charge: the database has not answered its write for 30 s, and its slot is held meanwhile; next: see what holds it, in pg_stat_activity",
			"flow Order.ship:1 step charge: its write was answered after 42 s",
			"flow Order.ship:1: the database has not answered its write for 30 s, and its slot is held meanwhile; next: see what holds it, in pg_stat_activity",
		]);
	} finally {
		printed.mockRestore();
	}
});

test("keepRunning: a block that dies or fails is one stderr line for each reason, and runs again until it ends", async () => {
	const printed = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		let runs = 0;
		const block = Effect.suspend(() => {
			runs += 1;
			if (runs === 1) return Effect.die(new Error("a bug in the sweep"));
			if (runs === 2) return Effect.fail(new Error("connection refused"));
			return Effect.void;
		});
		await Effect.runPromise(keepRunning(block, "1 millis"));
		expect(runs).toBe(3);
		expect(printed.mock.calls).toEqual([
			[
				expect.stringMatching(
					/^health: the worker: since \S+Z: it failed: a bug in the sweep; begun again every 2 s$/,
				),
			],
			[
				expect.stringMatching(
					/^health: the worker: since \S+Z: it failed: connection refused; begun again every 2 s$/,
				),
			],
		]);
	} finally {
		printed.mockRestore();
	}
});

test("the store a request's calls append through is served capped by the limits the project hands: a start past ADDRESS_STARTS from one address is refused, nothing written", async () => {
	let served: ((store: PostgresStore) => Store) | undefined;
	await expect(
		mountWorker(registered(reviewed("Order.review", "anyone")), host(true), {
			open: (_, serve) => {
				served = serve;
				return Effect.fail(new Error("no store in this test"));
			},
			mismatchLines: () => [],
			limits: { ...LIMITS, ADDRESS_STARTS: 1 },
			worker: "test",
		}),
	).rejects.toThrow("no store in this test");
	const raw = memoryStore();
	const store = served?.(raw as unknown as PostgresStore);
	if (store === undefined) throw new Error("open was not handed served");
	const start = (id: string) =>
		Effect.runPromise(
			store.append(
				[
					{
						entityId: `Order.review:${id}`,
						facts: [
							{
								type: "flow_started",
								flow: "Order.review",
								input: {},
								version: "1",
							},
						],
						after: 0,
					},
				],
				{
					caller: {
						source: "trpc",
						user: undefined,
						address: ipOf({ ip: "192.0.2.1" }),
					},
				},
			),
		);
	await expect(start("one")).resolves.toHaveLength(1);
	await expect(start("two")).rejects.toMatchObject({
		name: "TooManyRequests",
	});
	expect(await Effect.runPromise(raw.load("Order.review:two"))).toEqual([]);
});

test("stepTimeoutOf: a duration is itself; undefined, the project's NONE, is the engine's NO_STEP_TIMEOUT", () => {
	expect(stepTimeoutOf("30 minutes")).toBe("30 minutes");
	expect(stepTimeoutOf(undefined)).toBe(NO_STEP_TIMEOUT);
});
