import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { ticketFlow } from "../test/fixtures/flows/ticket.ts";
import { stage, type Writes } from "./door.js";
import type { Flow, StepAnswer } from "./flow.js";
import { flow, now, replay, replayJournal, runFlow, step } from "./flow.js";
import { memoryStore } from "./memory.js";
import type { Fact, NewFact, Store } from "./store.js";
import {
	FactUnreadable,
	readFact,
	rebuild,
	rebuildEqualsLive,
	rewind,
	StaleWrite,
	visible,
} from "./store.js";

const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);

const ticking = (start = 1_000_000) => {
	let t = start;
	return () => {
		t += 1000;
		return t;
	};
};

const answering =
	(log: Array<string>, name: string, answer: string) =>
	(ticketId: string): Effect.Effect<StepAnswer<string>, never, Writes> =>
		Effect.gen(function* () {
			log.push(`call ${name}`);
			yield* stage({
				entityId: ticketId,
				facts: [{ type: `answer_${name}_recorded`, answer }],
			});
			return { result: answer };
		});

const never = (name: string) => (): Effect.Effect<StepAnswer<string>> =>
	Effect.die(new Error(`step ${name} ran`));

const ticket = { ticketId: "ticket-1" };
const FLOW = "f:ticket-1";

interface TicketState {
	readonly a: string | null;
	readonly b: string | null;
	readonly facts: number;
}
const initial: TicketState = { a: null, b: null, facts: 0 };
const apply = (state: TicketState, fact: Fact): TicketState => {
	switch (fact.kind) {
		case "answer_A_recorded":
			return {
				...state,
				a: String(fact.payload.answer),
				facts: state.facts + 1,
			};
		case "answer_B_recorded":
			return {
				...state,
				b: String(fact.payload.answer),
				facts: state.facts + 1,
			};
		default:
			return state;
	}
};

const live = (
	store: Store,
	entityId: string,
	fold: (state: TicketState, fact: Fact) => TicketState = apply,
) => {
	let state = initial;
	const wrapped: Store = {
		...store,
		append: (writes) =>
			store.append(writes).pipe(
				Effect.tap((facts) =>
					Effect.sync(() => {
						for (const fact of facts) {
							if (fact.entityId === entityId) state = fold(state, fact);
						}
					}),
				),
			),
	};
	return { store: wrapped, state: () => state };
};

const show = (facts: ReadonlyArray<Fact>) =>
	facts.map(
		(f) =>
			`${f.seq}:${f.kind}${typeof f.payload.step === "string" ? ` ${f.payload.step}` : ""}`,
	);

const count = async (store: Store, ids: ReadonlyArray<string>) => {
	let n = 0;
	for (const id of ids) n += (await run(store.load(id))).length;
	return n;
};

const timed = flow(
	"timed",
	() =>
		Effect.gen(function* () {
			const t0 = yield* now();
			yield* step("A", Effect.succeed({ result: "a" }));
			const t1 = yield* now();
			const t2 = yield* now();
			yield* step("B", Effect.succeed({ result: "b" }));
			const t3 = yield* now();
			return { t0, t1, t2, t3 };
		}),
	{ version: "1", input: Schema.Struct({}) },
);

