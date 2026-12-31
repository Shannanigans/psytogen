import { Cause, Data, Effect, Schema } from "effect";
import { describe, expect, test } from "vitest";
import { cellOf } from "../test/fixtures/cells.ts";
import { HOLD_AFTER, RETRY, retryDelay, STALE_AFTER } from "./constants.js";
import { describeFailure, describeRun, describeTagged } from "./describe.js";
import { Unreadable } from "./eval.js";
import {
	boundOf,
	DefinitionDiffers,
	FlowFailed,
	flow,
	GuardRefused,
	LastAttempt,
	LeftBehind,
	NoSuchWait,
	RepeatedStep,
	ReservedWait,
	runFlow,
	Spent,
	StepFailed,
	TakenId,
	takenBounds,
	UnlistedWait,
	WaitForked,
	Waiting,
	WaitsOverlap,
} from "./flow.js";
import { inboxOf } from "./id.js";
import type { JournalFact } from "./lifecycle.js";
import { memoryStore } from "./memory.js";
import { FileUnread, ModelUnavailable } from "./model.js";
import {
	concurrency,
	failureFacts,
	mistakeIn,
	runnable,
	startFlow,
} from "./runner.js";
import type { Fact, NewFact, PostgresStore } from "./store.js";
import { StaleWrite } from "./store.js";
import { offer } from "./tool.js";

const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);

const RESUMABLE = { [RETRY]: { answer: "anyone" } } as const;

const pool = (maxConnections: number) => ({ maxConnections }) as PostgresStore;

describe("concurrency", () => {
	test("retryDelay doubles from one second and caps at a hundred: the curve Temporal defaults to", () => {
		expect([1, 2, 3, 4, 5, 6, 7, 8].map(retryDelay)).toEqual([
			1000, 2000, 4000, 8000, 16000, 32000, 64000, 100_000,
		]);
		expect(retryDelay(20)).toBe(100_000);
	});

	test("the pool less two, and at least one: 10 → 8, 3 → 1, 2 → 1", () => {
		expect(concurrency(pool(10))).toBe(8);
		expect(concurrency(pool(3))).toBe(1);
		expect(concurrency(pool(2))).toBe(1);
	});
});

describe("runnable's delays and the hold", () => {
	test("after n failed runs, retryDelay(n) after the last; a step's attempt k, retryDelay(k) after it", async () => {
		let now = 1_000_000;
		const store = memoryStore({ clock: () => now });
		const append = (
			id: string,
			facts: ReadonlyArray<Record<string, unknown>>,
		) => run(store.append([{ entityId: id, facts: facts as never }]));
		const failed = { type: "run_failed", worker: "w0", error: "Boom {}" };
		const begun = { type: "step_started", step: "call", worker: "w0" };

		const lastAt = async (id: string) =>
			(await run(store.load(id))).at(-1)?.recordedAt.getTime() ?? 0;

		await append("f:1", [
			{ type: "flow_started", flow: "F", input: null, version: "1" },
		]);
		expect(await run(runnable(store, "f:1"))).toBe(true);
		await append("f:1", [begun, failed]);
		const first = await lastAt("f:1");
		expect(await run(runnable(store, "f:1", first + 999))).toBe(false);
		expect(await run(runnable(store, "f:1", first + 1000))).toBe(true);
		now = first + 1000;
		await append("f:1", [begun, failed]);
		const second = await lastAt("f:1");
		expect(await run(runnable(store, "f:1", second + 1999))).toBe(false);
		expect(await run(runnable(store, "f:1", second + 2000))).toBe(true);
		await append("f:1", [
			{
				type: "step_completed",
				step: "call",
				result: 1,
				worker: "w0",
				entities: [],
			},
		]);
		expect(await run(runnable(store, "f:1", second))).toBe(true);

		now = 2_000_000;
		await append("a:1", [
			{ type: "flow_started", flow: "F", input: null, version: "1" },
			begun,
			{ type: "step_attempted", step: "call", attempt: 1, error: "Boom {}" },
		]);
		const tried = await lastAt("a:1");
		expect(await run(runnable(store, "a:1", tried + 999))).toBe(false);
		expect(await run(runnable(store, "a:1", tried + 1000))).toBe(true);
		now = tried + 1000;
		await append("a:1", [
			{ type: "step_attempted", step: "call", attempt: 2, error: "Boom {}" },
		]);
		const again = await lastAt("a:1");
		expect(await run(runnable(store, "a:1", again + 1999))).toBe(false);
		expect(await run(runnable(store, "a:1", again + 2000))).toBe(true);
		await append("a:1", [
			{
				type: "step_completed",
				step: "call",
				result: 1,
				worker: "w0",
				entities: [],
			},
		]);
		expect(await run(runnable(store, "a:1", again))).toBe(true);
	});
});

describe("a failed run keeps its delay under an answered wait", () => {
	test("a flow failing while its signal or guard wait is open and answered runs no sooner than retryDelay of its failed runs; with none, at once; unanswered, never", async () => {
		const store = memoryStore({ clock: () => 3_000_000 });
		const append = (
			id: string,
			facts: ReadonlyArray<Record<string, unknown>>,
		) => run(store.append([{ entityId: id, facts: facts as never }]));
		const failed = { type: "run_failed", worker: "w0", error: "Boom {}" };
		const lastAt = async (id: string) =>
			(await run(store.load(id))).at(-1)?.recordedAt.getTime() ?? 0;

		for (const kind of ["signal", "guard"] as const) {
			const id = `k:${kind}`;
			await append(id, [
				{ type: "flow_started", flow: "F", input: null, version: "1" },
				{ type: "wait_started", name: "go", kind, worker: "w0" },
			]);
			expect(await run(runnable(store, id, 9_000_000))).toBe(false);
			await append(inboxOf(id), [
				{ type: "message_received", name: "go", payload: null },
			]);
			expect(await run(runnable(store, id, await lastAt(id)))).toBe(true);
			await append(id, [failed]);
			const first = await lastAt(id);
			expect(await run(runnable(store, id, first + 999))).toBe(false);
			expect(await run(runnable(store, id, first + 1000))).toBe(true);
			await append(id, [failed]);
			const second = await lastAt(id);
			expect(await run(runnable(store, id, second + 1999))).toBe(false);
			expect(await run(runnable(store, id, second + 2000))).toBe(true);
		}
	});
});

