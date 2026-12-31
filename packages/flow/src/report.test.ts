import { Cause, Effect, Exit, Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
	type Flow,
	flow,
	reportTo,
	runFlow,
	started,
	step,
	waitFor,
} from "./flow.js";
import { inboxOf } from "./id.js";
import { memoryStore } from "./memory.js";
import type { Store } from "./store.js";

interface Plan {
	readonly start?: ReadonlyArray<{ readonly id: string; readonly plan: Plan }>;
	readonly report?: { readonly to: string; readonly name: string };
	readonly fail?: boolean;
	readonly wait?: string;
}

const Plan: Schema.Codec<Plan> = Schema.Struct({
	start: Schema.optionalKey(
		Schema.Array(
			Schema.Struct({ id: Schema.String, plan: Schema.suspend(() => Plan) }),
		),
	),
	report: Schema.optionalKey(
		Schema.Struct({ to: Schema.String, name: Schema.String }),
	),
	fail: Schema.optionalKey(Schema.Boolean),
	wait: Schema.optionalKey(Schema.String),
});

const party: Flow<Plan, unknown, unknown> = flow(
	"R.flow",
	(plan) =>
		Effect.gen(function* () {
			const { start, report, wait } = plan;
			if (start !== undefined) {
				yield* step(
					"start",
					Effect.gen(function* () {
						for (const child of start) {
							yield* started(party, child.id, child.plan);
						}
						return { result: null };
					}),
				);
			}
			if (report !== undefined) {
				yield* step(
					"report",
					Effect.gen(function* () {
						yield* reportTo(party, report.to, report.name, { ok: true });
						if (plan.fail === true) return yield* Effect.fail("broke");
						return { result: null };
					}),
				);
			}
			return wait === undefined ? "done" : yield* waitFor(wait);
		}),
	{
		version: "1",
		input: Plan,
		waits: {
			"child-done": { answer: "flow", payload: Schema.Unknown },
			cancel: { answer: "flow", payload: Schema.Unknown },
			approve: { answer: "role:admin", payload: Schema.Unknown },
		},
	},
);

const ran = async (store: Store, id: string, plan: Plan = {}) => {
	const exit = await Effect.runPromiseExit(
		runFlow(party, { store, id, input: plan, worker: "w0" }),
	);
	return Exit.isSuccess(exit)
		? { value: exit.value }
		: { failure: Cause.squash(exit.cause) };
};
const reports = async (store: Store, id: string, name: string) =>
	(await Effect.runPromise(store.load(inboxOf(id))))
		.filter((fact) => fact.payload.name === name)
		.map((fact) => fact.payload.from);
const waiting = (name: string) => ({ failure: { _tag: "Waiting", name } });
const unrelated = (from: string, to: string) => ({
	failure: {
		_tag: "NotAdmitted",
		reason: `${from} reports to ${to}, which neither started it nor was started by it`,
	},
});

describe("a report reaches only a flow of its family, by the rule of the wait it answers", () => {
	it("a flow nobody started reports to a stranger's wait answered flow: refused NotAdmitted, nothing on the stranger's inbox, which still waits", async () => {
		const store = memoryStore();
		const S = "R.flow:s";
		expect(await ran(store, S, { wait: "child-done" })).toMatchObject(
			waiting("child-done"),
		);
		expect(
			await ran(store, "R.flow:x", {
				report: { to: S, name: "child-done" },
			}),
		).toMatchObject(unrelated("R.flow:x", S));
		expect(await Effect.runPromise(store.load(inboxOf(S)))).toEqual([]);
		expect(await ran(store, S)).toMatchObject(waiting("child-done"));
	});

	it("a child reports approve to its parent's wait answered role:admin: refused NotAdmitted, invalid, and the parent still waits", async () => {
		const store = memoryStore();
		const P = "R.flow:p";
		const C = "R.flow:c";
		const plan = {
			start: [{ id: C, plan: { report: { to: P, name: "approve" } } }],
			wait: "approve",
		};
		expect(await ran(store, P, plan)).toMatchObject(waiting("approve"));
		expect(await ran(store, C)).toMatchObject({
			failure: {
				_tag: "NotAdmitted",
				kind: "invalid",
				reason: `R.flow's wait "approve" is answered by role:admin, never by a flow's report`,
			},
		});
		expect(await reports(store, P, "approve")).toEqual([]);
		expect(await ran(store, P)).toMatchObject(waiting("approve"));
	});

	it("a child's report to a parent that has ended is refused FlowEnded, its step failing, nothing on the parent's inbox", async () => {
		const store = memoryStore();
		const P = "R.flow:o";
		const C = "R.flow:oc";
		expect(
			await ran(store, P, {
				start: [{ id: C, plan: { report: { to: P, name: "child-done" } } }],
			}),
		).toEqual({ value: "done" });
		expect(await ran(store, C)).toMatchObject({
			failure: { _tag: "FlowEnded", id: P, end: "completed" },
		});
		expect(await Effect.runPromise(store.load(inboxOf(P)))).toEqual([]);
	});

	it("a child reports to the parent that started it, under a wait answered flow, and the parent takes it; a report staged by a step that then fails lands nowhere", async () => {
		const store = memoryStore();
		const P = "R.flow:a";
		const C = "R.flow:ac";
		const F = "R.flow:af";
		expect(
			await ran(store, P, {
				start: [
					{
						id: F,
						plan: { report: { to: P, name: "child-done" }, fail: true },
					},
					{ id: C, plan: { report: { to: P, name: "child-done" } } },
				],
				wait: "child-done",
			}),
		).toMatchObject(waiting("child-done"));
		expect(await ran(store, F)).toMatchObject({ failure: "broke" });
		expect(await reports(store, P, "child-done")).toEqual([]);
		expect(await ran(store, C)).toEqual({ value: "done" });
		expect(await reports(store, P, "child-done")).toEqual([`flow:${C}`]);
		expect(await ran(store, P)).toEqual({ value: { ok: true } });
	});

	it("a parent forwards cancel to a child its step started, which takes it; a grandchild reporting to its grandparent and a child reporting to its sibling are refused", async () => {
		const store = memoryStore();
		const P = "R.flow:f";
		const C = "R.flow:fc";
		const K = "R.flow:fk";
		const A = "R.flow:fa";
		const B = "R.flow:fb";
		expect(
			await ran(store, P, {
				start: [
					{ id: C, plan: { wait: "cancel" } },
					{ id: A, plan: { wait: "child-done" } },
					{ id: B, plan: { report: { to: A, name: "child-done" } } },
				],
				report: { to: C, name: "cancel" },
				wait: "child-done",
			}),
		).toMatchObject(waiting("child-done"));
		expect(await ran(store, C)).toEqual({ value: { ok: true } });
		expect(await ran(store, A)).toMatchObject(waiting("child-done"));
		expect(await ran(store, B)).toMatchObject(unrelated(B, A));
		expect(await reports(store, A, "child-done")).toEqual([]);

		const G = "R.flow:g";
		const M = "R.flow:gm";
		expect(
			await ran(store, G, {
				start: [
					{
						id: M,
						plan: {
							start: [
								{ id: K, plan: { report: { to: G, name: "child-done" } } },
							],
						},
					},
				],
				wait: "child-done",
			}),
		).toMatchObject(waiting("child-done"));
		expect(await ran(store, M)).toEqual({ value: "done" });
		expect(await ran(store, K)).toMatchObject(unrelated(K, G));
		expect(await reports(store, G, "child-done")).toEqual([]);
	});
});
