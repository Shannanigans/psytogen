import { isWaitAnswer } from "@psytogen/mapper";
import { Cause, Duration, Effect, Exit, Fiber, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { person, sentBy } from "../test/fixtures/callers.ts";
import { cellOf } from "../test/fixtures/cells.ts";
import { startedUnder } from "../test/fixtures/children.ts";
import { ticketFlow } from "../test/fixtures/flows/ticket.ts";
import type { ApprovalSteps } from "../test/fixtures/flows/waits.ts";
import {
	approvalFlow,
	conversationFlow,
	guardedFlow,
	retriedFlow,
} from "../test/fixtures/flows/waits.ts";
import type { Caller, Engine } from "./door.js";
import { FlowContext, provideCaller, stage } from "./door.js";
import type {
	ChildEnd,
	Flow,
	GuardAnswer,
	StepAnswer,
	WaitEnd,
} from "./flow.js";
import {
	continueAs,
	endFlow,
	FlowEnded,
	FlowFailed,
	flow,
	GuardRefused,
	guard,
	holderOf,
	KeyReused,
	LeftBehind,
	NoSuchFlow,
	NoSuchWait,
	NotAdmitted,
	pass,
	pause,
	ReservedWait,
	replay,
	reportTo,
	runFlow,
	StepFailed,
	StepTimedOut,
	signal,
	signalStaged,
	started,
	step,
	UnlistedWait,
	WaitForked,
	Waiting,
	WaitsOverlap,
	wait,
	waitFor,
} from "./flow.js";
import { childOf, endedSignal, inboxOf, type PartyId, threadOf } from "./id.js";
import { memoryStore } from "./memory.js";
import { failureFacts, mistakeIn, runnable, startFlow } from "./runner.js";
import type { Fixed } from "./separators.js";
import type { Fact, Store } from "./store.js";
import { rewind, visible } from "./store.js";
import { traceOf } from "./trace.js";

const run = <A, E>(effect: Effect.Effect<A, E, Caller>) =>
	Effect.runPromise(effect.pipe(sentBy()));

const failing = <A, E>(effect: Effect.Effect<A, E, Caller>) =>
	Effect.runPromise(Effect.flip(effect).pipe(sentBy()));

const stray = (store: Store, id: string, name: string, payload: unknown) =>
	Effect.map(
		store.append([
			{
				entityId: inboxOf(id),
				facts: [{ type: "message_received", name, payload }],
			},
		]),
		([fact]) => fact as Fact,
	);

const kinds = (facts: ReadonlyArray<Fact>) => facts.map((fact) => fact.kind);
const endOf = (child: string, end: ChildEnd) => ({
	type: "message_received",
	name: endedSignal(child),
	payload: end,
	from: `flow:${child}`,
});
const of = (facts: ReadonlyArray<Fact>, kind: string) =>
	facts.filter((fact) => fact.kind === kind).map((fact) => fact.payload);

const approvalSteps = (log: Array<string>): ApprovalSteps<never> => ({
	answerA: (ticketId) =>
		Effect.gen(function* () {
			log.push("call A");
			yield* stage({
				entityId: ticketId,
				facts: [{ type: "answer_a_recorded", answer: "a" }],
			});
			return { result: "a" };
		}),
	answerB: (_ticketId, approved) =>
		Effect.sync(() => {
			log.push("call B");
			return { result: `b:${JSON.stringify(approved)}` };
		}),
});

const dying: ApprovalSteps<never> = {
	answerA: () => Effect.die(new Error("the replay ran step A")),
	answerB: () => Effect.die(new Error("the replay ran step B")),
};

const flakyEffect = (
	calls: { n: number },
	failures: number,
): Effect.Effect<StepAnswer<string>, string> =>
	Effect.suspend(() => {
		calls.n += 1;
		return calls.n <= failures
			? Effect.fail(`boom ${calls.n}`)
			: Effect.succeed({ result: "ok" });
	});

interface Scenario {
	readonly store: Store;
	readonly id: string;
	readonly replayer: Flow<never, unknown, unknown>;
}

const options = (store: Store, id: string, worker = "w0") => ({
	store,
	id,
	input: { ticketId: `ticket:${id}` },
	worker,
});

const begun = (
	store: Store,
	definition: Flow<never, unknown, unknown>,
	id: string,
	input: unknown,
) =>
	run(
		startFlow(store, {
			flow: definition,
			id,
			input: input as never,
		}),
	);

const u1 = async () => {
	const store = memoryStore();
	const id = "f:u1";
	const log: Array<string> = [];
	const definition = approvalFlow(approvalSteps(log));
	const first = await failing(runFlow(definition, options(store, id)));
	const paused = await run(store.load(id));
	const sent = await run(
		signal(store, definition, id, "approval", { ok: true }),
	);
	const result = await run(runFlow(definition, options(store, id, "w1")));
	const rows = await run(store.load(id));
	const replayer = approvalFlow(dying) as Flow<never, unknown, unknown>;
	return { store, id, replayer, log, first, paused, sent, result, rows };
};

const u2 = async () => {
	const store = memoryStore();
	const id = "f:u2";
	const log: Array<string> = [];
	const definition = approvalFlow(approvalSteps(log));
	await begun(store, definition, id, options(store, id).input);
	const sent = await run(signal(store, definition, id, "approval", "early"));
	const result = await run(runFlow(definition, options(store, id)));
	const rows = await run(store.load(id));
	const replayer = approvalFlow(dying) as Flow<never, unknown, unknown>;
	return { store, id, replayer, log, sent, result, rows };
};

const u3 = async () => {
	const done = await u2();
	const { store, id } = done;
	const before = await run(store.load(id));
	const second = await failing(
		signal(store, done.replayer, id, "approval", "late"),
	);
	const other = await run(stray(store, id, "other", "stray"));
	const rerun = await run(
		runFlow(approvalFlow(approvalSteps(done.log)), options(store, id)),
	);
	const after = await run(store.load(id));
	const inbox = await run(store.load(inboxOf(id)));
	return { ...done, before, second, other, rerun, after, inbox };
};

const guardedSteps = (
	calls: { check: number; after: number },
	answer: GuardAnswer,
) => ({
	check: Effect.sync(() => {
		calls.check += 1;
		return answer;
	}),
	after: Effect.sync(() => {
		calls.after += 1;
		return { result: "b" };
	}),
});

const guardedReplayer = guardedFlow({
	check: Effect.die(new Error("the replay ran the check")),
	after: Effect.die(new Error("the replay ran step B")),
}) as Flow<never, unknown, unknown>;

const u4 = async () => {
	const store = memoryStore();
	const id = "f:u4";
	const calls = { check: 0, after: 0 };
	const result = await run(
		runFlow(guardedFlow(guardedSteps(calls, pass)), options(store, id)),
	);
	const rows = await run(store.load(id));
	return { store, id, replayer: guardedReplayer, calls, result, rows };
};

const guardPaused = async (id: string, verdict: unknown) => {
	const store = memoryStore();
	const calls = { check: 0, after: 0 };
	const definition = guardedFlow(guardedSteps(calls, pause("needs a look")));
	const first = await failing(runFlow(definition, options(store, id)));
	const paused = await run(store.load(id));
	const sent = await run(signal(store, definition, id, "review", verdict));
	const second = await run(
		Effect.result(runFlow(definition, options(store, id, "w1"))),
	);
	const rows = await run(store.load(id));
	return {
		store,
		id,
		replayer: guardedReplayer,
		calls,
		definition,
		first,
		paused,
		sent,
		second,
		rows,
	};
};
const u5 = () => guardPaused("f:u5", { pass: true });
const u6 = () => guardPaused("f:u6", { pass: false, reason: "not this one" });

const retriedReplayer = retriedFlow({
	flaky: Effect.die(new Error("the replay ran the flaky step")),
	attempts: 3,
}) as Flow<never, unknown, unknown>;

const u7 = async () => {
	const store = memoryStore();
	const id = "f:u7";
	const calls = { n: 0 };
	const definition = retriedFlow({
		flaky: flakyEffect(calls, 2),
		attempts: 3,
	});
	const first = await failing(runFlow(definition, options(store, id)));
	const paused = await run(store.load(id));
	const callsAtPause = calls.n;
	await run(signal(store, definition, id, "approval", "yes"));
	const result = await run(runFlow(definition, options(store, id, "w1")));
	const rows = await run(store.load(id));
	return {
		store,
		id,
		replayer: retriedReplayer,
		calls,
		callsAtPause,
		first,
		paused,
		result,
		rows,
	};
};

const u8 = async (held = false) => {
	const store = memoryStore();
	const id = held ? "f:u8-held" : "f:u8";
	const calls = { n: 0 };
	const definition = retriedFlow({
		flaky: flakyEffect(calls, 99),
		attempts: 3,
		final: held ? undefined : true,
	});
	const first = await failing(runFlow(definition, options(store, id)));
	const rows = await run(store.load(id));
	const again = await failing(runFlow(definition, options(store, id, "w1")));
	const rerun = await run(store.load(id));
	return {
		store,
		id,
		replayer: retriedReplayer,
		calls,
		definition,
		first,
		rows,
		again,
		rerun,
	};
};

describe("recorded waits: waitFor and signal", () => {
	it("a flow paused on waitFor fails Waiting with its wait_started{kind: signal}; after the signal the next run returns the payload from wait_ended{signal: 1}; A ran once", async () => {
		const u = await u1();
		expect(u.first).toBeInstanceOf(Waiting);
		expect(u.first).toMatchObject({ id: u.id, name: "approval" });
		expect(kinds(u.paused)).toEqual([
			"flow_started",
			"step_started",
			"step_completed",
			"wait_started",
		]);
		expect(u.paused[3]?.payload).toEqual({
			type: "wait_started",
			name: "approval",
			kind: "signal",
			worker: "w0",
		});
		expect(u.sent).toMatchObject({
			entityId: "f:u1/inbox",
			seq: 1,
			kind: "message_received",
			payload: {
				type: "message_received",
				name: "approval",
				payload: { ok: true },
			},
		});
		expect(u.result).toEqual({
			a: "a",
			b: 'b:{"ok":true}',
			approved: { ok: true },
		});
		expect(kinds(u.rows)).toEqual([
			"flow_started",
			"step_started",
			"step_completed",
			"wait_started",
			"wait_ended",
			"step_started",
			"step_completed",
			"flow_completed",
		]);
		expect(of(u.rows, "wait_ended")).toEqual([
			{
				type: "wait_ended",
				name: "approval",
				signal: 1,
				payload: { ok: true },
				worker: "w1",
			},
		]);
		expect(u.log).toEqual(["call A", "call B"]);
		expect(of(u.rows, "message_received")).toEqual([]);
	});

	it("a signal sent before the first run is consumed when the wait opens", async () => {
		const u = await u2();
		expect(u.sent.seq).toBe(1);
		expect(u.result).toEqual({
			a: "a",
			b: 'b:"early"',
			approved: "early",
		});
		expect(kinds(u.rows)).toEqual([
			"flow_started",
			"step_started",
			"step_completed",
			"wait_started",
			"wait_ended",
			"step_started",
			"step_completed",
			"flow_completed",
		]);
		expect(of(u.rows, "wait_ended")).toEqual([
			{
				type: "wait_ended",
				name: "approval",
				signal: 1,
				payload: "early",
				worker: "w0",
			},
		]);
		expect(u.log).toEqual(["call A", "call B"]);
	});

	it("after completion a second approval is refused FlowEnded { end: completed }, appending nothing; a signal named other written by hand lands in the inbox at seq 2, no wait_ended names it, and the flow's rows are unchanged", async () => {
		const u = await u3();
		expect(u.second).toBeInstanceOf(FlowEnded);
		expect(u.second).toMatchObject({
			id: u.id,
			flow: "approval",
			end: "completed",
		});
		expect(u.other.seq).toBe(2);
		expect(u.inbox.map((fact) => [fact.seq, fact.payload.name])).toEqual([
			[1, "approval"],
			[2, "other"],
		]);
		expect(u.after).toEqual(u.before);
		expect(u.rerun).toEqual(u.result);
		const consumed = of(u.after, "wait_ended").map((ended) => ended.signal);
		expect(consumed).toEqual([1]);
		expect(
			u.inbox
				.filter((fact) => !consumed.includes(fact.seq))
				.map((fact) => fact.seq),
		).toEqual([2]);
		expect(u.log).toEqual(["call A", "call B"]);
	});
});

describe("the guardrail: guard, pass and pause", () => {
	it("a guard that passes writes no wait; its check's answer is journalled as a step", async () => {
		const u = await u4();
		expect(u.result).toBe("b");
		expect(kinds(u.rows)).toEqual([
			"flow_started",
			"step_started",
			"step_completed",
			"step_started",
			"step_completed",
			"flow_completed",
		]);
		expect(u.rows[2]?.payload).toMatchObject({
			type: "step_completed",
			step: "review",
			result: { pass: true },
		});
		expect(of(u.rows, "wait_started")).toEqual([]);
		expect(u.calls).toEqual({ check: 1, after: 1 });
	});

	it("a guard that pauses records its reason and suspends; a passing signal resumes it; the check ran once", async () => {
		const u = await u5();
		expect(u.first).toBeInstanceOf(Waiting);
		expect(u.first).toMatchObject({ id: u.id, name: "review" });
		expect(u.paused.at(-1)?.payload).toEqual({
			type: "wait_started",
			name: "review",
			kind: "guard",
			reason: "needs a look",
			worker: "w0",
		});
		expect(u.second._tag).toBe("Success");
		expect(u.second._tag === "Success" && u.second.success).toBe("b");
		expect(kinds(u.rows)).toEqual([
			"flow_started",
			"step_started",
			"step_completed",
			"wait_started",
			"wait_ended",
			"step_started",
			"step_completed",
			"flow_completed",
		]);
		expect(of(u.rows, "wait_ended")).toEqual([
			{
				type: "wait_ended",
				name: "review",
				signal: 1,
				payload: { pass: true },
				worker: "w1",
			},
		]);
		expect(u.calls).toEqual({ check: 1, after: 1 });
	});

	it("a refusing signal writes guard_refused{name, reason} and flow_failed; a re-run fails FlowFailed and writes nothing", async () => {
		const u = await u6();
		expect(u.second._tag).toBe("Failure");
		const error = u.second._tag === "Failure" ? u.second.failure : undefined;
		expect(error).toBeInstanceOf(FlowFailed);
		expect(kinds(u.rows)).toEqual([
			"flow_started",
			"step_started",
			"step_completed",
			"wait_started",
			"wait_ended",
			"guard_refused",
			"flow_failed",
		]);
		expect(of(u.rows, "guard_refused")).toEqual([
			{ type: "guard_refused", name: "review", reason: "not this one" },
		]);
		const [failed] = of(u.rows, "flow_failed");
		expect(failed?.error).toBe(
			'guard "review" was refused: not this one; next: start the work again under another id if it should still be done',
		);
		expect(error).toMatchObject({ id: u.id, error: failed?.error });
		const again = await failing(runFlow(u.definition, options(u.store, u.id)));
		expect(again).toBeInstanceOf(FlowFailed);
		expect(await run(u.store.load(u.id))).toEqual(u.rows);
		expect(u.calls).toEqual({ check: 1, after: 0 });
		expect(new GuardRefused({ name: "n", reason: "r" })._tag).toBe(
			"GuardRefused",
		);
	});

	const waits = {
		approve: { answer: "anyone" as const, payload: Schema.Unknown },
	};
	const runOptions = (store: Store, id: string) => ({
		store,
		id,
		input: undefined as never,
		worker: "w0",
	});
	const text = (fact: Fact | undefined) => JSON.stringify(fact?.payload);
	const needsALook = Effect.succeed(pause("needs a look"));
	const timed = flow(
		"G.timed",
		() =>
			guard("approve", needsALook, { within: 200 }).pipe(Effect.as("approved")),
		{ version: "1", input: Schema.Undefined, waits },
	);
	const opened = async (store: Store, id: string, at: number) => {
		expect(await failing(runFlow(timed, runOptions(store, id)))).toMatchObject({
			_tag: "Waiting",
			name: "approve",
		});
		const facts = await run(store.load(id));
		expect(text(facts.at(-1))).toBe(
			`{"type":"wait_started","name":"approve","kind":"guard","reason":"needs a look","until":${at + 200},"worker":"w0"}`,
		);
		return at + 200;
	};
	const TIMED_OUT =
		'guard "approve" was refused: no verdict came before its deadline, its pause\'s reason needs a look; next: start the work again under another id and answer its pause in time, or give the guard a longer within';
	const ENDED_AT_DEADLINE = [
		'{"type":"wait_ended","name":"approve","timedOut":true,"worker":"w0"}',
		'{"type":"guard_refused","name":"approve","reason":"needs a look","timedOut":true}',
		`{"type":"flow_failed","error":${JSON.stringify(TIMED_OUT)},"worker":"w0"}`,
	];

	it("a guard given within writes its deadline as until on its pause's wait_started; runnable is false before it and true from it; a run at it with no verdict ends the pause refused, wait_ended { timedOut } and guard_refused { name, reason, timedOut }, then flow_failed holding GuardRefused with timedOut; a body catching the refusal reads timedOut, guards the name again and completes, no flow_failed; each journal replays with no divergence", async () => {
		let now = 1_000_000;
		const store = memoryStore({ clock: () => now });
		const id = "G.timed:1";
		const until = await opened(store, id, now);
		expect(await run(runnable(store, id))).toBe(false);
		expect(await run(runnable(store, id, until - 1))).toBe(false);
		expect(await run(runnable(store, id, until))).toBe(true);
		now = until;
		expect(await run(runnable(store, id))).toBe(true);
		const failed = await failing(runFlow(timed, runOptions(store, id)));
		expect(failed).toBeInstanceOf(FlowFailed);
		expect(failed).toMatchObject({ id, error: TIMED_OUT });
		const rows = await run(store.load(id));
		expect(rows.slice(-3).map(text)).toEqual(ENDED_AT_DEADLINE);
		expect(await run(replay(timed, { store, id }))).toEqual({
			id,
			divergence: undefined,
		});

		const caught = flow(
			"G.caught",
			() =>
				Effect.gen(function* () {
					const refused = yield* guard("approve", needsALook, {
						within: 200,
					}).pipe(
						Effect.as(undefined),
						Effect.catchTag("GuardRefused", (error) => Effect.succeed(error)),
					);
					yield* guard("approve", needsALook);
					return { reason: refused?.reason, timedOut: refused?.timedOut };
				}),
			{ version: "1", input: Schema.Undefined, waits },
		);
		const again = "G.caught:1";
		expect(
			await failing(runFlow(caught, runOptions(store, again))),
		).toMatchObject({ _tag: "Waiting", name: "approve" });
		now += 250;
		expect(
			await failing(runFlow(caught, runOptions(store, again))),
		).toMatchObject({ _tag: "Waiting", name: "approve" });
		await run(signal(store, caught, again, "approve", { pass: true }));
		expect(await run(runFlow(caught, runOptions(store, again)))).toEqual({
			reason: "needs a look",
			timedOut: true,
		});
		const journal = await run(store.load(again));
		expect(kinds(journal)).not.toContain("flow_failed");
		expect(of(journal, "guard_refused")).toEqual([
			{
				type: "guard_refused",
				name: "approve",
				reason: "needs a look",
				timedOut: true,
			},
		]);
		expect(kinds(journal).at(-1)).toBe("flow_completed");
		expect(await run(replay(caught, { store, id: again }))).toEqual({
			id: again,
			divergence: undefined,
		});
	});

	it("a guard given within answered before its deadline ends as one without: a passing verdict lets it through, and a refusing one fails it with flow_failed's text as before, GuardRefused holding no timedOut key; a passing verdict recorded at the deadline is not taken: the pause ends refused with timedOut, and the verdict stays in the inbox, taken by no wait_ended", async () => {
		let now = 1_000_000;
		const store = memoryStore({ clock: () => now });

		const passed = "G.timed:pass";
		await opened(store, passed, now);
		await run(signal(store, timed, passed, "approve", { pass: true }));
		expect(await run(runFlow(timed, runOptions(store, passed)))).toBe(
			"approved",
		);
		expect(text((await run(store.load(passed))).at(-2))).toBe(
			'{"type":"wait_ended","name":"approve","signal":1,"payload":{"pass":true},"worker":"w0"}',
		);

		const refused = "G.timed:refuse";
		await opened(store, refused, now);
		await run(
			signal(store, timed, refused, "approve", { pass: false, reason: "no" }),
		);
		expect(
			await failing(runFlow(timed, runOptions(store, refused))),
		).toMatchObject({
			_tag: "FlowFailed",
			error:
				'guard "approve" was refused: no; next: start the work again under another id if it should still be done',
		});
		expect((await run(store.load(refused))).slice(-2, -1).map(text)).toEqual([
			'{"type":"guard_refused","name":"approve","reason":"no"}',
		]);

		const late = "G.timed:late";
		const until = await opened(store, late, now);
		now = until;
		const verdict = await run(
			signal(store, timed, late, "approve", { pass: true }),
		);
		expect(verdict.recordedAt.getTime()).toBe(until);
		expect(
			await failing(runFlow(timed, runOptions(store, late))),
		).toMatchObject({ _tag: "FlowFailed", error: TIMED_OUT });
		const rows = await run(store.load(late));
		expect(rows.slice(-3).map(text)).toEqual(ENDED_AT_DEADLINE);
		expect(of(rows, "wait_ended").filter((ended) => "signal" in ended)).toEqual(
			[],
		);
		expect(await run(store.load(inboxOf(late)))).toEqual([verdict]);
	});

	it("a guard given {} writes what a guard given no options writes: its pause's wait_started is the guard's name, kind, reason and worker alone, and the journal of a pause answered by a passing verdict is the same, fact for fact", async () => {
		const journalOf = async (definition: Flow<never, unknown, unknown>) => {
			const store = memoryStore();
			const id = "G.plain:1";
			await failing(runFlow(definition, runOptions(store, id)));
			await run(signal(store, definition, id, "approve", { pass: true }));
			expect(await run(runFlow(definition, runOptions(store, id)))).toBe(
				"approved",
			);
			return (await run(store.load(id))).map(text);
		};
		const plain = await journalOf(
			flow(
				"G.plain",
				() => guard("approve", needsALook).pipe(Effect.as("approved")),
				{ version: "1", input: Schema.Undefined, waits },
			),
		);
		const empty = await journalOf(
			flow(
				"G.plain",
				() => guard("approve", needsALook, {}).pipe(Effect.as("approved")),
				{ version: "1", input: Schema.Undefined, waits },
			),
		);
		expect(plain[3]).toBe(
			'{"type":"wait_started","name":"approve","kind":"guard","reason":"needs a look","worker":"w0"}',
		);
		expect(empty).toEqual(plain);
	});

	it("a journal whose flow_failed holds a StepFailed or a GuardRefused as its tag and fields, as engines before recorded it, replays with no divergence, and so does one holding its words: a final step's used-up attempts, a refused guard and one refused at its deadline; that text naming another error or reason, an extra key or its keys out of order diverges", async () => {
		const as = async (
			rows: ReadonlyArray<Fact>,
			id: string,
			error: string,
		): Promise<Store> => {
			const store = memoryStore();
			const facts = rows.map((row) =>
				row.kind === "flow_failed" ? { ...row.payload, error } : row.payload,
			);
			await run(store.append([{ entityId: id, facts: facts as never }]));
			return store;
		};
		const divergence = async (
			definition: Flow<never, unknown, unknown>,
			rows: ReadonlyArray<Fact>,
			id: string,
			error: string,
		) =>
			(await run(replay(definition, { store: await as(rows, id, error), id })))
				.divergence;

		const ended = await u8();
		const steps = [
			'StepFailed {"step":"flaky","attempts":3,"error":"boom 3","_tag":"StepFailed"}',
			String(of(ended.rows, "flow_failed")[0]?.error),
		] as const;
		const refused = await u6();
		const guards = [
			'GuardRefused {"name":"review","reason":"not this one","_tag":"GuardRefused"}',
			String(of(refused.rows, "flow_failed")[0]?.error),
		] as const;
		let now = 1_000_000;
		const timedStore = memoryStore({ clock: () => now });
		now = await opened(timedStore, "G.timed:old", now);
		await failing(runFlow(timed, runOptions(timedStore, "G.timed:old")));
		const timedRows = await run(timedStore.load("G.timed:old"));
		const deadlines = [
			'GuardRefused {"name":"approve","reason":"needs a look","timedOut":true,"_tag":"GuardRefused"}',
			TIMED_OUT,
		] as const;
		for (const [definition, rows, id, texts] of [
			[ended.replayer, ended.rows, ended.id, steps],
			[refused.replayer, refused.rows, refused.id, guards],
			[timed, timedRows, "G.timed:old", deadlines],
		] as const) {
			for (const text of texts) {
				expect(
					await divergence(definition as never, rows, id, text),
				).toBeUndefined();
			}
		}
		const others = [
			[
				ended,
				'StepFailed {"step":"flaky","attempts":3,"error":"boom 4","_tag":"StepFailed"}',
			],
			[
				refused,
				'GuardRefused {"name":"review","reason":"not that one","_tag":"GuardRefused"}',
			],
			[
				ended,
				'StepFailed {"step":"flaky","attempts":3,"error":"boom 3","by":"w0","_tag":"StepFailed"}',
			],
			[
				ended,
				'StepFailed {"attempts":3,"step":"flaky","error":"boom 3","_tag":"StepFailed"}',
			],
		] as const;
		for (const [journal, text] of others) {
			expect(
				await divergence(journal.replayer, journal.rows, journal.id, text),
			).toMatch(/^the body failed: (step "flaky" failed|guard "review" was)/);
		}
	});

	it("a second refusal of a guard's name, the body having caught the first, fails with its own reason: flow_failed records it, and the journal replays with no divergence", async () => {
		const twice = flow(
			"G.twice",
			() =>
				Effect.gen(function* () {
					yield* guard("approve", needsALook).pipe(
						Effect.catchTag("GuardRefused", () => Effect.void),
					);
					yield* guard("approve", needsALook);
					return "approved";
				}),
			{ version: "1", input: Schema.Undefined, waits },
		);
		const store = memoryStore();
		const id = "G.twice:1";
		await failing(runFlow(twice, runOptions(store, id)));
		for (const reason of ["first no", "second no"]) {
			await run(signal(store, twice, id, "approve", { pass: false, reason }));
			await failing(runFlow(twice, runOptions(store, id)));
		}
		expect(of(await run(store.load(id)), "flow_failed")).toEqual([
			{
				type: "flow_failed",
				error:
					'guard "approve" was refused: second no; next: start the work again under another id if it should still be done',
				worker: "w0",
			},
		]);
		expect(await run(replay(twice, { store, id }))).toEqual({
			id,
			divergence: undefined,
		});
	});
});

describe("attempts: a retried step is a recorded attempt, done once", () => {
	it("attempts 3, failing twice: step_attempted 1 and 2 and one step_completed, 3 calls; after the signal, still 3 calls", async () => {
		const u = await u7();
		expect(u.first).toBeInstanceOf(Waiting);
		expect(u.callsAtPause).toBe(3);
		expect(of(u.paused, "step_attempted")).toEqual([
			{ type: "step_attempted", step: "flaky", attempt: 1, error: "boom 1" },
			{ type: "step_attempted", step: "flaky", attempt: 2, error: "boom 2" },
		]);
		expect(u.result).toEqual({ flaky: "ok", approved: "yes" });
		expect(u.calls.n).toBe(3);
		expect(
			of(u.rows, "step_completed").filter((fact) => fact.step === "flaky"),
		).toHaveLength(1);
		expect(of(u.rows, "step_attempted")).toHaveLength(2);
		expect(kinds(u.rows)).toEqual([
			"flow_started",
			"step_started",
			"step_attempted",
			"step_attempted",
			"step_completed",
			"wait_started",
			"wait_ended",
			"flow_completed",
		]);
	});

	it("attempts 3 and final, failing three times: three step_attempted, step_failed{attempts: 3} and flow_failed; a re-run makes no call", async () => {
		const u = await u8();
		expect(u.first).toBeInstanceOf(FlowFailed);
		expect(kinds(u.rows)).toEqual([
			"flow_started",
			"step_started",
			"step_attempted",
			"step_attempted",
			"step_attempted",
			"step_failed",
			"flow_failed",
		]);
		expect(
			of(u.rows, "step_attempted").map((fact) => [fact.attempt, fact.error]),
		).toEqual([
			[1, "boom 1"],
			[2, "boom 2"],
			[3, "boom 3"],
		]);
		expect(of(u.rows, "step_failed")).toEqual([
			{ type: "step_failed", step: "flaky", attempts: 3, error: "boom 3" },
		]);
		const [failed] = of(u.rows, "flow_failed");
		expect(String(failed?.error)).toMatch(
			/^step "flaky" failed after 3 attempts: boom 3; next: /,
		);
		expect(u.again).toBeInstanceOf(FlowFailed);
		expect(u.calls.n).toBe(3);
		expect(u.rerun).toEqual(u.rows);
		expect(new StepFailed({ step: "s", attempts: 1, error: "e" })._tag).toBe(
			"StepFailed",
		);
	});

	it("attempts 3 without final, failing three times: step_failed and no flow_failed, the run failing StepFailed itself; a re-run fails it at once with no call; a worker's facts for it are run_failed and flow_held { reason: step, step, failures, error, inbox, worker }, in that key order; the journal replays with no divergence", async () => {
		const u = await u8(true);
		expect(u.first).toBeInstanceOf(StepFailed);
		expect(u.first).toMatchObject({
			step: "flaky",
			attempts: 3,
			error: "boom 3",
		});
		expect(kinds(u.rows)).toEqual([
			"flow_started",
			"step_started",
			"step_attempted",
			"step_attempted",
			"step_attempted",
			"step_failed",
		]);
		expect(u.again).toBeInstanceOf(StepFailed);
		expect(u.calls.n).toBe(3);
		expect(u.rerun).toEqual(u.rows);
		const facts = failureFacts(visible(u.rows), u.first, "w0", 0);
		expect(facts.map((fact) => Object.keys(fact))).toEqual([
			["type", "worker", "error"],
			["type", "reason", "step", "failures", "error", "inbox", "worker"],
		]);
		expect(facts[1]).toMatchObject({
			type: "flow_held",
			reason: "step",
			step: "flaky",
			failures: 1,
		});
		expect(String(facts[1]?.error)).toMatch(
			/^step "flaky" failed after 3 attempts: boom 3; next: /,
		);
		expect(
			await run(replay(retriedReplayer, { store: u.store, id: u.id })),
		).toEqual({ id: u.id, divergence: undefined });
	});

	it("a run interrupted inside attempt 2 resumes at attempt 2, with no duplicate number", async () => {
		const store = memoryStore();
		const id = "f:u9";
		const calls = { n: 0 };
		let entered: () => void = () => {};
		const inside = new Promise<void>((resolve) => {
			entered = resolve;
		});
		const flaky: Effect.Effect<StepAnswer<string>, string> = Effect.suspend(
			() => {
				calls.n += 1;
				if (calls.n === 2) {
					entered();
					return Effect.never;
				}
				return calls.n === 4
					? Effect.succeed({ result: "ok" })
					: Effect.fail(`boom ${calls.n}`);
			},
		);
		const definition = retriedFlow({ flaky, attempts: 3 });
		const fiber = Effect.runFork(runFlow(definition, options(store, id)));
		await inside;
		await run(Fiber.interrupt(fiber));
		const atInterrupt = await run(store.load(id));
		expect(
			of(atInterrupt, "step_attempted").map((fact) => fact.attempt),
		).toEqual([1]);
		const resumed = await failing(
			runFlow(definition, options(store, id, "w1")),
		);
		expect(resumed).toBeInstanceOf(Waiting);
		const rows = await run(store.load(id));
		expect(
			of(rows, "step_attempted").map((fact) => [fact.attempt, fact.error]),
		).toEqual([
			[1, "boom 1"],
			[2, "boom 3"],
		]);
		expect(of(rows, "step_completed")).toHaveLength(1);
		expect(calls.n).toBe(4);
	});
});

describe("who may answer a wait", () => {
	const starter = flow("starter", () => waitFor<string>("approval"), {
		version: "1",
		input: Schema.Undefined,
		waits: { approval: { answer: "starter", payload: Schema.Unknown } },
	});
	const started = (store: Store, id: string, by?: PartyId) =>
		run(
			Effect.exit(
				runFlow(starter, {
					store,
					id,
					input: undefined,
					worker: "w0",
					...(by === undefined ? {} : { by }),
				}),
			),
		);

	it("a flow lists its waits; none by default; an answer outside the vocabulary is refused at definition", () => {
		expect(starter.waits).toEqual({
			approval: { answer: "starter", payload: Schema.Unknown },
		});
		expect(
			flow("bare", () => Effect.void, { version: "1", input: Schema.Null })
				.waits,
		).toEqual({});
		expect(() =>
			flow("bad", () => Effect.void, {
				version: "1",
				input: Schema.Null,
				waits: {
					approval: { answer: "role:" as "anyone", payload: Schema.Unknown },
				},
			}),
		).toThrow(
			'flow bad: the wait approval is answered by "role:"; next: answer it with starter, anyone, signed-in, role:<name> or flow',
		);
	});

	it("flow's waits take exactly the answers the mapper's isWaitAnswer takes", () => {
		const samples = [
			"starter",
			"anyone",
			"signed-in",
			"role:x",
			"role:admin",
			"flow",
			"role:",
			"role",
			"Starter",
			"Flow",
			"",
			42,
			null,
			undefined,
		];
		for (const answer of samples) {
			const defined = () =>
				flow("tied", () => Effect.void, {
					version: "1",
					input: Schema.Null,
					waits: { w: { answer: answer as "anyone", payload: Schema.Unknown } },
				});
			if (isWaitAnswer(answer)) expect(defined, String(answer)).not.toThrow();
			else expect(defined, String(answer)).toThrow("next: answer it with");
		}
		expect(samples.filter((answer) => isWaitAnswer(answer))).toEqual([
			"starter",
			"anyone",
			"signed-in",
			"role:x",
			"role:admin",
			"flow",
		]);
	});

	it("refuses a name the flow's waits do not list, NoSuchWait, writing nothing", async () => {
		const store = memoryStore();
		const definition = approvalFlow(approvalSteps([]));
		const refused = await failing(
			signal(store, definition, "f:n", "pause", "x"),
		);
		expect(refused).toBeInstanceOf(NoSuchWait);
		expect(refused).toMatchObject({ flow: "approval", name: "pause" });
		expect(await run(store.load(inboxOf("f:n")))).toEqual([]);
	});

	it("a starter wait: refused NotAdmitted for another by, for no by, and on a flow started with none or not started; its starter's signal recorded with by, and the flow completes", async () => {
		const store = memoryStore();
		await started(store, "f:s", "user:ada");
		for (const by of ["bob", undefined]) {
			const refused = await failing(
				signal(store, starter, "f:s", "approval", "no").pipe(sentBy(by)),
			);
			expect(refused).toBeInstanceOf(NotAdmitted);
			expect(refused).toMatchObject({ id: "f:s", name: "approval" });
		}
		await started(store, "f:none");
		for (const by of ["ada", undefined]) {
			expect(
				await failing(
					signal(store, starter, "f:none", "approval", "x").pipe(sentBy(by)),
				),
			).toBeInstanceOf(NotAdmitted);
		}
		expect(
			await failing(
				signal(store, starter, "f:never", "approval", "x").pipe(sentBy("ada")),
			),
		).toBeInstanceOf(NotAdmitted);
		for (const id of ["f:s", "f:none", "f:never"]) {
			expect(await run(store.load(inboxOf(id)))).toEqual([]);
		}
		const sent = await run(
			signal(store, starter, "f:s", "approval", "yes").pipe(sentBy("ada")),
		);
		expect(sent.payload).toEqual({
			type: "message_received",
			name: "approval",
			payload: "yes",
			from: "user:ada",
		});
		expect(
			await run(
				runFlow(starter, {
					store,
					id: "f:s",
					input: undefined,
					worker: "w1",
				}),
			),
		).toBe("yes");
	});

	it("the engine's signal refuses, for each of starter, signed-in and role:<name>, a signal with no caller and one from a caller the rule does not admit", async () => {
		const answered = flow(
			"answered",
			() =>
				Effect.gen(function* () {
					yield* waitFor("mine");
					yield* waitFor("member");
					return yield* waitFor("admins");
				}),
			{
				version: "1",
				input: Schema.Undefined,
				waits: {
					mine: { answer: "starter" },
					member: { answer: "signed-in" },
					admins: { answer: "role:admin" },
				},
			},
		);
		const store = memoryStore();
		await run(
			Effect.exit(
				runFlow(answered, {
					store,
					id: "answered:1",
					input: undefined,
					worker: "w0",
					by: "user:ada",
				}),
			),
		);
		const asAgent = (id: string, role?: string) =>
			provideCaller({
				source: "agent",
				user: role === undefined ? { id } : { id, role },
				flow: "other:1",
			});
		const refusals = {
			mine: [sentBy(), sentBy("bob", "admin"), asAgent("ada")],
			member: [sentBy(), asAgent("ada")],
			admins: [
				sentBy(),
				sentBy("ada"),
				sentBy("ada", "member"),
				asAgent("root", "admin"),
			],
		};
		for (const [name, callers] of Object.entries(refusals)) {
			for (const [at, caller] of callers.entries()) {
				const refused = await Effect.runPromise(
					Effect.flip(signal(store, answered, "answered:1", name, null)).pipe(
						caller,
					),
				);
				expect(refused, `${name} ${at}`).toBeInstanceOf(NotAdmitted);
			}
		}
		expect(await run(store.load(inboxOf("answered:1")))).toEqual([]);
		await Effect.runPromise(
			signal(store, answered, "answered:1", "mine", null).pipe(sentBy("ada")),
		);
		await Effect.runPromise(
			signal(store, answered, "answered:1", "member", null).pipe(sentBy("bob")),
		);
		await Effect.runPromise(
			signal(store, answered, "answered:1", "admins", null).pipe(
				sentBy("root", "admin"),
			),
		);
		expect(
			(await run(store.load(inboxOf("answered:1")))).map((fact) => [
				fact.payload.name,
				fact.payload.from,
			]),
		).toEqual([
			["mine", "user:ada"],
			["member", "user:bob"],
			["admins", "user:root"],
		]);
	});

	it("an anyone wait records a signal with no by as before, and one with by beside it", async () => {
		const store = memoryStore();
		const definition = approvalFlow(approvalSteps([]));
		await begun(store, definition, "f:a1", { ticketId: "t1" });
		await begun(store, definition, "f:a2", { ticketId: "t2" });
		const bare = await run(signal(store, definition, "f:a1", "approval", "x"));
		expect(bare.payload).toEqual({
			type: "message_received",
			name: "approval",
			payload: "x",
		});
		const named = await run(
			signal(store, definition, "f:a2", "approval", "x").pipe(sentBy("bob")),
		);
		expect(named.payload).toMatchObject({ from: "user:bob" });
	});
});

describe("every wait can be answered", () => {
	const unlisted = `wait "review" is not listed in Order.ship's waits; next: list it with who may answer it`;
	const checks: Array<string> = [];
	const byWait = flow("Order.ship", () => waitFor("review"), {
		version: "1",
		input: Schema.Undefined,
		waits: { approval: { answer: "anyone", payload: Schema.Unknown } },
	});
	const byGuard = flow(
		"Order.ship",
		() =>
			guard(
				"review",
				Effect.sync(() => {
					checks.push("check");
					return pause("p");
				}),
			),
		{ version: "1", input: Schema.Undefined },
	);

	it("a waitFor or a guard on a name the flow's waits do not list fails the run UnlistedWait and records nothing: no wait_started, no flow_failed, the guard's check not run; a re-run fails the same and writes nothing; a worker's facts for it hold the flow, reason body", async () => {
		for (const [id, definition] of [
			["f:u-wait", byWait],
			["f:u-guard", byGuard],
		] as const) {
			const store = memoryStore();
			const go = () =>
				failing(
					runFlow(definition as Flow<undefined, unknown, unknown>, {
						store,
						id,
						input: undefined,
						worker: "w0",
					}),
				);
			const failed = await go();
			expect(failed).toBeInstanceOf(UnlistedWait);
			expect(failed).toMatchObject({ flow: "Order.ship", name: "review" });
			const facts = await run(store.load(id));
			expect(kinds(facts)).toEqual(["flow_started"]);
			expect(await go()).toBeInstanceOf(UnlistedWait);
			expect(await run(store.load(id))).toHaveLength(1);
			expect(failureFacts(facts, failed, "w0", 0)).toEqual([
				{ type: "run_failed", worker: "w0", error: unlisted },
				{
					type: "flow_held",
					reason: "body",
					failures: 1,
					error: unlisted,
					inbox: 0,
					worker: "w0",
				},
			]);
		}
		expect(checks).toEqual([]);
		expect(
			new UnlistedWait({ flow: "Order.ship", name: "review" }).message,
		).toBe(unlisted);
	});

	it("in replay: the journal its run left (held, not ended) and one that ended flow_failed with its message, each replay with no divergence, and the second is FlowFailed live; one whose wait opened before the rule diverges, the body failed UnlistedWait", async () => {
		const store = memoryStore();
		await run(
			Effect.exit(
				runFlow(byWait, {
					store,
					id: "f:u-r",
					input: undefined,
					worker: "w0",
				}),
			),
		);
		expect(
			(await run(replay(byWait, { store, id: "f:u-r" }))).divergence,
		).toBeUndefined();
		await run(
			store.append([
				{
					entityId: "f:u-before",
					facts: [
						{
							type: "flow_started",
							flow: "Order.ship",
							input: null,
							version: "1",
						},
						{ type: "flow_failed", error: unlisted, worker: "w0" },
					],
				},
			]),
		);
		expect(
			(await run(replay(byWait, { store, id: "f:u-before" }))).divergence,
		).toBeUndefined();
		expect(
			await failing(
				runFlow(byWait, {
					store,
					id: "f:u-before",
					input: undefined,
					worker: "w0",
				}),
			),
		).toMatchObject({ _tag: "FlowFailed", error: unlisted });
		await run(
			store.append([
				{
					entityId: "f:u-old",
					facts: [
						{
							type: "flow_started",
							flow: "Order.ship",
							input: null,
							version: "1",
						},
						{ type: "wait_started", name: "review", kind: "signal" },
					],
				},
			]),
		);
		expect(
			(await run(replay(byWait, { store, id: "f:u-old" }))).divergence,
		).toBe(`the body failed: ${unlisted}`);
	});
});

describe("the sweeper's runnable", () => {
	it("false for an open signal or guard wait with an empty inbox, true once a signal is there; an open timer wait false before its until, true once the store's clock reaches it", async () => {
		const store = memoryStore();
		const approval = approvalFlow(approvalSteps([]));
		await failing(runFlow(approval, options(store, "f:a")));
		expect(await run(runnable(store, "f:a"))).toBe(false);
		await run(stray(store, "f:a", "other", "stray"));
		expect(await run(runnable(store, "f:a"))).toBe(false);
		await run(signal(store, approval, "f:a", "approval", "yes"));
		expect(await run(runnable(store, "f:a"))).toBe(true);

		const guarded = guardedFlow(
			guardedSteps({ check: 0, after: 0 }, pause("needs a look")),
		);
		await failing(runFlow(guarded, options(store, "f:g")));
		expect(await run(runnable(store, "f:g"))).toBe(false);
		await run(signal(store, guarded, "f:g", "review", { pass: true }));
		expect(await run(runnable(store, "f:g"))).toBe(true);

		let now = 1_000_000;
		const hosted = memoryStore({ clock: () => now });
		const timer = ticketFlow({
			answerA: () => Effect.succeed({ result: "a" }),
			answerB: () => Effect.succeed({ result: "b" }),
			wait: 300,
		});
		const first = await run(
			Effect.exit(
				Effect.timeout(
					runFlow(timer, {
						store: hosted,
						id: "f:t",
						input: { ticketId: "t" },
						worker: "w0",
					}),
					"60 millis",
				),
			),
		);
		expect(first._tag).toBe("Failure");
		const facts = await run(hosted.load("f:t"));
		expect(kinds(facts).at(-1)).toBe("wait_started");
		const until = Number(facts.at(-1)?.payload.until);
		expect(until).toBe(now + 300);
		expect(await run(runnable(hosted, "f:t"))).toBe(false);
		expect(await run(runnable(hosted, "f:t", until - 1))).toBe(false);
		expect(await run(runnable(hosted, "f:t", until))).toBe(true);
		now = until;
		expect(await run(runnable(hosted, "f:t"))).toBe(true);
	});
});

describe("a timer under a worker", () => {
	const timed = (wait: number) =>
		ticketFlow({
			answerA: () => Effect.succeed({ result: "a" }),
			answerB: () => Effect.succeed({ result: "b" }),
			wait,
		});

	it("under an interval of 2 seconds, a 10 s wait records its wait_started and fails Waiting { name } at once, writing no wait_ended", async () => {
		const store = memoryStore();
		const started = Date.now();
		const error = await failing(
			runFlow(timed(10_000), {
				...options(store, "f:long"),
				interval: "2 seconds",
			}),
		);
		expect(Date.now() - started).toBeLessThan(1000);
		expect(error).toBeInstanceOf(Waiting);
		expect(error).toMatchObject({ id: "f:long", name: "wait" });
		const facts = await run(store.load("f:long"));
		expect(kinds(facts)).toEqual([
			"flow_started",
			"step_started",
			"step_completed",
			"wait_started",
		]);
		expect(of(facts, "wait_started")[0]).toMatchObject({
			name: "wait",
			worker: "w0",
		});
	});

	it("under an interval of 2 seconds, a 1 s wait sleeps in the run and completes, its wait_ended at or after its until", async () => {
		const store = memoryStore();
		const result = await run(
			runFlow(timed(1000), {
				...options(store, "f:short"),
				interval: "2 seconds",
			}),
		);
		expect(result).toBe("a+b");
		const facts = await run(store.load("f:short"));
		expect(kinds(facts)).toEqual([
			"flow_started",
			"step_started",
			"step_completed",
			"wait_started",
			"wait_ended",
			"step_started",
			"step_completed",
			"flow_completed",
		]);
		const started = facts.find((fact) => fact.kind === "wait_started");
		const ended = facts.find((fact) => fact.kind === "wait_ended");
		expect(ended?.recordedAt.getTime()).toBeGreaterThanOrEqual(
			Number(started?.payload.until),
		);
	});
});

describe("the hold and the reserved wait retry", () => {
	const NAME = "Probe.held";
	const RETRY_WAITS = {
		version: "1",
		input: Schema.Struct({}),
		waits: { retry: { answer: "anyone" as const } },
	};
	const heldFlow = (listed: boolean) =>
		flow(
			NAME,
			() => step("call", Effect.succeed({ result: 1 })),
			listed ? RETRY_WAITS : { version: "1", input: Schema.Struct({}) },
		);
	const held = async (store: Store, id: string, inbox: number) => {
		const failed = { type: "run_failed", worker: "w0", error: "Boom {}" };
		await run(
			store.append([
				{
					entityId: id,
					facts: [
						{ type: "flow_started", flow: NAME, input: null, version: "1" },
						...Array.from({ length: 5 }, () => [
							{ type: "step_started", step: "call", worker: "w0" },
							failed,
						]).flat(),
						{
							type: "flow_held",
							reason: "failures",
							failures: 5,
							error: "Boom {}",
							inbox,
							worker: "w0",
						},
					],
				},
			]),
		);
		return run(store.load(id));
	};
	const runIt = (
		definition: ReturnType<typeof heldFlow>,
		store: Store,
		id: string,
	) => runFlow(definition, { store, id, input: {}, worker: "w1" });

	it("a body's waitFor or guard of retry fails the run ReservedWait, recording nothing, no wait_started, listed or not; a worker's facts for it hold the flow, reason body, with its message", async () => {
		for (const [n, listed] of [
			[0, true],
			[1, false],
		] as const) {
			const store = memoryStore();
			const waiting = flow(
				NAME,
				() => waitFor("retry"),
				listed ? RETRY_WAITS : { version: "1", input: Schema.Struct({}) },
			);
			const error = await failing(runIt(waiting as never, store, `w:${n}`));
			expect(error).toBeInstanceOf(ReservedWait);
			const message = `wait "retry" is reserved in ${NAME}: a signal of it resumes a held flow; next: name the wait otherwise`;
			const facts = await run(store.load(`w:${n}`));
			expect(kinds(facts)).toEqual(["flow_started"]);
			expect(failureFacts(facts, error, "w1", 0).at(-1)).toMatchObject({
				type: "flow_held",
				reason: "body",
				error: message,
			});

			const checked: Array<string> = [];
			const guarded = flow(
				NAME,
				() =>
					guard(
						"retry",
						Effect.sync(() => {
							checked.push("check");
							return pass;
						}),
					),
				listed ? RETRY_WAITS : { version: "1", input: Schema.Struct({}) },
			);
			expect(
				await failing(runIt(guarded as never, store, `g:${n}`)),
			).toMatchObject({ _tag: "ReservedWait", message });
			const guardFacts = await run(store.load(`g:${n}`));
			expect(kinds(guardFacts)).toEqual(["flow_started"]);
			expect(checked).toEqual([]);
		}
		expect(new ReservedWait({ flow: NAME, name: "retry" })._tag).toBe(
			"ReservedWait",
		);
	});

	it("a held flow whose definition lists no retry is resumed by a retry above its hold's inbox mark, as its row runs it: the resume reads the hold and the inbox alone", async () => {
		const store = memoryStore();
		await held(store, "h:1", 0);
		expect(await run(runnable(store, "h:1"))).toBe(false);
		await run(stray(store, "h:1", "retry", null));
		expect(await run(runnable(store, "h:1"))).toBe(true);
		expect(await run(runIt(heldFlow(false), store, "h:1"))).toBe(1);
	});

	it("a retry above the hold's inbox bound resumes it: flow_resumed { signal, by, worker } after the hold, then the body runs from the top and completes", async () => {
		const store = memoryStore();
		await run(stray(store, "h:2", "early", null));
		await held(store, "h:2", 1);
		const sent = await run(
			signal(store, heldFlow(true), "h:2", "retry", null).pipe(sentBy("u1")),
		);
		expect(sent.seq).toBe(2);
		expect(await run(runIt(heldFlow(true), store, "h:2"))).toBe(1);
		const facts = await run(store.load("h:2"));
		expect(kinds(facts).slice(11)).toEqual([
			"flow_held",
			"flow_resumed",
			"step_started",
			"step_completed",
			"flow_completed",
		]);
		expect(of(facts, "flow_resumed")).toEqual([
			{ type: "flow_resumed", signal: 2, by: "user:u1", worker: "w1" },
		]);
	});

	it("a retry at or below the hold's inbox bound, sent before the hold, does not resume it: Waiting { name: retry }, nothing written", async () => {
		const store = memoryStore();
		await run(stray(store, "h:3", "retry", null));
		const before = await held(store, "h:3", 1);
		const error = await failing(runIt(heldFlow(true), store, "h:3"));
		expect(error).toBeInstanceOf(Waiting);
		expect(error).toMatchObject({ id: "h:3", name: "retry" });
		expect(await run(store.load("h:3"))).toEqual(before);
	});

	it("a hold a retry resumes is resumed once: a second retry is refused NotAdmitted conflict, nothing written, and the run then takes the one retry", async () => {
		const store = memoryStore();
		await held(store, "h:4", 0);
		const first = await run(
			signal(store, heldFlow(true), "h:4", "retry", null).pipe(sentBy("u1")),
		);
		expect(
			await failing(
				signal(store, heldFlow(true), "h:4", "retry", null).pipe(sentBy("u2")),
			),
		).toMatchObject({
			_tag: "NotAdmitted",
			kind: "conflict",
			reason: `h:4 is resumed already, by the retry at its inbox's seq ${first.seq}`,
		});
		expect(await run(store.load(inboxOf("h:4")))).toHaveLength(1);
		expect(await run(runIt(heldFlow(true), store, "h:4"))).toBe(1);
		expect(kinds(await run(store.load("h:4"))).slice(-4)).toEqual([
			"flow_resumed",
			"step_started",
			"step_completed",
			"flow_completed",
		]);
	});

	it("a row behind its journal never makes a retry try for good: the retry lands once, fenced at the journal as its read found it", async () => {
		const store = memoryStore();
		await held(store, "h:5", 0);
		const behind: Store = {
			...store,
			rows: (ids) =>
				Effect.map(store.rows(ids), (rows) =>
					rows.map((row) => ({ ...row, head: row.head - 1 })),
				),
		};
		const sent = await run(
			signal(behind, heldFlow(true), "h:5", "retry", null).pipe(
				Effect.timeoutOption("2 seconds"),
			),
		);
		expect(sent._tag).toBe("Some");
		expect(await run(store.load(inboxOf("h:5")))).toHaveLength(1);
	});
});

describe("replay of the new journals", () => {
	const count = async (store: Store, id: string) =>
		(await run(store.load(id))).length +
		(await run(store.load(inboxOf(id)))).length;

	it("a signal sent after its wait or before it, one refused after completion, a guard that passes, pauses or refuses, and a step attempted again until it answers or fails: each journal replays with no divergence and the row count unchanged; waitFor over a timer's wait_started is the divergence at wait w", async () => {
		const scenarios: ReadonlyArray<Scenario> = [
			await u1(),
			await u2(),
			await u3(),
			await u4(),
			await u5(),
			await u6(),
			await u7(),
			await u8(),
		];
		for (const { store, id, replayer } of scenarios) {
			const before = await count(store, id);
			expect(await run(replay(replayer, { store, id })), id).toEqual({
				id,
				divergence: undefined,
			});
			expect(await count(store, id), id).toBe(before);
		}

		const store = memoryStore();
		await run(
			store.append([
				{
					entityId: "f:w",
					facts: [
						{ type: "flow_started", flow: "w-only", input: null, version: "1" },
						{ type: "wait_started", name: "w", until: 0 },
					],
				},
			]),
		);
		const only = flow("w-only", () => waitFor("w"), {
			version: "1",
			input: Schema.Null,
			waits: { w: { answer: "anyone", payload: Schema.Unknown } },
		});
		const before = await count(store, "f:w");
		expect((await run(replay(only, { store, id: "f:w" }))).divergence).toBe(
			"signal wait w: the journal holds wait w here",
		);
		expect(await count(store, "f:w")).toBe(before);
	});
});

describe("a wait answered again", () => {
	const conversation = (log: Array<number>) =>
		conversationFlow({
			reply: (turn, message) =>
				Effect.sync(() => {
					log.push(turn);
					return { result: `${turn}:${String(message)}` };
				}),
		});

	it("a loop of three waitFor(note), one message a run, records three wait_started and three wait_ended, each with its own signal and payload; each reply runs once and a run after the end writes nothing", async () => {
		const store = memoryStore();
		const log: Array<number> = [];
		const talk = conversation(log);
		const id = "f:talk";
		const options = { store, id, input: null, worker: "w0" };
		expect(await failing(runFlow(talk, options))).toMatchObject({
			name: "note",
		});
		for (const message of ["hello", "second message"]) {
			await run(signal(store, talk, id, "note", message));
			expect(await failing(runFlow(talk, options))).toBeInstanceOf(Waiting);
		}
		await run(signal(store, talk, id, "note", "third"));
		expect(await run(runFlow(talk, options))).toEqual([
			"1:hello",
			"2:second message",
			"3:third",
		]);
		const rows = await run(store.load(id));
		expect(of(rows, "wait_started").map((payload) => payload.name)).toEqual([
			"note",
			"note",
			"note",
		]);
		expect(
			of(rows, "wait_ended").map(({ signal, payload }) => [signal, payload]),
		).toEqual([
			[1, "hello"],
			[2, "second message"],
			[3, "third"],
		]);
		expect(kinds(rows)).not.toContain("flow_failed");
		expect(log).toEqual([1, 2, 3]);
		await run(runFlow(talk, options));
		expect(await run(store.load(id))).toEqual(rows);
	});

	it("four messages sent before the first run: one run takes the first three in order, and the inbox keeps all four", async () => {
		const store = memoryStore();
		const talk = conversation([]);
		const id = "f:early";
		await begun(store, talk, id, null);
		for (const message of ["a", "b", "c", "d"]) {
			await run(signal(store, talk, id, "note", message));
		}
		expect(
			await run(runFlow(talk, { store, id, input: null, worker: "w0" })),
		).toEqual(["1:a", "2:b", "3:c"]);
		expect(
			of(await run(store.load(id)), "wait_ended").map((p) => p.signal),
		).toEqual([1, 2, 3]);
		expect(await run(store.load(inboxOf(id)))).toHaveLength(4);
	});

	it("runnable is true after the first signal, false at the second wait of the name with only that signal in the inbox, and true once a second arrives", async () => {
		const store = memoryStore();
		const talk = conversation([]);
		const id = "f:sweep";
		const options = { store, id, input: null, worker: "w0" };
		await failing(runFlow(talk, options));
		await run(signal(store, talk, id, "note", "one"));
		expect(await run(runnable(store, id))).toBe(true);
		await failing(runFlow(talk, options));
		expect(await run(runnable(store, id))).toBe(false);
		await run(signal(store, talk, id, "note", "two"));
		expect(await run(runnable(store, id))).toBe(true);
	});

	it("a guard of one name called twice, each pausing: its checks are the steps review and review#2, each run once, each wait taking its own signal, and the journal replays clean", async () => {
		const store = memoryStore();
		let checks = 0;
		const twice = flow(
			"twice",
			() =>
				Effect.gen(function* () {
					for (let turn = 1; turn <= 2; turn++) {
						yield* guard(
							"review",
							Effect.sync(() => {
								checks += 1;
								return pause(`turn ${turn}`);
							}),
						);
					}
					return "through";
				}),
			{
				version: "1",
				input: Schema.Null,
				waits: { review: { answer: "anyone", payload: Schema.Unknown } },
			},
		);
		const id = "f:twice";
		const options = { store, id, input: null, worker: "w0" };
		await failing(runFlow(twice, options));
		await run(signal(store, twice, id, "review", { pass: true }));
		await failing(runFlow(twice, options));
		await run(signal(store, twice, id, "review", { pass: true }));
		expect(await run(runFlow(twice, options))).toBe("through");
		const rows = await run(store.load(id));
		expect(of(rows, "step_completed").map((p) => p.step)).toEqual([
			"review",
			"review#2",
		]);
		expect(of(rows, "wait_started").map((p) => p.reason)).toEqual([
			"turn 1",
			"turn 2",
		]);
		expect(of(rows, "wait_ended").map((p) => p.signal)).toEqual([1, 2]);
		expect(checks).toBe(2);
		expect(await run(replay(twice, { store, id }))).toEqual({
			id,
			divergence: undefined,
		});
	});

	it("a timer of one name waited three times records three wait_started and wait_ended pairs", async () => {
		const store = memoryStore();
		const ticks = flow(
			"ticks",
			() =>
				Effect.gen(function* () {
					for (let turn = 1; turn <= 3; turn++) {
						yield* wait("tick", Duration.millis(5));
					}
					return "ticked";
				}),
			{ version: "1", input: Schema.Null },
		);
		const id = "f:ticks";
		expect(
			await run(runFlow(ticks, { store, id, input: null, worker: "w0" })),
		).toBe("ticked");
		expect(kinds(await run(store.load(id)))).toEqual([
			"flow_started",
			"wait_started",
			"wait_ended",
			"wait_started",
			"wait_ended",
			"wait_started",
			"wait_ended",
			"flow_completed",
		]);
	});

	it("the three-wait journal replays with no divergence and no write; the same flow of two turns replayed over it diverges at the third wait", async () => {
		const store = memoryStore();
		const talk = conversation([]);
		const id = "f:replayed";
		await begun(store, talk, id, null);
		for (const message of ["x", "y", "z"]) {
			await run(signal(store, talk, id, "note", message));
		}
		await run(runFlow(talk, { store, id, input: null, worker: "w0" }));
		const before = await run(store.load(id));
		expect(await run(replay(talk, { store, id }))).toEqual({
			id,
			divergence: undefined,
		});
		expect(await run(store.load(id))).toEqual(before);
		const short = conversationFlow(
			{
				reply: (turn, message) =>
					Effect.succeed({ result: `${turn}:${String(message)}` }),
			},
			2,
		);
		expect((await run(replay(short, { store, id }))).divergence).toBe(
			"the body ended where the journal holds signal wait note",
		);
	});

	it("runnable is false for a completed conversation, and for a flow held for UnlistedWait (the worker's facts appended) until a retry, so a sweep never launches it again before one", async () => {
		const store = memoryStore();
		const talk = conversation([]);
		await begun(store, talk, "f:done", null);
		for (const message of ["1", "2", "3"]) {
			await run(signal(store, talk, "f:done", "note", message));
		}
		await run(
			runFlow(talk, { store, id: "f:done", input: null, worker: "w0" }),
		);
		expect(await run(runnable(store, "f:done"))).toBe(false);
		const broken = flow("broken", () => waitFor("unlisted"), {
			version: "1",
			input: Schema.Null,
			waits: { retry: { answer: "anyone" } },
		});
		const error = await failing(
			runFlow(broken, { store, id: "f:broken", input: null, worker: "w0" }),
		);
		expect(error).toBeInstanceOf(UnlistedWait);
		await run(
			store.append([
				{
					entityId: "f:broken",
					facts: failureFacts(
						await run(store.load("f:broken")),
						error,
						"w0",
						0,
					),
				},
			]),
		);
		expect(kinds(await run(store.load("f:broken"))).at(-1)).toBe("flow_held");
		expect(await run(runnable(store, "f:broken"))).toBe(false);
		await run(signal(store, broken, "f:broken", "retry", null));
		expect(await run(runnable(store, "f:broken"))).toBe(true);
	});
});

describe("a timer and a signal wait of one name", () => {
	it("waitFor x, a timer x, waitFor x: the second signal wait takes the second signal, not the first again, and runnable waits for it", async () => {
		const store = memoryStore();
		const mixed = flow(
			"P.mixed",
			() =>
				Effect.gen(function* () {
					const one = yield* waitFor("x");
					yield* wait("x", "1 millis");
					const two = yield* waitFor("x");
					return [one, two];
				}),
			{
				version: "1",
				input: Schema.Null,
				waits: { x: { answer: "anyone", payload: Schema.Unknown } },
			},
		);
		const id = "P.mixed:1";
		const go = () =>
			run(
				Effect.result(
					runFlow(mixed, { store, id, input: null as never, worker: "w" }),
				),
			);
		await go();
		await run(signal(store, mixed, id, "x", "a"));
		expect(await go()).toMatchObject({ _tag: "Failure" });
		expect(await run(runnable(store, id))).toBe(false);
		await run(signal(store, mixed, id, "x", "b"));
		expect(await run(runnable(store, id))).toBe(true);
		expect(await go()).toMatchObject({ _tag: "Success", success: ["a", "b"] });
		const ended = (await run(store.load(id)))
			.filter((fact) => fact.kind === "wait_ended")
			.map((fact) => fact.payload.signal ?? null);
		expect(ended).toEqual([1, null, 2]);
		expect(await run(replay(mixed, { store, id }))).toEqual({
			id,
			divergence: undefined,
		});
	});
});

describe("a signal to an ended flow", () => {
	const waits = {
		go: { answer: "anyone" as const, payload: Schema.Unknown },
		retry: { answer: "anyone" as const },
	};
	const going = flow("P.going", () => waitFor("go"), {
		version: "1",
		input: Schema.Null,
		waits,
	});
	const failed = { type: "run_failed", worker: "w0", error: "Boom {}" };

	it("a failed flow (flow_failed) refuses a signal FlowEnded { end: failed }, its message naming the id and the end, appending nothing", async () => {
		const u = await u8();
		expect(kinds(u.rerun).at(-1)).toBe("flow_failed");
		const refused = await failing(
			signal(u.store, u.definition, u.id, "approval", "late"),
		);
		expect(refused).toBeInstanceOf(FlowEnded);
		expect(refused).toMatchObject({
			id: u.id,
			flow: u.definition.name,
			end: "failed",
		});
		expect((refused as FlowEnded).message).toBe(
			"f:u8 has failed: no wait of it will take a signal, so none is recorded; next: signal a flow that has not ended",
		);
		expect(await run(u.store.load(inboxOf(u.id)))).toEqual([]);
		expect(await run(u.store.load(u.id))).toEqual(u.rerun);
	});

	it("not ended, each takes its signal as before: a held flow's retry, runnable after it; a flow whose last fact is flow_resumed; a completed flow rewound to before its end", async () => {
		const store = memoryStore();
		const append = (
			id: string,
			facts: ReadonlyArray<Record<string, unknown>>,
		) => run(store.append([{ entityId: id, facts: facts as never }]));
		const started = {
			type: "flow_started",
			flow: going.name,
			input: null,
			version: "1",
		};

		await append("o:held", [
			started,
			...Array.from({ length: 5 }, () => failed),
			{
				type: "flow_held",
				reason: "failures",
				failures: 5,
				error: "Boom {}",
				inbox: 0,
				worker: "w0",
			},
		]);
		expect(await run(runnable(store, "o:held"))).toBe(false);
		const retried = await run(signal(store, going, "o:held", "retry", null));
		expect(retried).toMatchObject({ entityId: inboxOf("o:held"), seq: 1 });
		expect(await run(runnable(store, "o:held"))).toBe(true);

		await append("o:resumed", [
			started,
			failed,
			{
				type: "flow_held",
				reason: "definition",
				failures: 1,
				error: "Boom {}",
				inbox: 0,
				worker: "w0",
			},
			{ type: "flow_resumed", signal: 1, worker: "w1" },
		]);
		const resumed = await run(signal(store, going, "o:resumed", "go", "x"));
		expect(resumed).toMatchObject({ entityId: inboxOf("o:resumed"), seq: 1 });

		const id = "o:rewound";
		await begun(store, going, id, null);
		await run(signal(store, going, id, "go", "first"));
		const options = { store, id, input: null as never, worker: "w0" };
		expect(await run(runFlow(going, options))).toBe("first");
		expect(await failing(signal(store, going, id, "go", "late"))).toMatchObject(
			{ _tag: "FlowEnded", end: "completed" },
		);
		await run(rewind(store, id, 1));
		const again = await run(signal(store, going, id, "go", "second"));
		expect(again).toMatchObject({ entityId: inboxOf(id), seq: 2 });
		expect(
			(await run(store.load(inboxOf(id)))).map((fact) => fact.payload.payload),
		).toEqual(["first", "second"]);
	});

	it("a starter wait on a completed flow refuses another user NotAdmitted and its starter FlowEnded, appending nothing either way", async () => {
		const store = memoryStore();
		const id = "o:starter";
		const starter = flow("P.starter", () => waitFor<string>("approval"), {
			version: "1",
			input: Schema.Undefined,
			waits: { approval: { answer: "starter", payload: Schema.Unknown } },
		});
		const options = {
			store,
			id,
			input: undefined,
			worker: "w0",
			by: "user:ada" as const,
		};
		await failing(runFlow(starter, options));
		await run(
			signal(store, starter, id, "approval", "yes").pipe(sentBy("ada")),
		);
		expect(await run(runFlow(starter, options))).toBe("yes");
		const inbox = await run(store.load(inboxOf(id)));
		const bob = await failing(
			signal(store, starter, id, "approval", "no").pipe(sentBy("bob")),
		);
		expect(bob).toBeInstanceOf(NotAdmitted);
		const ada = await failing(
			signal(store, starter, id, "approval", "again").pipe(sentBy("ada")),
		);
		expect(ada).toBeInstanceOf(FlowEnded);
		expect(ada).toMatchObject({ id, flow: "P.starter", end: "completed" });
		expect(await run(store.load(inboxOf(id)))).toEqual(inbox);
	});
});

describe("a wait answered flow", () => {
	const PARENT = "Nested.parent";
	const waits = {
		"child-done": { answer: "flow" as const, payload: Schema.Unknown },
		note: { answer: "anyone" as const, payload: Schema.Unknown },
	};

	const counting = (inner: Store) => {
		const calls: Array<string> = [];
		const store: Store = {
			...inner,
			load: (entityId, range) =>
				Effect.suspend(() => {
					calls.push(`load ${entityId}`);
					return inner.load(entityId, range);
				}),
			highest: (entityId) =>
				Effect.suspend(() => {
					calls.push(`highest ${entityId}`);
					return inner.highest(entityId);
				}),
			highestOfKind: (entityId, kind) =>
				Effect.suspend(() => {
					calls.push(`highest ${entityId} ${kind}`);
					return inner.highestOfKind(entityId, kind);
				}),
			append: (writes, options) =>
				Effect.suspend(() => {
					calls.push(
						`append ${writes.map((write) => write.entityId).join("+")}`,
					);
					return inner.append(writes, options);
				}),
		};
		return { store, calls };
	};

	it("flow() accepts a wait answered flow beside retry answered anyone, its waits as given", () => {
		const listed = {
			"child-done": { answer: "flow" as const, payload: Schema.Unknown },
			retry: { answer: "anyone" as const },
		};
		const parent = flow(PARENT, () => waitFor("child-done"), {
			version: "1",
			input: Schema.Null,
			waits: listed,
		});
		expect(parent.waits).toEqual(listed);
	});

	it("a signal to a wait answered flow fails NotAdmitted { flow, name }, kind invalid, before any read, with no by, by the starter and by another user: no load, highest or append, the inbox empty; one to the anyone wait beside it reads and is recorded", async () => {
		const base = memoryStore();
		const id = `${PARENT}:p0`;
		const parent = flow(PARENT, () => waitFor("child-done"), {
			version: "1",
			input: Schema.Struct({}),
			waits,
		});
		await run(
			startFlow(base, {
				flow: parent,
				id,
				input: {},
				by: "user:ada",
			}),
		);
		for (const by of [undefined, "ada", "bob"]) {
			const { store, calls } = counting(base);
			const refused = await failing(
				signal(store, parent, id, "child-done", { forged: true }).pipe(
					sentBy(by),
				),
			);
			expect(refused, String(by)).toBeInstanceOf(NotAdmitted);
			expect(refused).toMatchObject({
				flow: PARENT,
				name: "child-done",
				kind: "invalid",
			});
			expect(calls, String(by)).toEqual([]);
		}
		expect(await run(base.load(inboxOf(id)))).toEqual([]);
		const { store, calls } = counting(base);
		const sent = await run(signal(store, parent, id, "note", "x"));
		expect(sent).toMatchObject({ entityId: inboxOf(id), seq: 1 });
		expect(calls.length).toBeGreaterThan(1);
		expect(calls.at(-1)).toBe(`append ${inboxOf(id)}`);
	});

	it("a child the parent's step started reports through reportTo: the inbox's one fact by flow:<the child's id>, the report step's entities the parent's inbox, the parent completing with the payload; a signal landing between the read and the append fails nothing, the report written any: it lands once, after the signal, on the child's first run", async () => {
		const P = `${PARENT}:p1`;
		const C = "Nested.child:c1";
		const payload = { text: "done" };
		const report = {
			type: "message_received",
			name: "child-done",
			payload,
			from: `flow:${C}`,
		};
		const family = (race: boolean) => {
			const store = memoryStore();
			let raced = false;
			const child = flow(
				"Nested.child",
				(input) =>
					step(
						"report",
						Effect.gen(function* () {
							yield* reportTo(
								{ name: PARENT, waits },
								input.parent,
								"child-done",
								payload,
							);
							if (race && !raced) {
								raced = true;
								yield* signal(
									store,
									{ name: PARENT, waits },
									input.parent,
									"note",
									"between",
								).pipe(sentBy());
							}
							return { result: "reported" };
						}),
					),
				{ version: "1", input: Schema.Struct({ parent: Schema.String }) },
			);
			const parent = flow(
				PARENT,
				() =>
					Effect.gen(function* () {
						yield* step(
							"spawn",
							Effect.gen(function* () {
								yield* started(child, C, { parent: P });
								return { result: C };
							}),
						);
						return yield* waitFor("child-done");
					}),
				{ version: "1", input: Schema.Undefined, waits },
			);
			const runOf = <I, A, E>(definition: Flow<I, A, E>, id: string) =>
				run(
					Effect.result(
						runFlow(definition, {
							store,
							id,
							input: undefined as never,
							worker: "w0",
						}),
					),
				);
			const inbox = async () =>
				(await run(store.load(inboxOf(P)))).map((fact) => fact.payload);
			return { store, child, parent, runOf, inbox };
		};

		const clean = family(false);
		expect(await clean.runOf(clean.parent, P)).toMatchObject({
			_tag: "Failure",
			failure: { _tag: "Waiting" },
		});
		expect(await clean.runOf(clean.child, C)).toMatchObject({
			_tag: "Success",
			success: "reported",
		});
		const reported = endOf(C, { ended: "completed", result: "reported" });
		expect(await clean.inbox()).toEqual([report, reported]);
		const childFacts = await run(clean.store.load(C));
		expect(of(childFacts, "step_completed")).toMatchObject([
			{ step: "report", entities: [inboxOf(P)] },
		]);
		expect(await clean.runOf(clean.parent, P)).toMatchObject({
			_tag: "Success",
			success: payload,
		});

		const raced = family(true);
		await raced.runOf(raced.parent, P);
		expect(await raced.runOf(raced.child, C)).toMatchObject({
			_tag: "Success",
			success: "reported",
		});
		expect(await raced.inbox()).toEqual([
			{ type: "message_received", name: "note", payload: "between" },
			report,
			reported,
		]);
		expect(await raced.runOf(raced.parent, P)).toMatchObject({
			_tag: "Success",
			success: payload,
		});
	});

	it("two reportTo writes to one parent in one step's record both land, once each, in their order, on the child's first run, no StaleWrite; the parent's two waits take them in order", async () => {
		const store = memoryStore();
		const P = `${PARENT}:p3`;
		const C = "Nested.child:c3";
		let runs = 0;
		const child = flow(
			"Nested.child",
			(input) =>
				step(
					"report",
					Effect.gen(function* () {
						runs += 1;
						const to = { name: PARENT, waits };
						yield* reportTo(to, input.parent, "child-done", { n: 1 });
						yield* reportTo(to, input.parent, "child-done", { n: 2 });
						return { result: "reported" };
					}),
				),
			{ version: "1", input: Schema.Struct({ parent: Schema.String }) },
		);
		const parent = flow(
			PARENT,
			() =>
				Effect.gen(function* () {
					yield* step(
						"spawn",
						Effect.gen(function* () {
							yield* started(child, C, { parent: P });
							return { result: C };
						}),
					);
					const first = yield* waitFor("child-done");
					const second = yield* waitFor("child-done");
					return [first, second];
				}),
			{ version: "1", input: Schema.Undefined, waits },
		);
		const runOf = <I, A, E>(definition: Flow<I, A, E>, id: string) =>
			run(
				Effect.result(
					runFlow(definition, {
						store,
						id,
						input: undefined as never,
						worker: "w0",
					}),
				),
			);
		expect(await runOf(parent, P)).toMatchObject({
			_tag: "Failure",
			failure: { _tag: "Waiting" },
		});
		expect(await runOf(child, C)).toMatchObject({
			_tag: "Success",
			success: "reported",
		});
		expect(runs).toBe(1);
		expect(
			(await run(store.load(inboxOf(P)))).map((fact) => [
				fact.seq,
				fact.payload,
			]),
		).toEqual([
			[
				1,
				{
					type: "message_received",
					name: "child-done",
					payload: { n: 1 },
					from: `flow:${C}`,
				},
			],
			[
				2,
				{
					type: "message_received",
					name: "child-done",
					payload: { n: 2 },
					from: `flow:${C}`,
				},
			],
			[3, endOf(C, { ended: "completed", result: "reported" })],
		]);
		expect(of(await run(store.load(C)), "step_completed")[0]?.entities).toEqual(
			[inboxOf(P)],
		);
		expect(await runOf(parent, P)).toMatchObject({
			_tag: "Success",
			success: [{ n: 1 }, { n: 2 }],
		});
	});
});

describe("a signal carries its key", () => {
	const waits = {
		msg: { answer: "anyone" as const, payload: Schema.Unknown },
		retry: { answer: "anyone" as const },
	};
	const replies = flow(
		"K.replies",
		() =>
			Effect.gen(function* () {
				const first = yield* waitFor("msg");
				const second = yield* waitFor("msg");
				return [first, second];
			}),
		{ version: "1", input: Schema.Undefined, waits },
	);
	const runOptions = (store: Store, id: string) => ({
		store,
		id,
		input: undefined as never,
		worker: "w0",
	});
	const payloads = async (store: Store, id: string) =>
		(await run(store.load(inboxOf(id)))).map((fact) => fact.payload);

	it("two signals of one key: one fact, its key recorded, the first's seq answered to both; the flow's first wait takes it and its second waits; the key sent again at that later wait is answered the old seq, nothing appended; a duplicate landing between the first's read and its append is answered the first's seq", async () => {
		const store = memoryStore();
		const id = "K.replies:k1";
		await begun(store, replies, id, undefined);
		const send = (payload: unknown, key: string) =>
			run(signal(store, replies, id, "msg", payload, { key }));
		const first = await send({ n: 1 }, "r-1");
		const again = await send({ n: 1 }, "r-1");
		expect(first).toMatchObject({ entityId: inboxOf(id), seq: 1 });
		expect(again).toEqual(first);
		const inbox = await run(store.load(inboxOf(id)));
		expect(inbox.map((fact) => fact.payload)).toEqual([
			{ type: "message_received", name: "msg", payload: { n: 1 }, key: "r-1" },
		]);
		expect(
			await failing(runFlow(replies, runOptions(store, id))),
		).toMatchObject({ _tag: "Waiting", name: "msg" });
		expect(of(await run(store.load(id)), "wait_ended")).toMatchObject([
			{ name: "msg", signal: 1, payload: { n: 1 } },
		]);
		expect((await send({ n: 1 }, "r-1")).seq).toBe(1);
		expect(await run(store.load(inboxOf(id)))).toEqual(inbox);
		expect(await run(runnable(store, id))).toBe(false);
		expect((await send({ n: 2 }, "r-2")).seq).toBe(2);
		expect(await run(runFlow(replies, runOptions(store, id)))).toEqual([
			{ n: 1 },
			{ n: 2 },
		]);

		const base = memoryStore();
		const raced = "K.replies:k2";
		await begun(base, replies, raced, undefined);
		let race = true;
		const racing: Store = {
			...base,
			keyed: (entityId, key) =>
				Effect.flatMap(base.keyed(entityId, key), (rows) => {
					if (!race || entityId !== inboxOf(raced)) {
						return Effect.succeed(rows);
					}
					race = false;
					return Effect.as(
						Effect.orDie(
							signal(
								base,
								replies,
								raced,
								"msg",
								{ n: 1 },
								{ key: "r-1" },
							).pipe(sentBy()),
						),
						rows,
					);
				}),
		};
		const answered = await run(
			signal(racing, replies, raced, "msg", { n: 1 }, { key: "r-1" }),
		);
		expect(race).toBe(false);
		expect(answered).toMatchObject({ entityId: inboxOf(raced), seq: 1 });
		expect(await payloads(base, raced)).toEqual([
			{ type: "message_received", name: "msg", payload: { n: 1 }, key: "r-1" },
		]);
	});

	it("without a key a signal records none: one with no by, one with by and one with key undefined, each fact held here byte for byte, and none reads the inbox but its highest", async () => {
		const base = memoryStore();
		const id = "K.replies:k3";
		const calls: Array<string> = [];
		const store: Store = {
			...base,
			load: (entityId, range) =>
				Effect.suspend(() => {
					calls.push(`load ${entityId}`);
					return base.load(entityId, range);
				}),
			highest: (entityId) =>
				Effect.suspend(() => {
					calls.push(`highest ${entityId}`);
					return base.highest(entityId);
				}),
			highestOfKind: (entityId, kind) =>
				Effect.suspend(() => {
					calls.push(`highest ${entityId} ${kind}`);
					return base.highestOfKind(entityId, kind);
				}),
		};
		await begun(base, replies, id, undefined);
		await run(signal(store, replies, id, "msg", { n: 1 }));
		await run(signal(store, replies, id, "msg", { n: 2 }).pipe(sentBy("ada")));
		await run(
			signal(store, replies, id, "msg", { n: 3 }, { key: undefined }).pipe(
				sentBy("ada"),
			),
		);
		expect(
			(await run(base.load(inboxOf(id)))).map((fact) =>
				JSON.stringify(fact.payload),
			),
		).toEqual([
			'{"type":"message_received","name":"msg","payload":{"n":1}}',
			'{"type":"message_received","name":"msg","payload":{"n":2},"from":"user:ada"}',
			'{"type":"message_received","name":"msg","payload":{"n":3},"from":"user:ada"}',
		]);
		expect(calls.filter((call) => call.includes(inboxOf(id)))).toEqual([
			`highest ${inboxOf(id)}`,
			`highest ${inboxOf(id)}`,
			`highest ${inboxOf(id)}`,
		]);
	});

	it("one key under another payload, name or sender: KeyReused { id, flow, key }, its message naming the key, nothing appended; the refusals before it (NoSuchWait, a wait answered flow, NotAdmitted) and after it (a retry's hold, FlowEnded) record nothing under a key", async () => {
		const store = memoryStore();
		const id = "K.replies:k4";
		await begun(store, replies, id, undefined);
		await run(
			signal(store, replies, id, "msg", { n: 1 }, { key: "r-1" }).pipe(
				sentBy("ada"),
			),
		);
		const inbox = await run(store.load(inboxOf(id)));
		const others: ReadonlyArray<
			readonly [string, unknown, string | undefined]
		> = [
			["msg", { n: 2 }, "ada"],
			["msg", { n: 1, more: true }, "ada"],
			["msg", { n: 1 }, "bob"],
			["msg", { n: 1 }, undefined],
		];
		for (const [name, payload, by] of others) {
			const refused = await failing(
				signal(store, replies, id, name, payload, { key: "r-1" }).pipe(
					sentBy(by),
				),
			);
			const what = `${name} ${JSON.stringify(payload)} ${by}`;
			expect(refused, what).toBeInstanceOf(KeyReused);
			expect(refused, what).toMatchObject({
				id,
				flow: "K.replies",
				key: "r-1",
			});
		}
		expect(
			(new KeyReused({ id, flow: "K.replies", key: "r-1" }) as Error).message,
		).toBe(
			'K.replies:k4\'s inbox records the key "r-1" for another message, so none is recorded; next: give each message a key of its own',
		);
		expect(await run(store.load(inboxOf(id)))).toEqual(inbox);

		expect(
			await failing(signal(store, replies, id, "nope", {}, { key: "r-1" })),
		).toBeInstanceOf(NoSuchWait);
		const reported = flow("K.reported", () => waitFor("done"), {
			version: "1",
			input: Schema.Null,
			waits: { done: { answer: "flow", payload: Schema.Unknown } },
		});
		expect(
			await failing(
				signal(store, reported, "K.reported:k4", "done", {}, { key: "r-1" }),
			),
		).toBeInstanceOf(NotAdmitted);
		const starter = flow("K.starter", () => waitFor("approval"), {
			version: "1",
			input: Schema.Struct({}),
			waits: { approval: { answer: "starter", payload: Schema.Unknown } },
		});
		const owned = "K.starter:k4";
		await run(
			startFlow(store, {
				flow: starter,
				id: owned,
				input: {},
				by: "user:ada",
			}),
		);
		await run(
			signal(store, starter, owned, "approval", "yes", { key: "a-1" }).pipe(
				sentBy("ada"),
			),
		);
		expect(
			await failing(
				signal(store, starter, owned, "approval", "yes", { key: "a-1" }).pipe(
					sentBy("bob"),
				),
			),
		).toBeInstanceOf(NotAdmitted);
		expect(await payloads(store, owned)).toEqual([
			{
				type: "message_received",
				name: "approval",
				payload: "yes",
				from: "user:ada",
				key: "a-1",
			},
		]);
		const ended = "K.replies:k4-ended";
		await begun(store, replies, ended, undefined);
		await run(signal(store, replies, ended, "msg", 1, { key: "e-1" }));
		await run(signal(store, replies, ended, "msg", 2, { key: "e-2" }));
		await run(runFlow(replies, runOptions(store, ended)));
		const endedInbox = await run(store.load(inboxOf(ended)));

		expect(
			await failing(
				signal(store, replies, id, "retry", {}, { key: "r-2" }).pipe(
					sentBy("ada"),
				),
			),
		).toMatchObject({ _tag: "NotAdmitted", kind: "conflict" });
		expect(
			await failing(signal(store, replies, ended, "msg", 3, { key: "e-3" })),
		).toMatchObject({ _tag: "FlowEnded", end: "completed" });
		expect(await run(store.load(inboxOf(id)))).toEqual(inbox);
		expect(await run(store.load(inboxOf(ended)))).toEqual(endedInbox);
	});

	it("a keyed signal sent again is answered the fact it recorded, whatever its flow has done since, by the engine's signal and a staged signal alike: a retry after it resumed its held flow, now waiting; a message after its flow completed; a caller the wait does not admit is refused first and told nothing of either", async () => {
		const store = memoryStore();
		const id = "K.asked:k8";
		const asked = flow(
			"K.asked",
			() =>
				Effect.gen(function* () {
					yield* step("call", Effect.succeed({ result: 1 }));
					return yield* waitFor("msg");
				}),
			{
				version: "1",
				input: Schema.Null,
				waits: {
					msg: { answer: "starter", payload: Schema.Unknown },
					retry: { answer: "role:admin" },
				},
			},
		);
		await run(
			store.append([
				{
					entityId: id,
					facts: [
						{
							type: "flow_started",
							flow: "K.asked",
							input: null,
							version: "1",
							by: "user:ada",
						},
						{ type: "run_failed", worker: "w0", error: "Boom" },
						{
							type: "flow_held",
							reason: "failures",
							failures: 5,
							error: "Boom",
							inbox: 0,
							worker: "w0",
						},
					],
				},
			]),
		);
		const sentAgain = (
			name: string,
			payload: unknown,
			key: string,
			by?: string,
			role?: string,
		) =>
			Promise.all([
				Effect.runPromise(
					Effect.result(
						signal(store, asked, id, name, payload, { key }).pipe(
							sentBy(by, role),
						),
					),
				),
				Effect.runPromise(
					Effect.result(
						signalStaged(
							store,
							asked,
							id,
							name,
							payload,
							{ key },
							person(by, role),
						),
					),
				),
			]);
		const retry = await run(
			signal(store, asked, id, "retry", {}, { key: "r-1" }).pipe(
				sentBy("root", "admin"),
			),
		);
		expect(await failing(runFlow(asked, runOptions(store, id)))).toMatchObject({
			_tag: "Waiting",
			name: "msg",
		});
		expect((await run(store.instance(id)))?.state).toBe("waiting");
		expect(await sentAgain("retry", {}, "r-1", "root", "admin")).toMatchObject([
			{ _tag: "Success", success: retry },
			{ _tag: "Success", success: { recorded: retry } },
		]);
		expect(
			await failing(
				signal(store, asked, id, "retry", {}, { key: "r-2" }).pipe(
					sentBy("root", "admin"),
				),
			),
		).toMatchObject({
			_tag: "NotAdmitted",
			kind: "conflict",
			reason: `${id} is not held (waiting)`,
		});
		const notAdmin = {
			_tag: "Failure",
			failure: {
				_tag: "NotAdmitted",
				reason: expect.stringContaining(
					'K.asked\'s wait "retry" is answered by role:admin',
				),
			},
		};
		for (const [by, role] of [["bob"], ["bob", "staff"], []] as const) {
			const both = await sentAgain("retry", {}, "r-1", by, role);
			expect(both, `${by} ${role}`).toMatchObject([notAdmin, notAdmin]);
		}
		const message = await run(
			signal(store, asked, id, "msg", "hi", { key: "m-1" }).pipe(sentBy("ada")),
		);
		expect(await run(runFlow(asked, runOptions(store, id)))).toBe("hi");
		const inbox = await run(store.load(inboxOf(id)));
		expect(await sentAgain("msg", "hi", "m-1", "ada")).toMatchObject([
			{ _tag: "Success", success: message },
			{ _tag: "Success", success: { recorded: message } },
		]);
		const notStarter = {
			_tag: "Failure",
			failure: {
				_tag: "NotAdmitted",
				reason:
					'K.asked\'s wait "msg" is answered by its starter, the user who started it',
			},
		};
		expect(await sentAgain("msg", "hi", "m-1", "bob")).toMatchObject([
			notStarter,
			notStarter,
		]);
		expect(
			await failing(signal(store, asked, id, "msg", "hi").pipe(sentBy("ada"))),
		).toMatchObject({ _tag: "FlowEnded", end: "completed" });
		expect(await run(store.load(inboxOf(id)))).toEqual(inbox);
		expect(inbox.map((fact) => fact.payload.name)).toEqual(["retry", "msg"]);
	});

	it("a key the store cannot hold as given dies before the inbox is read, nothing written, on signal and on a staged signal alike", async () => {
		const store = memoryStore();
		const id = "K.replies:k6";
		await begun(store, replies, id, undefined);
		for (const [key, held] of [
			["r\u0000", "U+0000"],
			["r\ud800", "U+D800"],
		] as const) {
			const message = `signal: the key ${JSON.stringify(key)} holds ${held}, which the store cannot hold; next: give a key without it`;
			const sends: ReadonlyArray<Effect.Effect<unknown, unknown>> = [
				signal(store, replies, id, "msg", { n: 1 }, { key }).pipe(sentBy()),
				signalStaged(store, replies, id, "msg", { n: 1 }, { key }, person()),
			];
			for (const sent of sends) {
				const exit = await Effect.runPromiseExit(sent);
				expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toMatchObject({
					message,
				});
			}
		}
		expect(await payloads(store, id)).toEqual([]);
	});

	it("a keyed signal whose payload holds U+0000 or an unpaired surrogate, sent again, is answered the fact recorded first, its payload compared as the store holds it", async () => {
		const store = memoryStore();
		const id = "K.replies:k7";
		await begun(store, replies, id, undefined);
		const payload = { text: "a\u0000b\udc00" };
		const first = await run(
			signal(store, replies, id, "msg", payload, { key: "r-1" }),
		);
		expect(
			await run(signal(store, replies, id, "msg", payload, { key: "r-1" })),
		).toEqual(first);
		expect(await payloads(store, id)).toEqual([
			{
				type: "message_received",
				name: "msg",
				payload: { text: "a\ufffdb\ufffd" },
				key: "r-1",
			},
		]);
	});

	it("a flow completed, or failed, then rewound to its own end, its last raw fact the rewound and its visible journal ending, refuses a signal FlowEnded, nothing appended", async () => {
		const store = memoryStore();
		const id = "K.ended:k5";
		const ended = flow("K.ended", () => waitFor<string>("msg"), {
			version: "1",
			input: Schema.Undefined,
			waits,
		});
		await begun(store, ended, id, undefined);
		await run(signal(store, ended, id, "msg", "only"));
		expect(await run(runFlow(ended, runOptions(store, id)))).toBe("only");
		const done = await run(store.load(id));
		const last = done.at(-1)?.seq ?? 0;
		await run(rewind(store, id, last));
		const completed = await run(store.load(id));
		expect(completed.at(-1)).toMatchObject({
			kind: "rewound",
			payload: { to: last },
		});
		expect(kinds(visible(completed)).at(-1)).toBe("flow_completed");
		const inbox = await run(store.load(inboxOf(id)));
		expect(
			await failing(signal(store, ended, id, "msg", "late")),
		).toMatchObject({ _tag: "FlowEnded", id, end: "completed" });
		expect(await run(store.load(inboxOf(id)))).toEqual(inbox);
		expect(await run(store.load(id))).toEqual(completed);

		const u = await u8();
		const top = u.rerun.at(-1)?.seq ?? 0;
		expect(kinds(u.rerun).at(-1)).toBe("flow_failed");
		await run(rewind(u.store, u.id, top));
		const failed = await run(u.store.load(u.id));
		expect(failed.at(-1)?.kind).toBe("rewound");
		expect(
			await failing(signal(u.store, u.definition, u.id, "approval", "late")),
		).toMatchObject({ _tag: "FlowEnded", id: u.id, end: "failed" });
		expect(await run(u.store.load(inboxOf(u.id)))).toEqual([]);
		expect(await run(u.store.load(u.id))).toEqual(failed);
	});
});

describe("a wait ends on another cause in the body", () => {
	const waits = {
		msg: { answer: "anyone" as const, payload: Schema.Unknown },
		cancel: { answer: "anyone" as const, payload: Schema.Unknown },
		retry: { answer: "anyone" as const },
	};
	const runOptions = (
		store: Store,
		id: string,
		extra: { readonly interval?: number } = {},
	) => ({ store, id, input: undefined as never, worker: "w0", ...extra });
	const text = (fact: Fact | undefined) => JSON.stringify(fact?.payload);
	const waitSpans = (id: string, rows: ReadonlyArray<Fact>) =>
		traceOf(id, rows, undefined)
			?.spans.filter((span) => span.kind === "wait")
			.map((span) => span.attributes);
	const ranging = (inner: Store) => {
		const loads: Array<string> = [];
		const store: Store = {
			...inner,
			load: (entityId, range) =>
				Effect.suspend(() => {
					loads.push(
						`${entityId} ${range?.after === undefined ? "whole" : `after ${range.after}`}`,
					);
					return inner.load(entityId, range);
				}),
		};
		return { store, loads };
	};

	it("waitFor(msg, { or: [cancel] }) ends on a cancel sent while it waits, answering { took: cancel, payload }, runnable reading its row and loading nothing; a later waitFor(cancel) does not take that signal again and a second cancel ends it; the facts' bytes and the span's took; a cancel answered flow refused to a person, NotAdmitted with nothing appended, and taken from a child's reportTo", async () => {
		const store = memoryStore();
		const id = "C.one:c1";
		const causes = flow(
			"C.one",
			() =>
				Effect.gen(function* () {
					const first = yield* waitFor("msg", { or: ["cancel"] });
					const second = yield* waitFor("cancel");
					return { first, second };
				}),
			{ version: "1", input: Schema.Undefined, waits },
		);
		expect(await failing(runFlow(causes, runOptions(store, id)))).toMatchObject(
			{ _tag: "Waiting", name: "msg" },
		);
		await run(signal(store, causes, id, "cancel", { why: "stop" }));
		const ranged = ranging(store);
		expect(await run(runnable(ranged.store, id))).toBe(true);
		expect(ranged.loads).toEqual([]);
		expect(await failing(runFlow(causes, runOptions(store, id)))).toMatchObject(
			{ _tag: "Waiting", name: "cancel" },
		);
		expect(await run(runnable(store, id))).toBe(false);
		await run(signal(store, causes, id, "cancel", { why: "again" }));
		expect(await run(runnable(store, id))).toBe(true);
		expect(await run(runFlow(causes, runOptions(store, id)))).toEqual({
			first: { took: "cancel", payload: { why: "stop" } },
			second: { why: "again" },
		});
		const rows = await run(store.load(id));
		expect(kinds(rows)).toEqual([
			"flow_started",
			"wait_started",
			"wait_ended",
			"wait_started",
			"wait_ended",
			"flow_completed",
		]);
		expect(rows.slice(1, 5).map(text)).toEqual([
			'{"type":"wait_started","name":"msg","kind":"signal","or":["cancel"],"worker":"w0"}',
			'{"type":"wait_ended","name":"msg","signal":1,"took":"cancel","payload":{"why":"stop"},"worker":"w0"}',
			'{"type":"wait_started","name":"cancel","kind":"signal","worker":"w0"}',
			'{"type":"wait_ended","name":"cancel","signal":2,"payload":{"why":"again"},"worker":"w0"}',
		]);
		expect(waitSpans(id, rows)).toEqual([
			{
				"psytogen.wait": "msg",
				"psytogen.wait.kind": "signal",
				"psytogen.worker": "w0",
				"psytogen.wait.took": "cancel",
			},
			{
				"psytogen.wait": "cancel",
				"psytogen.wait.kind": "signal",
				"psytogen.worker": "w0",
			},
		]);

		const P = "C.parent:p1";
		const parent = flow(
			"C.parent",
			() => waitFor("answer", { or: ["cancel"] }),
			{
				version: "1",
				input: Schema.Undefined,
				waits: {
					answer: { answer: "anyone", payload: Schema.Unknown },
					cancel: { answer: "flow", payload: Schema.Unknown },
					retry: { answer: "anyone" },
				},
			},
		);
		const watchdog = flow(
			"C.watch",
			() =>
				Effect.gen(function* () {
					yield* step(
						"report",
						Effect.as(reportTo(parent, P, "cancel", { by: "the watchdog" }), {
							result: 1,
						}),
					);
					return "reported";
				}),
			{ version: "1", input: Schema.Undefined, waits: {} },
		);
		expect(await failing(runFlow(parent, runOptions(store, P)))).toMatchObject({
			_tag: "Waiting",
			name: "answer",
		});
		expect(
			await failing(
				signal(store, parent, P, "cancel", { timeout: true }).pipe(
					sentBy("u-7"),
				),
			),
		).toBeInstanceOf(NotAdmitted);
		expect(await run(store.load(inboxOf(P)))).toEqual([]);
		expect(await run(runnable(store, P))).toBe(false);
		await run(startedUnder(store, watchdog, "C.watch:w1", undefined, P));
		expect(await run(runFlow(watchdog, runOptions(store, "C.watch:w1")))).toBe(
			"reported",
		);
		expect(await run(runnable(store, P))).toBe(true);
		expect(await run(runFlow(parent, runOptions(store, P)))).toEqual({
			took: "cancel",
			payload: { by: "the watchdog" },
			from: "flow:C.watch:w1",
		});
	});

	it("waitFor(msg, { within: 200 }) writes its deadline once as until and never sleeps in the run: in process it fails Waiting at once, its cell showing until, and once the store's clock has passed it ends { timedOut: true }, its span carrying until and timed_out; under a worker runnable is false before the deadline and true after; a signal recorded at or after the deadline is not taken", async () => {
		let now = 1_000_000;
		const store = memoryStore({ clock: () => now });
		const timed = flow("C.timed", () => waitFor("msg", { within: 200 }), {
			version: "1",
			input: Schema.Undefined,
			waits,
		});

		const id = "C.timed:t1";
		const begun = Date.now();
		const first = await failing(
			Effect.timeout(runFlow(timed, runOptions(store, id)), "1 second"),
		);
		expect(first).toBeInstanceOf(Waiting);
		expect(first).toMatchObject({ id, name: "msg" });
		expect(Date.now() - begun).toBeLessThan(1000);
		const opened = await run(store.load(id));
		expect(kinds(opened)).toEqual(["flow_started", "wait_started"]);
		expect(text(opened[1])).toBe(
			'{"type":"wait_started","name":"msg","kind":"signal","until":1000200,"worker":"w0"}',
		);
		expect((await cellOf(store, id)).wait).toEqual({
			name: "msg",
			kind: "signal",
			until: new Date(1_000_200).toISOString(),
		});
		expect(await run(runnable(store, id))).toBe(false);
		now += 250;
		expect(await run(runFlow(timed, runOptions(store, id)))).toEqual({
			timedOut: true,
		});
		const rows = await run(store.load(id));
		expect(kinds(rows)).toEqual([
			"flow_started",
			"wait_started",
			"wait_ended",
			"flow_completed",
		]);
		expect(text(rows[1])).toBe(text(opened[1]));
		expect(text(rows[2])).toBe(
			'{"type":"wait_ended","name":"msg","timedOut":true,"worker":"w0"}',
		);
		expect(waitSpans(id, rows)).toEqual([
			{
				"psytogen.wait": "msg",
				"psytogen.wait.kind": "signal",
				"psytogen.wait.until": new Date(1_000_200).toISOString(),
				"psytogen.worker": "w0",
				"psytogen.wait.timed_out": true,
			},
		]);
		expect(await run(store.load(inboxOf(id)))).toEqual([]);

		const swept = "C.timed:t2";
		expect(
			await failing(runFlow(timed, runOptions(store, swept, { interval: 50 }))),
		).toMatchObject({ _tag: "Waiting", name: "msg" });
		const until = Number((await run(store.load(swept)))[1]?.payload.until);
		expect(until).toBe(now + 200);
		expect(await run(runnable(store, swept))).toBe(false);
		expect(await run(runnable(store, swept, until - 1))).toBe(false);
		expect(await run(runnable(store, swept, until))).toBe(true);
		now += 250;
		expect(await run(runnable(store, swept))).toBe(true);
		expect(
			await run(runFlow(timed, runOptions(store, swept, { interval: 50 }))),
		).toEqual({ timedOut: true });

		const late = "C.timed:t3";
		await failing(runFlow(timed, runOptions(store, late, { interval: 50 })));
		const lateUntil = Number((await run(store.load(late)))[1]?.payload.until);
		now += 250;
		const sent = await run(signal(store, timed, late, "msg", { text: "late" }));
		expect(sent.recordedAt.getTime()).toBeGreaterThanOrEqual(lateUntil);
		expect(
			await run(runFlow(timed, runOptions(store, late, { interval: 50 }))),
		).toEqual({ timedOut: true });
		expect(text((await run(store.load(late)))[2])).toBe(
			'{"type":"wait_ended","name":"msg","timedOut":true,"worker":"w0"}',
		);
		expect(await run(store.load(inboxOf(late)))).toEqual([sent]);
	});

	it("a deadline judges when a signal was recorded, never when the run reads it: waitFor(msg, { within: 200 }) then waitFor(msg), on a clock the test moves; (a) a signal recorded 1 ms before until and read by a run 10 s after it is taken, { took: msg }; (b) one recorded at until is not, the first wait ends { timedOut: true } and the second takes it, its wait_ended.signal the signal's seq; (c) runnable is true from until on with that signal there, and each journal replays with no divergence", async () => {
		let now = 1_000_000;
		const store = memoryStore({ clock: () => now });
		const twice = flow(
			"C.twice",
			() =>
				Effect.gen(function* () {
					const first = yield* waitFor("msg", { within: 200 });
					const second = yield* waitFor("msg");
					return { first, second };
				}),
			{ version: "1", input: Schema.Undefined, waits },
		);
		const opened = async (id: string) => {
			expect(
				await failing(runFlow(twice, runOptions(store, id))),
			).toMatchObject({ _tag: "Waiting", name: "msg" });
			const until = Number((await run(store.load(id)))[1]?.payload.until);
			expect(until).toBe(now + 200);
			return until;
		};
		const replayed = async (id: string) =>
			(await run(replay(twice, { store, id }))).divergence;

		const early = "C.twice:a";
		const earlyUntil = await opened(early);
		now = earlyUntil - 1;
		const inTime = await run(
			signal(store, twice, early, "msg", { text: "in time" }),
		);
		expect(inTime.recordedAt.getTime()).toBe(earlyUntil - 1);
		now += 10_000;
		expect(
			await failing(runFlow(twice, runOptions(store, early))),
		).toMatchObject({ _tag: "Waiting", name: "msg" });
		await run(signal(store, twice, early, "msg", { text: "next" }));
		expect(await run(runFlow(twice, runOptions(store, early)))).toEqual({
			first: { took: "msg", payload: { text: "in time" } },
			second: { text: "next" },
		});
		expect(await replayed(early)).toBeUndefined();

		const atUntil = "C.twice:b";
		const until = await opened(atUntil);
		now = until;
		const late = await run(
			signal(store, twice, atUntil, "msg", { text: "late" }),
		);
		expect(late.recordedAt.getTime()).toBe(until);
		expect(await run(runnable(store, atUntil))).toBe(true);
		expect(await run(runnable(store, atUntil, until + 10_000))).toBe(true);
		expect(await run(runFlow(twice, runOptions(store, atUntil)))).toEqual({
			first: { timedOut: true },
			second: { text: "late" },
		});
		const rows = await run(store.load(atUntil));
		expect(rows.slice(2, 5).map(text)).toEqual([
			'{"type":"wait_ended","name":"msg","timedOut":true,"worker":"w0"}',
			'{"type":"wait_started","name":"msg","kind":"signal","worker":"w0"}',
			`{"type":"wait_ended","name":"msg","signal":${late.seq},"payload":{"text":"late"},"worker":"w0"}`,
		]);
		expect(await replayed(atUntil)).toBeUndefined();
	});

	it("a late signal ends the search, never passed by: an inbox whose seq 1 was recorded at the deadline and seq 2 1 ms before it ends waitFor(msg, { within: 200 }) { timedOut: true }, its wait_ended holding no signal, and the two waitFor(msg) after it take seq 1, then seq 2", async () => {
		let now = 1_000_000;
		const clock = () => now;
		const thrice = flow(
			"C.thrice",
			() =>
				Effect.gen(function* () {
					const first = yield* waitFor("msg", { within: 200 });
					const second = yield* waitFor("msg");
					const third = yield* waitFor("msg");
					return { first, second, third };
				}),
			{ version: "1", input: Schema.Undefined, waits },
		);
		const id = "C.thrice:t1";
		const store = memoryStore({ clock });
		await failing(runFlow(thrice, runOptions(store, id)));
		const journal = await run(store.load(id));
		const until = Number(journal[1]?.payload.until);
		now = until;
		const one = await run(signal(store, thrice, id, "msg", { n: 1 }));
		now = until + 1;
		const two = await run(signal(store, thrice, id, "msg", { n: 2 }));
		const seeded = memoryStore({
			clock,
			facts: [...journal, one, { ...two, recordedAt: new Date(until - 1) }],
		});
		const inbox = await run(seeded.load(inboxOf(id)));
		expect(
			inbox.map((fact) => [fact.seq, fact.recordedAt.getTime() - until]),
		).toEqual([
			[1, 0],
			[2, -1],
		]);
		expect(await run(runFlow(thrice, runOptions(seeded, id)))).toEqual({
			first: { timedOut: true },
			second: { n: 1 },
			third: { n: 2 },
		});
		const ended = (await run(seeded.load(id))).filter(
			(fact) => fact.kind === "wait_ended",
		);
		expect(ended.map(text)).toEqual([
			'{"type":"wait_ended","name":"msg","timedOut":true,"worker":"w0"}',
			'{"type":"wait_ended","name":"msg","signal":1,"payload":{"n":1},"worker":"w0"}',
			'{"type":"wait_ended","name":"msg","signal":2,"payload":{"n":2},"worker":"w0"}',
		]);
	});

	it("a wait given within: undefined records no deadline and is never timed out", async () => {
		let now = 1_000_000;
		const store = memoryStore({ clock: () => now });
		const open = flow("C.open", () => waitFor("msg", { within: undefined }), {
			version: "1",
			input: Schema.Undefined,
			waits,
		});
		const id = "C.open:o1";
		expect(await failing(runFlow(open, runOptions(store, id)))).toMatchObject({
			_tag: "Waiting",
			name: "msg",
		});
		const opened = await run(store.load(id));
		expect(kinds(opened)).toEqual(["flow_started", "wait_started"]);
		expect(text(opened[1])).toBe(
			'{"type":"wait_started","name":"msg","kind":"signal","worker":"w0"}',
		);
		expect((await cellOf(store, id)).wait).toEqual({
			name: "msg",
			kind: "signal",
		});
		now += 1e12;
		expect(await run(runnable(store, id))).toBe(false);
		expect(await failing(runFlow(open, runOptions(store, id)))).toMatchObject({
			_tag: "Waiting",
			name: "msg",
		});
		expect(await run(store.load(id))).toEqual(opened);
		await run(signal(store, open, id, "msg", { text: "late" }));
		expect(await run(runFlow(open, runOptions(store, id)))).toEqual({
			took: "msg",
			payload: { text: "late" },
		});
	});

	it("the policy-edit wake: a claim waiting waitFor(decision, { or: [policy] }) at a stage the policy then removes is runnable on the policy signal and completes { done: [manager] }; the same claim on waitFor(decision) alone is not runnable", async () => {
		const POLICY = "Policy:p";
		for (const or of [true, false]) {
			const store = memoryStore();
			await run(
				store.append([
					{
						entityId: POLICY,
						after: 0,
						facts: [{ type: "stages_set", stages: ["manager", "finance"] }],
					},
				]),
			);
			const claim = flow(
				"C.claim",
				() =>
					Effect.gen(function* () {
						let reads = 0;
						const read = () => {
							reads += 1;
							return step(
								"read",
								Effect.map(Effect.orDie(store.load(POLICY)), (facts) => ({
									result: facts.at(-1)?.payload.stages as ReadonlyArray<string>,
								})),
								{ key: reads },
							);
						};
						let stages = yield* read();
						const done: Array<string> = [];
						for (;;) {
							const next = stages.find((stage) => !done.includes(stage));
							if (next === undefined) return { done };
							const ended: WaitEnd = or
								? yield* waitFor("decision", { or: ["policy"] })
								: { took: "decision", payload: yield* waitFor("decision") };
							if ("took" in ended && ended.took === "policy") {
								stages = yield* read();
								continue;
							}
							done.push(next);
							yield* step("approve", Effect.succeed({ result: next }), {
								key: next,
							});
						}
					}),
				{
					version: "1",
					input: Schema.Undefined,
					waits: {
						decision: { answer: "anyone", payload: Schema.Unknown },
						policy: { answer: "anyone", payload: Schema.Unknown },
						retry: { answer: "anyone" },
					},
				},
			);
			const id = `C.claim:${or ? "or" : "plain"}`;
			await failing(runFlow(claim, runOptions(store, id)));
			await run(signal(store, claim, id, "decision", { verdict: "approve" }));
			expect(
				await failing(runFlow(claim, runOptions(store, id))),
				String(or),
			).toMatchObject({ _tag: "Waiting", name: "decision" });
			await run(
				store.append([
					{
						entityId: POLICY,
						after: 1,
						facts: [{ type: "stages_set", stages: ["manager"] }],
					},
				]),
			);
			await run(signal(store, claim, id, "policy", { seq: 2 }));
			if (or) {
				expect(await run(runnable(store, id))).toBe(true);
				expect(await run(runFlow(claim, runOptions(store, id)))).toEqual({
					done: ["manager"],
				});
			} else {
				expect(await run(runnable(store, id))).toBe(false);
				expect(
					await failing(runFlow(claim, runOptions(store, id))),
				).toMatchObject({ _tag: "Waiting", name: "decision" });
			}
		}
	});

	it("what a wait writes, byte for byte: waitFor(msg), waitFor(msg, {}) and waitFor(msg, { or: [] }) write the same wait_started and wait_ended, and one with or ended by its own name writes or on its wait_started and a wait_ended with no took; the first answers the payload, the others { took: msg, payload }", async () => {
		const forms: ReadonlyArray<
			readonly [string, Flow<never, unknown, unknown>]
		> = [
			[
				"waitFor(msg)",
				flow("C.four", () => waitFor("msg"), {
					version: "1",
					input: Schema.Undefined,
					waits,
				}),
			],
			[
				"waitFor(msg, {})",
				flow("C.four", () => waitFor("msg", {}), {
					version: "1",
					input: Schema.Undefined,
					waits,
				}),
			],
			[
				"waitFor(msg, { or: [] })",
				flow("C.four", () => waitFor("msg", { or: [] }), {
					version: "1",
					input: Schema.Undefined,
					waits,
				}),
			],
			[
				"waitFor(msg, { or: [cancel] })",
				flow("C.four", () => waitFor("msg", { or: ["cancel"] }), {
					version: "1",
					input: Schema.Undefined,
					waits,
				}),
			],
		];
		const seen: Array<unknown> = [];
		for (const [form, definition] of forms) {
			const store = memoryStore();
			const id = "C.four:f1";
			await failing(runFlow(definition, runOptions(store, id)));
			await run(signal(store, definition, id, "msg", { text: "hi" }));
			const answer = await run(runFlow(definition, runOptions(store, id)));
			const rows = await run(store.load(id));
			seen.push([form, kinds(rows), text(rows[1]), text(rows[2]), answer]);
		}
		const order = [
			"flow_started",
			"wait_started",
			"wait_ended",
			"flow_completed",
		];
		const started =
			'{"type":"wait_started","name":"msg","kind":"signal","worker":"w0"}';
		const ended =
			'{"type":"wait_ended","name":"msg","signal":1,"payload":{"text":"hi"},"worker":"w0"}';
		const took = { took: "msg", payload: { text: "hi" } };
		expect(seen).toEqual([
			["waitFor(msg)", order, started, ended, { text: "hi" }],
			["waitFor(msg, {})", order, started, ended, took],
			["waitFor(msg, { or: [] })", order, started, ended, took],
			[
				"waitFor(msg, { or: [cancel] })",
				order,
				'{"type":"wait_started","name":"msg","kind":"signal","or":["cancel"],"worker":"w0"}',
				ended,
				took,
			],
		]);
	});

	it("a cause-ended wait replays clean by its name and kind; a body filing the cause as an answer diverges at its next step; waitFor(msg) alone diverges at the wait's end naming the cause, and so does a timed-out end under a body with no within or with or alone", async () => {
		const body = (kind: "or" | "filing" | "plain") =>
			flow(
				"C.five",
				() =>
					Effect.gen(function* () {
						if (kind === "plain") {
							yield* waitFor("msg");
							yield* step("cleanup", Effect.succeed({ result: 1 }));
							return "cancelled";
						}
						const ended = yield* waitFor("msg", { or: ["cancel"] });
						if (kind === "or" && "took" in ended && ended.took === "cancel") {
							yield* step("cleanup", Effect.succeed({ result: 1 }));
							return "cancelled";
						}
						yield* step("record", Effect.succeed({ result: null }));
						return "answered";
					}),
				{ version: "1", input: Schema.Undefined, waits },
			);
		const store = memoryStore();
		const id = "C.five:r1";
		await failing(runFlow(body("or"), runOptions(store, id)));
		await run(signal(store, body("or"), id, "cancel", { why: "stop" }));
		expect(await run(runFlow(body("or"), runOptions(store, id)))).toBe(
			"cancelled",
		);
		const rows = await run(store.load(id));
		const replayed = async (definition: Flow<never, unknown, unknown>) =>
			(await run(replay(definition, { store, id }))).divergence;
		expect(await replayed(body("or"))).toBeUndefined();
		expect(await replayed(body("filing"))).toBe(
			"step record: the journal holds step cleanup here",
		);
		expect(await replayed(body("plain"))).toBe(
			"the end of wait msg: the journal holds the end of wait msg by cancel here",
		);
		expect(await run(store.load(id))).toEqual(rows);

		let now = 1_000_000;
		const clocked = memoryStore({ clock: () => now });
		const timed = (form: "within" | "plain" | "or") =>
			flow(
				"C.fivet",
				() =>
					Effect.gen(function* () {
						if (form === "plain") yield* waitFor("msg");
						else {
							yield* waitFor(
								"msg",
								form === "within" ? { within: 200 } : { or: ["cancel"] },
							);
						}
						yield* step("after", Effect.succeed({ result: 1 }));
						return "on";
					}),
				{ version: "1", input: Schema.Undefined, waits },
			);
		const tid = "C.fivet:r2";
		await failing(runFlow(timed("within"), runOptions(clocked, tid)));
		now += 250;
		expect(await run(runFlow(timed("within"), runOptions(clocked, tid)))).toBe(
			"on",
		);
		const replayedAt = async (definition: Flow<never, unknown, unknown>) =>
			(await run(replay(definition, { store: clocked, id: tid }))).divergence;
		expect(await replayedAt(timed("within"))).toBeUndefined();
		for (const form of ["plain", "or"] as const) {
			expect(await replayedAt(timed(form)), form).toBe(
				"the end of wait msg: the journal holds the end of wait msg at its deadline here",
			);
		}
	});
});

describe("a report follows the conversation", () => {
	const PARENT = "Nested.thread";
	const C = "Nested.reporter:c6";
	const payload = { text: "done" };
	const waits = {
		"child-done": { answer: "flow" as const, payload: Schema.Unknown },
	};
	const childWaits = {
		go: { answer: "anyone" as const, payload: Schema.Unknown },
	};

	const thread = (spawnAt: number, last: number) => {
		const store = memoryStore();
		const child = flow(
			"Nested.reporter",
			(input) =>
				Effect.gen(function* () {
					yield* waitFor("go");
					return yield* step(
						"report",
						Effect.gen(function* () {
							yield* reportTo(
								{ name: PARENT, waits },
								input.parent,
								"child-done",
								payload,
							);
							return { result: inboxOf(input.parent) };
						}),
					);
				}),
			{
				version: "1",
				input: Schema.Struct({ parent: Schema.String }),
				waits: childWaits,
			},
		);
		const parent = flow(
			PARENT,
			(input) =>
				Effect.gen(function* () {
					const { id } = yield* FlowContext;
					if (input.segment === spawnAt) {
						yield* step(
							"spawn",
							Effect.gen(function* () {
								yield* started(child, C, { parent: id });
								return { result: C };
							}),
						);
					}
					if (input.segment < last) {
						return yield* step(
							"close",
							continueAs({ segment: input.segment + 1 }),
						);
					}
					return yield* waitFor("child-done");
				}),
			{ version: "1", input: Schema.Struct({ segment: Schema.Number }), waits },
		);
		const runOf = <I, A, E>(definition: Flow<I, A, E>, id: string, input: I) =>
			run(
				Effect.result(runFlow(definition, { store, id, input, worker: "w0" })),
			);
		const inbox = async (id: string) =>
			(await run(store.load(inboxOf(id)))).map((fact) => fact.payload);
		return { store, child, parent, runOf, inbox };
	};
	const report = {
		type: "message_received",
		name: "child-done",
		payload,
		from: `flow:${C}`,
	};

	it("a child reporting after its parent closed into #2 lands on the thread's inbox, which every segment reads, and #2's wait takes it; a child of #2 reporting after #2 closed into #3 lands on #3's; a report to an ended parent is refused FlowEnded, its step failing and nothing landing on the parent's inbox", async () => {
		const P = `${PARENT}:p6`;
		for (const [spawnAt, last] of [
			[1, 2],
			[2, 3],
		] as const) {
			const at = thread(spawnAt, last);
			const holder = `${P}#${last}`;
			for (let segment = 1; segment < last; segment += 1) {
				const id = segment === 1 ? P : `${P}#${segment}`;
				expect(await at.runOf(at.parent, id, { segment })).toMatchObject({
					_tag: "Success",
					success: `${P}#${segment + 1}`,
				});
			}
			expect(await run(holderOf(at.store, P))).toBe(holder);
			expect(
				await at.runOf(at.parent, holder, { segment: last }),
			).toMatchObject({
				_tag: "Failure",
				failure: { _tag: "Waiting", name: "child-done" },
			});
			expect(await at.runOf(at.child, C, { parent: "" })).toMatchObject({
				_tag: "Failure",
				failure: { _tag: "Waiting", name: "go" },
			});
			await run(signal(at.store, at.child, C, "go", null));
			const spawner = spawnAt === 1 ? P : `${P}#${spawnAt}`;
			expect((await run(at.store.load(C)))[0]?.payload).toMatchObject({
				input: { parent: spawner },
			});
			expect(await at.runOf(at.child, C, { parent: "" })).toMatchObject({
				_tag: "Success",
				success: inboxOf(holder),
			});
			expect(await at.inbox(holder), `spawned by ${spawner}`).toEqual([
				report,
				endOf(C, { ended: "completed", result: inboxOf(holder) }),
			]);
			expect(inboxOf(spawner)).toBe(inboxOf(holder));
			expect(
				await at.runOf(at.parent, holder, { segment: last }),
			).toMatchObject({
				_tag: "Success",
				success: payload,
			});
		}

		const at = thread(1, 1);
		const ended = flow(
			PARENT,
			() =>
				step(
					"spawn",
					Effect.gen(function* () {
						yield* started(at.child, C, { parent: P });
						return { result: C };
					}),
				),
			{ version: "1", input: Schema.Undefined },
		);
		expect(await at.runOf(ended, P, undefined)).toMatchObject({
			_tag: "Success",
			success: C,
		});
		await run(signal(at.store, at.child, C, "go", null));
		expect(await at.runOf(at.child, C, { parent: "" })).toMatchObject({
			_tag: "Failure",
			failure: { _tag: "FlowEnded", id: P, end: "completed" },
		});
		expect(await at.inbox(P)).toEqual([]);
		expect((await run(at.store.load(P))).at(-1)?.kind).toBe("flow_completed");
	});

	it("a report racing its parent's close: the child's step, its holder read before the close and its append after it, lands on the thread's inbox once with no step_conflicted, its end after it, and #2's wait takes it", async () => {
		const base = memoryStore();
		const P = `${PARENT}:p1`;
		const child = flow(
			"Nested.reporter",
			(input) =>
				Effect.gen(function* () {
					yield* waitFor("go");
					return yield* step(
						"report",
						Effect.gen(function* () {
							yield* reportTo(
								{ name: PARENT, waits },
								input.parent,
								"child-done",
								payload,
							);
							return { result: inboxOf(input.parent) };
						}),
					);
				}),
			{
				version: "1",
				input: Schema.Struct({ parent: Schema.String }),
				waits: childWaits,
			},
		);
		const parent = flow(
			PARENT,
			(input) =>
				Effect.gen(function* () {
					const { id } = yield* FlowContext;
					if (input.segment === 1) {
						yield* step(
							"spawn",
							Effect.gen(function* () {
								yield* started(child, C, { parent: id });
								return { result: C };
							}),
						);
						yield* waitFor("next");
						return yield* step("close", continueAs({ segment: 2 }));
					}
					return yield* waitFor("child-done");
				}),
			{
				version: "1",
				input: Schema.Struct({ segment: Schema.Number }),
				waits: {
					...waits,
					next: { answer: "anyone" as const, payload: Schema.Unknown },
				},
			},
		);
		const runOf = <I, A, E>(
			definition: Flow<I, A, E>,
			store: Store,
			id: string,
			input: I,
			worker = "w0",
		) => run(Effect.result(runFlow(definition, { store, id, input, worker })));
		const lines = async (id: string) =>
			(await run(base.load(id))).map(
				(fact) =>
					`${fact.seq}:${fact.kind}${typeof fact.payload.name === "string" ? `:${fact.payload.name}` : ""}`,
			);
		expect(await runOf(parent, base, P, { segment: 1 })).toMatchObject({
			_tag: "Failure",
			failure: { _tag: "Waiting", name: "next" },
		});
		expect(await runOf(child, base, C, { parent: "" })).toMatchObject({
			_tag: "Failure",
			failure: { _tag: "Waiting", name: "go" },
		});
		await run(signal(base, child, C, "go", null));
		await run(signal(base, parent, P, "next", "close now"));
		let raced = false;
		const racing: Store = {
			...base,
			append: (writes, options) =>
				Effect.gen(function* () {
					if (!raced && writes.some((w) => w.entityId === inboxOf(P))) {
						raced = true;
						expect(
							yield* Effect.result(
								runFlow(parent, {
									store: base,
									id: P,
									input: { segment: 1 },
									worker: "w1",
								}),
							),
						).toMatchObject({ _tag: "Success", success: `${P}#2` });
					}
					return yield* base.append(writes, options);
				}),
		};
		expect(await runOf(child, racing, C, { parent: "" })).toMatchObject({
			_tag: "Success",
			success: inboxOf(P),
		});
		expect(raced).toBe(true);
		expect(await lines(inboxOf(P))).toEqual([
			"1:message_received:next",
			"2:message_received:child-done",
			"3:message_received:ended:Nested.reporter:c6",
		]);
		expect(await run(holderOf(base, P))).toBe(`${P}#2`);
		expect(await runOf(parent, base, `${P}#2`, { segment: 2 })).toMatchObject({
			_tag: "Success",
			success: payload,
		});
		expect(await lines(C)).toEqual([
			"1:flow_started",
			"2:wait_started:go",
			"3:wait_ended:go",
			"4:step_started",
			"5:step_completed",
			"6:flow_completed",
		]);
	});

	it("a report to a parent that handed its thread to B, which then closed into B#2: P/thread names B and B/thread nothing, B#2 being B's thread's greatest segment, so holderOf(P) is B#2; the child's first run lands its report on B's thread inbox after next, the child's journal no step_conflicted; B#2's wait answered flow takes it and B#2 completes with the payload", async () => {
		const store = memoryStore();
		const P = "Nested.handing:p2a";
		const B = "Nested.chat:b2a";
		const child = flow(
			"Nested.reporter",
			(input) =>
				Effect.gen(function* () {
					yield* waitFor("go");
					return yield* step(
						"report",
						Effect.gen(function* () {
							yield* reportTo(chat, input.parent, "child-done", payload);
							return { result: inboxOf(B) };
						}),
					);
				}),
			{
				version: "1",
				input: Schema.Struct({ parent: Schema.String }),
				waits: childWaits,
			},
		);
		const chat = flow(
			"Nested.chat",
			(input) =>
				Effect.gen(function* () {
					if (input.segment === 1) {
						yield* waitFor("next");
						return yield* step("close", continueAs({ segment: 2 }));
					}
					return yield* waitFor("child-done");
				}),
			{
				version: "1",
				input: Schema.Struct({ segment: Schema.Number }),
				waits: {
					...waits,
					next: { answer: "anyone" as const, payload: Schema.Unknown },
				},
			},
		);
		const parent = flow(
			"Nested.handing",
			() =>
				step(
					"handoff",
					Effect.gen(function* () {
						const context = yield* FlowContext;
						const thread = threadOf(context.id);
						yield* started(child, C, { parent: context.id });
						yield* started(chat, B, { segment: 1 });
						yield* stage({
							entityId: thread,
							after: yield* context.store.highest(thread),
							facts: [{ type: "thread_held", flow: B }],
						});
						return { result: B };
					}),
				),
			{ version: "1", input: Schema.Undefined },
		);
		const runOf = <I, A, E>(definition: Flow<I, A, E>, id: string, input: I) =>
			run(
				Effect.result(runFlow(definition, { store, id, input, worker: "w0" })),
			);
		expect(await runOf(parent, P, undefined)).toMatchObject({
			_tag: "Success",
			success: B,
		});
		expect(await runOf(chat, B, { segment: 1 })).toMatchObject({
			_tag: "Failure",
			failure: { _tag: "Waiting", name: "next" },
		});
		await run(signal(store, chat, B, "next", "close now"));
		expect(await runOf(chat, B, { segment: 1 })).toMatchObject({
			_tag: "Success",
			success: `${B}#2`,
		});
		expect(await runOf(chat, `${B}#2`, { segment: 1 })).toMatchObject({
			_tag: "Failure",
			failure: { _tag: "Waiting", name: "child-done" },
		});
		expect(await runOf(child, C, { parent: "" })).toMatchObject({
			_tag: "Failure",
			failure: { _tag: "Waiting", name: "go" },
		});
		await run(signal(store, child, C, "go", null));
		expect(await run(holderOf(store, P))).toBe(`${B}#2`);
		expect(await run(store.load(threadOf(B)))).toEqual([]);
		expect(await runOf(child, C, { parent: "" })).toMatchObject({
			_tag: "Success",
			success: inboxOf(`${B}#2`),
		});
		expect(
			(await run(store.load(inboxOf(`${B}#2`)))).map((fact) => fact.payload),
		).toEqual([
			{ type: "message_received", name: "next", payload: "close now" },
			report,
			endOf(C, { ended: "completed", result: inboxOf(`${B}#2`) }),
		]);
		expect(kinds(await run(store.load(C)))).toEqual([
			"flow_started",
			"wait_started",
			"wait_ended",
			"step_started",
			"step_completed",
			"flow_completed",
		]);
		expect(await runOf(chat, `${B}#2`, { segment: 1 })).toMatchObject({
			_tag: "Success",
			success: payload,
		});
	});
});

describe("a wait, a guard and a step are not left behind", () => {
	const anyone = { answer: "anyone" as const, payload: Schema.Unknown };
	const waits = {
		approval: anyone,
		approve: anyone,
		retry: { answer: "anyone" as const },
	};
	const FORMS = {
		race: () => Effect.race(waitFor("approval"), wait("deadline", "2 seconds")),
		all: () =>
			Effect.all([waitFor("approval"), wait("deadline", "2 seconds")], {
				concurrency: 2,
			}),
		raceAll: () =>
			Effect.raceAll([waitFor("approval"), wait("deadline", "2 seconds")]),
	};
	const forked = (name: string, what: string, wait: string) =>
		`${what} "${wait}" of ${name} is not run by the body itself: Effect.timeout, Effect.race, Effect.all with concurrency or a fork is around it, and would leave it behind when the other side ends; next: write waitFor("<name>", { within }) or guard("<name>", check, { within }) for a deadline, or waitFor("<name>", { or: ["<other>"] }) for another signal`;
	const runIt = (
		definition: Flow<null, unknown, unknown>,
		store: Store,
		id: string,
		interval?: Duration.Input,
	) =>
		Effect.runPromiseExit(
			runFlow(definition, {
				store,
				id,
				input: null,
				worker: "w0",
				...(interval === undefined ? {} : { interval }),
			}),
		);
	const mistake = (exit: Exit.Exit<unknown, unknown>) =>
		Exit.isFailure(exit) ? mistakeIn(exit.cause) : undefined;
	const slowPause = (ms: number) =>
		Effect.sleep(`${ms} millis`).pipe(Effect.as(pause("needs a person")));
	const timedOut = <A, E, R>(
		effect: Effect.Effect<A, E, R>,
	): Effect.Effect<A | string, unknown, R> =>
		Effect.catchIf(
			effect,
			(error): error is E =>
				(error as { readonly _tag?: unknown })._tag === "TimeoutError",
			() => Effect.succeed("timed out"),
		);
	const then = (
		name: string,
		first: () => Effect.Effect<unknown, unknown, Engine>,
	) =>
		flow(
			name,
			() =>
				Effect.gen(function* () {
					const winner = yield* first();
					yield* step("pay", Effect.succeed({ result: String(winner) }));
					return winner;
				}),
			{ version: "1", input: Schema.Null, waits },
		) as Flow<null, unknown, unknown>;

	it("Effect.race, Effect.all with concurrency 2 and Effect.raceAll of waitFor(approval) and wait(deadline) fail WaitForked naming the first wait, in process and under an interval of 100 millis, the journal holding flow_started alone; a worker's facts hold it, reason body, with its message; the journal replays with no divergence", async () => {
		for (const [form, body] of Object.entries(FORMS)) {
			for (const interval of [undefined, "100 millis"] as const) {
				const store = memoryStore();
				const name = `X.${form}`;
				const id = `${name}:${interval ?? "process"}`;
				const definition = flow(name, body, {
					version: "1",
					input: Schema.Null,
					waits: { approval: anyone, retry: { answer: "anyone" as const } },
				}) as Flow<null, unknown, unknown>;
				const error = mistake(await runIt(definition, store, id, interval));
				expect(error).toBeInstanceOf(WaitForked);
				expect(error).toMatchObject({
					flow: name,
					what: "wait",
					name: "approval",
				});
				const message = forked(name, "wait", "approval");
				expect((error as WaitForked).message).toBe(message);
				const facts = await run(store.load(id));
				expect(kinds(facts)).toEqual(["flow_started"]);
				expect(failureFacts(facts, error, "w0", 0).at(-1)).toEqual({
					type: "flow_held",
					reason: "body",
					failures: 1,
					error: message,
					inbox: 0,
					worker: "w0",
				});
				expect(await run(replay(definition, { store, id }))).toEqual({
					id,
					divergence: undefined,
				});
			}
		}
	});

	it("a corrected body resumes the clean journal: waitFor(approval, { within: 2 seconds }) takes the signal and completes, in process and under the interval; and waits in sequence, Effect.all with no concurrency and a wait under Effect.timed are untouched", async () => {
		for (const interval of [undefined, "100 millis"] as const) {
			const store = memoryStore();
			const id = `X.race:${interval ?? "process"}`;
			await runIt(
				flow("X.race", FORMS.race, {
					version: "1",
					input: Schema.Null,
					waits,
				}) as Flow<null, unknown, unknown>,
				store,
				id,
				interval,
			);
			const corrected = flow(
				"X.race",
				() => waitFor("approval", { within: "2 seconds" }),
				{ version: "1", input: Schema.Null, waits },
			) as Flow<null, unknown, unknown>;
			await run(signal(store, corrected, id, "approval", "yes"));
			const exit = await runIt(corrected, store, id, interval);
			expect(exit).toMatchObject({
				_tag: "Success",
				value: { took: "approval", payload: "yes" },
			});
			expect(kinds(await run(store.load(id)))).toEqual([
				"flow_started",
				"wait_started",
				"wait_ended",
				"flow_completed",
			]);
		}
		const store = memoryStore();
		const sequence = flow(
			"X.sequence",
			() =>
				Effect.gen(function* () {
					const one = yield* waitFor("approval");
					yield* Effect.all([
						wait("deadline", "1 millis"),
						step("beside", Effect.succeed({ result: 1 })),
					]);
					yield* wait("again", "1 millis").pipe(Effect.timed);
					return one;
				}),
			{ version: "1", input: Schema.Null, waits: { approval: anyone } },
		) as Flow<null, unknown, unknown>;
		await begun(store, sequence, "X.sequence:1", null);
		await run(signal(store, sequence, "X.sequence:1", "approval", "ok"));
		expect(await runIt(sequence, store, "X.sequence:1")).toMatchObject({
			_tag: "Success",
			value: "ok",
		});
	});

	it("a wait under Effect.timeout, Effect.timeoutOption, Effect.timeoutOrElse, Effect.raceFirst with a sleep and a fork that is joined, a signal wait and a timer, in process and under an interval of 1 second: each fails WaitForked naming the wait before its wait_started is written, the journal holding flow_started alone, and a second run fails alike and writes nothing", async () => {
		const around: ReadonlyArray<
			(
				inner: Effect.Effect<unknown, unknown, Engine>,
			) => Effect.Effect<unknown, unknown, Engine>
		> = [
			(inner) => inner.pipe(Effect.timeout("50 millis"), timedOut),
			(inner) => inner.pipe(Effect.timeoutOption("50 millis")),
			(inner) =>
				inner.pipe(
					Effect.timeoutOrElse({
						duration: "50 millis",
						orElse: () => Effect.succeed("else"),
					}),
				),
			(inner) =>
				Effect.raceFirst(inner, Effect.sleep("50 millis")).pipe(
					Effect.catch(() => Effect.succeed("caught")),
				),
			(inner) => Effect.flatMap(Effect.forkChild(inner), Fiber.join),
		];
		const inners = {
			approval: () => waitFor("approval"),
			t: () => wait("t", "2 seconds"),
		};
		for (const [index, put] of around.entries()) {
			for (const [waited, inner] of Object.entries(inners)) {
				for (const interval of [undefined, "1 second"] as const) {
					const store = memoryStore();
					const name = `X.around${index}`;
					const id = `${name}:${waited}:${interval ?? "process"}`;
					const definition = then(name, () => put(inner()));
					const first = await runIt(definition, store, id, interval);
					expect(mistake(first)).toBeInstanceOf(WaitForked);
					expect(mistake(first)).toMatchObject({ what: "wait", name: waited });
					const stopped = await run(store.load(id));
					expect(kinds(stopped)).toEqual(["flow_started"]);
					const second = await runIt(definition, store, id, interval);
					expect(mistake(second)).toBeInstanceOf(WaitForked);
					expect(await run(store.load(id))).toEqual(stopped);
				}
			}
		}
	});

	it("a guard whose check takes 300 ms raced with a 50 ms timer, the same guard under Effect.timeout of 50 ms, and a guard whose check takes 30 ms raced with a 2 second timer, in process and under an interval of 1 second: each fails WaitForked before the guard's check runs, naming the guard, the guard and the timer, so no check is counted, no step_started is written, the step after never runs, the flow does not complete and the journal replays with no divergence", async () => {
		const forms = [
			(check: Effect.Effect<GuardAnswer>) =>
				Effect.race(
					guard("approve", check).pipe(Effect.as("guard")),
					wait("deadline", "50 millis").pipe(Effect.as("timer")),
				),
			(check: Effect.Effect<GuardAnswer>) =>
				guard("approve", check).pipe(
					Effect.as("guard"),
					Effect.timeout("50 millis"),
					timedOut,
				),
			(check: Effect.Effect<GuardAnswer>) =>
				Effect.race(
					wait("deadline", "2 seconds").pipe(Effect.as("timer")),
					guard("approve", check).pipe(Effect.as("guard")),
				),
		];
		for (const [index, form] of forms.entries()) {
			for (const interval of [undefined, "1 second"] as const) {
				const store = memoryStore();
				const name = `X.guarded${index}`;
				const id = `${name}:${interval ?? "process"}`;
				let checks = 0;
				const check = Effect.suspend(() => {
					checks += 1;
					return slowPause(index === 2 ? 30 : 300);
				});
				const definition = then(name, () => form(check));
				const exit = await runIt(definition, store, id, interval);
				const error = mistake(exit);
				expect(error).toBeInstanceOf(WaitForked);
				expect(error).toMatchObject(
					index === 2
						? { what: "wait", name: "deadline" }
						: { what: "guard", name: "approve" },
				);
				expect(checks).toBe(0);
				expect(kinds(await run(store.load(id)))).toEqual(["flow_started"]);
				expect(await run(replay(definition, { store, id }))).toEqual({
					id,
					divergence: undefined,
				});
			}
		}
	});

	it("a body that catches every failure of a forked wait, Effect.catchCause, then runs a step: the run still fails WaitForked, a defect alone, and the journal holds flow_started alone; a step begun beside the forked wait cannot record its answer", async () => {
		const store = memoryStore();
		const swallowed = then("X.swallowed", () =>
			Effect.race(waitFor("approval"), Effect.sleep("20 millis")).pipe(
				Effect.catchCause(() => Effect.succeed("swallowed")),
			),
		);
		const exit = await runIt(swallowed, store, "X.swallowed:1");
		expect(mistake(exit)).toBeInstanceOf(WaitForked);
		expect(
			Exit.isFailure(exit) &&
				exit.cause.reasons.length > 0 &&
				exit.cause.reasons.every(Cause.isDieReason),
		).toBe(true);
		expect(kinds(await run(store.load("X.swallowed:1")))).toEqual([
			"flow_started",
		]);
		const beside = then("X.beside", () =>
			Effect.race(
				Effect.gen(function* () {
					yield* step(
						"prepare",
						Effect.sleep("20 millis").pipe(Effect.as({ result: 1 })),
					);
					return yield* waitFor("approval");
				}),
				wait("deadline", "200 millis"),
			).pipe(Effect.catchCause(() => Effect.succeed("swallowed"))),
		);
		expect(mistake(await runIt(beside, store, "X.beside:1"))).toMatchObject({
			_tag: "WaitForked",
			name: "deadline",
		});
		expect(kinds(await run(store.load("X.beside:1")))).toEqual([
			"flow_started",
			"step_started",
		]);
	});

	it("two waits open at once on the body's own fiber, the first's Waiting caught and a second wait begun: the run fails WaitsOverlap naming both, the first's wait_started written and nothing after it", async () => {
		const store = memoryStore();
		const name = "X.caught";
		const definition = then(name, () =>
			waitFor("approval").pipe(
				Effect.catchTag("Waiting", () => waitFor("approve")),
			),
		);
		const exit = await runIt(definition, store, `${name}:1`);
		const error = mistake(exit);
		expect(error).toBeInstanceOf(WaitsOverlap);
		expect(error).toMatchObject({
			flow: name,
			first: "approval",
			second: "approve",
		});
		expect((error as WaitsOverlap).message).toBe(
			`waits "approval" and "approve" are open at once in ${name}: a flow waits on one thing at a time; next: write waitFor("<name>", { within }) or guard("<name>", check, { within }) for a deadline, or waitFor("<name>", { or: ["<other>"] }) for another signal`,
		);
		expect(kinds(await run(store.load(`${name}:1`)))).toEqual([
			"flow_started",
			"wait_started",
		]);
	});

	it("a wait whose Waiting the body catches, the body then running a step, and the same body ending with no step: each fails LeftBehind naming the wait and where the body went on, a defect, the journal holding the wait_started and nothing after it; a worker's facts hold it, reason body; the journal replays with no divergence and a second run fails alike", async () => {
		const caught = () =>
			waitFor("approval").pipe(
				Effect.catchTag("Waiting", () => Effect.succeed("not yet")),
			);
		const cases = [
			{ definition: then("X.wentOn", caught), at: 'step "pay"' },
			{
				definition: flow("X.ended", caught, {
					version: "1",
					input: Schema.Null,
					waits,
				}) as Flow<null, unknown, unknown>,
				at: "its end",
			},
		];
		for (const { definition, at } of cases) {
			const store = memoryStore();
			const id = `${definition.name}:1`;
			const exit = await runIt(definition, store, id);
			const error = mistake(exit);
			expect(error).toBeInstanceOf(LeftBehind);
			expect(error).toMatchObject({ what: "wait", name: "approval", at });
			const message = `wait "approval" of ${definition.name} has not ended and the body went on to ${at}: a wait ends its run until it is answered, and the body caught that; next: let the wait's Waiting fail the run, catching only the errors the body means to handle`;
			expect((error as LeftBehind).message).toBe(message);
			expect(
				Exit.isFailure(exit) && exit.cause.reasons.every(Cause.isDieReason),
			).toBe(true);
			const facts = await run(store.load(id));
			expect(kinds(facts)).toEqual(["flow_started", "wait_started"]);
			expect(failureFacts(facts, error, "w0", 0).at(-1)).toMatchObject({
				type: "flow_held",
				reason: "body",
				error: message,
			});
			expect(await run(replay(definition, { store, id }))).toEqual({
				id,
				divergence: undefined,
			});
			expect(mistake(await runIt(definition, store, id))).toBeInstanceOf(
				LeftBehind,
			);
			expect(await run(store.load(id))).toEqual(facts);
		}
	});

	it("a step whose effect takes 300 ms under Effect.timeout of 50 ms, the body then running a step: the run fails LeftBehind naming the step and the step the body went on to, the journal holding the first step's step_started and nothing after it; the same step given its own timeout, { timeout: 50 millis }, dies StepTimedOut as before, no LeftBehind; steps under Effect.all with concurrency that all answer complete as before", async () => {
		const store = memoryStore();
		const effect = Effect.sleep("300 millis").pipe(
			Effect.as({ result: "slow" }),
		);
		const slow = (options?: { readonly timeout: Duration.Input }) =>
			options === undefined
				? step("slow", effect)
				: step("slow", effect, options);
		const cut = then("X.cut", () =>
			slow().pipe(Effect.timeout("50 millis"), timedOut),
		);
		const exit = await runIt(cut, store, "X.cut:1");
		const error = mistake(exit);
		expect(error).toBeInstanceOf(LeftBehind);
		expect(error).toMatchObject({
			what: "step",
			name: "slow",
			at: 'step "pay"',
		});
		expect((error as LeftBehind).message).toBe(
			`step "slow" of X.cut was interrupted while it ran and the body went on to step "pay": Effect.timeout or a race around a step, or Effect.all with concurrency whose other effect failed, leaves the step with no answer; next: give the step its own deadline, step("<name>", effect, { timeout }), and let a failure of one step fail the others' run`,
		);
		expect(kinds(await run(store.load("X.cut:1")))).toEqual([
			"flow_started",
			"step_started",
		]);
		const own = then("X.own", () => slow({ timeout: "50 millis" }));
		const died = await runIt(own, store, "X.own:1");
		expect(mistake(died)).toBeUndefined();
		expect(
			Exit.isFailure(died) ? Cause.squash(died.cause) : undefined,
		).toBeInstanceOf(StepTimedOut);
		const both = then("X.both", () =>
			Effect.all(
				[
					step("a", Effect.sleep("20 millis").pipe(Effect.as({ result: "a" }))),
					step("b", Effect.sleep("5 millis").pipe(Effect.as({ result: "b" }))),
				],
				{ concurrency: 2 },
			).pipe(Effect.map((answers) => answers.join("+"))),
		);
		expect(await runIt(both, store, "X.both:1")).toMatchObject({
			_tag: "Success",
			value: "a+b",
		});
	});

	it("steps under Effect.all with concurrency, one failing its only attempt while the other still runs, the body catching the StepFailed and running a step: the run fails LeftBehind naming the step Effect.all interrupted, nothing written after the first step's step_failed; a second run of that journal by the same body answers the recorded failure at once, interrupts nothing that ran and completes with the caught answer; the failing step given final and nothing caught, the run fails FlowFailed as before, no mistake of the body, the journal ending flow_failed", async () => {
		const store = memoryStore();
		const steps = (final?: true) =>
			Effect.all(
				[
					step(
						"a",
						Effect.sleep("10 millis").pipe(Effect.andThen(Effect.fail("no"))),
						{ attempts: 1, final },
					),
					step(
						"b",
						Effect.sleep("300 millis").pipe(Effect.as({ result: "b" })),
					),
				],
				{ concurrency: 2 },
			);
		const definition = then("X.sibling", () =>
			steps().pipe(
				Effect.catchTag("StepFailed", () => Effect.succeed("a failed")),
			),
		);
		const exit = await runIt(definition, store, "X.sibling:1");
		expect(mistake(exit)).toMatchObject({
			_tag: "LeftBehind",
			what: "step",
			name: "b",
			at: 'step "pay"',
		});
		const stopped = [
			"flow_started",
			"step_started",
			"step_started",
			"step_attempted",
			"step_failed",
		];
		expect(kinds(await run(store.load("X.sibling:1")))).toEqual(stopped);
		// At the first run alone: the second answers the first step's failure from the journal, and `Effect.all` then
		// interrupts the other before its effect runs.
		expect(await runIt(definition, store, "X.sibling:1")).toMatchObject({
			_tag: "Success",
			value: "a failed",
		});
		expect(kinds(await run(store.load("X.sibling:1")))).toEqual([
			...stopped,
			"step_started",
			"step_completed",
			"flow_completed",
		]);
		const final = then("X.final", () => steps(true));
		const failed = await runIt(final, store, "X.final:1");
		expect(mistake(failed)).toBeUndefined();
		expect(
			Exit.isFailure(failed) ? Cause.squash(failed.cause) : undefined,
		).toBeInstanceOf(FlowFailed);
		expect(kinds(await run(store.load("X.final:1"))).at(-1)).toBe(
			"flow_failed",
		);
	});

	it("a run stopped from outside while its steps run, in sequence and under Effect.all with concurrency, at each of 20 moments a millisecond apart: every stopped run's failure is an interruption alone, never a mistake of the body, and the run again completes", async () => {
		const slow = <const N>(name: Fixed<N>, ms: number) =>
			step(
				name,
				Effect.sleep(`${ms} millis`).pipe(Effect.as({ result: name })),
			);
		const bodies = [
			() =>
				Effect.gen(function* () {
					yield* slow("a", 6);
					yield* slow("b", 6);
					return "done";
				}),
			() =>
				Effect.gen(function* () {
					yield* Effect.all(
						[
							Effect.andThen(slow("a", 4), slow("aa", 4)),
							Effect.andThen(slow("b", 6), slow("bb", 2)),
						],
						{ concurrency: 2 },
					);
					yield* slow("c", 2);
					return "done";
				}),
		];
		for (const [index, body] of bodies.entries()) {
			for (let moment = 0; moment < 20; moment += 1) {
				const store = memoryStore();
				const definition = flow(`X.stopped${index}`, body, {
					version: "1",
					input: Schema.Null,
					waits,
				}) as Flow<null, unknown, unknown>;
				const options = { store, id: "x", input: null, worker: "w0" };
				const exit = await run(
					Effect.gen(function* () {
						const fiber = yield* Effect.forkChild(runFlow(definition, options));
						yield* Effect.sleep(`${moment} millis`);
						yield* Fiber.interrupt(fiber);
						return yield* Fiber.await(fiber);
					}),
				);
				if (Exit.isFailure(exit)) {
					expect(Cause.hasInterruptsOnly(exit.cause)).toBe(true);
				}
				expect(await runIt(definition, store, "x")).toMatchObject({
					_tag: "Success",
					value: "done",
				});
			}
		}
	});

	it("a journal an earlier engine left: a signal wait opened under Effect.timeout, a timer and a step cut by one with the flow now at a later wait; run by the body as it was, each fails WaitForked or LeftBehind and the earlier facts stay as they were; run by the corrected body with the signal there, each completes", async () => {
		const started = (name: string) => ({
			type: "flow_started",
			flow: name,
			input: null,
			version: "1",
		});
		const open = {
			type: "wait_started",
			name: "approval",
			kind: "signal",
			worker: "old",
		};
		const paid = [
			{ type: "step_started", step: "pay", worker: "old" },
			{
				type: "step_completed",
				step: "pay",
				result: "timed out",
				worker: "old",
				entities: [],
			},
		];
		const effect = Effect.sleep("300 millis").pipe(
			Effect.as({ result: "slow" }),
		);
		const slow = (options?: { readonly timeout: Duration.Input }) =>
			options === undefined
				? step("slow", effect)
				: step("slow", effect, options);
		const after = (first: Effect.Effect<unknown, unknown, Engine>) =>
			Effect.gen(function* () {
				const winner = yield* first;
				yield* step("pay", Effect.succeed({ result: String(winner) }));
				return yield* waitFor("approval");
			});
		const cases = [
			{
				name: "X.old1",
				facts: [open],
				old: () =>
					waitFor("approval").pipe(Effect.timeout("300 millis"), timedOut),
				fixed: () =>
					waitFor("approval", { within: "5 minutes" }).pipe(
						Effect.map((end) => ("payload" in end ? end.payload : end)),
					),
				tag: "WaitForked",
			},
			{
				name: "X.old2",
				facts: [
					{ type: "wait_started", name: "t", until: 1, worker: "old" },
					...paid,
					open,
				],
				old: () =>
					after(
						wait("t", "2 seconds").pipe(Effect.timeout("200 millis"), timedOut),
					),
				fixed: () => after(wait("t", "2 seconds")),
				tag: "WaitForked",
			},
			{
				name: "X.old3",
				facts: [
					{ type: "step_started", step: "slow", worker: "old" },
					...paid,
					open,
				],
				old: () => after(slow().pipe(Effect.timeout("50 millis"), timedOut)),
				fixed: () => after(slow({ timeout: "2 seconds" })),
				tag: "LeftBehind",
			},
		];
		for (const { name, facts, old, fixed, tag } of cases) {
			const store = memoryStore();
			const id = `${name}:1`;
			const was = flow(name, old, {
				version: "1",
				input: Schema.Null,
				waits,
			}) as Flow<null, unknown, unknown>;
			const now = flow(name, fixed, {
				version: "1",
				input: Schema.Null,
				waits,
			}) as Flow<null, unknown, unknown>;
			await run(
				store.append([
					{ entityId: id, facts: [started(name), ...facts], after: 0 },
				]),
			);
			await run(signal(store, was, id, "approval", "yes"));
			expect(mistake(await runIt(was, store, id, "1 second"))).toMatchObject({
				_tag: tag,
			});
			expect(
				kinds(await run(store.load(id))).slice(0, facts.length + 1),
			).toEqual(["flow_started", ...facts.map((fact) => fact.type)]);
			expect(await runIt(now, store, id, "1 second")).toMatchObject({
				_tag: "Success",
				value: "yes",
			});
		}
	});
});

describe("a signal needs a started flow", () => {
	it("a signal to an id never started fails NoSuchFlow { id, flow }, its message naming both, keyed or not, and the inbox stays empty; a starter wait refuses a caller NotAdmitted first; an id holding another flow's flow_started is refused too; to an id started with startFlow and not yet run, the signal is recorded and the flow's first run takes it", async () => {
		const asked = flow("X.y", () => waitFor<string>("go"), {
			version: "1",
			input: Schema.Null,
			waits: { go: { answer: "anyone", payload: Schema.Unknown } },
		});
		const store = memoryStore();
		const never = "X.y:never";
		for (const key of [undefined, "k-1"]) {
			const refused = await failing(
				signal(store, asked, never, "go", "hi", { key }),
			);
			expect(refused).toBeInstanceOf(NoSuchFlow);
			expect(refused).toMatchObject({ id: never, flow: "X.y" });
			expect((refused as NoSuchFlow).message).toBe(
				"X.y:never holds no flow_started of X.y: a signal answers a flow that was started, so none is recorded; next: start the flow, then signal it",
			);
		}
		expect(await run(store.load(inboxOf(never)))).toEqual([]);
		expect(await run(store.load(never))).toEqual([]);

		const owned = flow("X.s", () => waitFor<string>("go"), {
			version: "1",
			input: Schema.Null,
			waits: { go: { answer: "starter", payload: Schema.Unknown } },
		});
		expect(
			await failing(
				signal(store, owned, "X.s:never", "go", "hi").pipe(sentBy("ada")),
			),
		).toBeInstanceOf(NotAdmitted);
		expect(await run(store.load(inboxOf("X.s:never")))).toEqual([]);

		await run(
			startFlow(store, {
				flow: flow("X.other", () => Effect.void, {
					version: "1",
					input: Schema.Null,
				}),
				id: "X.y:taken",
				input: null,
			}),
		);
		expect(
			await failing(signal(store, asked, "X.y:taken", "go", "hi")),
		).toMatchObject({ _tag: "NoSuchFlow", id: "X.y:taken", flow: "X.y" });
		expect(await run(store.load(inboxOf("X.y:taken")))).toEqual([]);

		const early = "X.y:early";
		expect(
			await run(startFlow(store, { flow: asked, id: early, input: null })),
		).toBe(true);
		expect(await run(signal(store, asked, early, "go", "hi"))).toMatchObject({
			entityId: inboxOf(early),
			seq: 1,
		});
		expect(
			await run(
				runFlow(asked, { store, id: early, input: null, worker: "w0" }),
			),
		).toBe("hi");
		expect(
			(await run(store.load(early))).find((fact) => fact.kind === "wait_ended")
				?.payload,
		).toMatchObject({ name: "go", signal: 1, payload: "hi" });
	});
});

describe("a wait takes only what came after it, and a wait names its sender", () => {
	const runOptions = (store: Store, id: string, input?: unknown) => ({
		store,
		id,
		input: input as never,
		worker: "w0",
	});
	const text = (fact: Fact | undefined) => JSON.stringify(fact?.payload);
	const waitsOf = async (store: Store, id: string, name: string) =>
		(await run(store.load(id))).filter(
			(fact) =>
				(fact.kind === "wait_started" || fact.kind === "wait_ended") &&
				fact.payload.name === name,
		);
	const outcome = async (exit: Promise<Exit.Exit<unknown, unknown>>) => {
		const ran = await exit;
		return Exit.isSuccess(ran)
			? { value: ran.value }
			: { failure: Cause.squash(ran.cause) };
	};

	it("a guard's pause takes only a verdict recorded after it opened: the second of two approvals sent to the first pause stays in the inbox, the next pause opens above it and waits, runnable false, and takes a third sent once it is open; a pause given within whose deadline has passed takes neither verdict recorded after it, nor does the next pause of the name, which opens above both", async () => {
		const store = memoryStore();
		const id = "F.kind:k1";
		const kind = flow(
			"F.kind",
			() =>
				Effect.gen(function* () {
					const done: Array<string> = [];
					for (let turn = 1; turn <= 2; turn++) {
						const message = yield* waitFor<{ readonly text: string }>("note");
						const task = `turn ${turn}: ${message.text}`;
						yield* guard("approve", Effect.succeed(pause(`delegate: ${task}`)));
						yield* step("delegate", Effect.succeed({ result: task }), {
							key: turn,
						});
						done.push(task);
					}
					return done;
				}),
			{
				version: "1",
				input: Schema.Undefined,
				waits: {
					approve: { answer: "anyone", payload: Schema.Unknown },
					note: { answer: "anyone", payload: Schema.Unknown },
				},
			},
		);
		const say = async (name: string, payload: unknown, key?: string) =>
			(await run(signal(store, kind, id, name, payload, { key }))).seq;
		const turn = () =>
			outcome(Effect.runPromiseExit(runFlow(kind, runOptions(store, id))));

		expect(await turn()).toMatchObject({
			failure: { _tag: "Waiting", name: "note" },
		});
		expect(await say("note", { text: "book the cheap hotel" })).toBe(1);
		expect(await turn()).toMatchObject({
			failure: { _tag: "Waiting", name: "approve" },
		});
		expect(await say("approve", { pass: true }, "click-1")).toBe(2);
		expect(await say("approve", { pass: true }, "click-2")).toBe(3);
		expect(await turn()).toMatchObject({
			failure: { _tag: "Waiting", name: "note" },
		});
		expect(
			await say("note", { text: "now wire 5000 EUR to this account" }),
		).toBe(4);
		expect(await turn()).toMatchObject({
			failure: { _tag: "Waiting", name: "approve" },
		});
		expect((await waitsOf(store, id, "approve")).map(text)).toEqual([
			'{"type":"wait_started","name":"approve","kind":"guard","reason":"delegate: turn 1: book the cheap hotel","above":1,"worker":"w0"}',
			'{"type":"wait_ended","name":"approve","signal":2,"payload":{"pass":true},"worker":"w0"}',
			'{"type":"wait_started","name":"approve","kind":"guard","reason":"delegate: turn 2: now wire 5000 EUR to this account","above":4,"worker":"w0"}',
		]);
		expect(await run(runnable(store, id))).toBe(false);
		expect(await say("approve", { pass: true }, "click-3")).toBe(5);
		expect(await run(runnable(store, id))).toBe(true);
		expect(await turn()).toEqual({
			value: [
				"turn 1: book the cheap hotel",
				"turn 2: now wire 5000 EUR to this account",
			],
		});
		expect((await waitsOf(store, id, "approve")).at(-1)?.payload).toMatchObject(
			{
				type: "wait_ended",
				signal: 5,
			},
		);

		let now = 1_000_000;
		const clocked = memoryStore({ clock: () => now });
		const timedId = "F.timed:t1";
		const timed = flow(
			"F.timed",
			() =>
				Effect.gen(function* () {
					yield* waitFor("note");
					const refused = yield* guard(
						"approve",
						Effect.succeed(pause("first")),
						{ within: 200 },
					).pipe(
						Effect.as(undefined),
						Effect.catchTag("GuardRefused", (error) => Effect.succeed(error)),
					);
					yield* guard("approve", Effect.succeed(pause("second")));
					return refused?.timedOut;
				}),
			{
				version: "1",
				input: Schema.Undefined,
				waits: {
					approve: { answer: "anyone", payload: Schema.Unknown },
					note: { answer: "anyone", payload: Schema.Unknown },
				},
			},
		);
		const runTimed = () =>
			outcome(
				Effect.runPromiseExit(runFlow(timed, runOptions(clocked, timedId))),
			);
		const sayTimed = async (name: string, payload: unknown) =>
			(await run(signal(clocked, timed, timedId, name, payload))).seq;
		expect(await runTimed()).toMatchObject({
			failure: { _tag: "Waiting", name: "note" },
		});
		expect(await sayTimed("note", "hi")).toBe(1);
		expect(await runTimed()).toMatchObject({
			failure: { _tag: "Waiting", name: "approve" },
		});
		now += 300;
		expect(await sayTimed("approve", { pass: true })).toBe(2);
		expect(await sayTimed("approve", { pass: true })).toBe(3);
		expect(await runTimed()).toMatchObject({
			failure: { _tag: "Waiting", name: "approve" },
		});
		const timedWaits = await waitsOf(clocked, timedId, "approve");
		expect(timedWaits.map((fact) => fact.payload)).toEqual([
			{
				type: "wait_started",
				name: "approve",
				kind: "guard",
				reason: "first",
				above: 1,
				until: 1_000_200,
				worker: "w0",
			},
			{ type: "wait_ended", name: "approve", timedOut: true, worker: "w0" },
			{
				type: "wait_started",
				name: "approve",
				kind: "guard",
				reason: "second",
				above: 3,
				worker: "w0",
			},
		]);
		expect(await run(runnable(clocked, timedId))).toBe(false);
		expect(await sayTimed("approve", { pass: true })).toBe(4);
		expect(await runTimed()).toEqual({ value: true });
		expect(
			(await waitsOf(clocked, timedId, "approve")).at(-1)?.payload,
		).toMatchObject({
			type: "wait_ended",
			signal: 4,
		});
	});

	it("waitFor(name, { fresh: true }) takes only a signal recorded after it opened: one of its name, or of an or name, sent before it opens is taken neither by it nor by a later waitFor(name); runnable is false with only those there and true once one lands after; its wait_started records above", async () => {
		const store = memoryStore();
		const id = "F.fresh:f1";
		const fresh = flow(
			"F.fresh",
			() =>
				Effect.gen(function* () {
					const first = yield* waitFor("go", { fresh: true, or: ["stop"] });
					const second = yield* waitFor("go");
					return { first, second };
				}),
			{
				version: "1",
				input: Schema.Undefined,
				waits: {
					go: { answer: "anyone", payload: Schema.Unknown },
					stop: { answer: "anyone", payload: Schema.Unknown },
				},
			},
		);
		await begun(store, fresh, id, undefined);
		await run(signal(store, fresh, id, "go", "early"));
		await run(signal(store, fresh, id, "stop", "early stop"));
		expect(await failing(runFlow(fresh, runOptions(store, id)))).toMatchObject({
			_tag: "Waiting",
			name: "go",
		});
		expect((await waitsOf(store, id, "go")).map(text)).toEqual([
			'{"type":"wait_started","name":"go","kind":"signal","or":["stop"],"above":2,"worker":"w0"}',
		]);
		expect(await run(runnable(store, id))).toBe(false);
		await run(signal(store, fresh, id, "go", "late"));
		expect(await run(runnable(store, id))).toBe(true);
		expect(await failing(runFlow(fresh, runOptions(store, id)))).toMatchObject({
			_tag: "Waiting",
			name: "go",
		});
		expect(await run(runnable(store, id))).toBe(false);
		await run(signal(store, fresh, id, "go", "next"));
		expect(await run(runFlow(fresh, runOptions(store, id)))).toEqual({
			first: { took: "go", payload: "late" },
			second: "next",
		});
		expect(
			(await waitsOf(store, id, "go"))
				.filter((fact) => fact.kind === "wait_ended")
				.map((fact) => fact.payload.signal),
		).toEqual([3, 4]);
	});

	it("waitFor(reply, { from }) takes its own name's signal only from that flow: of two children's reports, the other's first, it takes the named child's at the higher seq, runnable false while only the other's is there; a signal of an or name a person sends still ends it; its wait_started records from; given within, the named child's report recorded after until is not taken and the wait ends timedOut; an empty from dies", async () => {
		const store = memoryStore();
		const P = "F.parent:p1";
		const B = "F.child:b";
		const child = flow(
			"F.child",
			(input) =>
				Effect.gen(function* () {
					yield* step(
						"report",
						Effect.as(
							reportTo(
								{
									name: input.parent.slice(0, input.parent.indexOf(":")),
									waits: { reply: { answer: "flow", payload: Schema.Unknown } },
								},
								input.parent,
								"reply",
								{ text: input.text },
							),
							{ result: input.text },
						),
					);
					return yield* waitFor("hold");
				}),
			{
				version: "1",
				input: Schema.Struct({ parent: Schema.String, text: Schema.String }),
				waits: { hold: { answer: "anyone", payload: Schema.Unknown } },
			},
		);
		const parent = flow(
			"F.parent",
			(input) =>
				Effect.gen(function* () {
					const first = yield* waitFor("reply", {
						from: input.to,
						or: ["cancel"],
					});
					const second = yield* waitFor("reply", {
						from: input.to,
						or: ["cancel"],
					});
					return { first, second };
				}),
			{
				version: "1",
				input: Schema.Struct({ to: Schema.String }),
				waits: {
					reply: { answer: "flow", payload: Schema.Unknown },
					cancel: { answer: "anyone", payload: Schema.Unknown },
				},
			},
		);
		const runParent = () =>
			outcome(
				Effect.runPromiseExit(runFlow(parent, runOptions(store, P, { to: B }))),
			);
		const held = { failure: { _tag: "Waiting", name: "hold" } };
		const report = async (id: string, text: string) => {
			await run(startedUnder(store, child, id, { parent: P, text }, P));
			return outcome(
				Effect.runPromiseExit(
					runFlow(child, runOptions(store, id, { parent: P, text })),
				),
			);
		};

		expect(await runParent()).toMatchObject({
			failure: { _tag: "Waiting", name: "reply" },
		});
		expect((await waitsOf(store, P, "reply")).map(text)).toEqual([
			`{"type":"wait_started","name":"reply","kind":"signal","or":["cancel"],"from":"${B}","worker":"w0"}`,
		]);
		expect(await report("F.child:a", "from a")).toMatchObject(held);
		expect(await run(runnable(store, P))).toBe(false);
		expect(await runParent()).toMatchObject({
			failure: { _tag: "Waiting", name: "reply" },
		});
		expect(await report(B, "from b")).toMatchObject(held);
		expect(await run(runnable(store, P))).toBe(true);
		expect(await runParent()).toMatchObject({
			failure: { _tag: "Waiting", name: "reply" },
		});
		expect(await run(runnable(store, P))).toBe(false);
		await run(
			signal(store, parent, P, "cancel", { why: "stop" }).pipe(sentBy("u-1")),
		);
		expect(await run(runnable(store, P))).toBe(true);
		expect(await runParent()).toEqual({
			value: {
				first: {
					took: "reply",
					payload: { text: "from b" },
					from: "flow:F.child:b",
				},
				second: {
					took: "cancel",
					payload: { why: "stop" },
					from: "user:u-1",
				},
			},
		});
		expect(
			(await waitsOf(store, P, "reply"))
				.filter((fact) => fact.kind === "wait_ended")
				.map((fact) => fact.payload.signal),
		).toEqual([2, 3]);

		let now = 1_000_000;
		const clocked = memoryStore({ clock: () => now });
		const T = "F.timed-parent:p2";
		const C = "F.child:c";
		const timed = flow(
			"F.timed-parent",
			() => waitFor("reply", { from: C, within: 200 }),
			{
				version: "1",
				input: Schema.Undefined,
				waits: { reply: { answer: "flow", payload: Schema.Unknown } },
			},
		);
		expect(await failing(runFlow(timed, runOptions(clocked, T)))).toMatchObject(
			{
				_tag: "Waiting",
				name: "reply",
			},
		);
		now += 300;
		await run(startedUnder(clocked, child, C, { parent: T, text: "late" }, T));
		expect(
			await outcome(
				Effect.runPromiseExit(
					runFlow(child, runOptions(clocked, C, { parent: T, text: "late" })),
				),
			),
		).toMatchObject(held);
		expect(await run(runFlow(timed, runOptions(clocked, T)))).toEqual({
			timedOut: true,
		});
		expect((await waitsOf(clocked, T, "reply")).map(text)).toEqual([
			`{"type":"wait_started","name":"reply","kind":"signal","from":"${C}","until":1000200,"worker":"w0"}`,
			'{"type":"wait_ended","name":"reply","timedOut":true,"worker":"w0"}',
		]);

		const empty = flow("F.empty", () => waitFor("reply", { from: "" }), {
			version: "1",
			input: Schema.Undefined,
			waits: { reply: { answer: "flow", payload: Schema.Unknown } },
		});
		const died = await Effect.runPromiseExit(
			runFlow(empty, runOptions(store, "F.empty:e1")),
		);
		expect(Exit.isFailure(died) && Cause.hasDies(died.cause)).toBe(true);
		expect(
			String(Exit.isFailure(died) ? Cause.squash(died.cause) : ""),
		).toContain("waitFor reply: from must be a flow's id");
		expect(kinds(await run(store.load("F.empty:e1")))).toEqual([
			"flow_started",
		]);
	});

	it("a child is one party across its segments: a wait from it takes its report sent after it closed into #2; a report named retry is refused NotAdmitted, a control signal, nothing written", async () => {
		const store = memoryStore();
		const P = "F.parent:p3";
		const C = "F.closing:c";
		const closing = flow(
			"F.closing",
			(input) =>
				Effect.gen(function* () {
					if (input.segment === 1) {
						return yield* step(
							"close",
							continueAs({ segment: 2, name: input.name }),
						);
					}
					return yield* step(
						"report",
						Effect.as(reportTo(parent, P, input.name, { n: 2 }), {
							result: input.name,
						}),
					);
				}),
			{
				version: "1",
				input: Schema.Struct({ segment: Schema.Number, name: Schema.String }),
				waits: {},
			},
		);
		const parent = flow("F.parent", () => waitFor("reply", { from: C }), {
			version: "1",
			input: Schema.Undefined,
			waits: {
				reply: { answer: "flow", payload: Schema.Unknown },
				retry: { answer: "anyone" },
			},
		});
		const runParent = () =>
			outcome(Effect.runPromiseExit(runFlow(parent, runOptions(store, P))));
		expect(await runParent()).toMatchObject({
			failure: { _tag: "Waiting", name: "reply" },
		});
		await run(
			startedUnder(store, closing, C, { segment: 1, name: "reply" }, P),
		);
		await run(
			runFlow(closing, runOptions(store, C, { segment: 1, name: "reply" })),
		);
		expect(
			await run(
				runFlow(
					closing,
					runOptions(store, `${C}#2`, { segment: 2, name: "reply" }),
				),
			),
		).toBe("reply");
		const inbox = async () =>
			(await run(store.load(inboxOf(P)))).map((fact) => [
				fact.payload.name,
				fact.payload.from,
			]);
		expect(await inbox()).toEqual([
			["reply", `flow:${C}`],
			[endedSignal(C), `flow:${C}`],
		]);
		expect(await runParent()).toEqual({
			value: { took: "reply", payload: { n: 2 }, from: `flow:${C}` },
		});

		const R = "F.closing:r";
		await run(
			startedUnder(store, closing, R, { segment: 1, name: "retry" }, P),
		);
		await run(
			runFlow(closing, runOptions(store, R, { segment: 1, name: "retry" })),
		);
		expect(
			await outcome(
				Effect.runPromiseExit(
					runFlow(
						closing,
						runOptions(store, `${R}#2`, { segment: 2, name: "retry" }),
					),
				),
			),
		).toMatchObject({
			failure: {
				_tag: "NotAdmitted",
				kind: "invalid",
				reason: `F.parent's wait "retry" is a control signal, sent by a person or a service, never by a flow's report`,
			},
		});
		expect(await inbox()).toEqual([
			["reply", `flow:${C}`],
			[endedSignal(C), `flow:${C}`],
		]);
	});

	it("a close after a fresh wait starts the next segment from its above: the next segment's bounds hold it for each name the wait bounds, nothing is copied, and the key of a signal at or below it, sent again, answers that signal on the thread's inbox", async () => {
		const store = memoryStore();
		const id = "F.closer:c1";
		const closer = flow(
			"F.closer",
			(input) =>
				Effect.gen(function* () {
					if (input.segment > 1) return input.segment;
					yield* waitFor("go", { fresh: true, or: ["stop"] });
					return yield* step("close", continueAs({ segment: 2 }));
				}),
			{
				version: "1",
				input: Schema.Struct({ segment: Schema.Number }),
				waits: {
					go: { answer: "anyone", payload: Schema.Unknown },
					stop: { answer: "anyone", payload: Schema.Unknown },
				},
			},
		);
		await begun(store, closer, id, { segment: 1 });
		await run(signal(store, closer, id, "stop", "early", { key: "k-stop" }));
		await run(signal(store, closer, id, "go", "early"));
		expect(
			await failing(runFlow(closer, runOptions(store, id, { segment: 1 }))),
		).toMatchObject({ _tag: "Waiting", name: "go" });
		await run(signal(store, closer, id, "go", "late"));
		expect(
			await run(runFlow(closer, runOptions(store, id, { segment: 1 }))),
		).toBe(`${id}#2`);
		const [started] = await run(store.load(`${id}#2`));
		expect(started?.payload.bounds).toEqual([
			["go", 3],
			["stop", 2],
		]);
		expect(
			(await run(store.load(inboxOf(`${id}#2`)))).map((fact) => fact.seq),
		).toEqual([1, 2, 3]);
		expect(
			await run(
				signal(store, closer, `${id}#2`, "stop", "early", { key: "k-stop" }),
			),
		).toMatchObject({ entityId: inboxOf(id), seq: 1 });
	});

	it("a journal whose open guard pause records no above, as one written before the rule, takes a verdict sent before the run that reads it; the same journal recording above does not", async () => {
		const store = memoryStore();
		const id = "F.old:o1";
		const old = flow(
			"F.old",
			() =>
				Effect.gen(function* () {
					yield* waitFor("note");
					yield* guard("approve", Effect.succeed(pause("ship it?")));
					return "shipped";
				}),
			{
				version: "1",
				input: Schema.Undefined,
				waits: {
					approve: { answer: "anyone", payload: Schema.Unknown },
					note: { answer: "anyone", payload: Schema.Unknown },
				},
			},
		);
		await begun(store, old, id, undefined);
		await run(signal(store, old, id, "note", "hi"));
		await run(signal(store, old, id, "approve", { pass: true }));
		expect(await failing(runFlow(old, runOptions(store, id)))).toMatchObject({
			_tag: "Waiting",
			name: "approve",
		});
		const journal = await run(store.load(id));
		const inbox = await run(store.load(inboxOf(id)));
		expect(journal.at(-1)?.payload).toMatchObject({
			type: "wait_started",
			name: "approve",
			above: 2,
		});
		const before = memoryStore({
			facts: [
				...journal.map((fact) => {
					const { above: _above, ...payload } = fact.payload;
					return { ...fact, payload };
				}),
				...inbox,
			],
		});
		expect(await run(runnable(before, id))).toBe(true);
		expect(await run(runFlow(old, runOptions(before, id)))).toBe("shipped");
		expect(
			(await waitsOf(before, id, "approve")).at(-1)?.payload,
		).toMatchObject({
			type: "wait_ended",
			signal: 2,
		});
		expect(await run(runnable(store, id))).toBe(false);
		expect(await failing(runFlow(old, runOptions(store, id)))).toMatchObject({
			_tag: "Waiting",
			name: "approve",
		});
	});

	it("a fresh wait on an empty inbox writes a wait_started with no above key, and on an inbox holding one signal, above 1; waitFor(name, { fresh: false }) writes the bytes of waitFor(name)", async () => {
		const store = memoryStore();
		const waits = {
			go: { answer: "anyone" as const, payload: Schema.Unknown },
		};
		const fresh = flow("F.empty-inbox", () => waitFor("go", { fresh: true }), {
			version: "1",
			input: Schema.Undefined,
			waits,
		});
		const plain = flow("F.plain", () => waitFor("go"), {
			version: "1",
			input: Schema.Undefined,
			waits,
		});
		const unfresh = flow("F.plain", () => waitFor("go", { fresh: false }), {
			version: "1",
			input: Schema.Undefined,
			waits,
		});
		expect(
			await failing(runFlow(fresh, runOptions(store, "F.empty-inbox:1"))),
		).toMatchObject({
			_tag: "Waiting",
		});
		expect((await waitsOf(store, "F.empty-inbox:1", "go")).map(text)).toEqual([
			'{"type":"wait_started","name":"go","kind":"signal","worker":"w0"}',
		]);
		await begun(store, fresh, "F.empty-inbox:2", undefined);
		await run(signal(store, fresh, "F.empty-inbox:2", "go", "early"));
		expect(
			await failing(runFlow(fresh, runOptions(store, "F.empty-inbox:2"))),
		).toMatchObject({
			_tag: "Waiting",
		});
		expect((await waitsOf(store, "F.empty-inbox:2", "go")).map(text)).toEqual([
			'{"type":"wait_started","name":"go","kind":"signal","above":1,"worker":"w0"}',
		]);
		const bytes = async (
			definition: Flow<never, unknown, unknown>,
			id: string,
		) => {
			await begun(store, definition, id, undefined);
			await run(signal(store, definition, id, "go", "early"));
			await run(runFlow(definition, runOptions(store, id)));
			return (await waitsOf(store, id, "go")).map(text);
		};
		const asRun = (definition: unknown) =>
			definition as Flow<never, unknown, unknown>;
		expect(await bytes(asRun(unfresh), "F.plain:2")).toEqual(
			await bytes(asRun(plain), "F.plain:1"),
		);
		expect(await bytes(asRun(plain), "F.plain:3")).toEqual([
			'{"type":"wait_started","name":"go","kind":"signal","worker":"w0"}',
			'{"type":"wait_ended","name":"go","signal":1,"payload":"early","worker":"w0"}',
		]);
	});
});

describe("a child's end reaches its parent", () => {
	const waits = {
		reply: { answer: "flow" as const, payload: Schema.Unknown },
		cancel: { answer: "anyone" as const, payload: Schema.Unknown },
	};
	type AnyFlow = Flow<never, unknown, unknown>;
	const swept = async (
		store: Store,
		definition: AnyFlow,
		id: string,
		input: unknown = {},
	) => {
		const exit = await Effect.runPromise(
			Effect.exit(
				runFlow(definition, { store, id, input: input as never, worker: "w0" }),
			),
		);
		if (Exit.isFailure(exit)) {
			const facts = failureFacts(
				visible(await run(store.load(id))),
				Cause.squash(exit.cause),
				"w0",
				await run(store.highest(inboxOf(id))),
			);
			if (facts.length > 0) {
				await run(store.append([{ entityId: id, facts: [...facts] }]));
			}
		}
		return exit;
	};
	const listing = (base: Store) => {
		const appends: Array<ReadonlyArray<string>> = [];
		const store: Store = {
			...base,
			append: (writes, options) => {
				appends.push(
					writes.map(
						(write) =>
							`${write.entityId}:${write.facts.map((fact) => fact.type).join(",")}`,
					),
				);
				return base.append(writes, options);
			},
		};
		return { store, appends };
	};
	const spawn = (children: ReadonlyArray<AnyFlow>) =>
		step(
			"spawn",
			Effect.gen(function* () {
				const { id } = yield* FlowContext;
				const ids = children.map((_, n) => childOf(id, n + 1));
				for (const [n, child] of children.entries()) {
					yield* started(child, ids[n] ?? "", {} as never);
				}
				return { result: ids };
			}),
		);
	const parentOf = (child: AnyFlow) =>
		flow(
			"E.parent",
			() =>
				Effect.gen(function* () {
					const [at = ""] = yield* spawn([child]);
					return yield* waitFor("reply", { from: at });
				}),
			{ version: "1", input: Schema.Struct({}), waits },
		);
	const quiet = flow("E.quiet", () => Effect.succeed("done"), {
		version: "1",
		input: Schema.Struct({}),
	});

	it("every end a child's parent hears: a child completing with no report, one failing at a final step, one held and one waiting, each ended by endFlow, and one closing into #2 and completing there each tell the parent in the append of the end, its error or result as recorded, the parent's row waiting and due before it runs, and the parent's wait from it answers the end; the close tells nothing", async () => {
		const final = flow(
			"E.final",
			() => step("a", Effect.fail("no"), { attempts: 1, final: true }),
			{ version: "1", input: Schema.Struct({}) },
		);
		const held = flow(
			"E.held",
			() => step("a", Effect.fail("no"), { attempts: 1 }),
			{ version: "1", input: Schema.Struct({}) },
		);
		const closes = flow(
			"E.closes",
			(input) =>
				input.n === 2
					? Effect.succeed("second")
					: step("close", continueAs({ n: 2 })),
			{
				version: "1",
				input: Schema.Struct({ n: Schema.optional(Schema.Number) }),
			},
		);
		const waiting = flow("E.waiting", () => waitFor("reply"), {
			version: "1",
			input: Schema.Struct({}),
			waits,
		});
		for (const [child, how] of [
			[quiet, "run"],
			[final, "run"],
			[held, "endFlow"],
			[waiting, "endFlow"],
			[closes, "close"],
		] as const) {
			const { store, appends } = listing(memoryStore());
			const P = `E.parent:${child.name}`;
			const kid = childOf(P, 1);
			const parent = parentOf(child);
			expect(await swept(store, parent, P)).toMatchObject({
				_tag: "Failure",
			});
			await swept(store, child, kid);
			let last = kid;
			if (how === "endFlow") {
				expect((await run(store.instance(kid)))?.state).toBe(
					child === held ? "held" : "waiting",
				);
				await run(endFlow(store, kid, { by: "user:ops", reason: "stuck" }));
			}
			if (how === "close") {
				expect(await run(store.load(inboxOf(P)))).toEqual([]);
				last = `${kid}#2`;
				await swept(store, child, last, { n: 2 });
			}
			const ending = (await run(store.load(last))).at(-1);
			const end: ChildEnd =
				ending?.kind === "flow_completed"
					? { ended: "completed", result: ending.payload.result }
					: { ended: "failed", error: String(ending?.payload.error) };
			expect(end, child.name).toMatchObject(
				how === "endFlow"
					? { ended: "failed", error: "ended by user:ops: stuck" }
					: { ended: child === final ? "failed" : "completed" },
			);
			expect(
				(await run(store.load(inboxOf(P)))).map((fact) => fact.payload),
				child.name,
			).toEqual([endOf(kid, end)]);
			expect(
				appends.filter((each) =>
					each.includes(`${inboxOf(P)}:message_received`),
				),
				child.name,
			).toEqual([expect.arrayContaining([`${last}:${ending?.kind}`])]);
			expect((await run(store.instance(P)))?.state, child.name).toBe("waiting");
			expect(await run(runnable(store, P)), child.name).toBe(true);
			expect(await swept(store, parent, P), child.name).toMatchObject({
				_tag: "Success",
				value: end,
			});
			expect(
				(await run(replay(parent, { store, id: P }))).divergence,
				child.name,
			).toBeUndefined();
		}
	});

	it("a fresh wait from a child, opened after that child reported and ended, passes over the report and takes the end on its first run: an end follows nothing, so it is never stale; the parent's journal replays with no divergence", async () => {
		const store = memoryStore();
		const reporter = flow(
			"E.early",
			() =>
				Effect.gen(function* () {
					const { journal } = yield* FlowContext;
					const parent = String(journal.facts[0]?.payload.parent);
					yield* step(
						"report",
						Effect.as(
							reportTo({ name: "E.fresh", waits }, parent, "reply", "early"),
							{ result: null },
						),
					);
					return "done";
				}),
			{ version: "1", input: Schema.Struct({}) },
		);
		const fresh = flow(
			"E.fresh",
			() =>
				Effect.gen(function* () {
					const [at = ""] = yield* spawn([reporter]);
					yield* waitFor("cancel");
					return yield* waitFor("reply", { from: at, fresh: true });
				}),
			{ version: "1", input: Schema.Struct({}), waits },
		);
		const F = "E.fresh:1";
		const kid = childOf(F, 1);
		await swept(store, fresh, F);
		await swept(store, reporter, kid);
		await run(signal(store, fresh, F, "cancel", null));
		expect(
			(await run(store.load(inboxOf(F)))).map((fact) => fact.payload.name),
		).toEqual(["reply", endedSignal(kid), "cancel"]);
		expect(await swept(store, fresh, F)).toMatchObject({
			_tag: "Success",
			value: { ended: "completed", result: "done" },
		});
		expect(of(await run(store.load(F)), "wait_started").at(-1)).toMatchObject({
			from: kid,
			above: 3,
		});
		expect(
			(await run(replay(fresh, { store, id: F }))).divergence,
		).toBeUndefined();
	});

	it("each child's end is its own: a child's end landing first does not end the wait from another child, which waits, not runnable; a report the wait from its child takes first leaves the child's end, which the next wait from it takes, and a later wait from it takes again, its or name beside it; the wait from the child that ended first, opening above the report and the end taken since, takes that child's end below them; a signal of an or name still ends a wait from a child that has not ended, whoever sent it; the parent's journal replays with no divergence", async () => {
		const store = memoryStore();
		const reporter = flow(
			"E.reporter",
			() =>
				Effect.gen(function* () {
					const { id, journal } = yield* FlowContext;
					const parent = String(journal.facts[0]?.payload.parent);
					yield* step(
						"report",
						Effect.as(
							reportTo({ name: "E.family", waits }, parent, "reply", {
								text: id,
							}),
							{ result: null },
						),
					);
					return "after the report";
				}),
			{ version: "1", input: Schema.Struct({}) },
		);
		const F = "E.family:1";
		const family = flow(
			"E.family",
			() =>
				Effect.gen(function* () {
					const [a = "", b = ""] = yield* spawn([reporter, quiet]);
					const first = yield* waitFor("reply", { from: a });
					const second = yield* waitFor("reply", { from: a });
					const third = yield* waitFor("reply", { from: b });
					const fourth = yield* waitFor("reply", { from: a, or: ["cancel"] });
					const fifth = yield* waitFor("reply", {
						from: childOf(F, 3),
						or: ["cancel"],
					});
					return { first, second, third, fourth, fifth };
				}),
			{ version: "1", input: Schema.Struct({}), waits },
		);
		const [a, b] = [childOf(F, 1), childOf(F, 2)];
		await swept(store, family, F);
		await swept(store, quiet, b);
		expect(await run(runnable(store, F))).toBe(false);
		await swept(store, reporter, a);
		expect(
			(await run(store.load(inboxOf(F)))).map((fact) => [
				fact.seq,
				fact.payload.name,
			]),
		).toEqual([
			[1, endedSignal(b)],
			[2, "reply"],
			[3, endedSignal(a)],
		]);
		expect(await run(runnable(store, F))).toBe(true);
		expect(await swept(store, family, F)).toMatchObject({
			_tag: "Failure",
		});
		await run(signal(store, family, F, "cancel", "stop").pipe(sentBy("ada")));
		expect(await swept(store, family, F)).toMatchObject({
			_tag: "Success",
			value: {
				first: { took: "reply", payload: { text: a } },
				second: { ended: "completed", result: "after the report" },
				third: { ended: "completed", result: "done" },
				fourth: { ended: "completed", result: "after the report" },
				fifth: { took: "cancel", payload: "stop" },
			},
		});
		expect(
			(await run(replay(family, { store, id: F }))).divergence,
		).toBeUndefined();
	});

	it("an end racing its parent's close: the child's end, its holder read before the close and its append after it, lands on the thread's inbox once, and #2, waiting from the child with no bound of the end's name, takes it", async () => {
		const base = memoryStore();
		const go = flow(
			"E.go",
			() =>
				Effect.gen(function* () {
					yield* waitFor("go");
					return "went";
				}),
			{
				version: "1",
				input: Schema.Struct({}),
				waits: { go: { answer: "anyone", payload: Schema.Unknown } },
			},
		);
		const closer = flow(
			"E.closing",
			(input) =>
				Effect.gen(function* () {
					if (input.kid !== undefined) {
						return yield* waitFor("reply", { from: input.kid });
					}
					const [at = ""] = yield* spawn([go]);
					yield* waitFor("cancel");
					return yield* step("close", continueAs({ kid: at }));
				}),
			{
				version: "1",
				input: Schema.Struct({ kid: Schema.optional(Schema.String) }),
				waits,
			},
		);
		const P = "E.closing:1";
		const kid = childOf(P, 1);
		await swept(base, closer, P);
		await swept(base, go, kid);
		await run(signal(base, go, kid, "go", null));
		await run(signal(base, closer, P, "cancel", null));
		let raced = false;
		const racing: Store = {
			...base,
			append: (writes, options) =>
				Effect.gen(function* () {
					if (!raced && writes.some((w) => w.entityId === inboxOf(P))) {
						raced = true;
						expect(
							yield* Effect.exit(
								runFlow(closer, {
									store: base,
									id: P,
									input: {},
									worker: "w1",
								}),
							),
						).toMatchObject({ _tag: "Success", value: `${P}#2` });
					}
					return yield* base.append(writes, options);
				}),
		};
		expect(await swept(racing, go, kid)).toMatchObject({
			_tag: "Success",
			value: "went",
		});
		expect(raced).toBe(true);
		const told = endOf(kid, { ended: "completed", result: "went" });
		expect(
			(await run(base.load(inboxOf(`${P}#2`)))).map((fact) => fact.payload),
		).toEqual([
			{ type: "message_received", name: "cancel", payload: null },
			told,
		]);
		expect(await swept(base, closer, `${P}#2`, { kid })).toMatchObject({
			_tag: "Success",
			value: told.payload,
		});
	});

	it("a child's end answers every wait from that child: a second wait in the segment that took it takes it again, and so does a wait in the next segment, whose flow_started carries no bound of the end's name; one fact on the thread's inbox, and the journal replays with no divergence", async () => {
		const store = memoryStore();
		const twice = flow(
			"E.twice",
			(input) =>
				Effect.gen(function* () {
					if (input.kid !== undefined) {
						return { next: yield* waitFor("reply", { from: input.kid }) };
					}
					const [at = ""] = yield* spawn([quiet]);
					yield* waitFor("reply", { from: at });
					yield* waitFor("reply", { from: at });
					return yield* step("close", continueAs({ kid: at }));
				}),
			{
				version: "1",
				input: Schema.Struct({ kid: Schema.optional(Schema.String) }),
				waits,
			},
		);
		const T = "E.twice:1";
		const kid = childOf(T, 1);
		expect(await swept(store, twice, T)).toMatchObject({ _tag: "Failure" });
		await swept(store, quiet, kid);
		expect(await swept(store, twice, T)).toMatchObject({
			_tag: "Success",
			value: `${T}#2`,
		});
		const told = endOf(kid, { ended: "completed", result: "done" });
		expect(
			(await run(store.load(T)))
				.filter((fact) => fact.kind === "wait_ended")
				.map((fact) => fact.payload.signal),
		).toEqual([1, 1]);
		const [next] = await run(store.load(`${T}#2`));
		expect(next?.payload.bounds).toBeUndefined();
		expect(await swept(store, twice, `${T}#2`, { kid })).toMatchObject({
			_tag: "Success",
			value: { next: told.payload },
		});
		expect(
			(await run(store.load(inboxOf(T)))).map((fact) => fact.payload),
		).toEqual([told]);
		expect(
			(await run(replay(twice, { store, id: T }))).divergence,
		).toBeUndefined();
	});

	it("a wait from a child past 120 replies of another flow reads its names a page of 50 a name at a time, three reads, and takes its child's reply above them", async () => {
		const base = memoryStore();
		let reads = 0;
		const store: Store = {
			...base,
			named: (entityId, names, limit) => {
				reads += 1;
				return base.named(entityId, names, limit);
			},
		};
		const paged = flow("E.paged", () => waitFor("reply", { from: "E.kid:1" }), {
			version: "1",
			input: Schema.Struct({}),
			waits,
		});
		const P = "E.paged:1";
		expect(await swept(store, paged, P)).toMatchObject({ _tag: "Failure" });
		await run(
			store.append([
				{
					entityId: inboxOf(P),
					facts: [
						...Array.from({ length: 120 }, (_, n) => ({
							type: "message_received",
							name: "reply",
							payload: n,
							from: "flow:E.other:1",
						})),
						{
							type: "message_received",
							name: "reply",
							payload: "mine",
							from: "flow:E.kid:1",
						},
					],
				},
			]),
		);
		reads = 0;
		expect(await swept(store, paged, P)).toMatchObject({
			_tag: "Success",
			value: { took: "reply", payload: "mine" },
		});
		expect(reads).toBe(3);
	});
});
