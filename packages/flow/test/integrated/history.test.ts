import { Effect, Schema } from "effect";
import pg from "pg";
import { describe, expect, test } from "vitest";
import type {
	Fact,
	PostgresStore,
	StepAnswer,
	Store,
	Writes,
} from "../../src/index.js";
import {
	flow,
	memoryStore,
	now,
	openRequest,
	postgresStore,
	rebuild,
	rebuildEqualsLive,
	replay,
	replayJournal,
	requestAt,
	requestFlow,
	rewind,
	runFlow,
	StaleWrite,
	stage,
	step,
	userParty,
	visible,
} from "../../src/index.js";
import { withTestDatabase } from "../database.ts";
import { ticketFlow } from "../fixtures/flows/ticket.ts";
import type { TicketState } from "../fixtures/ticket-state.ts";
import { apply, initial } from "../fixtures/ticket-state.ts";

const FLOW = "f:ticket-1";
const TICKET = "ticket-1";
const ticket = { ticketId: TICKET };

const STEP_MS = 20;

const onPostgres = (
	use: (store: PostgresStore, url: string) => Effect.Effect<void, unknown>,
) =>
	withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					yield* use(store, url);
				}),
			),
		),
	);

const answering =
	(log: Array<string>, name: string, answer: string, also?: string) =>
	(ticketId: string): Effect.Effect<StepAnswer<string>, never, Writes> =>
		Effect.sleep(`${STEP_MS} millis`).pipe(
			Effect.andThen(
				Effect.gen(function* () {
					log.push(`call ${name}`);
					yield* stage({
						entityId: ticketId,
						facts: [{ type: `answer_${name.toLowerCase()}_recorded`, answer }],
					});
					for (const write of also === undefined
						? []
						: [
								{
									entityId: also,
									facts: [{ type: "noted", ticketId, step: name }],
								},
							])
						yield* stage(write);
					return { result: answer };
				}),
			),
		);

const never = (name: string) => (): Effect.Effect<StepAnswer<string>> =>
	Effect.die(new Error(`step ${name} ran`));

const ticketRun = (log: Array<string>, also?: string) =>
	ticketFlow({
		answerA: answering(log, "A", "answer-A", also),
		answerB: answering(log, "B", "answer-B", also),
		wait: 0,
	});

const replayer = ticketFlow({
	answerA: never("A"),
	answerB: never("B"),
	wait: 0,
});

const rowCount = (url: string) =>
	Effect.promise(async () => {
		const client = new pg.Client({ connectionString: url });
		await client.connect();
		try {
			return (await client.query("SELECT count(*)::int AS n FROM facts"))
				.rows[0]?.n as number;
		} finally {
			await client.end();
		}
	});

const show = (facts: ReadonlyArray<Fact>) =>
	facts.map(
		(f) =>
			`${f.seq}:${f.kind}${typeof f.payload.step === "string" ? ` ${f.payload.step}` : ""}`,
	);

const live = (
	store: Store,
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
							if (fact.entityId === TICKET) state = fold(state, fact);
						}
					}),
				),
			),
	};
	return { store: wrapped, state: () => state };
};

describe("time from the facts, and replay, on postgresStore", () => {
	test("now() reads the recorded_at of the journal fact the body passed; a replay reads the same instants, and writes nothing", async () => {
		await onPostgres((store, url) =>
			Effect.gen(function* () {
				const timed = flow(
					"timed",
					() =>
						Effect.gen(function* () {
							const t0 = yield* now();
							yield* step(
								"A",
								Effect.sleep(`${STEP_MS} millis`).pipe(
									Effect.as({ result: "a" }),
								),
							);
							const t1 = yield* now();
							yield* step(
								"B",
								Effect.sleep(`${STEP_MS} millis`).pipe(
									Effect.as({ result: "b" }),
								),
							);
							const t2 = yield* now();
							return { t0, t1, t2 };
						}),
					{ version: "1", input: Schema.Struct({}) },
				);
				const id = "f:timed";
				const first = yield* runFlow(timed, {
					store,
					id,
					input: {},
					worker: "w0",
				});
				const at = (yield* store.load(id)).map((f) => f.recordedAt.getTime());
				expect(new Set(at).size).toBe(6);
				expect(first).toEqual({ t0: at[0], t1: at[2], t2: at[4] });
				const before = yield* rowCount(url);
				expect(yield* replay(timed, { store, id })).toEqual({
					id,
					divergence: undefined,
				});
				expect(yield* rowCount(url)).toBe(before);
			}),
		);
	});

	test("a step added by a flag on replay is the divergence, and the facts table's row count is unchanged", async () => {
		await onPostgres((store, url) =>
			Effect.gen(function* () {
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
				const id = "f:flaky";
				yield* runFlow(flaky, { store, id, input: {}, worker: "w0" });
				const before = yield* rowCount(url);
				flag = true;
				expect((yield* replay(flaky, { store, id })).divergence).toBe(
					"step X: the journal holds step B here",
				);
				expect(yield* rowCount(url)).toBe(before);
			}),
		);
	});
});