describe("time is read from the facts", () => {
	it("now() is the recorded_at of the last journal fact the body passed; a replay reads the same instants and writes nothing", async () => {
		const store = memoryStore({ clock: ticking() });
		const id = "f:timed";
		const first = await run(
			runFlow(timed, { store, id, input: {}, worker: "w0" }),
		);
		const journal = await run(store.load(id));
		const at = journal.map((f) => f.recordedAt.getTime());
		expect(show(journal)).toEqual([
			"1:flow_started",
			"2:step_started A",
			"3:step_completed A",
			"4:step_started B",
			"5:step_completed B",
			"6:flow_completed",
		]);
		expect(new Set(at).size).toBe(6);
		expect(first).toEqual({ t0: at[0], t1: at[2], t2: at[2], t3: at[4] });
		const before = await count(store, [id]);
		const replayed = await run(replay(timed, { store, id }));
		expect(replayed).toEqual({ id, divergence: undefined });
		expect(await count(store, [id])).toBe(before);
	});

	it("a resumed run reads the instants the first run recorded, not the time it resumed at", async () => {
		const store = memoryStore({ clock: ticking() });
		const id = "f:timed";
		await run(
			store.append([
				{
					entityId: id,
					facts: [
						{ type: "flow_started", flow: "timed", input: {}, version: "1" },
					],
				},
			]),
		);
		await run(
			store.append([
				{
					entityId: id,
					facts: [
						{
							type: "step_completed",
							step: "A",
							result: "a",
							worker: "w0",
							entities: [],
						},
					],
					after: 1,
				},
			]),
		);
		const recorded = (await run(store.load(id))).map((f) =>
			f.recordedAt.getTime(),
		);
		const out = await run(
			runFlow(timed, { store, id, input: {}, worker: "w1" }),
		);
		expect(out.t0).toBe(recorded[0]);
		expect(out.t1).toBe(recorded[1]);
		expect(out.t2).toBe(recorded[1]);
		expect(await run(replay(timed, { store, id }))).toEqual({
			id,
			divergence: undefined,
		});
	});
});

describe("replay is positional and read-only", () => {
	let flag = false;
	const flaky = flow(
		"flaky",
		() =>
			Effect.gen(function* () {
				yield* step("A", Effect.succeed({ result: "a" }));
				if (flag) yield* step("X", Effect.succeed({ result: "x" }));
				yield* step("B", Effect.succeed({ result: "b" }));
				return "done";
			}),
		{ version: "1", input: Schema.Struct({}) },
	);
	let swap = false;
	const swapped = flow(
		"swapped",
		() =>
			Effect.gen(function* () {
				const first = swap ? "B" : "A";
				const second = swap ? "A" : "B";
				const x = yield* step(first, Effect.succeed({ result: first }));
				const y = yield* step(second, Effect.succeed({ result: second }));
				return [x, y].sort().join("");
			}),
		{ version: "1", input: Schema.Struct({}) },
	);

	it("a step added by a flag on replay is the divergence, naming the step asked for and the one the journal holds; nothing is written", async () => {
		const store = memoryStore({ clock: ticking() });
		const id = "f:flaky";
		flag = false;
		await run(runFlow(flaky, { store, id, input: {}, worker: "w0" }));
		expect((await run(replay(flaky, { store, id }))).divergence).toBe(
			undefined,
		);
		const before = await count(store, [id]);
		flag = true;
		const replayed = await run(replay(flaky, { store, id }));
		flag = false;
		expect(replayed.divergence).toBe("step X: the journal holds step B here");
		expect(await count(store, [id])).toBe(before);
	});

	it("the same steps in another order diverge, though each step's name is in the journal", async () => {
		const store = memoryStore({ clock: ticking() });
		const id = "f:swapped";
		swap = false;
		expect(
			await run(runFlow(swapped, { store, id, input: {}, worker: "w0" })),
		).toBe("AB");
		swap = true;
		const replayed = await run(replay(swapped, { store, id }));
		swap = false;
		expect(replayed.divergence).toBe("step B: the journal holds step A here");
	});

	it("a completed flow whose replayed result differs from the recorded one diverges; an open flow's replay ends at the journal's end", async () => {
		const store = memoryStore({ clock: ticking() });
		let tail = "";
		const ending = flow(
			"ending",
			() =>
				Effect.gen(function* () {
					const a = yield* step("A", Effect.succeed({ result: "a" }));
					return `${a}${tail}`;
				}),
			{ version: "1", input: Schema.Struct({}) },
		);
		await run(
			runFlow(ending, { store, id: "f:ending", input: {}, worker: "w0" }),
		);
		tail = "!";
		expect(
			(await run(replay(ending, { store, id: "f:ending" }))).divergence,
		).toBe('the result "a!" is not the recorded "a"');
		// On the host's clock: the ticking one would pass the wait at its next read.
		const hosted = memoryStore();
		const open = ticketFlow({
			answerA: answering([], "A", "a"),
			answerB: answering([], "B", "b"),
			wait: 300,
		});
		const first = await run(
			Effect.exit(
				Effect.timeout(
					runFlow(open, {
						store: hosted,
						id: FLOW,
						input: ticket,
						worker: "w0",
					}),
					"60 millis",
				),
			),
		);
		expect(first._tag).toBe("Failure");
		expect(show(await run(hosted.load(FLOW)))).toEqual([
			"1:flow_started",
			"2:step_started A",
			"3:step_completed A",
			"4:wait_started",
		]);
		const replayed = await run(
			replay(
				ticketFlow({ answerA: never("A"), answerB: never("B"), wait: 300 }),
				{ store: hosted, id: FLOW },
			),
		);
		expect(replayed).toEqual({ id: FLOW, divergence: undefined });
	});

	it("replayJournal picks the definition by the journal's flow name; a journal with no such flow diverges", async () => {
		const store = memoryStore({ clock: ticking() });
		const definition = ticketFlow({
			answerA: answering([], "A", "a"),
			answerB: answering([], "B", "b"),
			wait: 0,
		});
		await run(
			runFlow(definition, { store, id: FLOW, input: ticket, worker: "w0" }),
		);
		const replayer = ticketFlow({
			answerA: never("A"),
			answerB: never("B"),
			wait: 0,
		});
		const flows: ReadonlyArray<Flow<never, unknown, unknown>> = [
			timed,
			replayer,
		];
		expect(await run(replayJournal(store, FLOW, flows))).toEqual({
			id: FLOW,
			divergence: undefined,
		});
		expect((await run(replayJournal(store, FLOW, [timed]))).divergence).toBe(
			"no flow named ticket among the flows given",
		);
	});
});