describe("startFlow's version", () => {
	test("startFlow records on flow_started the version its definition states", async () => {
		const store = memoryStore();
		await run(
			startFlow(store, {
				flow: flow("P.v", () => Effect.void, {
					version: "1",
					input: Schema.Number,
				}),
				id: "P.v:1",
				input: 1,
			}),
		);
		await run(
			startFlow(store, {
				flow: flow("P.v", () => Effect.void, {
					version: "2",
					input: Schema.Number,
				}),
				id: "P.v:2",
				input: 1,
			}),
		);
		expect((await run(store.load("P.v:1")))[0]?.payload).toEqual({
			type: "flow_started",
			flow: "P.v",
			input: 1,
			version: "1",
		});
		expect((await run(store.load("P.v:2")))[0]?.payload).toEqual({
			type: "flow_started",
			flow: "P.v",
			input: 1,
			version: "2",
		});
	});
});

describe("runnable's open wait in one pass", () => {
	test("many answered waits and one open answers as the scan did, false with no signal above the bound and true with one; of two names, the later open wait decides, the one the condition names, whatever an earlier one of another name holds", async () => {
		const store = memoryStore();
		const append = (
			id: string,
			facts: ReadonlyArray<Record<string, unknown>>,
		) => run(store.append([{ entityId: id, facts: facts as never }]));
		const started = {
			type: "flow_started",
			flow: "F",
			input: null,
			version: "1",
		};
		const opened = (name: string) => ({
			type: "wait_started",
			name,
			kind: "signal",
			worker: "w0",
		});
		const ended = (name: string, signal: number) => ({
			type: "wait_ended",
			name,
			signal,
			payload: null,
			worker: "w0",
		});
		const received = (name: string) => ({
			type: "message_received",
			name,
			payload: null,
		});

		const turns = 200;
		const long: Array<Record<string, unknown>> = [started];
		for (let i = 1; i <= turns; i++) {
			long.push(opened("msg"), ended("msg", i), {
				type: "step_started",
				step: `reply-${i}`,
				worker: "w0",
			});
		}
		long.push(opened("msg"));
		await append("long", long);
		await append(
			inboxOf("long"),
			Array.from({ length: turns }, () => received("msg")),
		);
		expect(await run(runnable(store, "long"))).toBe(false);
		await append(inboxOf("long"), [received("other")]);
		expect(await run(runnable(store, "long"))).toBe(false);
		await append(inboxOf("long"), [received("msg")]);
		expect(await run(runnable(store, "long"))).toBe(true);

		const named = async (id: string) => (await cellOf(store, id)).wait?.name;

		await append("two", [
			started,
			opened("a"),
			ended("a", 1),
			opened("b"),
			opened("a"),
		]);
		expect(await named("two")).toBe("a");
		await append(inboxOf("two"), [received("a"), received("b")]);
		expect(await run(runnable(store, "two"))).toBe(false);
		await append(inboxOf("two"), [received("a")]);
		expect(await run(runnable(store, "two"))).toBe(true);

		await append("both", [started, opened("a"), opened("b")]);
		expect(await named("both")).toBe("b");
		await append(inboxOf("both"), [received("a")]);
		expect(await run(runnable(store, "both"))).toBe(false);
		await append(inboxOf("both"), [received("b")]);
		expect(await run(runnable(store, "both"))).toBe(true);
	});
});

describe("runnable's step-attempt test in one pass", () => {
	test("each step's last step_attempted, cleared at its step_completed or step_failed, the latest kept deciding: s1 open at attempt 3, s2 attempted and completed after it, false 2 s after s1's attempt and true at retryDelay(3), never by s2's 1 s", async () => {
		const store = memoryStore({ clock: () => 4_000_000 });
		const append = (facts: ReadonlyArray<Record<string, unknown>>) =>
			run(store.append([{ entityId: "r:1", facts: facts as never }]));
		await append([
			{ type: "flow_started", flow: "F", input: null, version: "1" },
			{ type: "step_started", step: "s1", worker: "w0" },
			{ type: "step_attempted", step: "s1", attempt: 3, error: "Boom {}" },
		]);
		const s1 = (await run(store.load("r:1"))).at(-1)?.recordedAt.getTime() ?? 0;
		await append([
			{ type: "step_started", step: "s2", worker: "w0" },
			{ type: "step_attempted", step: "s2", attempt: 1, error: "Boom {}" },
			{
				type: "step_completed",
				step: "s2",
				result: 1,
				worker: "w0",
				entities: [],
			},
		]);
		expect(await run(runnable(store, "r:1", s1 + 2000))).toBe(false);
		expect(await run(runnable(store, "r:1", s1 + retryDelay(3) - 1))).toBe(
			false,
		);
		expect(await run(runnable(store, "r:1", s1 + retryDelay(3)))).toBe(true);
	});
});

describe("startFlow's listing", () => {
	test("startFlow of a definition listing in full records it on flow_started after the cut; of one listing names first, or offering nothing, it writes no listing", async () => {
		const plain = flow("P.l", () => Effect.void, {
			version: "1",
			input: Schema.Number,
		});
		const store = memoryStore();
		await run(
			startFlow(store, {
				flow: offer(plain, [], { listing: "full" }),
				id: "P.l:1",
				input: 1,
				cut: ["lookup"],
			}),
		);
		await run(
			startFlow(store, {
				flow: offer(plain, []),
				id: "P.l:2",
				input: 1,
				cut: ["lookup"],
			}),
		);
		await run(
			startFlow(store, {
				flow: plain,
				id: "P.l:3",
				input: 1,
			}),
		);
		const first = async (id: string) =>
			JSON.stringify((await run(store.load(id)))[0]?.payload);
		expect(await first("P.l:1")).toBe(
			'{"type":"flow_started","flow":"P.l","input":1,"version":"1","cut":["lookup"],"listing":"full"}',
		);
		expect(await first("P.l:2")).toBe(
			'{"type":"flow_started","flow":"P.l","input":1,"version":"1","cut":["lookup"]}',
		);
		expect(await first("P.l:3")).toBe(
			'{"type":"flow_started","flow":"P.l","input":1,"version":"1"}',
		);
	});
});