const twoSteps = flow(
	"two",
	() =>
		Effect.gen(function* () {
			yield* step(
				"A",
				Effect.gen(function* () {
					yield* stage({ entityId: "x", facts: [{ type: "XCreated" }] });
					return { result: 1 };
				}),
			);
			yield* step(
				"B",
				Effect.gen(function* () {
					yield* stage({ entityId: "x", facts: [{ type: "XChanged" }] });
					return { result: 2 };
				}),
			);
		}),
	{ version: "1", input: Schema.Struct({}) },
);

describe("fork on postgresStore", () => {
	test("step_completed.from on Postgres: each step names the first seq its append landed on x", async () => {
		await onPostgres((store) =>
			Effect.gen(function* () {
				yield* runFlow(twoSteps, {
					store,
					id: "f:two",
					input: {},
					worker: "w0",
				});
				const done = (yield* store.load("f:two")).filter(
					(f) => f.kind === "step_completed",
				);
				expect(done.map((f) => f.payload.from)).toEqual([{ x: 1 }, { x: 2 }]);
			}),
		);
	});

	test("a fork at A's step_completed, B's write on x forced to that fact's recorded_at, copies x below B's from; a fork at B's, no later step, copies x whole", async () => {
		await onPostgres((store) =>
			Effect.gen(function* () {
				yield* runFlow(twoSteps, {
					store,
					id: "f:two",
					input: {},
					worker: "w0",
				});
				const done = (yield* store.load("f:two")).filter(
					(f) => f.kind === "step_completed",
				);
				const [a, b] = done.map((f) => f.seq);
				if (a === undefined || b === undefined) throw new Error("two steps");
				yield* store.sql`UPDATE facts SET recorded_at = (SELECT recorded_at FROM facts
					WHERE entity_id = 'f:two' AND seq = ${a}::int4)
					WHERE entity_id = 'x' AND seq = 2`;
				yield* store.fork("f:two", a, "f1");
				expect((yield* store.load("x~f1")).map((f) => [f.seq, f.kind])).toEqual(
					[[1, "XCreated"]],
				);
				expect(
					(yield* store.load("f:two~f1"))
						.filter((f) => f.kind === "step_completed")
						.map((f) => f.payload.from),
				).toEqual([{ "x~f1": 1 }]);
				yield* store.fork("f:two", b, "f2");
				expect((yield* store.load("x~f2")).map((f) => f.seq)).toEqual([1, 2]);
			}),
		);
	});

	test("a fork at a point: the flow's facts and its steps' entities' up to it, ids rewritten in every payload, times kept; it resumes from its last recorded step; the original's rows are unchanged", async () => {
		await onPostgres((store, url) =>
			Effect.gen(function* () {
				const log: Array<string> = [];
				yield* runFlow(ticketRun(log, "audit-1"), {
					store,
					id: FLOW,
					input: ticket,
					worker: "w0",
				});
				const original = {
					flow: yield* store.load(FLOW),
					ticket: yield* store.load(TICKET),
					audit: yield* store.load("audit-1"),
				};
				const rows = yield* rowCount(url);
				const forked = yield* store.fork(FLOW, 3, "f1");
				expect(forked).toEqual({
					id: "f:ticket-1~f1",
					entities: ["ticket-1~f1", "audit-1~f1"],
				});
				const copy = {
					flow: yield* store.load(forked.id),
					ticket: yield* store.load("ticket-1~f1"),
					audit: yield* store.load("audit-1~f1"),
				};
				expect(yield* rowCount(url)).toBe(rows + 5);
				const same = (a: ReadonlyArray<Fact>, b: ReadonlyArray<Fact>) =>
					expect(a.map((f) => [f.seq, f.kind, f.recordedAt.getTime()])).toEqual(
						b.map((f) => [f.seq, f.kind, f.recordedAt.getTime()]),
					);
				same(copy.flow, original.flow.slice(0, 3));
				same(copy.ticket, original.ticket.slice(0, 1));
				same(copy.audit, original.audit.slice(0, 1));
				expect(copy.flow.map((f) => f.payload)).toEqual([
					{
						type: "flow_started",
						flow: "ticket",
						input: { ticketId: "ticket-1~f1" },
						version: "1",
					},
					{ type: "step_started", step: "A", worker: "w0" },
					{
						type: "step_completed",
						step: "A",
						result: "answer-A",
						worker: "w0",
						entities: ["ticket-1~f1", "audit-1~f1"],
						from: { "ticket-1~f1": 1, "audit-1~f1": 1 },
					},
				]);
				expect(copy.audit.map((f) => f.payload)).toEqual([
					{ type: "noted", ticketId: "ticket-1~f1", step: "A" },
				]);
				const resumed: Array<string> = [];
				const out = yield* runFlow(
					ticketFlow({
						answerA: never("A"),
						answerB: answering(resumed, "B", "answer-B2", "audit-1~f1"),
						wait: 0,
					}),
					{ store, id: forked.id, input: ticket, worker: "w1" },
				);
				expect(out).toBe("answer-A+answer-B2");
				expect(resumed).toEqual(["call B"]);
				expect(show(yield* store.load(forked.id))).toEqual([
					"1:flow_started",
					"2:step_started A",
					"3:step_completed A",
					"4:wait_started",
					"5:wait_ended",
					"6:step_started B",
					"7:step_completed B",
					"8:flow_completed",
				]);
				expect(
					(yield* store.load("ticket-1~f1")).map((f) => f.payload),
				).toEqual([
					{ type: "answer_a_recorded", answer: "answer-A" },
					{ type: "answer_b_recorded", answer: "answer-B2" },
				]);
				expect(yield* store.load(FLOW)).toEqual(original.flow);
				expect(yield* store.load(TICKET)).toEqual(original.ticket);
				expect(yield* store.load("audit-1")).toEqual(original.audit);
				expect(yield* replayJournal(store, forked.id, [replayer])).toEqual({
					id: forked.id,
					divergence: undefined,
				});
			}),
		);
	});

	test("a fork whose ticket is already taken is refused StaleWrite, naming it, and leaves no row of the fork", async () => {
		await onPostgres((store, url) =>
			Effect.gen(function* () {
				yield* runFlow(ticketRun([]), {
					store,
					id: FLOW,
					input: ticket,
					worker: "w0",
				});
				yield* store.append([
					{ entityId: "ticket-1~f1", facts: [{ type: "squatter" }] },
				]);
				const rows = yield* rowCount(url);
				const error = yield* Effect.flip(store.fork(FLOW, 3, "f1"));
				expect(error).toBeInstanceOf(StaleWrite);
				expect(error).toMatchObject({ entityId: "ticket-1~f1", seq: 1 });
				expect(yield* store.load("f:ticket-1~f1")).toEqual([]);
				expect(yield* rowCount(url)).toBe(rows);
			}),
		);
	});
});

