import { Cause, Effect, Exit, Fiber, Schema, Stream } from "effect";
import { describe, expect, it } from "vitest";
import { flow, replay, runFlow, StepFailed, step } from "./flow.js";
import { memoryStore } from "./memory.js";
import type { Fact, Store } from "./store.js";
import {
	rewind,
	StaleWrite,
	StoreError,
	storable,
	storableJson,
} from "./store.js";

const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);

describe("memoryStore: the lookup", () => {
	it("load returns an entity's facts in seq order, and only that entity's", async () => {
		const store = memoryStore();
		await run(store.setup);
		await run(
			store.append([
				{ entityId: "ticket-1", facts: [{ type: "opened", title: "a" }] },
				{ entityId: "ticket-2", facts: [{ type: "opened", title: "b" }] },
			]),
		);
		await run(
			store.append([
				{ entityId: "ticket-1", facts: [{ type: "answered", answer: "x" }] },
			]),
		);
		const one = await run(store.load("ticket-1"));
		expect(one.map((f) => [f.entityId, f.seq, f.kind])).toEqual([
			["ticket-1", 1, "opened"],
			["ticket-1", 2, "answered"],
		]);
		expect(one[1]?.payload).toEqual({ type: "answered", answer: "x" });
		const two = await run(store.load("ticket-2"));
		expect(two.map((f) => f.seq)).toEqual([1]);
		expect(await run(store.load("nobody"))).toEqual([]);
	});

	it("a module's fact sits in a row with kind its type and payload the whole fact", async () => {
		const store = memoryStore();
		const fact = { type: "created", title: "t" } as const;
		await run(store.append([{ entityId: "e", facts: [fact] }]));
		const [row] = await run(store.load("e"));
		expect(row?.kind).toBe("created");
		expect(row?.payload).toEqual(fact);
	});
});

describe("memoryStore: the ranged read", () => {
	it("load takes { after }, { upTo } or both, the facts with after < seq <= upTo, raw and in seq order, none when after >= upTo; highest is the raw highest seq, a rewound included, and 0 for an entity never written", async () => {
		const store = memoryStore();
		await run(
			store.append([
				{
					entityId: "e",
					facts: [1, 2, 3, 4, 5].map((n) => ({ type: "x", n })),
				},
				{ entityId: "other", facts: [{ type: "y" }] },
			]),
		);
		await run(store.append([{ entityId: "e", facts: [{ type: "x", n: 6 }] }]));
		const seqs = async (range?: Parameters<typeof store.load>[1]) =>
			(await run(store.load("e", range))).map((fact) => fact.seq);
		const all = [1, 2, 3, 4, 5, 6];
		expect(await seqs()).toEqual(all);
		expect(await seqs({})).toEqual(all);
		expect(await seqs({ after: undefined, upTo: undefined })).toEqual(all);
		expect(await seqs({ after: 0 })).toEqual(all);
		expect(await seqs({ after: 2 })).toEqual([3, 4, 5, 6]);
		expect(await seqs({ upTo: 2 })).toEqual([1, 2]);
		expect(await seqs({ after: 2, upTo: 4 })).toEqual([3, 4]);
		expect(await seqs({ after: 5 })).toEqual([6]);
		expect(await seqs({ upTo: 1 })).toEqual([1]);
		expect(await seqs({ after: 5, upTo: 5 })).toEqual([]);
		expect(await seqs({ after: 6, upTo: 2 })).toEqual([]);
		expect(await seqs({ upTo: 0 })).toEqual([]);
		expect(await seqs({ after: 6 })).toEqual([]);
		const [third] = await run(store.load("e", { after: 2, upTo: 3 }));
		expect(third).toMatchObject({
			entityId: "e",
			seq: 3,
			kind: "x",
			payload: { type: "x", n: 3 },
		});
		expect(await run(store.load("nobody", { after: -1 }))).toEqual([]);
		expect(await run(store.highest("e"))).toBe(6);
		expect(await run(store.highest("other"))).toBe(1);
		expect(await run(store.highest("nobody"))).toBe(0);
		await run(rewind(store, "e", 2));
		expect(await run(store.highest("e"))).toBe(7);
		expect(
			(await run(store.load("e", { after: 5 }))).map((fact) => [
				fact.seq,
				fact.kind,
			]),
		).toEqual([
			[6, "x"],
			[7, "rewound"],
		]);
	});
});