describe("the failure path names its strategy's rule", () => {
	const ID = "P.f:1";
	const journal = () => {
		const facts: Array<Fact> = [];
		const push = (...payloads: ReadonlyArray<NewFact>) => {
			for (const payload of payloads) {
				facts.push({
					entityId: ID,
					seq: facts.length + 1,
					kind: payload.type,
					payload,
					recordedAt: new Date(1_000_000 + facts.length),
					version: 1,
				});
			}
		};
		push({ type: "flow_started", flow: "P.f", input: null, version: "1" });
		return { facts, push };
	};
	const begun = (step: string): NewFact => ({
		type: "step_started",
		step,
		worker: "w0",
	});
	const runOf = (
		at: ReturnType<typeof journal>,
		step: string,
		error: unknown,
	) => {
		at.push(begun(step));
		const answer = failureFacts(at.facts, error, "w0", 3);
		at.push(...answer);
		return answer;
	};

	test("a TakenId defect is a run_failed with its message at every run, the fifth with flow_held { reason: failures }; a DefinitionDiffers holds at once; a StaleWrite on the flow's own journal or naming no step, a Waiting and a FlowFailed answer nothing", () => {
		expect(HOLD_AFTER).toBe(5);
		const at = journal();
		const taken = new TakenId({
			flow: "P.f",
			step: "spawn",
			entityId: "child:1",
		});
		const failed = { type: "run_failed", worker: "w0", error: taken.message };
		for (let ran = 1; ran <= 4; ran++) {
			expect(runOf(at, "spawn", taken), String(ran)).toEqual([failed]);
		}
		expect(runOf(at, "spawn", taken)).toEqual([
			failed,
			{
				type: "flow_held",
				reason: "failures",
				failures: 5,
				error: taken.message,
				inbox: 3,
				worker: "w0",
			},
		]);
		const differs = new DefinitionDiffers({
			step: "triage",
			tool: "refund",
			reason: "not offered",
		});
		expect(failureFacts(journal().facts, differs, "w0", 0)).toMatchObject([
			{ type: "run_failed" },
			{ type: "flow_held", reason: "definition", failures: 1 },
		]);
		for (const nothing of [
			new StaleWrite({ entityId: ID, seq: 3 }),
			new StaleWrite({ entityId: ID, seq: 3, step: "spawn" }),
			new StaleWrite({ entityId: "E", seq: 2 }),
			new Waiting({ id: ID, name: "go" }),
			new FlowFailed({ id: ID, error: "boom" }),
		]) {
			expect(failureFacts(journal().facts, nothing, "w0", 0)).toEqual([]);
		}
	});

	test("a stale fresh write is a step_conflicted { step, entityId, seq, worker }; one step conflicting at every run: none failed through its ninth, a run_failed from its tenth (STALE_AFTER) and the flow held at its fourteenth; nine then a landing: none, the count afresh; two steps alternating, neither landing: the first run_failed at the 19th, held at the 23rd", () => {
		expect(STALE_AFTER).toBe(10);
		const stale = (step: string) =>
			new StaleWrite({ entityId: "E", seq: 1, step });
		const conflicted = (step: string) => ({
			type: "step_conflicted",
			step,
			entityId: "E",
			seq: 1,
			worker: "w0",
		});
		const failedAt = (step: string, n: number) => ({
			type: "run_failed",
			worker: "w0",
			error: `StaleWrite ×${n} on step ${step}: E at seq 1`,
		});

		const one = journal();
		for (let n = 1; n <= 9; n++) {
			expect(runOf(one, "s", stale("s")), String(n)).toEqual([conflicted("s")]);
		}
		for (let n = 10; n <= 13; n++) {
			expect(runOf(one, "s", stale("s")), String(n)).toEqual([
				conflicted("s"),
				failedAt("s", n),
			]);
		}
		expect(runOf(one, "s", stale("s"))).toEqual([
			conflicted("s"),
			failedAt("s", 14),
			{
				type: "flow_held",
				reason: "failures",
				failures: 5,
				error: "StaleWrite ×14 on step s: E at seq 1",
				inbox: 3,
				worker: "w0",
			},
		]);

		const landed = journal();
		for (const step of ["a", "b"]) {
			for (let n = 1; n <= 9; n++) runOf(landed, step, stale(step));
			landed.push(begun(step), {
				type: "step_completed",
				step,
				result: null,
				worker: "w0",
				entities: [],
			});
		}
		expect(landed.facts.filter((f) => f.kind === "run_failed")).toEqual([]);
		expect(runOf(landed, "a", stale("a"))).toEqual([conflicted("a")]);

		const alternating = journal();
		const firsts: Array<string> = [];
		for (let n = 1; n <= 23; n++) {
			const step = n % 2 === 1 ? "a" : "b";
			const answer = runOf(alternating, step, stale(step));
			for (const fact of answer) {
				if (fact.type !== "step_conflicted") firsts.push(`${n} ${fact.type}`);
			}
		}
		expect(firsts).toEqual([
			"19 run_failed",
			"20 run_failed",
			"21 run_failed",
			"22 run_failed",
			"23 run_failed",
			"23 flow_held",
		]);
	});

	test("takenBounds, per name the highest signal the visible wait_ended facts took under took ?? name, answers what boundOf reads on two waits of msg, a wait on a ended by its or b and a timed-out end taking none; runnable reads by it: a third msg wait is woken by msg@5 alone, a wait on a or b by a@6, never by the b@3 taken; a wait opened fresh raises the bound of its name and of each or name to its above, takenBounds still answering what boundOf reads, and a guard's pause recording above 4 is woken by e@5 alone", async () => {
		const ends: ReadonlyArray<NewFact> = [
			{ type: "flow_started", flow: "P.b", input: null, version: "1" },
			{ type: "wait_started", name: "msg", kind: "signal", worker: "w0" },
			{ type: "wait_ended", name: "msg", signal: 1, payload: 1, worker: "w0" },
			{ type: "wait_started", name: "msg", kind: "signal", worker: "w0" },
			{ type: "wait_ended", name: "msg", signal: 2, payload: 2, worker: "w0" },
			{
				type: "wait_started",
				name: "a",
				kind: "signal",
				or: ["b"],
				worker: "w0",
			},
			{
				type: "wait_ended",
				name: "a",
				signal: 3,
				took: "b",
				payload: 3,
				worker: "w0",
			},
			{
				type: "wait_started",
				name: "c",
				kind: "signal",
				until: 5,
				worker: "w0",
			},
			{ type: "wait_ended", name: "c", timedOut: true, worker: "w0" },
		];
		const facts: ReadonlyArray<JournalFact> = ends.map((payload, i) => ({
			seq: i + 1,
			kind: payload.type,
			payload,
			at: 0,
		}));
		const bounds = takenBounds(facts);
		expect([...bounds]).toEqual([
			["msg", 2],
			["b", 3],
		]);
		for (const name of ["msg", "a", "b", "c", RETRY]) {
			expect(bounds.get(name) ?? 0, name).toBe(boundOf(facts, name));
		}

		const store = memoryStore({ clock: () => 0 });
		const append = (id: string, payloads: ReadonlyArray<NewFact>) =>
			run(store.append([{ entityId: id, facts: payloads }]));
		const received = (name: string): NewFact => ({
			type: "message_received",
			name,
			payload: null,
		});
		await append("b:msg", [
			...ends,
			{ type: "wait_started", name: "msg", kind: "signal", worker: "w0" },
		]);
		await append(inboxOf("b:msg"), [
			received("msg"),
			received("msg"),
			received("b"),
			received("other"),
		]);
		expect(await run(runnable(store, "b:msg"))).toBe(false);
		await append(inboxOf("b:msg"), [received("msg")]);
		expect(await run(runnable(store, "b:msg"))).toBe(true);
		await append("b:a", [
			...ends,
			{
				type: "wait_started",
				name: "a",
				kind: "signal",
				or: ["b"],
				worker: "w0",
			},
		]);
		await append(inboxOf("b:a"), [
			received("msg"),
			received("msg"),
			received("b"),
			received("other"),
			received("msg"),
		]);
		expect(await run(runnable(store, "b:a"))).toBe(false);
		await append(inboxOf("b:a"), [received("a")]);
		expect(await run(runnable(store, "b:a"))).toBe(true);

		const fresh: ReadonlyArray<NewFact> = [
			...ends,
			{
				type: "wait_started",
				name: "msg",
				kind: "signal",
				or: ["d", "b"],
				above: 9,
				worker: "w0",
			},
			{
				type: "wait_ended",
				name: "msg",
				signal: 11,
				payload: 11,
				worker: "w0",
			},
			{
				type: "wait_started",
				name: "e",
				kind: "guard",
				reason: "a look",
				above: 4,
				worker: "w0",
			},
		];
		const freshFacts: ReadonlyArray<JournalFact> = fresh.map((payload, i) => ({
			seq: i + 1,
			kind: payload.type,
			payload,
			at: 0,
		}));
		const raised = takenBounds(freshFacts);
		expect(
			["msg", "a", "b", "c", "d", "e"].map((name) => raised.get(name) ?? 0),
		).toEqual([11, 0, 9, 0, 9, 4]);
		for (const name of ["msg", "a", "b", "c", "d", "e", RETRY]) {
			expect(raised.get(name) ?? 0, name).toBe(boundOf(freshFacts, name));
		}
		await append("b:e", fresh);
		await append(inboxOf("b:e"), [
			received("e"),
			received("e"),
			received("msg"),
			received("e"),
		]);
		expect(await run(runnable(store, "b:e"))).toBe(false);
		await append(inboxOf("b:e"), [received("e")]);
		expect(await run(runnable(store, "b:e"))).toBe(true);
	});
});