describe("rewind on postgresStore", () => {
	test("a flow rewound past B reads back as the state at the point, re-runs B only, its ticket holding one fact per step; nested rewinds read the visible facts at or below the point", async () => {
		await onPostgres((store) =>
			Effect.gen(function* () {
				const log: Array<string> = [];
				yield* runFlow(ticketRun(log), {
					store,
					id: FLOW,
					input: ticket,
					worker: "w0",
				});
				const written = yield* rewind(store, FLOW, 5);
				expect(written.map((f) => [f.entityId, f.seq, f.payload])).toEqual([
					[FLOW, 9, { type: "rewound", to: 5 }],
					[TICKET, 3, { type: "rewound", to: 1 }],
				]);
				expect(yield* rebuild(store, TICKET, apply, initial)).toEqual({
					a: "answer-A",
					b: null,
					facts: 1,
				});
				const out = yield* runFlow(
					ticketFlow({
						answerA: never("A"),
						answerB: answering(log, "B", "answer-B2"),
						wait: 0,
					}),
					{ store, id: FLOW, input: ticket, worker: "w1" },
				);
				expect(out).toBe("answer-A+answer-B2");
				expect(log).toEqual(["call A", "call B", "call B"]);
				expect(yield* rebuild(store, TICKET, apply, initial)).toEqual({
					a: "answer-A",
					b: "answer-B2",
					facts: 2,
				});
				expect(show(visible(yield* store.load(FLOW)))).toEqual([
					"1:flow_started",
					"2:step_started A",
					"3:step_completed A",
					"4:wait_started",
					"5:wait_ended",
					"10:step_started B",
					"11:step_completed B",
					"12:flow_completed",
				]);
				expect(yield* replayJournal(store, FLOW, [replayer])).toEqual({
					id: FLOW,
					divergence: undefined,
				});
				yield* rewind(store, FLOW, 1);
				yield* rewind(store, FLOW, 2);
				expect(show(visible(yield* store.load(FLOW)))).toEqual([
					"1:flow_started",
				]);
				expect(yield* rebuild(store, TICKET, apply, initial)).toEqual(initial);
			}),
		);
	});

	test("a rewind is one fenced append: a write landing on the ticket between its read and its write fails it StaleWrite, and neither the flow nor the ticket holds a rewound fact", async () => {
		await onPostgres((store) =>
			Effect.gen(function* () {
				yield* runFlow(ticketRun([]), {
					store,
					id: FLOW,
					input: ticket,
					worker: "w0",
				});
				const racing: Store = {
					...store,
					append: (writes) =>
						store
							.append([{ entityId: TICKET, facts: [{ type: "squatter" }] }])
							.pipe(Effect.andThen(store.append(writes))),
				};
				const error = yield* Effect.flip(rewind(racing, FLOW, 4));
				expect(error).toBeInstanceOf(StaleWrite);
				for (const id of [FLOW, TICKET]) {
					expect(
						(yield* store.load(id)).filter((f) => f.kind === "rewound"),
					).toEqual([]);
				}
			}),
		);
	});
});