const tied = (withFrom: boolean): ReadonlyArray<Fact> => {
	const at = new Date(5_000_000);
	const fact = (entityId: string, seq: number, payload: NewFact): Fact => ({
		entityId,
		seq,
		kind: payload.type,
		payload,
		recordedAt: at,
		version: 1,
	});
	const done = (name: string, first: number): NewFact => ({
		type: "step_completed",
		step: name,
		result: name,
		worker: "w0",
		entities: ["x"],
		...(withFrom ? { from: { x: first } } : {}),
	});
	return [
		fact("f:f", 1, {
			type: "flow_started",
			flow: "f",
			input: {},
			version: "1",
		}),
		fact("f:f", 2, done("A", 1)),
		fact("f:f", 3, done("B", 2)),
		fact("x", 1, { type: "XCreated" }),
		fact("x", 2, { type: "XChanged" }),
	];
};

describe("fork", () => {
	it("a fork at A's step_completed copies x's facts below the first seq a later step wrote, though every stamp is equal", async () => {
		const store = memoryStore({ facts: tied(true) });
		await run(store.fork("f:f", 2, "f1"));
		expect((await run(store.load("x~f1"))).map((f) => f.seq)).toEqual([1]);
	});

	it("a fork of a journal without from cuts by time alone: every fact at the point's instant is copied", async () => {
		const store = memoryStore({ facts: tied(false) });
		await run(store.fork("f:f", 2, "f1"));
		expect((await run(store.load("x~f1"))).map((f) => f.seq)).toEqual([1, 2]);
	});

	it("a fork at a point copies the flow's facts to it and its steps' entities, ids rewritten, times kept; it resumes from its last recorded step and leaves the original as it was", async () => {
		const store = memoryStore({ clock: ticking() });
		const log: Array<string> = [];
		await run(
			runFlow(
				ticketFlow({
					answerA: answering(log, "A", "a"),
					answerB: answering(log, "B", "b"),
					wait: 0,
				}),
				{ store, id: FLOW, input: ticket, worker: "w0" },
			),
		);
		const flowBefore = await run(store.load(FLOW));
		const ticketBefore = await run(store.load("ticket-1"));
		const forked = await run(store.fork(FLOW, 3, "f1"));
		expect(forked).toEqual({
			id: "f:ticket-1~f1",
			entities: ["ticket-1~f1"],
		});
		const copy = await run(store.load(forked.id));
		expect(copy.map((f) => [f.seq, f.kind, f.recordedAt])).toEqual(
			flowBefore.slice(0, 3).map((f) => [f.seq, f.kind, f.recordedAt]),
		);
		expect(copy[0]?.payload).toEqual({
			type: "flow_started",
			flow: "ticket",
			input: { ticketId: "ticket-1~f1" },
			version: "1",
		});
		expect(copy[2]?.payload).toEqual({
			type: "step_completed",
			step: "A",
			result: "a",
			worker: "w0",
			entities: ["ticket-1~f1"],
			from: { "ticket-1~f1": 1 },
		});
		const ticketCopy = await run(store.load("ticket-1~f1"));
		expect(ticketCopy.map((f) => [f.seq, f.kind, f.recordedAt])).toEqual([
			[1, "answer_A_recorded", ticketBefore[0]?.recordedAt],
		]);
		const resumed: Array<string> = [];
		const out = await run(
			runFlow(
				ticketFlow({
					answerA: never("A"),
					answerB: answering(resumed, "B", "b2"),
					wait: 0,
				}),
				{ store, id: forked.id, input: ticket, worker: "w1" },
			),
		);
		expect(out).toBe("a+b2");
		expect(resumed).toEqual(["call B"]);
		expect((await run(store.load("ticket-1~f1"))).map((f) => f.kind)).toEqual([
			"answer_A_recorded",
			"answer_B_recorded",
		]);
		expect(await run(store.load(FLOW))).toEqual(flowBefore);
		expect(await run(store.load("ticket-1"))).toEqual(ticketBefore);
	});

	it("a fork whose target is taken fails StaleWrite and leaves no fact of the fork", async () => {
		const store = memoryStore({ clock: ticking() });
		await run(
			runFlow(
				ticketFlow({
					answerA: answering([], "A", "a"),
					answerB: answering([], "B", "b"),
					wait: 0,
				}),
				{ store, id: FLOW, input: ticket, worker: "w0" },
			),
		);
		await run(
			store.append([
				{ entityId: "ticket-1~f2", facts: [{ type: "squatter" }] },
			]),
		);
		const error = await run(Effect.flip(store.fork(FLOW, 3, "f2")));
		expect(error).toBeInstanceOf(StaleWrite);
		expect(error).toMatchObject({ entityId: "ticket-1~f2", seq: 1 });
		expect(await run(store.load("f:ticket-1~f2"))).toEqual([]);
		expect((await run(store.load("ticket-1~f2"))).map((f) => f.kind)).toEqual([
			"squatter",
		]);
	});
});

