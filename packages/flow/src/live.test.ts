import type { Scope } from "effect";
import { Effect, Fiber, Stream } from "effect";
import { describe, expect, it } from "vitest";
import { live } from "./live.js";
import { memoryStore } from "./memory.js";
import type { Fact, Store } from "./store.js";
import { rebuildEqualsLive, rewind } from "./store.js";

const run = <A, E>(effect: Effect.Effect<A, E, Scope.Scope>) =>
	Effect.runPromise(Effect.scoped(effect));

const WAIT = "2 seconds";

const next = (store: Store, entityId: string, from: number, n: number) =>
	store
		.subscribe(entityId, { from })
		.pipe(Stream.take(n), Stream.runCollect, Effect.timeout(WAIT));

const seqs = (facts: ReadonlyArray<Fact>) => facts.map((fact) => fact.seq);

const one = (entityId: string, type: string, extra: object = {}) => ({
	entityId,
	facts: [{ type, ...extra }],
});

describe("memoryStore.subscribe", () => {
	it("delivers the facts appended before it and after it, once, in seq order, from 0", async () => {
		const got = await run(
			Effect.gen(function* () {
				const store = memoryStore();
				yield* store.append([one("e", "a"), one("other", "x")]);
				yield* store.append([one("e", "b")]);
				const fiber = yield* Effect.forkChild(next(store, "e", 0, 5));
				yield* store.append([one("e", "c")]);
				yield* store.append([one("other", "y"), one("e", "d")]);
				yield* store.append([
					{ entityId: "e", facts: [{ type: "e" }], after: 4 },
				]);
				return yield* Fiber.join(fiber);
			}),
		);
		expect(got.map((fact) => [fact.entityId, fact.seq, fact.kind])).toEqual([
			["e", 1, "a"],
			["e", 2, "b"],
			["e", 3, "c"],
			["e", 4, "d"],
			["e", 5, "e"],
		]);
	});

	it("with from: k delivers exactly k + 1, k + 2, …", async () => {
		const got = await run(
			Effect.gen(function* () {
				const store = memoryStore();
				for (const type of ["a", "b", "c", "d"]) {
					yield* store.append([one("e", type)]);
				}
				const fiber = yield* Effect.forkChild(next(store, "e", 2, 4));
				yield* store.append([one("e", "e")]);
				yield* store.append([one("e", "f")]);
				return yield* Fiber.join(fiber);
			}),
		);
		expect(seqs(got)).toEqual([3, 4, 5, 6]);
		expect(got.map((fact) => fact.kind)).toEqual(["c", "d", "e", "f"]);
	});

	it("delivers rewound facts raw, like any other, and the facts hidden by them", async () => {
		const got = await run(
			Effect.gen(function* () {
				const store = memoryStore();
				yield* store.append([one("e", "a")]);
				yield* store.append([one("e", "b")]);
				const fiber = yield* Effect.forkChild(next(store, "e", 0, 4));
				yield* rewind(store, "e", 1);
				yield* store.append([one("e", "c")]);
				return yield* Fiber.join(fiber);
			}),
		);
		expect(got.map((fact) => [fact.seq, fact.kind])).toEqual([
			[1, "a"],
			[2, "b"],
			[3, "rewound"],
			[4, "c"],
		]);
		expect(got[2]?.payload).toEqual({ type: "rewound", to: 1 });
	});

	it("a subscription to a fork's target, opened before the fork, receives its facts", async () => {
		const got = await run(
			Effect.gen(function* () {
				const store = memoryStore();
				for (const type of ["a", "b", "c"]) {
					yield* store.append([one("e", type)]);
				}
				const fiber = yield* Effect.forkChild(next(store, "e~t", 0, 3));
				const forked = yield* store.fork("e", 2, "t");
				expect(forked.id).toBe("e~t");
				yield* store.append([one("e~t", "z")]);
				return yield* Fiber.join(fiber);
			}),
		);
		expect(got.map((fact) => [fact.entityId, fact.seq, fact.kind])).toEqual([
			["e~t", 1, "a"],
			["e~t", 2, "b"],
			["e~t", 3, "z"],
		]);
	});

	it("an append that fails delivers nothing; the one after it is delivered", async () => {
		const got = await run(
			Effect.gen(function* () {
				const store = memoryStore();
				yield* store.append([one("e", "a")]);
				const fiber = yield* Effect.forkChild(next(store, "e", 0, 2));
				const stale = yield* Effect.flip(
					store.append([
						one("e", "lost"),
						{ entityId: "e", facts: [{ type: "late" }], after: 0 },
					]),
				);
				expect(stale._tag).toBe("StaleWrite");
				yield* store.append([one("e", "b")]);
				return yield* Fiber.join(fiber);
			}),
		);
		expect(got.map((fact) => [fact.seq, fact.kind])).toEqual([
			[1, "a"],
			[2, "b"],
		]);
	});
});