describe("rebuildEqualsLive on postgresStore", () => {
	const runChecked = (
		fold: ((state: TicketState, fact: Fact) => TicketState) | undefined,
		around: boolean,
	) => {
		let out:
			| { equal: boolean; rebuilt: TicketState; live: TicketState }
			| undefined;
		return onPostgres((store) =>
			Effect.gen(function* () {
				const kept = live(store, fold);
				yield* runFlow(ticketRun([]), {
					store: kept.store,
					id: FLOW,
					input: ticket,
					worker: "w0",
				});
				if (around) {
					yield* store.append([
						{
							entityId: TICKET,
							facts: [{ type: "answer_a_recorded", answer: "outside" }],
						},
					]);
				}
				out = yield* rebuildEqualsLive(
					store,
					TICKET,
					apply,
					initial,
					kept.state(),
				);
			}),
		).then(() => {
			if (out === undefined) throw new Error("no check ran");
			return out;
		});
	};

	test("the rebuild from the store equals the state folded live as each append committed", async () => {
		expect(await runChecked(undefined, false)).toEqual({
			equal: true,
			rebuilt: { a: "answer-A", b: "answer-B", facts: 2 },
			live: { a: "answer-A", b: "answer-B", facts: 2 },
		});
	});

	test("unequal when the live fold skips answer_b_recorded", async () => {
		const out = await runChecked(
			(state, fact) =>
				fact.kind === "answer_b_recorded" ? state : apply(state, fact),
			false,
		);
		expect(out.equal).toBe(false);
	});

	test("unequal when the live fold applies answer_b_recorded wrongly, the count folded the same", async () => {
		const out = await runChecked(
			(state, fact) =>
				fact.kind === "answer_b_recorded"
					? { ...state, a: String(fact.payload.answer), facts: state.facts + 1 }
					: apply(state, fact),
			false,
		);
		expect(out.live.facts).toBe(out.rebuilt.facts);
		expect(out.equal).toBe(false);
	});

	test("unequal when a ticket fact is appended around the live fold", async () => {
		const out = await runChecked(undefined, true);
		expect(out.equal).toBe(false);
	});
});

describe("a fork of a flow that opened a request", () => {
	const asking = flow(
		"F.ask",
		() =>
			Effect.asVoid(
				step(
					"s",
					openRequest({
						call: { name: "amend", input: { id: "n" } },
						for: userParty("ada"),
						may: [userParty("bob")],
						notify: [userParty("bob")],
						why: "ada asked",
					}),
				),
			),
		{ version: "1", input: Schema.Struct({}) },
	);
	const forkOf = (store: Store) =>
		Effect.gen(function* () {
			yield* runFlow(asking, {
				store,
				id: "f:ask",
				input: {},
				worker: "w0",
			});
			const forked = yield* store.fork("f:ask", 3, "f1");
			const request = requestAt("f:ask~f1", "s");
			return {
				forked,
				named: (yield* store.load("f:ask~f1")).find(
					(fact) => fact.kind === "step_completed",
				)?.payload.entities,
				request: (yield* store.load(request)).map((fact) => fact.kind),
				flow: requestFlow(request),
				recorded: (yield* store.load(requestAt("f:ask", "s"))).map(
					(fact) => fact.kind,
				),
			};
		});

	test("both stores copy it to the fork's own request, request:<fork id>/<step>, its flow the fork's, the recorded one as its end left it", async () => {
		const memory = await Effect.runPromise(forkOf(memoryStore()));
		const seen: Array<unknown> = [];
		await onPostgres((store) =>
			Effect.map(forkOf(store), (read) => {
				seen.push(read);
			}),
		);
		expect(memory).toEqual({
			forked: {
				id: "f:ask~f1",
				entities: [requestAt("f:ask~f1", "s"), "user:bob/inbox~f1"],
			},
			named: [requestAt("f:ask~f1", "s"), "user:bob/inbox~f1"],
			request: ["request_opened", "request_notified"],
			flow: "f:ask~f1",
			recorded: ["request_opened", "request_notified", "request_withdrawn"],
		});
		expect(seen).toEqual([memory]);
	});
});
