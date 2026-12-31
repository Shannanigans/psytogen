import { Cause, Effect, Exit, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { FlowContext, stage } from "./door.js";
import {
	type Flow,
	flow,
	holderOf,
	runFlow,
	started,
	step,
	waitFor,
} from "./flow.js";
import { inboxOf, threadOf } from "./id.js";
import { memoryStore } from "./memory.js";
import { runUnitOfWork } from "./service.js";
import type { Store } from "./store.js";

interface Plan {
	readonly start?: ReadonlyArray<{ readonly id: string; readonly plan: Plan }>;
	readonly hand?: { readonly on: string; readonly to: string };
	readonly wait?: string;
}

const Plan: Schema.Codec<Plan> = Schema.Struct({
	start: Schema.optionalKey(
		Schema.Array(
			Schema.Struct({ id: Schema.String, plan: Schema.suspend(() => Plan) }),
		),
	),
	hand: Schema.optionalKey(
		Schema.Struct({ on: Schema.String, to: Schema.String }),
	),
	wait: Schema.optionalKey(Schema.String),
});

const party: Flow<Plan, unknown, unknown> = flow(
	"H.flow",
	(plan) =>
		Effect.gen(function* () {
			const { start, hand, wait } = plan;
			if (start !== undefined || hand !== undefined) {
				yield* step(
					"hand",
					Effect.gen(function* () {
						const { store } = yield* FlowContext;
						for (const child of start ?? []) {
							yield* started(party, child.id, child.plan);
						}
						if (hand !== undefined) {
							const thread = threadOf(hand.on);
							yield* stage({
								entityId: thread,
								after: yield* store.highest(thread),
								facts: [{ type: "thread_held", flow: hand.to }],
							});
						}
						return { result: null };
					}),
				);
			}
			return wait === undefined ? "done" : yield* waitFor(wait);
		}),
	{
		version: "1",
		input: Plan,
		waits: { "child-done": { answer: "flow", payload: Schema.Unknown } },
	},
);

const ran = async (store: Store, id: string, plan: Plan = {}) => {
	const exit = await Effect.runPromiseExit(
		runFlow(party, { store, id, input: plan, worker: "w0" }),
	);
	return Exit.isSuccess(exit)
		? { value: exit.value }
		: { died: (Cause.squash(exit.cause) as Error).message };
};

const kinds = async (store: Store, id: string) =>
	(await Effect.runPromise(store.load(id))).map((fact) => fact.kind);

const holder = (store: Store, id: string) =>
	Effect.runPromise(holderOf(store, id));

describe("a handoff names a flow its step starts, or the thread's own first id, and only the thread's holder writes one", () => {
	it("a stranger handing its own thread to a flow it did not start dies, nothing of its step's append written: no child, no thread_held, the flow named never reached", async () => {
		const store = memoryStore();
		const S = "H.flow:s1";
		const X = "H.flow:x1";
		const C = "H.flow:c1";
		await ran(store, S, { wait: "child-done" });
		expect(
			await ran(store, X, {
				start: [{ id: C, plan: {} }],
				hand: { on: X, to: S },
			}),
		).toEqual({
			died: `step "hand" of H.flow hands the thread of ${X} to ${S}, a flow it does not start; next: hand a thread to a flow the same step starts with started(definition, id, input), or back to ${X}`,
		});
		expect(await kinds(store, X)).toEqual(["flow_started", "step_started"]);
		expect(await kinds(store, C)).toEqual([]);
		expect(await kinds(store, threadOf(X))).toEqual([]);
		expect(await holder(store, X)).toBe(X);
		expect(await kinds(store, inboxOf(S))).toEqual([]);
	});

	it("a stranger handing another flow's thread to a child it starts dies: it does not hold that thread", async () => {
		const store = memoryStore();
		const S = "H.flow:s2";
		const X = "H.flow:x2";
		const C = "H.flow:c2";
		await ran(store, S, { wait: "child-done" });
		expect(
			await ran(store, X, {
				start: [{ id: C, plan: {} }],
				hand: { on: S, to: C },
			}),
		).toEqual({
			died: `step "hand" of H.flow hands the thread of ${S}, which ${S} holds, not ${X}; next: hand a thread on only from a step of the flow holding it`,
		});
		expect(await kinds(store, C)).toEqual([]);
		expect(await kinds(store, threadOf(S))).toEqual([]);
		expect(await holder(store, S)).toBe(S);
	});

	it("by the convention: A hands its thread to B it starts; B, holding it, hands it on to D it starts, and D hands it back to A", async () => {
		const store = memoryStore();
		const A = "H.flow:a3";
		const B = "H.flow:b3";
		const D = "H.flow:d3";
		const back: Plan = { hand: { on: A, to: A } };
		const on: Plan = {
			start: [{ id: D, plan: back }],
			hand: { on: A, to: D },
		};
		expect(
			await ran(store, A, {
				start: [{ id: B, plan: on }],
				hand: { on: A, to: B },
			}),
		).toEqual({ value: "done" });
		expect(await holder(store, A)).toBe(B);
		expect(await ran(store, B)).toEqual({ value: "done" });
		expect(await holder(store, A)).toBe(D);
		expect(await ran(store, D)).toEqual({ value: "done" });
		expect(await holder(store, A)).toBe(A);
	});

	it("a commit outside a flow handing a thread dies, nothing written: no flow is there to hold it", async () => {
		const store = memoryStore();
		const S = "H.flow:s4";
		const X = "H.flow:x4";
		await ran(store, S, { wait: "child-done" });
		await ran(store, X, { wait: "child-done" });
		const exit = await Effect.runPromiseExit(
			runUnitOfWork(
				stage({
					entityId: threadOf(S),
					facts: [{ type: "thread_held", flow: X }],
				}),
				store,
			),
		);
		expect(
			Exit.isFailure(exit) && (Cause.squash(exit.cause) as Error).message,
		).toBe(
			`runUnitOfWork hands the thread of ${S} on outside a flow; next: hand a thread on only from a step of the flow holding it`,
		);
		expect(await kinds(store, threadOf(S))).toEqual([]);
		expect(await holder(store, S)).toBe(S);
	});
});