describe("rewind", () => {
	it("a flow rewound past B with every stamp equal takes x back below B's first write", async () => {
		const store = memoryStore({ facts: tied(true) });
		const written = await run(rewind(store, "f:f", 2));
		expect(written.map((f) => [f.entityId, f.payload])).toEqual([
			["f:f", { type: "rewound", to: 2 }],
			["x", { type: "rewound", to: 1 }],
		]);
	});

	it("an entity rewound to a point reads back as its state at the point, the facts after the rewind fold on top, and load stays raw", async () => {
		const store = memoryStore({ clock: ticking() });
		const e = "ticket-9";
		await run(
			store.append([
				{
					entityId: e,
					facts: [
						{ type: "answer_A_recorded", answer: "a1" },
						{ type: "answer_B_recorded", answer: "b1" },
						{ type: "answer_A_recorded", answer: "a2" },
					],
				},
			]),
		);
		await run(rewind(store, e, 1));
		expect(await run(rebuild(store, e, apply, initial))).toEqual({
			a: "a1",
			b: null,
			facts: 1,
		});
		expect((await run(store.load(e))).map((f) => f.seq)).toEqual([1, 2, 3, 4]);
		await run(
			store.append([
				{
					entityId: e,
					facts: [{ type: "answer_B_recorded", answer: "b2" }],
					after: 4,
				},
			]),
		);
		expect(await run(rebuild(store, e, apply, initial))).toEqual({
			a: "a1",
			b: "b2",
			facts: 2,
		});
		await run(rewind(store, e, 2));
		const raw = await run(store.load(e));
		expect(show(raw)).toEqual([
			"1:answer_A_recorded",
			"2:answer_B_recorded",
			"3:answer_A_recorded",
			"4:rewound",
			"5:answer_B_recorded",
			"6:rewound",
		]);
		expect(visible(raw).map((f) => f.seq)).toEqual([1]);
		expect(await run(rebuild(store, e, apply, initial))).toEqual({
			a: "a1",
			b: null,
			facts: 1,
		});
	});

	it("a flow rewound past B re-runs B only, and its ticket holds one fact per step", async () => {
		const store = memoryStore({ clock: ticking() });
		const log: Array<string> = [];
		await run(
			runFlow(
				ticketFlow({
					answerA: answering(log, "A", "a"),
					answerB: answering(log, "B", "b"),
					wait: 0,
				}),
				{ store, id: FLOW, input: ticket, worker: "w0" },
			),
		);
		expect(show(await run(store.load(FLOW)))).toEqual([
			"1:flow_started",
			"2:step_started A",
			"3:step_completed A",
			"4:wait_started",
			"5:wait_ended",
			"6:step_started B",
			"7:step_completed B",
			"8:flow_completed",
		]);
		const written = await run(rewind(store, FLOW, 5));
		expect(written.map((f) => [f.entityId, f.seq, f.payload])).toEqual([
			[FLOW, 9, { type: "rewound", to: 5 }],
			["ticket-1", 3, { type: "rewound", to: 1 }],
		]);
		const out = await run(
			runFlow(
				ticketFlow({
					answerA: never("A"),
					answerB: answering(log, "B", "b2"),
					wait: 0,
				}),
				{ store, id: FLOW, input: ticket, worker: "w1" },
			),
		);
		expect(out).toBe("a+b2");
		expect(log).toEqual(["call A", "call B", "call B"]);
		expect(show(visible(await run(store.load(FLOW))))).toEqual([
			"1:flow_started",
			"2:step_started A",
			"3:step_completed A",
			"4:wait_started",
			"5:wait_ended",
			"10:step_started B",
			"11:step_completed B",
			"12:flow_completed",
		]);
		expect(await run(rebuild(store, "ticket-1", apply, initial))).toEqual({
			a: "a",
			b: "b2",
			facts: 2,
		});
		expect(
			await run(
				replay(
					ticketFlow({ answerA: never("A"), answerB: never("B"), wait: 0 }),
					{ store, id: FLOW },
				),
			),
		).toEqual({ id: FLOW, divergence: undefined });
	});

	it("a rewind of a flow to before its flow_started is refused", async () => {
		const store = memoryStore({ clock: ticking() });
		await run(
			store.append([
				{
					entityId: FLOW,
					facts: [
						{
							type: "flow_started",
							flow: "ticket",
							input: ticket,
							version: "1",
						},
					],
				},
			]),
		);
		const exit = await run(Effect.exit(rewind(store, FLOW, 0)));
		expect(exit._tag).toBe("Failure");
		expect((await run(store.load(FLOW))).map((f) => f.kind)).toEqual([
			"flow_started",
		]);
	});

	it("a write landing between the rewind's read and its write fails the whole rewind StaleWrite and leaves no rewound fact", async () => {
		const store = memoryStore({ clock: ticking() });
		await run(
			runFlow(
				ticketFlow({
					answerA: answering([], "A", "a"),
					answerB: answering([], "B", "b"),
					wait: 0,
				}),
				{ store, id: FLOW, input: ticket, worker: "w0" },
			),
		);
		const racing: Store = {
			...store,
			append: (writes) =>
				store
					.append([{ entityId: "ticket-1", facts: [{ type: "squatter" }] }])
					.pipe(Effect.andThen(store.append(writes))),
		};
		const error = await run(Effect.flip(rewind(racing, FLOW, 4)));
		expect(error).toBeInstanceOf(StaleWrite);
		for (const id of [FLOW, "ticket-1"]) {
			expect(
				(await run(store.load(id))).filter((f) => f.kind === "rewound"),
			).toEqual([]);
		}
	});
});