class Circular extends Data.TaggedError("Circular")<{ self?: unknown }> {}

class Big extends Data.TaggedError("Big")<{ readonly n: bigint }> {}

describe("the wording that cannot throw", () => {
	test("a tagged error with a circular field, one holding a BigInt and an Error whose message holds U+0000 each word in one line without throwing: the first two as their tag and inspect of their fields at depth 2, the third as its message, the NUL kept for the store to replace; failureFacts records each as a run_failed", () => {
		const circular = new Circular({});
		(circular as { self?: unknown }).self = circular;
		const looped = describeRun(circular);
		expect(looped).toMatch(/^Circular \{ .*self: .*\}$/);
		expect(looped).not.toContain("\n");
		expect(describeRun(new Big({ n: 10n }))).toBe(
			"Big { n: 10n, _tag: 'Big' }",
		);
		expect(describeRun(new Error("bad\u0000byte"))).toBe("bad\u0000byte");
		for (const error of [circular, new Big({ n: 10n })]) {
			expect(describeTagged(error)).toBe(describeRun(error));
			const [failed] = failureFacts(
				[
					{
						seq: 1,
						kind: "flow_started",
						payload: { type: "flow_started", version: "1" },
					},
				],
				error,
				"w1",
				0,
			);
			expect(failed).toEqual({
				type: "run_failed",
				worker: "w1",
				error: describeRun(error),
			});
		}
	});

	test("a failure that worded before words the same bytes: a tagged error as its tag and JSON.stringify of it, a chain of messages joined by ': ', anything else as String", () => {
		const stale = new StaleWrite({ entityId: "e", seq: 3 });
		expect(describeRun(stale)).toBe(`StaleWrite ${JSON.stringify(stale)}`);
		expect(describeTagged(stale)).toBe(`StaleWrite ${JSON.stringify(stale)}`);
		expect(
			describeRun(new Error("outer", { cause: new Error("inner\nmore") })),
		).toBe("outer: inner");
		expect(describeTagged("plain text")).toBe("plain text");
		expect(describeTagged(42)).toBe("42");
		expect(describeFailure(undefined)).toBe("undefined");
	});

	test("what cannot be read never throws: an object of no prototype, an Error whose message is no string or whose message throws, a revoked proxy, a tagged value whose toJSON throws", () => {
		const bare = Object.create(null) as object;
		expect(describeFailure(bare)).toBe("[Object: null prototype] {}");
		expect(describeTagged(bare)).toBe("[Object: null prototype] {}");
		const numbered = new Error("x");
		Object.defineProperty(numbered, "message", { value: 42 });
		expect(describeFailure(numbered)).toBe("Error: 42");
		const throwing = new Error("x");
		Object.defineProperty(throwing, "message", {
			get() {
				throw new Error("no message");
			},
		});
		expect(typeof describeRun(throwing)).toBe("string");
		const { proxy, revoke } = Proxy.revocable({}, {});
		revoke();
		expect(typeof describeFailure(proxy)).toBe("string");
		expect(typeof describeRun(proxy)).toBe("string");
		expect(typeof describeTagged(proxy)).toBe("string");
		const refusing = {
			_tag: "Refusing",
			toJSON() {
				throw new Error("no JSON");
			},
		};
		expect(describeRun(refusing)).toBe(
			"Refusing { _tag: 'Refusing', toJSON: [Function: toJSON] }",
		);
	});

	test("a spent budget, a last attempt, an unavailable model, an ended flow, an unlisted signal and an unreadable answer each word as their own words, by run and by chain, in no JSON, an outside text cut at 200 characters: the run_failed and the hold record them", () => {
		const spent = new Spent({
			step: "turn-2-1",
			spent: 0.00175,
			budget: 0.001,
		});
		const long = `550 ${"x".repeat(5000)}`;
		const cut = `${long.slice(0, 200)}… (5004 characters)`;
		const forged = `${long.slice(0, 200)}… (${"9".repeat(5000)} characters)`;
		const worded = [
			[
				spent,
				"ask turn-2-1: 0.00175 credits spent of a budget of 0.001, the flow's or the ask's own, so the model was not called; next: give the flow or the ask a larger budget, or, where a worker held the flow, signal retry to begin its spend again",
			],
			[
				new LastAttempt({ error: "550 no such destination" }),
				"550 no such destination",
			],
			[new LastAttempt({ error: long }), cut],
			[
				new LastAttempt({ error: forged }),
				`${long.slice(0, 200)}… (5215 characters)`,
			],
			[
				new ModelUnavailable({
					reason: "each model is unavailable: default: 503",
				}),
				"each model is unavailable: default: 503",
			],
			[
				new FlowFailed({ id: "P.h:1", error: "refused; next: ask again" }),
				"refused; next: ask again",
			],
			[
				new NoSuchWait({ flow: "P.h", name: "approve" }),
				'no wait "approve" on P.h; next: name a wait the flow lists in its waits',
			],
			[
				new Unreadable({ who: "judge", text: "not\njson" }),
				'the eval\'s judge answered what does not read as the JSON asked of it: "not\\njson"; next: evaluate again, or give the judge a model that answers in that JSON',
			],
		] as const;
		for (const [error, words] of worded) {
			expect(describeRun(error)).toBe(words);
			expect(describeFailure(error)).toBe(words);
		}
		expect(describeRun(new Unreadable({ who: "person", text: long }))).toBe(
			`the eval's person answered what does not read as the JSON asked of it: "${long.slice(0, 199)}… (5006 characters); next: evaluate again, or give the person a model that answers in that JSON`,
		);
		const started = {
			seq: 1,
			kind: "flow_started",
			payload: { type: "flow_started", version: "1" },
		};
		expect(
			failureFacts([started], spent, "w0", 0).map((fact) => fact.error),
		).toEqual([worded[0][1], worded[0][1]]);
	});

	test("a step's used-up attempts, a refused guard, a last attempt and a file not sent each word as their own words, by run and by chain, in no JSON and one line, an outside text cut at 200 characters, its own next followed by theirs: the run_failed and the hold record the step's", () => {
		const long = `550 ${"x".repeat(5000)}`;
		const cut = `${long.slice(0, 200)}… (5004 characters)`;
		const then =
			"signal retry to give the step its attempts afresh where a worker held the flow, or, where the step's final: true ended it, bring it back at this step with psytogen migrate and its id, or start the work again under another id";
		const next = `next: correct what made it fail, then ${then}`;
		const again =
			"start the work again under another id if it should still be done";
		const refusedNext = `next: ${again}`;
		const worded = [
			[
				new StepFailed({ step: "charge", attempts: 3, error: "card declined" }),
				`step "charge" failed after 3 attempts: card declined; ${next}`,
			],
			[
				new StepFailed({ step: "charge", attempts: 1, error: long }),
				`step "charge" failed after 1 attempt: ${cut}; ${next}`,
			],
			[
				new StepFailed({
					step: "note",
					attempts: 2,
					error: "one: only ada notes; next: ask ada to note it",
				}),
				`step "note" failed after 2 attempts: one: only ada notes; next: ask ada to note it, then ${then}`,
			],
			[
				new StepFailed({
					step: "charge",
					attempts: 1,
					error: "Error: 503\n  <html>\r\n</html>",
				}),
				`step "charge" failed after 1 attempt: Error: 503 <html> </html>; ${next}`,
			],
			[
				new GuardRefused({ name: "approve", reason: "too dear" }),
				`guard "approve" was refused: too dear; ${refusedNext}`,
			],
			[
				new GuardRefused({
					name: "approve",
					reason: "no; next: ask finance",
				}),
				`guard "approve" was refused: no; next: ask finance, then ${again}`,
			],
			[
				new GuardRefused({ name: "approve", reason: long }),
				`guard "approve" was refused: ${cut}; ${refusedNext}`,
			],
			[
				new GuardRefused({
					name: "approve",
					reason: "needs a look",
					timedOut: true,
				}),
				`guard "approve" was refused: no verdict came before its deadline, its pause's reason needs a look; next: start the work again under another id and answer its pause in time, or give the guard a longer within`,
			],
			[
				new LastAttempt({ error: "550 no such destination\n  at the relay" }),
				"550 no such destination at the relay",
			],
			[
				new FileUnread({
					step: "look",
					sha256: "a".repeat(64),
					reason: "the store said no;\nnext: ask the store's owner",
				}),
				`ask look: the file ${"a".repeat(64)} was not sent: the store said no; next: ask the store's owner, then retry the flow once the project's file store answers, or end it`,
			],
		] as const;
		for (const [error, words] of worded) {
			expect(describeRun(error)).toBe(words);
			expect(describeFailure(error)).toBe(words);
		}
		const started = {
			seq: 1,
			kind: "flow_started",
			payload: { type: "flow_started", version: "1" },
		};
		expect(
			failureFacts([started], worded[0][0], "w0", 0).map((fact) => fact.error),
		).toEqual([worded[0][1], worded[0][1]]);
	});
});