interface Count {
	readonly kinds: ReadonlyArray<string>;
	readonly n: number;
}

const initial: Count = { kinds: [], n: 0 };
const apply = (state: Count, fact: Fact): Count => ({
	kinds: [...state.kinds, fact.kind],
	n: state.n + 1,
});

const settled = <S>(
	store: Store,
	entityId: string,
	view: {
		readonly get: Effect.Effect<
			{ readonly state: S; readonly seq: number },
			unknown
		>;
	},
	fold: (state: S, fact: Fact) => S,
	start: S,
) =>
	Effect.gen(function* () {
		const raw = yield* store.load(entityId);
		const highest = raw.at(-1)?.seq ?? 0;
		for (;;) {
			const now = yield* view.get;
			if (now.seq === highest) {
				const gate = yield* rebuildEqualsLive(
					store,
					entityId,
					fold,
					start,
					now.state,
				);
				return { ...gate, seq: now.seq };
			}
			yield* Effect.sleep("1 millis");
		}
	}).pipe(Effect.timeout(WAIT));

describe("live", () => {
	it("returns once the catch-up is folded: the first get is current to the store", async () => {
		const first = await run(
			Effect.gen(function* () {
				const store = memoryStore();
				for (const type of ["a", "b", "c"]) {
					yield* store.append([one("e", type)]);
				}
				const view = yield* live(store, "e", apply, initial);
				return yield* view.get;
			}),
		);
		expect(first).toEqual({ state: { kinds: ["a", "b", "c"], n: 3 }, seq: 3 });
	});

	it("an entity never written: the initial state at seq 0", async () => {
		const first = await run(
			Effect.gen(function* () {
				const store = memoryStore();
				const view = yield* live(store, "nobody", apply, initial);
				return yield* view.get;
			}),
		);
		expect(first).toEqual({ state: initial, seq: 0 });
	});

	it("equals rebuild after each append, a rewind and the appends after it included", async () => {
		const gates = await run(
			Effect.gen(function* () {
				const store = memoryStore();
				const view = yield* live(store, "e", apply, initial);
				const results: Array<{
					equal: boolean;
					seq: number;
					live: Count;
				}> = [];
				const check = Effect.gen(function* () {
					const gate = yield* settled(store, "e", view, apply, initial);
					results.push({ equal: gate.equal, seq: gate.seq, live: gate.live });
				});
				for (const type of ["a", "b", "c"]) {
					yield* store.append([one("e", type)]);
					yield* check;
				}
				yield* rewind(store, "e", 1);
				yield* check;
				yield* store.append([one("e", "d")]);
				yield* check;
				yield* rewind(store, "e", 3);
				yield* check;
				return results;
			}),
		);
		expect(gates.map((gate) => [gate.seq, gate.equal])).toEqual([
			[1, true],
			[2, true],
			[3, true],
			[4, true],
			[5, true],
			[6, true],
		]);
		expect(gates[3]?.live).toEqual({ kinds: ["a"], n: 1 });
		expect(gates[4]?.live).toEqual({ kinds: ["a", "d"], n: 2 });
		expect(gates[5]?.live).toEqual({ kinds: ["a"], n: 1 });
	});
});