describe("rebuildEqualsLive", () => {
	const ticketRun = async (
		fold?: (state: TicketState, fact: Fact) => TicketState,
	) => {
		const store = memoryStore({ clock: ticking() });
		const kept = live(store, "ticket-1", fold);
		await run(
			runFlow(
				ticketFlow({
					answerA: answering([], "A", "a"),
					answerB: answering([], "B", "b"),
					wait: 0,
				}),
				{ store: kept.store, id: FLOW, input: ticket, worker: "w0" },
			),
		);
		return { store, kept };
	};

	it("the rebuild from the store equals the state folded live as each append committed", async () => {
		const { store, kept } = await ticketRun();
		const checked = await run(
			rebuildEqualsLive(store, "ticket-1", apply, initial, kept.state()),
		);
		expect(checked).toEqual({
			equal: true,
			rebuilt: { a: "a", b: "b", facts: 2 },
			live: { a: "a", b: "b", facts: 2 },
		});
	});

	it("is unequal when the live fold skips answer_B_recorded", async () => {
		const { store, kept } = await ticketRun((state, fact) =>
			fact.kind === "answer_B_recorded" ? state : apply(state, fact),
		);
		expect(
			(
				await run(
					rebuildEqualsLive(store, "ticket-1", apply, initial, kept.state()),
				)
			).equal,
		).toBe(false);
	});

	it("is unequal when the live fold applies answer_B_recorded wrongly, the count of facts folded the same", async () => {
		const { store, kept } = await ticketRun((state, fact) =>
			fact.kind === "answer_B_recorded"
				? { ...state, a: String(fact.payload.answer), facts: state.facts + 1 }
				: apply(state, fact),
		);
		const checked = await run(
			rebuildEqualsLive(store, "ticket-1", apply, initial, kept.state()),
		);
		expect(checked.live.facts).toBe(checked.rebuilt.facts);
		expect(checked.equal).toBe(false);
	});

	it("is unequal when a ticket fact is appended around the live fold", async () => {
		const { store, kept } = await ticketRun();
		await run(
			store.append([
				{
					entityId: "ticket-1",
					facts: [{ type: "answer_A_recorded", answer: "x" }],
				},
			]),
		);
		expect(
			(
				await run(
					rebuildEqualsLive(store, "ticket-1", apply, initial, kept.state()),
				)
			).equal,
		).toBe(false);
	});
});