describe("memoryStore: the fence", () => {
	it("a write after the seq it read lands at that seq + 1", async () => {
		const store = memoryStore();
		await run(store.append([{ entityId: "f", facts: [{ type: "a" }] }]));
		await run(
			store.append([
				{ entityId: "f", facts: [{ type: "b" }, { type: "c" }], after: 1 },
			]),
		);
		const rows = await run(store.load("f"));
		expect(rows.map((r) => [r.seq, r.kind])).toEqual([
			[1, "a"],
			[2, "b"],
			[3, "c"],
		]);
	});

	it("a write fenced at one entity's seq lands when a fact was appended to another entity since that seq was read: the fence is the entity's own", async () => {
		const store = memoryStore();
		await run(store.append([{ entityId: "Order:1", facts: [{ type: "a" }] }]));
		const read = await run(store.load("Order:1"));
		await run(
			store.append([{ entityId: "Elsewhere:1", facts: [{ type: "x" }] }]),
		);
		await run(
			store.append([
				{
					entityId: "Order:1",
					facts: [{ type: "b" }],
					after: read.at(-1)?.seq ?? 0,
				},
			]),
		);
		expect(
			(await run(store.load("Order:1"))).map((r) => [r.seq, r.kind]),
		).toEqual([
			[1, "a"],
			[2, "b"],
		]);
		expect(
			(await run(store.load("Elsewhere:1"))).map((r) => [r.seq, r.kind]),
		).toEqual([[1, "x"]]);
	});

	it("two unfenced appends run at once on one entity both land, at 1 and 2, and two unfenced writes of one entity in one append land in order: the store's unfenced write never fails for a race", async () => {
		const store = memoryStore();
		const [one, two] = await run(
			Effect.all(
				[
					store.append([{ entityId: "hot", facts: [{ type: "A" }] }]),
					store.append([{ entityId: "hot", facts: [{ type: "B" }] }]),
				],
				{ concurrency: "unbounded" },
			),
		);
		expect([one?.[0]?.seq, two?.[0]?.seq].sort()).toEqual([1, 2]);
		await run(
			store.append([
				{ entityId: "hot", facts: [{ type: "C" }] },
				{ entityId: "hot", facts: [{ type: "D" }] },
			]),
		);
		const hot = await run(store.load("hot"));
		expect(hot.map((f) => f.seq)).toEqual([1, 2, 3, 4]);
		expect(
			hot
				.slice(0, 2)
				.map((f) => f.kind)
				.sort(),
		).toEqual(["A", "B"]);
		expect(hot.slice(2).map((f) => f.kind)).toEqual(["C", "D"]);
	});

	it("a stale write at a taken seq fails and rolls back its whole append, domain facts included", async () => {
		const store = memoryStore();
		await run(store.append([{ entityId: "flow:1", facts: [{ type: "x" }] }]));
		await run(
			store.append([{ entityId: "flow:1", facts: [{ type: "y" }], after: 1 }]),
		);
		const error = await run(
			Effect.flip(
				store.append([
					{ entityId: "ticket-1", facts: [{ type: "answered" }] },
					{ entityId: "flow:1", facts: [{ type: "late" }], after: 1 },
				]),
			),
		);
		expect(error).toBeInstanceOf(StaleWrite);
		expect(error).toMatchObject({ entityId: "flow:1", seq: 2 });
		expect(await run(store.load("ticket-1"))).toEqual([]);
		expect((await run(store.load("flow:1"))).map((r) => r.kind)).toEqual([
			"x",
			"y",
		]);
	});
});