describe("the holds of reasons body and step", () => {
	const ID = "P.h:1";
	const started: Fact = {
		entityId: ID,
		seq: 1,
		kind: "flow_started",
		payload: { type: "flow_started", flow: "P.h", input: null, version: "1" },
		recordedAt: new Date(1_000_000),
		version: 1,
	};
	const failedRun = (seq: number): Fact => ({
		entityId: ID,
		seq,
		kind: "run_failed",
		payload: { type: "run_failed", worker: "w0", error: "Boom {}" },
		recordedAt: new Date(1_000_000 + seq),
		version: 1,
	});

	test("an unlisted wait, a reserved one, a repeated step, a wait or a guard not run by the body itself, two waits open at once and a wait or a step left behind are each a run_failed with flow_held { reason: body, failures, error, inbox, worker } at once, the failures counted since the flow last moved; a StepFailed is flow_held { reason: step, step, failures, error, inbox, worker }, the keys in that order; a Spent is flow_held { reason: budget, step } at once", () => {
		const errors = [
			new UnlistedWait({ flow: "P.h", name: "go" }),
			new ReservedWait({ flow: "P.h", name: "retry" }),
			new RepeatedStep({ flow: "P.h", step: "s" }),
			new WaitForked({ flow: "P.h", what: "guard", name: "approve" }),
			new WaitsOverlap({ flow: "P.h", first: "a", second: "b" }),
			new LeftBehind({
				flow: "P.h",
				what: "step",
				name: "slow",
				at: 'step "pay"',
			}),
			new LeftBehind({
				flow: "P.h",
				what: "wait",
				name: "approval",
				at: "its end",
			}),
		];
		for (const error of errors) {
			expect(failureFacts([started], error, "w0", 2)).toEqual([
				{ type: "run_failed", worker: "w0", error: error.message },
				{
					type: "flow_held",
					reason: "body",
					failures: 1,
					error: error.message,
					inbox: 2,
					worker: "w0",
				},
			]);
			expect(
				failureFacts([started, failedRun(2), failedRun(3)], error, "w0", 0)[1],
			).toMatchObject({ reason: "body", failures: 3 });
		}
		const failed = new StepFailed({ step: "charge", attempts: 3, error: "e" });
		const held = failureFacts([started], failed, "w0", 0);
		expect(held.map((fact) => Object.keys(fact))).toEqual([
			["type", "worker", "error"],
			["type", "reason", "step", "failures", "error", "inbox", "worker"],
		]);
		expect(held[1]).toEqual({
			type: "flow_held",
			reason: "step",
			step: "charge",
			failures: 1,
			error: describeRun(failed),
			inbox: 0,
			worker: "w0",
		});
		expect(describeRun(failed)).toBe(failed.message);
		const spent = new Spent({ step: "turn-2-1", spent: 5, budget: 5 });
		expect(failureFacts([started], spent, "w0", 4)[1]).toEqual({
			type: "flow_held",
			reason: "budget",
			step: "turn-2-1",
			failures: 1,
			error: describeRun(spent),
			inbox: 4,
			worker: "w0",
		});
	});

	test("mistakeIn answers a body's mistake anywhere in a failed run's cause, which Cause.squash may not: a WaitsOverlap failure beside a Waiting failure, and a WaitsOverlap or a WaitForked defect beside one, answer that mistake; a LeftBehind defect alone answers it; a Waiting alone answers undefined", () => {
		const waiting = new Waiting({ id: ID, name: "deadline" });
		const overlap = new WaitsOverlap({
			flow: "P.h",
			first: "deadline",
			second: "approve",
		});
		const beside = Cause.combine(Cause.fail(waiting), Cause.fail(overlap));
		expect(Cause.squash(beside)).toBe(waiting);
		expect(mistakeIn(beside)).toBe(overlap);
		expect(
			mistakeIn(Cause.combine(Cause.fail(waiting), Cause.die(overlap))),
		).toBe(overlap);
		const forked = new WaitForked({
			flow: "P.h",
			what: "wait",
			name: "approval",
		});
		const forkedBeside = Cause.combine(Cause.fail(waiting), Cause.die(forked));
		expect(Cause.squash(forkedBeside)).toBe(waiting);
		expect(mistakeIn(forkedBeside)).toBe(forked);
		const left = new LeftBehind({
			flow: "P.h",
			what: "step",
			name: "slow",
			at: "its end",
		});
		expect(mistakeIn(Cause.die(left))).toBe(left);
		expect(mistakeIn(Cause.fail(waiting))).toBeUndefined();
	});

	test("runnable, unchanged, after a retry resumes a step hold: true at once (no delay of the failed run, the attempts cleared at step_failed); after the step's new attempt 1, false until retryDelay(1) after it, never retryDelay(3)", async () => {
		let now = 5_000_000;
		const store = memoryStore({ clock: () => now });
		const append = (
			id: string,
			facts: ReadonlyArray<Record<string, unknown>>,
		) => run(store.append([{ entityId: id, facts: facts as never }]));
		const attempted = (attempt: number) => ({
			type: "step_attempted",
			step: "charge",
			attempt,
			error: "Boom {}",
		});
		await append(ID, [
			{ type: "flow_started", flow: "P.h", input: null, version: "1" },
			{ type: "step_started", step: "charge", worker: "w0" },
			attempted(1),
			attempted(2),
			attempted(3),
			{ type: "step_failed", step: "charge", attempts: 3, error: "Boom {}" },
			{ type: "run_failed", worker: "w0", error: "StepFailed {}" },
			{
				type: "flow_held",
				reason: "step",
				step: "charge",
				failures: 1,
				error: "StepFailed {}",
				inbox: 0,
				worker: "w0",
			},
		]);
		expect(await run(runnable(store, ID, now + 1_000_000))).toBe(false);
		await append(inboxOf(ID), [
			{ type: "message_received", name: RETRY, payload: null },
		]);
		expect(await run(runnable(store, ID, now))).toBe(true);
		await append(ID, [
			{ type: "flow_resumed", signal: 1, worker: "w1" },
			{ type: "step_started", step: "charge", worker: "w1" },
		]);
		expect(await run(runnable(store, ID, now))).toBe(true);
		now += 10;
		await append(ID, [attempted(1)]);
		const tried = (await run(store.load(ID))).at(-1)?.recordedAt.getTime() ?? 0;
		expect(await run(runnable(store, ID, tried + retryDelay(1) - 1))).toBe(
			false,
		);
		expect(await run(runnable(store, ID, tried + retryDelay(1)))).toBe(true);
	});
});