describe("readFact", () => {
	const facts = Schema.Union([
		Schema.Struct({ type: Schema.Literal("Made"), id: Schema.String }),
	]);
	const stored = (
		seq: number,
		payload: { type: string; [key: string]: unknown },
	) => ({ entityId: "e", seq, kind: payload.type, payload, version: 1 });
	const first = { versions: {}, upcast: {} };

	it("another kind is passed over, the module's kind parsed, and one of its kind that does not parse throws FactUnreadable naming the entity, the seq, the kind, the version and the issue", () => {
		expect(
			readFact(stored(1, { type: "Elsewhere" }), facts, first),
		).toBeUndefined();
		expect(
			readFact(stored(2, { type: "Made", id: "x" }), facts, first),
		).toEqual({
			type: "Made",
			id: "x",
		});
		expect(() => readFact(stored(3, { type: "Made" }), facts, first)).toThrow(
			new FactUnreadable({
				entityId: "e",
				seq: 3,
				kind: "Made",
				version: 1,
				issues: "id: Missing key",
				unquoted: "the field id",
				next: "give the module's facts.ts a shape that reads it: a changed shape bumps Made's version in versions and adds upcast[\"Made@1\"]",
			}),
		);
		expect(() => readFact(stored(3, { type: "Made" }), facts, first)).toThrow(
			"fact 3 of e, a Made, does not parse at version 1: id: Missing key; next: give the module's facts.ts a shape that reads it: a changed shape bumps Made's version in versions and adds upcast[\"Made@1\"]",
		);
	});

	it("an unreadable fact's message names where and what, and repeats no value of its payload", () => {
		const message = (payload: { type: string; [key: string]: unknown }) => {
			try {
				readFact(stored(4, payload), facts, first);
			} catch (error) {
				return error instanceof FactUnreadable ? error.message : String(error);
			}
			return "read";
		};
		const wrong = message({ type: "Made", id: 90210 });
		expect(wrong).toContain("id: Expected string");
		expect(wrong).not.toContain("90210");
		const held = message({ type: "Made", id: { secret: "hunter2-value" } });
		expect(held).not.toContain("hunter2");
		const packed = Schema.Union([
			Schema.Struct({ type: Schema.Literal("Made"), id: Schema.String }),
			Schema.Struct({
				type: Schema.Literal("Packed"),
				encoding: Schema.Literal("f16"),
				dims: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
			}),
		]);
		expect(() =>
			readFact(
				stored(5, { type: "Packed", encoding: "f32", dims: 0 }),
				packed,
				first,
			),
		).toThrow(
			'fact 5 of e, a Packed, does not parse at version 1: encoding: Expected "f16"; dims: Expected a value greater than or equal to 1; next:',
		);
	});

	it("the rebuild-equals-live check over a fold reading by readFact fails on the fact, naming its seq, where a fold skipping it passes on both sides", async () => {
		const store = memoryStore();
		await run(
			store.append([
				{ entityId: "e", facts: [{ type: "Made", id: "x" }, { type: "Made" }] },
			]),
		);
		const skipping = (state: string | null, fact: Fact) => {
			const parsed = Schema.decodeUnknownResult(facts)(fact.payload);
			return parsed._tag === "Success" ? parsed.success.id : state;
		};
		expect(
			(await run(rebuildEqualsLive(store, "e", skipping, null, "x"))).equal,
		).toBe(true);
		const reading = (state: string | null, fact: Fact) => {
			const read = readFact(fact, facts, first);
			return read === undefined ? state : read.id;
		};
		await expect(
			run(rebuildEqualsLive(store, "e", reading, null, "x")),
		).rejects.toThrow(
			new FactUnreadable({
				entityId: "e",
				seq: 2,
				kind: "Made",
				version: 1,
				issues: "id: Missing key",
				unquoted: "the field id",
				next: "give the module's facts.ts a shape that reads it: a changed shape bumps Made's version in versions and adds upcast[\"Made@1\"]",
			}),
		);
	});

	const chain = {
		versions: { Made: 3 },
		upcast: {
			"Made@1": (old: { type: "Made"; name: string }) => ({
				type: "Made",
				label: old.name,
			}),
			"Made@2": (old: { type: "Made"; label: string }) => ({
				type: "Made",
				id: old.label,
			}),
		},
	};
	const at = (
		seq: number,
		version: number,
		payload: { type: string; [key: string]: unknown },
	) => ({ ...stored(seq, payload), version });

	it("a fact is read from its version to its kind's current one through each upcaster in turn; one at the current version, or of another kind, is read as before; a kind absent from versions is at 1; a key the kind does not hold is dropped", () => {
		expect(
			readFact(at(1, 1, { type: "Made", name: "x" }), facts, chain),
		).toEqual({ type: "Made", id: "x" });
		expect(
			readFact(at(2, 2, { type: "Made", label: "y" }), facts, chain),
		).toEqual({ type: "Made", id: "y" });
		expect(readFact(at(3, 3, { type: "Made", id: "z" }), facts, chain)).toEqual(
			{ type: "Made", id: "z" },
		);
		expect(readFact(at(4, 1, { type: "Made", id: "w" }), facts, first)).toEqual(
			{ type: "Made", id: "w" },
		);
		expect(
			readFact(at(6, 1, { type: "Made", id: "v", dropped: 1 }), facts, first),
		).toEqual({ type: "Made", id: "v" });
		expect(
			readFact(at(5, 1, { type: "Elsewhere" }), facts, chain),
		).toBeUndefined();
	});

	it("a chain with a gap fails FactUnreadable naming the fact's seq, kind and version and the upcaster missing; a parse at version 1 below the current names its upcasters", () => {
		const gap = {
			versions: { Made: 3 },
			upcast: { "Made@1": chain.upcast["Made@1"] },
		};
		expect(() =>
			readFact(at(1, 1, { type: "Made", name: "x" }), facts, gap),
		).toThrow(
			'fact 1 of e, a Made, does not parse at version 1: no upcaster Made@2 on the way to version 3; next: add upcast["Made@2"] to the module\'s facts.ts, reading a Made at version 2 as one at 3',
		);
		const losing = {
			versions: { Made: 2 },
			upcast: { "Made@1": () => ({ type: "Made" }) },
		};
		expect(() =>
			readFact(at(2, 1, { type: "Made", id: "x" }), facts, losing),
		).toThrow(
			"fact 2 of e, a Made, does not parse at version 1: id: Missing key; next: mend the module's facts.ts so its upcasters read version 1 as a Made its shape parses",
		);
	});

	it("a version above the kind's current one, an upcaster that throws, one that gives another kind, a version lost and a version 0 each fail FactUnreadable naming the version", () => {
		expect(() =>
			readFact(at(1, 4, { type: "Made", id: "x" }), facts, chain),
		).toThrow(
			"fact 1 of e, a Made, does not parse at version 4: the module's facts.ts reads Made at version 3; next: give the module's facts.ts version 4 of Made, or run the code that recorded it",
		);
		const throwing = {
			versions: { Made: 2 },
			upcast: {
				"Made@1": () => {
					throw new Error("no name");
				},
			},
		};
		expect(() => readFact(at(2, 1, { type: "Made" }), facts, throwing)).toThrow(
			'fact 2 of e, a Made, does not parse at version 1: upcast["Made@1"] threw: no name; next: mend upcast["Made@1"] in the module\'s facts.ts',
		);
		const renaming = {
			versions: { Made: 2 },
			upcast: { "Made@1": () => ({ type: "Built", id: "x" }) },
		};
		expect(() => readFact(at(3, 1, { type: "Made" }), facts, renaming)).toThrow(
			'fact 3 of e, a Made, does not parse at version 1: upcast["Made@1"] gave "Built", not a Made; next: mend upcast["Made@1"] in the module\'s facts.ts: an upcaster keeps its kind',
		);
		const lost = {
			...stored(4, { type: "Made", id: "x" }),
			version: undefined as unknown as number,
		};
		expect(() => readFact(lost, facts, chain)).toThrow(
			"fact 4 of e, a Made, does not parse at version undefined: its version is not a whole number of at least 1; next: read the facts table's version column with each fact (its default is 1)",
		);
		expect(() =>
			readFact(at(5, 0, { type: "Made", id: "x" }), facts, chain),
		).toThrow(
			"fact 5 of e, a Made, does not parse at version 0: its version is not a whole number of at least 1",
		);
	});
});