describe("memoryStore: a fact's version", () => {
	it("each fact is recorded at its write's version by kind, 1 for a write giving none, never in its payload; load and a fork carry it; a seeded fact keeps its own; a version not a whole number of at least 1 dies the append, nothing written", async () => {
		const store = memoryStore({
			facts: [
				{
					entityId: "s",
					seq: 1,
					kind: "Made",
					payload: { type: "Made" },
					recordedAt: new Date(1_000),
					version: 4,
				},
			],
		});
		const written = await run(
			store.append([
				{
					entityId: "a",
					facts: [{ type: "Made" }, { type: "Other" }],
					versions: { Made: 2, Other: 1 },
				},
				{ entityId: "b", facts: [{ type: "Made" }] },
			]),
		);
		expect(
			written.map((f) => [
				f.entityId,
				f.kind,
				f.version,
				"version" in f.payload,
			]),
		).toEqual([
			["a", "Made", 2, false],
			["a", "Other", 1, false],
			["b", "Made", 1, false],
		]);
		expect((await run(store.load("a"))).map((f) => f.version)).toEqual([2, 1]);
		expect((await run(store.load("s"))).map((f) => f.version)).toEqual([4]);
		await run(store.fork("a", 2, "t"));
		expect((await run(store.load("a~t"))).map((f) => f.version)).toEqual([
			2, 1,
		]);
		for (const bad of [0, 1.5, -1, Number.NaN]) {
			const exit = await Effect.runPromiseExit(
				store.append([
					{ entityId: "c", facts: [{ type: "Made" }] },
					{ entityId: "d", facts: [{ type: "Made" }], versions: { Made: bad } },
				]),
			);
			expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
			const defect = Exit.isFailure(exit)
				? Cause.squash(exit.cause)
				: undefined;
			expect((defect as Error).message).toBe(
				`append: the write to d gives Made the version ${String(bad)}; next: give a whole number of at least 1`,
			);
		}
		expect(await run(store.highest("c"))).toBe(0);
		expect(await run(store.highest("d"))).toBe(0);
	});

	it("a write giving versions names every kind it records: a fact of a kind it does not name dies the append, naming it, nothing written; versions naming a kind the write does not record pass; a write giving none records each fact at 1", async () => {
		const store = memoryStore();
		for (const versions of [{ Created: 1 }, {}]) {
			const exit = await Effect.runPromiseExit(
				store.append([
					{
						entityId: "c",
						facts: [{ type: "Created" }],
						versions: { Created: 1 },
					},
					{ entityId: "d", facts: [{ type: "Other" }], versions },
				]),
			);
			expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
			const defect = Exit.isFailure(exit)
				? Cause.squash(exit.cause)
				: undefined;
			expect((defect as Error).message).toBe(
				"append: the write to d records Other with no version in versions; next: name every kind the write records in versions (a kind of another module: that module's versions)",
			);
		}
		expect(await run(store.highest("c"))).toBe(0);
		expect(await run(store.highest("d"))).toBe(0);
		const written = await run(
			store.append([
				{
					entityId: "e",
					facts: [{ type: "Created" }],
					versions: { Created: 2, Unrecorded: 5 },
				},
				{
					entityId: "f",
					facts: [{ type: "Created" }, { type: "flow_started" }],
				},
			]),
		);
		expect(written.map((f) => [f.entityId, f.kind, f.version])).toEqual([
			["e", "Created", 2],
			["f", "Created", 1],
			["f", "flow_started", 1],
		]);
	});
});