describe("the row's due", () => {
	const BASE = 1_000_000;
	const AT = BASE + 10;
	const DAY = 86_400_000;
	const started: NewFact = {
		type: "flow_started",
		flow: "P.t",
		input: null,
		version: "1",
	};
	const opened = (
		name: string,
		more: Record<string, unknown> = {},
	): NewFact => ({
		type: "wait_started",
		name,
		kind: "signal",
		worker: "w0",
		...more,
	});
	const received = (
		name: string,
		more: Record<string, unknown> = {},
	): NewFact => ({
		type: "message_received",
		name,
		payload: null,
		...more,
	});
	const begun = (step: string): NewFact => ({
		type: "step_started",
		step,
		worker: "w0",
	});
	const failedRun: NewFact = {
		type: "run_failed",
		worker: "w0",
		error: "Boom {}",
	};
	const conflicted: NewFact = {
		type: "step_conflicted",
		step: "s",
		entityId: "E",
		seq: 1,
		worker: "w0",
	};
	const held = (reason: string): NewFact => ({
		type: "flow_held",
		reason,
		...(reason === "step" ? { step: "s" } : {}),
		failures: 1,
		error: "Boom {}",
		inbox: 1,
		worker: "w0",
	});
	const attempted = (attempt: number): NewFact => ({
		type: "step_attempted",
		step: "s",
		attempt,
		error: "Boom {}",
	});

	interface Row {
		readonly name: string;
		readonly id?: string;
		readonly journal: ReadonlyArray<NewFact>;
		readonly inbox?: ReadonlyArray<NewFact>;
		readonly at?: number;
		readonly expected: boolean | number;
	}

	const failedRuns = (n: number): Array<NewFact> =>
		Array.from({ length: n }, () => [begun("s"), failedRun]).flat();

	const rows: ReadonlyArray<Row> = [
		{ name: "never run", journal: [started], expected: true },
		{
			name: "a signal wait unanswered",
			journal: [started, opened("go")],
			expected: false,
		},
		{
			name: "a signal wait answered above its name's bound",
			journal: [started, opened("go")],
			inbox: [received("go")],
			expected: true,
		},
		{
			name: "a signal at the bound an earlier wait took",
			journal: [
				started,
				opened("go"),
				{
					type: "wait_ended",
					name: "go",
					signal: 1,
					payload: null,
					worker: "w0",
				},
				opened("go"),
			],
			inbox: [received("go")],
			expected: false,
		},
		{
			name: "an or name answered",
			journal: [started, opened("a", { or: ["b"] })],
			inbox: [received("b")],
			expected: true,
		},
		{
			name: "a guard's wait with an until not reached",
			journal: [started, opened("go", { kind: "guard", until: BASE + 5000 })],
			expected: BASE + 5000,
		},
		{
			name: "a signal wait with an until reached",
			journal: [started, opened("go", { until: AT - 1 })],
			expected: true,
		},
		{
			name: "a timer",
			journal: [
				started,
				{
					type: "wait_started",
					name: "pause",
					until: BASE + 3000,
					worker: "w0",
				},
			],
			expected: BASE + 3000,
		},
		...["failures", "definition", "body", "step"].flatMap(
			(reason): ReadonlyArray<Row> => [
				{
					name: `held for ${reason}, no retry above its inbox mark`,
					journal: [started, begun("s"), failedRun, held(reason)],
					inbox: [received(RETRY), received("other")],
					expected: false,
				},
				{
					name: `held for ${reason}, a retry above its inbox mark`,
					journal: [started, begun("s"), failedRun, held(reason)],
					inbox: [received(RETRY), received("other"), received(RETRY)],
					expected: true,
				},
			],
		),
		{
			name: "held, a flow's step's retry above its inbox mark, admitted as any retry is",
			journal: [started, begun("s"), failedRun, held("failures")],
			inbox: [received(RETRY), received(RETRY, { from: "flow:P.c:1" })],
			expected: true,
		},
		{
			name: "held, a flow's step's retry then a person's above its inbox mark",
			journal: [started, begun("s"), failedRun, held("failures")],
			inbox: [
				received(RETRY),
				received(RETRY, { from: "flow:P.c:1" }),
				received(RETRY, { from: "user:admin-1" }),
			],
			expected: true,
		},
		...[1, 2, 3, 4].map(
			(n): Row => ({
				name: `inside the delay after ${n} failed runs`,
				journal: [started, ...failedRuns(n)],
				expected: BASE + retryDelay(n),
			}),
		),
		{
			name: "past the delay after a failed run (asked at its end)",
			journal: [started, ...failedRuns(1)],
			at: BASE + retryDelay(1),
			expected: true,
		},
		{
			name: "a failed run under an answered wait",
			journal: [started, opened("go"), failedRun],
			inbox: [received("go")],
			expected: BASE + retryDelay(1),
		},
		{
			name: "a failed run under an unanswered wait",
			journal: [started, opened("go"), failedRun],
			expected: false,
		},
		{
			name: "a step_conflicted to run again",
			journal: [started, begun("s"), conflicted],
			expected: true,
		},
		{
			name: "the tenth step_conflicted, a failed run too",
			journal: [
				started,
				...Array.from({ length: 10 }, () => [begun("s"), conflicted]).flat(),
				failedRun,
			],
			expected: BASE + retryDelay(1),
		},
		{
			name: "a step inside its attempts",
			journal: [started, begun("s"), attempted(1), attempted(2)],
			expected: BASE + retryDelay(2),
		},
		{
			name: "a step resumed after a hold for its attempts, attempted again",
			journal: [
				started,
				begun("s"),
				attempted(1),
				attempted(2),
				attempted(3),
				{ type: "step_failed", step: "s", attempts: 3, error: "Boom {}" },
				failedRun,
				held("step"),
				{ type: "flow_resumed", signal: 2, worker: "w1" },
				begun("s"),
				attempted(1),
			],
			inbox: [received("other"), received(RETRY)],
			expected: BASE + retryDelay(1),
		},
		{
			name: "a segment waiting, its signal on its own inbox",
			id: "P.t:1#2",
			journal: [started, opened("go")],
			inbox: [received("go")],
			expected: true,
		},
		{
			name: "a closed segment, a signal on its thread's inbox",
			journal: [
				started,
				opened("go"),
				begun("close"),
				{
					type: "step_completed",
					step: "close",
					result: "P.t:1#2",
					worker: "w0",
					entities: ["P.t:1#2"],
				},
				{ type: "flow_closed", to: "P.t:1#2", worker: "w0" },
			],
			inbox: [received("go")],
			expected: false,
		},
		{
			name: "a parent with a child's report on its inbox",
			journal: [started, opened("reply")],
			inbox: [received("reply", { from: "flow:P.c:1" })],
			expected: true,
		},
		{
			name: "completed",
			journal: [started, { type: "flow_completed", result: null }],
			expected: false,
		},
		{
			name: "failed",
			journal: [started, { type: "flow_failed", error: "boom" }],
			expected: false,
		},
	];

	const seeded = (
		entityId: string,
		payloads: ReadonlyArray<NewFact>,
	): Array<Fact> =>
		payloads.map((payload, i) => ({
			entityId,
			seq: i + 1,
			kind: payload.type,
			payload,
			recordedAt: new Date(BASE),
			version: 1,
		}));

	test("a row runs when asked, has no due and still does not run a day later, or is due at a time it does not run a millisecond before and runs at; a held flow's run resumes exactly when its row runs", async () => {
		for (const row of rows) {
			const id = row.id ?? "P.t:1";
			const store = memoryStore({
				clock: () => AT,
				facts: [
					...seeded(id, row.journal),
					...seeded(inboxOf(id), row.inbox ?? []),
				],
			});
			const at = row.at ?? AT;
			const runs = await run(runnable(store, id, at));
			if (row.expected === false) expect(runs, row.name).toBe(false);
			if (row.journal.at(-1)?.type === "flow_held") {
				const ran = await run(
					Effect.result(
						runFlow(
							flow("P.t", () => Effect.succeed(null), {
								version: "1",
								input: Schema.Null,
								waits: RESUMABLE,
							}),
							{ store, id, input: null, worker: "w9" },
						),
					),
				);
				const waited =
					ran._tag === "Failure" &&
					ran.failure instanceof Waiting &&
					ran.failure.name === RETRY;
				expect(waited, row.name).toBe(!runs);
			}
			const due = (await run(store.instance(id)))?.due?.getTime();
			if (row.expected === true) {
				expect(runs, row.name).toBe(true);
			} else if (row.expected === false) {
				expect(due, row.name).toBeUndefined();
				expect(await run(runnable(store, id, at + DAY)), row.name).toBe(false);
			} else {
				expect(due, row.name).toBe(row.expected);
				expect(await run(runnable(store, id, row.expected - 1)), row.name).toBe(
					false,
				);
				expect(await run(runnable(store, id, row.expected)), row.name).toBe(
					true,
				);
			}
		}
		expect(rows).toHaveLength(34);
	});
});