describe("memoryStore: the clock", () => {
	it("reads the clock it was given", async () => {
		let now = 1_000;
		const store = memoryStore({ clock: () => now });
		expect(await run(store.clock)).toBe(1_000);
		now = 2_500;
		expect(await run(store.clock)).toBe(2_500);
	});

	it("two appends under a fixed clock are one millisecond apart; one append's facts share its stamp; a clock that moved keeps its instant", async () => {
		let now = 1_000;
		const store = memoryStore({ clock: () => now });
		const stamps = async (
			...writes: Parameters<typeof store.append>[0]
		): Promise<Array<number>> =>
			(await run(store.append(writes))).map((f) => f.recordedAt.getTime());
		expect(
			await stamps(
				{ entityId: "a", facts: [{ type: "x" }, { type: "y" }] },
				{ entityId: "b", facts: [{ type: "z" }] },
			),
		).toEqual([1_000, 1_000, 1_000]);
		expect(await stamps({ entityId: "a", facts: [{ type: "x" }] })).toEqual([
			1_001,
		]);
		expect(await stamps({ entityId: "b", facts: [{ type: "x" }] })).toEqual([
			1_002,
		]);
		now = 5_000;
		expect(await stamps({ entityId: "a", facts: [{ type: "x" }] })).toEqual([
			5_000,
		]);
		expect(
			(await run(store.load("a"))).map((f) => f.recordedAt.getTime()),
		).toEqual([1_000, 1_000, 1_001, 5_000]);
		expect(await run(store.clock)).toBe(5_000);
	});

	it("a seed's highest recordedAt is the last stamp: an append after it is stamped later, even under an earlier clock", async () => {
		const store = memoryStore({
			clock: () => 1_000,
			facts: [
				{
					entityId: "a",
					seq: 1,
					kind: "x",
					payload: { type: "x" },
					recordedAt: new Date(3_000),
					version: 1,
				},
				{
					entityId: "b",
					seq: 1,
					kind: "y",
					payload: { type: "y" },
					recordedAt: new Date(2_000),
					version: 1,
				},
			],
		});
		const written = await run(
			store.append([{ entityId: "b", facts: [{ type: "z" }] }]),
		);
		expect(written.map((f) => f.recordedAt.getTime())).toEqual([3_001]);
	});
});

describe("memoryStore: inline projections", () => {
	const seen = (facts: ReadonlyArray<Fact>) =>
		facts.map(
			(f) => `${f.entityId}:${f.seq}:${f.kind}:${f.recordedAt.getTime()}`,
		);

	it("a projection sees exactly the facts the append wrote, with their seq and recordedAt", async () => {
		const store = memoryStore({ clock: () => 1_000 });
		await run(store.append([{ entityId: "a", facts: [{ type: "x" }] }]));
		const given: Array<ReadonlyArray<Fact>> = [];
		const written = await run(
			store.append(
				[
					{ entityId: "a", facts: [{ type: "y" }] },
					{ entityId: "b", facts: [{ type: "z" }] },
				],
				{
					inline: [
						(facts) =>
							Effect.sync(() => {
								given.push(facts);
							}),
					],
				},
			),
		);
		expect(given.map(seen)).toEqual([["a:2:y:1001", "b:1:z:1001"]]);
		expect(given[0]).toEqual(written);
	});

	it("two projections run in the order given, once each", async () => {
		const store = memoryStore();
		const order: Array<string> = [];
		await run(
			store.append([{ entityId: "a", facts: [{ type: "x" }] }], {
				inline: [
					() => Effect.sync(() => order.push("first")),
					() => Effect.sync(() => order.push("second")),
				],
			}),
		);
		expect(order).toEqual(["first", "second"]);
	});

	it("a failing projection fails StoreError with its error as cause: nothing committed, the next seq unmoved, no subscriber woken", async () => {
		const store = memoryStore({ clock: () => 1_000 });
		await run(store.append([{ entityId: "a", facts: [{ type: "x" }] }]));
		const delivered: Array<number> = [];
		let onDelivery: (() => void) | undefined;
		const nextDelivery = () =>
			new Promise<void>((resolve) => {
				onDelivery = resolve;
			});
		const fiber = Effect.runFork(
			store.subscribe("a", { from: 1 }).pipe(
				Stream.runForEach((f) =>
					Effect.sync(() => {
						delivered.push(f.seq);
						onDelivery?.();
					}),
				),
			),
		);
		await new Promise((resolve) => setTimeout(resolve, 10));
		const error = await run(
			Effect.flip(
				store.append([{ entityId: "a", facts: [{ type: "y" }] }], {
					inline: [() => Effect.fail("boom")],
				}),
			),
		);
		expect(error).toBeInstanceOf(StoreError);
		expect(error).toMatchObject({ cause: "boom" });
		expect(seen(await run(store.load("a")))).toEqual(["a:1:x:1000"]);
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(delivered).toEqual([]);
		const delivery = nextDelivery();
		const [next] = await run(
			store.append([{ entityId: "a", facts: [{ type: "z" }] }]),
		);
		expect(next?.seq).toBe(2);
		await delivery;
		expect(delivered).toEqual([2]);
		await run(Fiber.interrupt(fiber));
	});

	it("a stale fenced write fails StaleWrite with the projection not run", async () => {
		const store = memoryStore();
		await run(store.append([{ entityId: "f", facts: [{ type: "x" }] }]));
		let ran = false;
		const error = await run(
			Effect.flip(
				store.append([{ entityId: "f", facts: [{ type: "y" }], after: 0 }], {
					inline: [() => Effect.sync(() => (ran = true))],
				}),
			),
		);
		expect(error).toBeInstanceOf(StaleWrite);
		expect(ran).toBe(false);
	});

	it("a staged statement is not run, and the facts still commit", async () => {
		const store = memoryStore();
		let built = 0;
		const written = await run(
			store.append([{ entityId: "m", facts: [{ type: "A" }] }], {
				statements: [
					{
						statement: (sql) => {
							built += 1;
							return sql`DELETE FROM note`;
						},
					},
				],
			}),
		);
		expect(written.map((fact) => fact.seq)).toEqual([1]);
		expect(built).toBe(0);
	});
});