describe("the failure path after an end", () => {
	test("failureFacts on a journal that has ended answers nothing for any failure: a DefinitionDiffers, a defect, a StepFailed", () => {
		const shown: ReadonlyArray<JournalFact & { readonly entityId: string }> = [
			{
				seq: 1,
				kind: "flow_started",
				payload: {
					type: "flow_started",
					flow: "P.e",
					input: null,
					version: "1",
				},
			},
			{
				seq: 2,
				kind: "run_failed",
				payload: { type: "run_failed", worker: "w0", error: "x" },
			},
			{
				seq: 3,
				kind: "flow_held",
				payload: {
					type: "flow_held",
					reason: "definition",
					failures: 1,
					error: "x",
					inbox: 0,
					worker: "w0",
				},
			},
			{
				seq: 4,
				kind: "flow_failed",
				payload: {
					type: "flow_failed",
					error: "ended by ops: x",
					by: "ops",
					reason: "x",
				},
			},
		].map((fact) => ({ ...fact, entityId: "P.e:1", at: 0 }));
		const errors = [
			new DefinitionDiffers({ step: "s", tool: "t", reason: "not offered" }),
			new Error("boom"),
			new StepFailed({ step: "s", attempts: 1, error: "e" }),
		];
		for (const error of errors) {
			expect(failureFacts(shown, error, "w0", 0)).toEqual([]);
			expect(
				failureFacts(shown.slice(0, 3), error, "w0", 0).length,
			).toBeGreaterThan(0);
		}
	});
});