const NONCHARACTERS = String.fromCharCode(0xfffe, 0xffff);

describe("memoryStore: what jsonb refuses", () => {
	it("storableJson: U+0000 and a surrogate with no partner, in a value or a key, written U+FFFD; a pair, U+FFFE and U+FFFF kept; a payload holding none is JSON.stringify's bytes, a literal backslash-u0000 among them", () => {
		const plain = {
			type: "x",
			text: "café \\u0000 is text",
			n: [1, 2.5, null, true],
			nested: { b: "😀", a: NONCHARACTERS },
		};
		expect(storableJson(plain)).toBe(JSON.stringify(plain));
		expect(storable(plain)).toEqual(plain);
		expect(
			storable({
				type: "x",
				nul: "a\u0000b",
				"k\u0000": 1,
				high: "a\ud800b",
				low: "a\udc00b",
				end: "a\ud83d",
				pair: "a😀b",
				deep: [{ x: "\u0000" }],
			}),
		).toEqual({
			type: "x",
			nul: "a�b",
			"k�": 1,
			high: "a�b",
			low: "a�b",
			end: "a�",
			pair: "a😀b",
			deep: [{ x: "�" }],
		});
		expect(storable(undefined)).toBeUndefined();
		expect(storable("a\u0000")).toBe("a�");
	});

	it("a fact holding U+0000 is appended, and load returns it with U+FFFD there", async () => {
		const store = memoryStore();
		const [written] = await run(
			store.append([
				{ entityId: "e", facts: [{ type: "said", text: "a\u0000b" }] },
			]),
		);
		expect(written?.payload).toEqual({ type: "said", text: "a�b" });
		const [row] = await run(store.load("e"));
		expect(row?.payload).toEqual({ type: "said", text: "a�b" });
	});

	it("a step recording a result holding U+0000 completes; load of its flow returns it with U+FFFD, and a resume answers the step the same text the live run answered", async () => {
		const store = memoryStore();
		const seen: Array<unknown> = [];
		const definition = flow(
			"U.nul",
			() =>
				Effect.gen(function* () {
					const said = yield* step(
						"say",
						Effect.succeed({ result: { text: "a\u0000b", "k\u0000": 1 } }),
					);
					seen.push(said);
					yield* step("after", Effect.succeed({ result: null }));
					return said;
				}),
			{ version: "1", input: Schema.Struct({}) },
		);
		const killing: Store = {
			...store,
			append: (writes) =>
				writes.some((write) =>
					write.facts.some(
						(fact) => fact.type === "step_completed" && fact.step === "after",
					),
				)
					? Effect.die(new Error("killed"))
					: store.append(writes),
		};
		const first = await Effect.runPromiseExit(
			runFlow(definition, {
				store: killing,
				id: "U.nul:1",
				input: {},
				worker: "w1",
			}),
		);
		expect(Exit.isFailure(first)).toBe(true);
		const result = await run(
			runFlow(definition, {
				store,
				id: "U.nul:1",
				input: {},
				worker: "w2",
			}),
		);
		const recorded = { text: "a�b", "k�": 1 };
		expect(seen).toEqual([recorded, recorded]);
		expect(result).toEqual(recorded);
		const said = (await run(store.load("U.nul:1"))).find(
			(fact) => fact.kind === "step_completed" && fact.payload.step === "say",
		);
		expect(said?.payload.result).toEqual(recorded);
	});

	it("a failure's text and a result holding U+0000 read the same live, on a resume and in replay, each with U+FFFD there: the StepFailed a body catches, the FlowFailed a final step ends the flow with, and the result", async () => {
		const store = memoryStore();
		const nul = () => Effect.fail(new Error("a\u0000b"));
		const caught: Array<unknown> = [];
		const catching = flow(
			"U.caught",
			() =>
				Effect.gen(function* () {
					const failed = yield* Effect.flip(
						step("bad", nul(), { attempts: 2 }),
					);
					const error =
						failed instanceof StepFailed ? failed.error : String(failed);
					caught.push(error);
					return { error };
				}),
			{ version: "1", input: Schema.Struct({}) },
		);
		const ending = flow(
			"U.ending",
			() =>
				Effect.gen(function* () {
					yield* step("bad", nul(), { attempts: 1, final: true });
					return null;
				}),
			{ version: "1", input: Schema.Struct({}) },
		);
		const answering = flow(
			"U.answering",
			() => Effect.succeed({ text: "a\u0000b" }),
			{ version: "1", input: Schema.Struct({}) },
		);
		const twice = async <A, E>(
			definition: Parameters<typeof runFlow<object, A, E>>[0],
			id: string,
		) => {
			const runs = [];
			for (const worker of ["live", "resume"]) {
				const exit = await Effect.runPromiseExit(
					runFlow(definition, { store, id, input: {}, worker }),
				);
				runs.push(
					Exit.isSuccess(exit)
						? { result: exit.value }
						: { failure: Cause.squash(exit.cause) },
				);
			}
			const replayed = await run(replay(definition, { store, id }));
			return { runs, divergence: replayed.divergence };
		};

		const caughtRuns = await twice(catching, "U.caught:1");
		expect(caught).toEqual(["Error: a�b", "Error: a�b"]);
		expect(caughtRuns.runs).toEqual([
			{ result: { error: "Error: a�b" } },
			{ result: { error: "Error: a�b" } },
		]);
		expect(caughtRuns.divergence).toBeUndefined();
		const attempts = (await run(store.load("U.caught:1")))
			.filter((fact) => fact.kind !== "flow_started")
			.map((fact) => fact.payload.error)
			.filter((error) => error !== undefined);
		expect(attempts).toEqual(["Error: a�b", "Error: a�b", "Error: a�b"]);

		const ended = await twice(ending, "U.ending:1");
		const [live, resumed] = ended.runs.map((each) =>
			"failure" in each ? (each.failure as { error?: unknown }).error : each,
		);
		expect(live).toBe(
			`step "bad" failed after 1 attempt: Error: a�b; next: correct what made it fail, then signal retry to give the step its attempts afresh where a worker held the flow, or, where the step's final: true ended it, bring it back at this step with psytogen migrate and its id, or start the work again under another id`,
		);
		expect(resumed).toBe(live);
		expect(ended.divergence).toBeUndefined();

		const answered = await twice(answering, "U.answering:1");
		expect(answered.runs).toEqual([
			{ result: { text: "a�b" } },
			{ result: { text: "a�b" } },
		]);
		expect(answered.divergence).toBeUndefined();
	});
});
