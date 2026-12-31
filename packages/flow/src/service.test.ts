import { Cause, Effect, Exit, Fiber, Logger, Option, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { AT } from "../test/fixtures/callers.ts";
import { describeRun } from "./describe.js";
import {
	Caller,
	type Calling,
	FlowContext,
	JournalStore,
	provideCaller,
	stage,
	Writes,
} from "./door.js";
import type { Flow, Recorded, StepCost } from "./flow.js";
import {
	flow,
	GivenRole,
	partyOf,
	replay,
	runFlow,
	step,
	waitFor,
} from "./flow.js";
import { requestAt } from "./id.js";
import { memoryStore } from "./memory.js";
import { answerRequest, stageMessage } from "./messages.js";
import { scriptedModel } from "./model.js";
import { noJournal } from "./no-journal.js";
import { REQUEST_WAIT } from "./request.js";
import { hasRole, rule } from "./rule.js";
import { startFlow } from "./runner.js";
import type { Fixed } from "./separators.js";
import {
	Acting,
	agentTool,
	gateway,
	inStep,
	query,
	refuse,
	replaceGateway,
	repository,
	runService,
	runUnitOfWork,
	service,
	spend,
	stageSignal,
	stageStart,
	stageStatement,
} from "./service.js";
import {
	type AppendOptions,
	QUERY_WORDS,
	refusedWord,
	type Staged,
	type StagedStatement,
	StaleWrite,
	StatementRefused,
	type Store,
	StoreError,
	type Write,
} from "./store.js";
import { staleRefused } from "./surface.js";
import {
	type AnyTool,
	ask,
	offer,
	type Refusal,
	runGranted,
	tool,
	unavailable,
} from "./tool.js";

const noteOf = (id: string): string => `Note:${id}`;

const count = async (store: Store, entityId: string): Promise<number> =>
	(await Effect.runPromise(store.load(entityId))).length;

const load = repository((id: string) =>
	Effect.gen(function* () {
		const store = yield* JournalStore;
		const held = yield* Effect.orDie(store.load(noteOf(id)));
		return { notes: held.length, seq: held.at(-1)?.seq ?? 0 };
	}),
);

const append = repository((id: string, text: string, after: number) =>
	stage({ entityId: noteOf(id), facts: [{ type: "Noted", text }], after }),
);

const note = service({
	name: "note",
	description: "Records a note on an entity by its id.",
	input: Schema.Struct({ id: Schema.String, text: Schema.String }),
	run: ({ id, text }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			const held = yield* load(id);
			yield* append(id, text, held.seq);
			if (caller.user?.id !== "ada") {
				return yield* refuse(`${id}: only ada notes`, "ask ada to note it");
			}
			if (text === "") return yield* refuse("an empty note", "write a note");
			return { id, notes: held.notes + 1 };
		}),
});

const relate = service({
	name: "relate",
	description: "Notes two entities together.",
	input: Schema.Struct({ one: Schema.String, two: Schema.String }),
	run: ({ one, two }) =>
		Effect.gen(function* () {
			const first = yield* load(one);
			const second = yield* load(two);
			yield* append(one, `with ${two}`, first.seq);
			yield* append(two, `with ${one}`, second.seq);
			return { one, two };
		}),
});

const whoami = service({
	name: "whoami",
	description: "Answers who is calling.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			return yield* Caller;
		}),
});

const ADA: Calling = { source: "trpc", address: AT, user: { id: "ada" } };
const EVE: Calling = { source: "trpc", address: AT, user: { id: "eve" } };

const killing = (inner: Store, at: string, when: "before" | "after"): Store => {
	let armed = true;
	return {
		...inner,
		append: (writes, options) => {
			const hit =
				armed &&
				writes.some((write) =>
					write.facts.some(
						(fact) => fact.type === "step_completed" && fact.step === at,
					),
				);
			if (!hit) return inner.append(writes, options);
			armed = false;
			return when === "before"
				? Effect.die(new Error(`killed before ${at} lands`))
				: Effect.flatMap(inner.append(writes, options), () =>
						Effect.die(new Error(`killed after ${at} lands`)),
					);
		},
	};
};

const racing = (inner: Store, entityId: string): Store => {
	let armed = true;
	return {
		...inner,
		load: (id, range) =>
			Effect.flatMap(inner.load(id, range), (facts) =>
				armed && id === entityId
					? Effect.as(
							Effect.sync(() => {
								armed = false;
							}).pipe(
								Effect.andThen(
									Effect.orDie(
										inner.append([
											{ entityId, facts: [{ type: "Noted", text: "other" }] },
										]),
									),
								),
							),
							facts,
						)
					: Effect.succeed(facts),
			),
	};
};

describe("a service's caller and refusal", () => {
	it("an input or a key holding a string the store cannot hold is refused invalid before the run, naming where, outside a flow and in a step alike: nothing run, nothing written", async () => {
		const store = memoryStore();
		let runs = 0;
		const counting = service({
			name: "counting",
			description: "Notes an entity, counting its runs.",
			input: note.input,
			run: (input) =>
				Effect.gen(function* () {
					runs += 1;
					return yield* note.run(input);
				}),
		});
		const input = { id: "one", text: "x\u0000y" };
		const refusal: Refusal = {
			reason: "the input holds U+0000 at text, which the store cannot hold",
			next: "give it without U+0000",
			kind: "invalid",
		};
		expect(
			await Effect.runPromise(
				Effect.flip(runService(counting, input, ADA, store)),
			),
		).toEqual(refusal);
		expect(
			await Effect.runPromise(
				Effect.flip(
					runService(counting, { id: "one", text: "t" }, ADA, store, {
						key: "k\u0000",
						for: "caller",
					}),
				),
			),
		).toEqual({
			reason: "the key holds U+0000, which the store cannot hold",
			next: "give it without U+0000",
			kind: "invalid",
		});
		const stepped = flow(
			"Probe.unheld",
			() => step("note", inStep(counting, input)),
			{ version: "1", input: Schema.Struct({}) },
		);
		expect(
			await Effect.runPromise(
				Effect.flip(
					runFlow(stepped, {
						store,
						id: "Probe.unheld:1",
						input: {},
						worker: "w",
						by: "user:ada",
					}),
				),
			),
		).toEqual(refusal);
		expect(runs).toBe(0);
		expect(await count(store, noteOf("one"))).toBe(0);
	});

	it("a new flow's body is handed its input as its start records it, so a step's service runs on it live as on a resume", async () => {
		const store = memoryStore();
		const given = flow(
			"Probe.given",
			(input) => step("note", inStep(note, input)),
			{
				version: "1",
				input: Schema.Struct({ id: Schema.String, text: Schema.String }),
			},
		);
		const options = {
			store,
			id: "Probe.given:1",
			input: { id: "two", text: "x\ud800y" },
			worker: "w",
			by: "user:ada" as const,
		};
		const live = await Effect.runPromise(runFlow(given, options));
		expect(live).toEqual({ id: "two", notes: 1 });
		expect(await Effect.runPromise(runFlow(given, options))).toEqual(live);
		const [noted] = await Effect.runPromise(store.load(noteOf("two")));
		expect(noted?.payload.text).toBe("x\ufffdy");
	});

	it("is given the caller its surface provides, and its input is one schema with a Standard Schema face", async () => {
		const store = memoryStore();
		expect(await Effect.runPromise(runService(whoami, {}, ADA, store))).toEqual(
			ADA,
		);
		expect(note.input["~standard"].vendor).toBe("effect");
		expect(note.name).toBe("note");
		expect(note.description).toBe("Records a note on an entity by its id.");
	});

	it("reads a caller given as an effect once, when the run first asks, and never for a run that does not ask", async () => {
		const store = memoryStore();
		let reads = 0;
		const read = Effect.sync(() => {
			reads += 1;
			return ADA;
		});
		const twice = service({
			name: "twice",
			description: "Asks who is calling twice.",
			input: Schema.Struct({}),
			run: () =>
				Effect.gen(function* () {
					yield* Caller;
					return yield* whoami.run({});
				}),
		});
		expect(await Effect.runPromise(runService(twice, {}, read, store))).toEqual(
			ADA,
		);
		expect(reads).toBe(1);
		const failing = Effect.die(new Error("the session store is down"));
		const silent = service({
			name: "silent",
			description: "Answers without asking who is calling.",
			input: Schema.Struct({}),
			run: () => Effect.succeed("ok"),
		});
		expect(
			await Effect.runPromise(runService(silent, {}, failing, store)),
		).toBe("ok");
		const exit = await Effect.runPromise(
			Effect.exit(runService(whoami, {}, failing, store)),
		);
		expect(String(Exit.isFailure(exit) ? Cause.squash(exit.cause) : "")).toBe(
			"Error: the session store is down",
		);
	});

	it("gives two runs at once each its own caller, each read once though asked twice at once and again after a wait", async () => {
		const store = memoryStore();
		const reads: string[] = [];
		const readOf = (calling: Calling) =>
			Effect.sync(() => reads.push(calling.user?.id ?? "")).pipe(
				Effect.andThen(Effect.sleep("20 millis")),
				Effect.as(calling),
			);
		const asking = service({
			name: "asking",
			description: "Asks who is calling twice at once, waits, then asks again.",
			input: Schema.Struct({}),
			run: () =>
				Effect.gen(function* () {
					const [first, second] = yield* Effect.all([Caller, Caller], {
						concurrency: 2,
					});
					yield* Effect.sleep("30 millis");
					const third = yield* Caller;
					return [first, second, third].map((each) => each.user?.id);
				}),
		});
		const answers = await Effect.runPromise(
			Effect.all(
				[ADA, EVE].map((calling) =>
					runService(asking, {}, readOf(calling), store),
				),
				{ concurrency: 2 },
			),
		);
		expect(answers).toEqual([
			["ada", "ada", "ada"],
			["eve", "eve", "eve"],
		]);
		expect([...reads].sort()).toEqual(["ada", "eve"]);
	});

	it("fails with a plain Refusal, which a surface tells from StaleWrite and StoreError by their tags", async () => {
		const store = memoryStore();
		const told = await Effect.runPromise(
			runService(note, { id: "one", text: "hi" }, EVE, store).pipe(
				Effect.catchTag(["StaleWrite", "StoreError"], (error) =>
					Effect.succeed(`store: ${error._tag}`),
				),
				Effect.match({
					onFailure: (refusal: Refusal) =>
						`refused: ${refusal.reason} / ${refusal.next}`,
					onSuccess: () => "answered",
				}),
			),
		);
		expect(told).toBe("refused: one: only ada notes / ask ada to note it");
		const failed = await Effect.runPromise(
			Effect.exit(runService(note, { id: "one", text: "hi" }, EVE, store)),
		);
		expect(Exit.isFailure(failed)).toBe(true);
		const error = Exit.isFailure(failed)
			? Cause.squash(failed.cause)
			: undefined;
		expect(error).toEqual({
			reason: "one: only ada notes",
			next: "ask ada to note it",
		});
		expect(Object.keys(error as object)).toEqual(["reason", "next"]);
	});

	it("hands on a refusal as its two fields alone, so one carrying a store error's tag is never caught as one", async () => {
		const tagged = service({
			name: "tagged",
			description: "Refuses with a value that also carries a tag.",
			input: Schema.Struct({}),
			run: () =>
				Effect.fail({
					_tag: "StoreError" as const,
					cause: "inside",
					reason: "no",
					next: "ask later",
				}),
		});
		const told = await Effect.runPromise(
			runService(tagged, {}, ADA, memoryStore()).pipe(
				Effect.catchTag(["StaleWrite", "StoreError"], () =>
					Effect.succeed("store"),
				),
				Effect.match({
					onFailure: (refusal: Refusal) => refusal,
					onSuccess: (value) => value,
				}),
			),
		);
		expect(told).toEqual({ reason: "no", next: "ask later" });
	});

	it("dies on a refusal with an empty next", async () => {
		const blank = service({
			name: "blank",
			description: "Refuses with no next.",
			input: Schema.Struct({}),
			run: () => refuse("no", " "),
		});
		const exit = await Effect.runPromise(
			Effect.exit(runService(blank, {}, ADA, memoryStore())),
		);
		expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
		expect(
			String(Exit.isFailure(exit) ? Cause.squash(exit.cause) : ""),
		).toContain('refuse: its refusal "no" has no next');
	});
});

describe("a staged write outside a flow", () => {
	it("a refused service writes nothing it staged", async () => {
		const store = memoryStore();
		const exit = await Effect.runPromise(
			Effect.exit(runService(note, { id: "one", text: "hi" }, EVE, store)),
		);
		expect(Exit.isFailure(exit)).toBe(true);
		expect(await count(store, noteOf("one"))).toBe(0);
	});

	it("a write staged after the run returned, by a fiber it forked and left running, dies naming the service and the kind of its fact, never the entity, that one line logged at the error level through the logger the run was given; the commit holds what was staged before", async () => {
		const logged: Array<unknown> = [];
		const capture = Logger.make(({ logLevel, message }) => {
			logged.push([logLevel, message]);
		});
		let late: Fiber.Fiber<void> | undefined;
		const leaves = service({
			name: "leaves",
			description: "Stages a note, and another from a fiber it leaves running.",
			input: Schema.Struct({}),
			run: () =>
				Effect.gen(function* () {
					yield* stage({ entityId: noteOf("now"), facts: [{ type: "Noted" }] });
					late = yield* Effect.forkDetach(
						Effect.sleep("10 millis").pipe(
							Effect.andThen(
								stage({ entityId: noteOf("late"), facts: [{ type: "Noted" }] }),
							),
						),
					);
					return "ok";
				}),
		});
		const store = memoryStore();
		await Effect.runPromise(
			runService(leaves, {}, ADA, store).pipe(
				Effect.provide(Logger.layer([capture])),
			),
		);
		const exit = await Effect.runPromise(
			Fiber.await(late as Fiber.Fiber<void>),
		);
		const said =
			"service leaves: a write of Noted was staged after its run returned, so no commit carries it; next: stage every write before the run returns, never from a fiber or a stream that outlives it";
		expect(
			Exit.isFailure(exit) && (Cause.squash(exit.cause) as Error).message,
		).toBe(said);
		expect(logged).toEqual([["Error", [said]]]);
		expect(await count(store, noteOf("now"))).toBe(1);
		expect(await count(store, noteOf("late"))).toBe(0);
	});

	it("two entities staged in one run land together, in one append", async () => {
		const store = memoryStore();
		await Effect.runPromise(
			runService(relate, { one: "one", two: "two" }, ADA, store),
		);
		const one = await Effect.runPromise(store.load(noteOf("one")));
		const two = await Effect.runPromise(store.load(noteOf("two")));
		expect([one.length, two.length]).toEqual([1, 1]);
		expect(one[0]?.recordedAt).toEqual(two[0]?.recordedAt);
	});

	it("a service yielding another's run writes with it in one commit, for one caller; one catching the other's refusal commits nothing of that one's", async () => {
		const both = service({
			name: "both",
			description: "Notes an entity through note, then another of its own.",
			input: Schema.Struct({ id: Schema.String }),
			run: ({ id }) =>
				Effect.gen(function* () {
					const tried = yield* Effect.result(note.run({ id, text: "inner" }));
					const held = yield* load("outer");
					yield* append("outer", "outer", held.seq);
					return tried._tag;
				}),
		});
		const store = memoryStore();
		expect(
			await Effect.runPromise(runService(both, { id: "ada's" }, ADA, store)),
		).toBe("Success");
		const inner = await Effect.runPromise(store.load(noteOf("ada's")));
		const outer = await Effect.runPromise(store.load(noteOf("outer")));
		expect([inner.length, outer.length]).toEqual([1, 1]);
		expect(inner[0]?.recordedAt).toEqual(outer[0]?.recordedAt);
		expect(
			await Effect.runPromise(runService(both, { id: "eve's" }, EVE, store)),
		).toBe("Failure");
		expect(await count(store, noteOf("eve's"))).toBe(0);
		expect(await count(store, noteOf("outer"))).toBe(2);
	});

	it("a stale read fails the whole commit StaleWrite, neither write landing", async () => {
		const inner = memoryStore();
		const store = racing(inner, noteOf("two"));
		const exit = await Effect.runPromise(
			Effect.exit(runService(relate, { one: "one", two: "two" }, ADA, store)),
		);
		expect(Exit.isFailure(exit)).toBe(true);
		const failure = Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined;
		expect(failure).toBeInstanceOf(StaleWrite);
		expect((failure as StaleWrite).entityId).toBe(noteOf("two"));
		expect(await count(inner, noteOf("one"))).toBe(0);
		expect(
			(await Effect.runPromise(inner.load(noteOf("two")))).map(
				(fact) => fact.payload.text,
			),
		).toEqual(["other"]);
	});

	it("a service run twice with no key writes twice; under one key, once, the retry answered the receipt's result", async () => {
		const store = memoryStore();
		for (const _ of [1, 2]) {
			await Effect.runPromise(
				runService(note, { id: "free", text: "hi" }, ADA, store),
			);
		}
		expect(await count(store, noteOf("free"))).toBe(2);
		const first = await Effect.runPromise(
			runService(note, { id: "kept", text: "hi" }, ADA, store, {
				key: "k1",
				for: "caller",
			}),
		);
		const second = await Effect.runPromise(
			runService(note, { id: "kept", text: "hi" }, ADA, store, {
				key: "k1",
				for: "caller",
			}),
		);
		expect(first).toEqual({ id: "kept", notes: 1 });
		expect(second).toEqual(first);
		expect(await count(store, noteOf("kept"))).toBe(1);
		const [receipt] = await Effect.runPromise(store.load("receipt:k1"));
		expect(receipt?.payload).toMatchObject({
			type: "service_ran",
			service: "note",
			by: "user:ada",
			source: "trpc",
			result: { id: "kept", notes: 1 },
		});
		expect(receipt?.payload.input).toMatch(/^[0-9a-f]{64}$/);
	});

	it("another call under a key (another input, surface or person) is refused, the first call's result never answered, nothing written; a keyed read leaves no receipt", async () => {
		const store = memoryStore();
		await Effect.runPromise(
			runService(note, { id: "kept", text: "hi" }, ADA, store, {
				key: "k2",
				for: "caller",
			}),
		);
		for (const [input, calling] of [
			[{ id: "kept", text: "other" }, ADA],
			[
				{ id: "kept", text: "hi" },
				{ ...ADA, source: "mcp" as const },
			],
			[{ id: "kept", text: "hi" }, EVE],
		] as const) {
			const exit = await Effect.runPromise(
				Effect.exit(
					runService(note, input, calling, store, { key: "k2", for: "caller" }),
				),
			);
			expect(
				Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined,
			).toEqual({
				reason: "the key k2 already names a call",
				next: "give each call a key of its own; one made again is answered only to the caller known to have made it",
			});
		}
		expect(await count(store, noteOf("kept"))).toBe(1);
		await Effect.runPromise(
			runService(whoami, {}, ADA, store, { key: "k3", for: "caller" }),
		);
		expect(await count(store, "receipt:k3")).toBe(0);
	});

	it("a keyed call sent again is answered only to a party known: two callers not signed in, two outside parties, or a caller signed in to one of them, are never answered each other's result, one after the other or at once; an outside party is answered its own", async () => {
		const store = memoryStore();
		let runs = 0;
		const counted = service({
			name: "counted",
			description: "Answers which run it is.",
			input: Schema.Struct({}),
			run: () =>
				Effect.gen(function* () {
					yield* stage({ entityId: "Run:1", facts: [{ type: "Ran" }] });
					yield* Effect.yieldNow;
					return ++runs;
				}),
		});
		const call = (key: string, calling: Calling) =>
			Effect.result(
				runService(counted, {}, calling, store, { key, for: "caller" }),
			);
		const nobody: Calling = { source: "http", address: AT, user: undefined };
		const one: Calling = { ...nobody, outside: "outside:Order.sms/one" };
		const two: Calling = { ...nobody, outside: "outside:Order.sms/two" };
		const ada: Calling = { ...nobody, user: { id: "ada" } };
		const refused = (key: string) => ({
			_tag: "Failure",
			failure: { reason: `the key ${key} already names a call` },
		});
		const pairs = [
			["nobody", nobody, nobody],
			["outside", one, two],
			["ada", nobody, ada],
			["unknown", one, nobody],
		] as const;
		for (const [key, first, second] of pairs) {
			const answered = await Effect.runPromise(call(key, first));
			expect(answered, key).toMatchObject({ _tag: "Success" });
			expect(await Effect.runPromise(call(key, second)), key).toMatchObject(
				refused(key),
			);
			if (first === one) {
				expect(await Effect.runPromise(call(key, one))).toEqual(answered);
			}
		}
		const atOnce = await Effect.runPromise(
			Effect.all([call("both", nobody), call("both", nobody)], {
				concurrency: 2,
			}),
		);
		expect(runs).toBe(pairs.length + 2);
		expect(atOnce).toMatchObject([{ _tag: "Success" }, refused("both")]);
		expect(await count(store, "Run:1")).toBe(pairs.length + 1);
	});

	it("a keyed call whose receipt another run of the same call landed first answers that run's result, nothing of its own landing", async () => {
		const inner = memoryStore();
		await Effect.runPromise(
			runService(note, { id: "race", text: "hi" }, ADA, inner, {
				key: "k4",
				for: "caller",
			}),
		);
		let hidden = true;
		const store: Store = {
			...inner,
			load: (id, range) =>
				id === "receipt:k4" && hidden
					? Effect.sync(() => {
							hidden = false;
							return [];
						})
					: inner.load(id, range),
		};
		const answer = await Effect.runPromise(
			runService(note, { id: "race", text: "hi" }, ADA, store, {
				key: "k4",
				for: "caller",
			}),
		);
		expect(answer).toEqual({ id: "race", notes: 1 });
		expect(await count(inner, noteOf("race"))).toBe(1);
	});

	it("two runs of one keyed call that both read before either commits write once, each answered the receipt's result", async () => {
		const inner = memoryStore();
		let release: () => void = () => undefined;
		const both = new Promise<void>((resolve) => {
			release = resolve;
		});
		let reads = 0;
		const store: Store = {
			...inner,
			load: (id, range) =>
				id === noteOf("both")
					? Effect.flatMap(inner.load(id, range), (facts) =>
							Effect.promise(async () => {
								reads += 1;
								if (reads === 2) release();
								await both;
								return facts;
							}),
						)
					: inner.load(id, range),
		};
		const call = () =>
			Effect.runPromise(
				runService(note, { id: "both", text: "hi" }, ADA, store, {
					key: "k5",
					for: "caller",
				}),
			);
		expect(await Promise.all([call(), call()])).toEqual([
			{ id: "both", notes: 1 },
			{ id: "both", notes: 1 },
		]);
		expect(await count(inner, noteOf("both"))).toBe(1);
		expect(await count(inner, "receipt:k5")).toBe(1);
	});

	it("tells one call from another by its schema's JSON form: key order is one call, two maps two, a big integer digested", async () => {
		const tally = service({
			name: "tally",
			description: "Records a tally.",
			input: Schema.Struct({
				counts: Schema.ReadonlyMap(Schema.String, Schema.Number),
				total: Schema.BigInt,
				label: Schema.String,
			}),
			run: ({ label }) =>
				Effect.gen(function* () {
					yield* stage({
						entityId: `Tally:${label}`,
						facts: [{ type: "Tallied" }],
					});
					return label;
				}),
		});
		const store = memoryStore();
		const first = { counts: new Map([["a", 1]]), total: 1n, label: "t" };
		expect(
			await Effect.runPromise(
				runService(tally, first, ADA, store, { key: "k6", for: "caller" }),
			),
		).toBe("t");
		const reordered = { label: "t", total: 1n, counts: new Map([["a", 1]]) };
		expect(
			await Effect.runPromise(
				runService(tally, reordered, ADA, store, { key: "k6", for: "caller" }),
			),
		).toBe("t");
		const other = await Effect.runPromise(
			Effect.exit(
				runService(
					tally,
					{ ...first, counts: new Map([["b", 2]]) },
					ADA,
					store,
					{ key: "k6", for: "caller" },
				),
			),
		);
		expect(
			Exit.isFailure(other) ? Cause.squash(other.cause) : undefined,
		).toEqual({
			reason: "the key k6 already names a call",
			next: "give each call a key of its own; one made again is answered only to the caller known to have made it",
		});
		expect(await count(store, "Tally:t")).toBe(1);
		expect(await Effect.runPromise(runService(tally, first, ADA, store))).toBe(
			"t",
		);
	});

	it("a keyed call answers its result as the receipt holds it, the first time as on a retry", async () => {
		const dated = service({
			name: "dated",
			description: "Records a date and answers it.",
			input: Schema.Struct({}),
			run: () =>
				Effect.gen(function* () {
					yield* stage({ entityId: "Dated:1", facts: [{ type: "Dated" }] });
					return { at: new Date(0) };
				}),
		});
		const store = memoryStore();
		const answers = [
			await Effect.runPromise(
				runService(dated, {}, ADA, store, { key: "k7", for: "caller" }),
			),
			await Effect.runPromise(
				runService(dated, {}, ADA, store, { key: "k7", for: "caller" }),
			),
		];
		expect(answers).toEqual([
			{ at: "1970-01-01T00:00:00.000Z" },
			{ at: "1970-01-01T00:00:00.000Z" },
		]);
	});
});

const stepped = flow(
	"Probe.stepped",
	() =>
		step(
			"note",
			inStep(note, { id: "one", text: "from a step" }).pipe(Effect.orDie),
		),
	{ version: "1", input: Schema.Struct({}) },
);

describe("a service as a flow's step", () => {
	it("its writes are the step's record, its caller the flow's starter, and its replay reads the record alone", async () => {
		const store = memoryStore();
		const answer = await Effect.runPromise(
			runFlow(stepped, {
				store,
				id: "Probe.stepped:1",
				input: {},
				worker: "w",
				by: "user:ada",
			}),
		);
		expect(answer).toEqual({ id: "one", notes: 1 });
		const journal = await Effect.runPromise(store.load("Probe.stepped:1"));
		const done = journal.find((fact) => fact.kind === "step_completed");
		expect(done?.payload.entities).toEqual([noteOf("one")]);
		expect(await count(store, noteOf("one"))).toBe(1);
		const replayed = await Effect.runPromise(
			replay(stepped, { store, id: "Probe.stepped:1" }),
		);
		expect(replayed.divergence).toBeUndefined();
		expect(await count(store, noteOf("one"))).toBe(1);
	});

	it("keeps what it staged whatever the step makes of its answer: replaced, beside a second service's, and nothing of one whose refusal the effect catches", async () => {
		const store = memoryStore();
		const kept = flow(
			"Probe.kept",
			() =>
				step(
					"notes",
					Effect.gen(function* () {
						yield* inStep(note, { id: "one", text: "a" });
						yield* inStep(note, { id: "two", text: "b" });
						yield* Effect.ignore(inStep(note, { id: "three", text: "" }));
					}).pipe(Effect.as({ result: "replaced" })),
				),
			{ version: "1", input: Schema.Struct({}) },
		);
		const run = { store, id: "Probe.kept:1", input: {} };
		expect(
			await Effect.runPromise(
				runFlow(kept, { ...run, worker: "w", by: "user:ada" }),
			),
		).toBe("replaced");
		const journal = await Effect.runPromise(store.load(run.id));
		expect(
			journal.find((fact) => fact.kind === "step_completed")?.payload.entities,
		).toEqual([noteOf("one"), noteOf("two")]);
		expect([
			await count(store, noteOf("one")),
			await count(store, noteOf("two")),
			await count(store, noteOf("three")),
		]).toEqual([1, 1, 0]);
		expect(
			(await Effect.runPromise(replay(kept, run))).divergence,
		).toBeUndefined();
	});

	it("killed before the step's fact lands, it has written nothing, and the resume writes once", async () => {
		const store = memoryStore();
		const first = await Effect.runPromise(
			Effect.exit(
				runFlow(stepped, {
					store: killing(store, "note", "before"),
					id: "Probe.stepped:2",
					input: {},
					worker: "w1",
					by: "user:ada",
				}),
			),
		);
		expect(Exit.isFailure(first)).toBe(true);
		expect(await count(store, noteOf("one"))).toBe(0);
		await Effect.runPromise(
			runFlow(stepped, {
				store,
				id: "Probe.stepped:2",
				input: {},
				worker: "w2",
				by: "user:ada",
			}),
		);
		expect(await count(store, noteOf("one"))).toBe(1);
	});

	it("a refusal fails the step's effect, nothing written", async () => {
		const store = memoryStore();
		const exit = await Effect.runPromise(
			Effect.exit(
				runFlow(stepped, {
					store,
					id: "Probe.stepped:3",
					input: {},
					worker: "w",
					by: "user:eve",
				}),
			),
		);
		expect(Exit.isFailure(exit)).toBe(true);
		expect(await count(store, noteOf("one"))).toBe(0);
	});

	it("a refusal failing a step is recorded and worded as its reason and next", async () => {
		const store = memoryStore();
		const tried = flow(
			"Probe.tried",
			() =>
				step("note", inStep(note, { id: "one", text: "hi" }), { attempts: 2 }),
			{ version: "1", input: Schema.Struct({}) },
		);
		const exit = await Effect.runPromise(
			Effect.exit(
				runFlow(tried, {
					store,
					id: "Probe.tried:1",
					input: {},
					worker: "w",
					by: "user:eve",
				}),
			),
		);
		const journal = await Effect.runPromise(store.load("Probe.tried:1"));
		const failed = journal.find((fact) => fact.kind === "step_failed");
		expect(failed?.payload.error).toBe(
			"one: only ada notes; next: ask ada to note it",
		);
		expect(
			describeRun(Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined),
		).toBe(
			`step "note" failed after 2 attempts: one: only ada notes; next: ask ada to note it, then signal retry to give the step its attempts afresh where a worker held the flow, or, where the step's final: true ended it, bring it back at this step with psytogen migrate and its id, or start the work again under another id`,
		);
		expect(
			describeRun({
				reason: "one: only ada notes",
				next: "ask ada to note it",
			}),
		).toBe("one: only ada notes; next: ask ada to note it");
	});

	it("is given the starter's role, read by the role reader on the flow's own store", async () => {
		const store = memoryStore();
		const roles = flow(
			"Probe.roles",
			() =>
				step(
					"who",
					inStep(whoami, {}, (id) =>
						Effect.gen(function* () {
							const own = yield* JournalStore;
							return own === store ? `${id}-admin` : "another store";
						}),
					),
				),
			{ version: "1", input: Schema.Struct({}) },
		);
		expect(
			await Effect.runPromise(
				runFlow(roles, {
					store,
					id: "Probe.roles:1",
					input: {},
					worker: "w",
					by: "user:ada",
				}),
			),
		).toEqual({
			source: "step",
			user: { id: "ada", role: "ada-admin" },
			flow: "Probe.roles:1",
		});
	});
});

const tools = [agentTool(note, undefined, { approval: false })];
const asking = offer(
	flow(
		"Probe.asking",
		() =>
			ask(
				"a",
				scriptedModel([
					{
						tool: { name: "note", input: { id: "one", text: "by the agent" } },
					},
				]),
				{ prompt: "p", tools },
			),
		{ version: "1", input: Schema.Struct({}) },
	),
	tools,
);

describe("a writing service as an agent's tool", () => {
	for (const when of ["before", "after"] as const) {
		it(`killed ${when} its run step's fact lands, its write lands once, and the replay is clean`, async () => {
			const store = memoryStore();
			const id = `Probe.asking:${when}`;
			const first = await Effect.runPromise(
				Effect.exit(
					runFlow(asking, {
						store: killing(store, "a/note", when),
						id,
						input: {},
						worker: "w1",
						by: "user:ada",
					}),
				),
			);
			expect(Exit.isFailure(first)).toBe(true);
			expect(await count(store, noteOf("one"))).toBe(when === "before" ? 0 : 1);
			const resumed = await Effect.runPromise(
				runFlow(asking, { store, id, input: {}, worker: "w2", by: "user:ada" }),
			);
			expect(resumed).toMatchObject({
				type: "tool_called",
				output: { id: "one", notes: 1 },
			});
			expect(await count(store, noteOf("one"))).toBe(1);
			const journal = await Effect.runPromise(store.load(id));
			const ran = journal.find(
				(fact) =>
					fact.kind === "step_completed" && fact.payload.step === "a/note",
			);
			expect(ran?.payload.entities).toEqual([noteOf("one")]);
			const replayed = await Effect.runPromise(replay(asking, { store, id }));
			expect(replayed.divergence).toBeUndefined();
			expect(await count(store, noteOf("one"))).toBe(1);
		});
	}

	it("a caller the service refuses is answered tool_unavailable, nothing written", async () => {
		const store = memoryStore();
		const answer = await Effect.runPromise(
			runFlow(asking, {
				store,
				id: "Probe.asking:eve",
				input: {},
				worker: "w",
				by: "user:eve",
			}),
		);
		expect(answer).toMatchObject({
			type: "tool_unavailable",
			reason: "one: only ada notes",
			next: "ask ada to note it",
		});
		expect(await count(store, noteOf("one"))).toBe(0);
	});

	it("a writing agent tool: false at once; neither, tool_unavailable, cost kept, a staged statement as a fact", async () => {
		const cost: StepCost = {
			model: "m",
			reason: "r",
			answered: "m",
			input: 1,
			output: 1,
		};
		const writing = service({
			name: "writing",
			description: "Writes a note and spends.",
			input: Schema.Struct({ id: Schema.String }),
			run: ({ id }) =>
				Effect.gen(function* () {
					yield* spend(cost);
					yield* stage({
						entityId: noteOf(id),
						facts: [{ type: "Noted" }],
						after: 0,
					});
					return { id };
				}),
		});
		const chosen = (approval: boolean) =>
			agentTool(writing, undefined, { approval });
		const bare = tool({
			name: writing.name,
			description: writing.description,
			input: writing.input,
			run: chosen(false).run,
		});
		const free = [chosen(false)];
		const freeing = offer(
			flow(
				"Probe.free",
				() =>
					ask(
						"a",
						scriptedModel([
							{ tool: { name: "writing", input: { id: "free" } } },
						]),
						{ prompt: "p", tools: free },
					),
				{ version: "1", input: Schema.Struct({}) },
			),
			free,
		);
		const freeStore = memoryStore();
		expect(
			await Effect.runPromise(
				runFlow(freeing, {
					store: freeStore,
					id: "Probe.free:1",
					input: {},
					worker: "w",
					by: "user:ada",
				}),
			),
		).toMatchObject({ type: "tool_called" });
		expect(
			(await Effect.runPromise(freeStore.load("Probe.free:1"))).some(
				(fact) => fact.kind === "wait_started",
			),
		).toBe(false);
		expect(await count(freeStore, noteOf("free"))).toBe(1);

		const neither = [bare];
		const unmarked = offer(
			flow(
				"Probe.neither",
				() =>
					ask(
						"a",
						scriptedModel([
							{ tool: { name: "writing", input: { id: "none" } } },
						]),
						{ prompt: "p", tools: neither },
					),
				{ version: "1", input: Schema.Struct({}) },
			),
			neither,
		);
		const noneStore = memoryStore();
		await Effect.runPromise(
			runFlow(unmarked, {
				store: noneStore,
				id: "Probe.neither:1",
				input: {},
				worker: "w",
				by: "user:ada",
			}),
		);
		const written = (
			await Effect.runPromise(noneStore.load("Probe.neither:1"))
		).find(
			(fact) =>
				fact.kind === "step_completed" && fact.payload.step === "a/writing",
		);
		expect(written?.payload).toMatchObject({
			result: {
				type: "tool_unavailable",
				name: "writing",
				reason:
					"writing writes, and its write lands only once a person approves it or its definition says approval: false",
				next: "tell the person; it needs their approval",
			},
			cost,
		});
		expect(await count(noneStore, noteOf("none"))).toBe(0);

		const inserting = service({
			name: "inserting",
			description: "Stages one statement.",
			input: Schema.Struct({}),
			run: () => stageStatement((sql) => sql`INSERT INTO note (id) VALUES (1)`),
		});
		const insert = [
			tool({
				name: inserting.name,
				description: inserting.description,
				input: inserting.input,
				run: agentTool(inserting, undefined, { approval: false }).run,
			}),
		];
		const statements: Array<unknown> = [];
		const base = memoryStore();
		const statementStore: Store = {
			...base,
			append: (writes, options) => {
				statements.push(...(options?.statements ?? []));
				return base.append(writes, options);
			},
		};
		await Effect.runPromise(
			runFlow(
				offer(
					flow(
						"Probe.statement",
						() =>
							ask(
								"a",
								scriptedModel([{ tool: { name: "inserting", input: {} } }]),
								{ prompt: "p", tools: insert },
							),
						{ version: "1", input: Schema.Struct({}) },
					),
					insert,
				),
				{
					store: statementStore,
					id: "Probe.statement:1",
					input: {},
					worker: "w",
					by: "user:ada",
				},
			),
		);
		expect(
			(await Effect.runPromise(base.load("Probe.statement:1"))).find(
				(fact) =>
					fact.kind === "step_completed" && fact.payload.step === "a/inserting",
			)?.payload.result,
		).toMatchObject({ type: "tool_unavailable", name: "inserting" });
		expect(statements).toEqual([]);
	});

	it("a role reader that fails runs no service: the run fails, nothing written", async () => {
		const store = memoryStore();
		const failing = [
			agentTool(note, () => Effect.die(new Error("the user table is down")), {
				approval: false,
			}),
		];
		const asked = offer(
			flow(
				"Probe.failing",
				() =>
					ask(
						"a",
						scriptedModel([
							{ tool: { name: "note", input: { id: "one", text: "t" } } },
						]),
						{ prompt: "p", tools: failing },
					),
				{ version: "1", input: Schema.Struct({}) },
			),
			failing,
		);
		const exit = await Effect.runPromise(
			Effect.exit(
				runFlow(asked, {
					store,
					id: "Probe.failing:1",
					input: {},
					worker: "w",
					by: "user:ada",
				}),
			),
		);
		expect(Exit.isFailure(exit)).toBe(true);
		expect(await count(store, noteOf("one"))).toBe(0);
	});

	it("under an agent type's Acting: for the sender, the sender of the message its turn answers beside the agent, the starter or another, an eval's given role the starter's alone; for itself, the agent alone under the role Acting reads, never the starter's an eval gives; a message either sends is from the agent, a start for itself by it, and hasRole reads the agent's role only acting for itself", async () => {
		const tell = service({
			name: "tell",
			description: "Tells bob, and answers who is calling.",
			input: Schema.Struct({}),
			run: () =>
				Effect.gen(function* () {
					const caller = yield* Caller;
					yield* Effect.orDie(stageMessage("user:bob", "told", {}));
					return {
						caller,
						party: partyOf(caller) ?? null,
						admin: rule(hasRole("admin"))(caller),
					};
				}),
		});
		const told = [
			agentTool(tell, (id) => Effect.succeed(`${id}-role`), {
				approval: false,
			}),
		];
		const run = async (
			acts: "sender" | "itself",
			given?: { readonly role: string | null },
			sender: "user:ada" | "user:carol" = "user:ada",
		) => {
			const store = memoryStore();
			const id = `Probe.tell:${acts}`;
			const asked = offer(
				flow(
					"Probe.tell",
					() =>
						ask("a", scriptedModel([{ tool: { name: "tell", input: {} } }]), {
							prompt: "p",
							tools: told,
						}).pipe(
							Effect.provideService(Acting, {
								agent: "helper",
								acts,
								roleOf: () => Effect.succeed("admin"),
								sender,
							}),
						),
					{ version: "1", input: Schema.Struct({}) },
				),
				told,
			);
			const answer = await Effect.runPromise(
				runFlow(asked, {
					store,
					id,
					input: {},
					worker: "w",
					by: "user:ada",
				}).pipe(
					given === undefined
						? (effect) => effect
						: Effect.provideService(GivenRole, given),
				),
			);
			const inbox = await Effect.runPromise(store.load("user:bob/inbox"));
			return { answer, from: inbox[0]?.payload.from };
		};
		expect(await run("sender")).toEqual({
			answer: expect.objectContaining({
				type: "tool_called",
				output: {
					caller: {
						source: "agent",
						user: { id: "ada", role: "ada-role" },
						agent: { id: "helper", acts: "sender" },
						flow: "Probe.tell:sender",
					},
					party: "user:ada",
					admin: false,
				},
			}),
			from: "agent:helper",
		});
		for (const given of [undefined, { role: "viewer" }]) {
			expect(await run("sender", given, "user:carol")).toEqual({
				answer: expect.objectContaining({
					output: expect.objectContaining({
						caller: expect.objectContaining({
							user: { id: "carol", role: "carol-role" },
						}),
						party: "user:carol",
					}),
				}),
				from: "agent:helper",
			});
		}
		expect(await run("sender", { role: "viewer" })).toMatchObject({
			answer: {
				output: { caller: { user: { id: "ada", role: "viewer" } } },
			},
		});
		for (const given of [undefined, { role: "viewer" }]) {
			expect(await run("itself", given)).toEqual({
				answer: expect.objectContaining({
					type: "tool_called",
					output: {
						caller: {
							source: "agent",
							user: undefined,
							agent: { id: "helper", acts: "itself", role: "admin" },
							flow: "Probe.tell:itself",
						},
						party: "agent:helper",
						admin: true,
					},
				}),
				from: "agent:helper",
			});
		}
	});

	it("acts for the conversation's starter, source agent, its role read when the tool runs; outside a flow it answers it runs only in one, and in a flow's step that is no tool's run step it dies", async () => {
		const store = memoryStore();
		const who = [agentTool(whoami, (id) => Effect.succeed(`${id}-role`))];
		const asked = offer(
			flow(
				"Probe.who",
				() =>
					ask("a", scriptedModel([{ tool: { name: "whoami", input: {} } }]), {
						prompt: "p",
						tools: who,
					}),
				{ version: "1", input: Schema.Struct({}) },
			),
			who,
		);
		expect(
			await Effect.runPromise(
				runFlow(asked, {
					store,
					id: "Probe.who:1",
					input: {},
					worker: "w",
					by: "user:ada",
				}),
			),
		).toMatchObject({
			type: "tool_called",
			output: {
				source: "agent",
				user: { id: "ada", role: "ada-role" },
				flow: "Probe.who:1",
			},
		});
		expect(await Effect.runPromise(who[0]?.run({}) ?? Effect.void)).toEqual(
			unavailable("whoami runs only in a flow", "call it from a conversation"),
		);
		const plain = await Effect.runPromise(
			Effect.exit(
				runFlow(
					flow(
						"Probe.plain",
						() =>
							step(
								"s",
								Effect.map(who[0]?.run({}) ?? Effect.void, (result) => ({
									result,
								})),
							),
						{ version: "1", input: Schema.Struct({}) },
					),
					{
						store,
						id: "Probe.plain:1",
						input: {},
						worker: "w",
						by: "user:ada",
					},
				),
			),
		);
		expect(
			String(Exit.isFailure(plain) ? Cause.squash(plain.cause) : ""),
		).toContain("outside a tool's run step");
	});

	it("a hand-written tool with no mark refuses a write through each runner, in a fiber it forks and a keyed call's receipt too, answers a read through each, and with approval: false writes once", async () => {
		const writes = (name: string) => ({
			reason: `${name} writes, and its write lands only once a person approves it or its definition says approval: false`,
			next: "tell the person; it needs their approval",
		});
		const pair = { one: "one", two: "two" };
		const calling: Calling = { source: "agent", user: undefined };
		const context = Effect.map(
			Effect.serviceOption(FlowContext),
			Option.getOrThrow,
		);
		const relating = (approval?: boolean) =>
			tool({
				name: "relating",
				description: "Runs relate itself with runService.",
				input: Schema.Struct({ one: Schema.String, two: Schema.String }),
				...(approval === undefined ? {} : { approval }),
				run: (input) =>
					Effect.flatMap(context, (running) =>
						Effect.result(runService(relate, input, calling, running.store)),
					),
			});
		const stepping = tool({
			name: "stepping",
			description: "Runs relate as a step of its own, by inStep.",
			input: Schema.Struct({ one: Schema.String, two: Schema.String }),
			run: (input) =>
				Effect.flatMap(context, (running) =>
					Effect.result(
						step("inner", inStep(relate, input)).pipe(
							Effect.provideService(FlowContext, running),
						),
					),
				),
		});
		const unit = tool({
			name: "unit",
			description: "Writes through a repository function with runUnitOfWork.",
			input: Schema.Struct({}),
			run: () =>
				Effect.flatMap(context, (running) =>
					Effect.result(runUnitOfWork(append("unit", "t", 0), running.store)),
				),
		});
		const forked = tool({
			name: "forked",
			description: "Forks relate's runService under a key and joins it.",
			input: Schema.Struct({ one: Schema.String, two: Schema.String }),
			run: (input) =>
				Effect.flatMap(context, (running) =>
					Effect.flatMap(
						Effect.forkChild(
							runService(relate, input, calling, running.store, {
								key: "forked",
								for: "caller",
							}),
						),
						(fiber) => Effect.result(Fiber.join(fiber)),
					),
				),
		});
		const reading = tool({
			name: "reading",
			description: "Reads through each runner.",
			input: Schema.Struct({}),
			run: () =>
				Effect.flatMap(context, (running) =>
					Effect.all([
						Effect.result(runService(whoami, {}, calling, running.store)),
						Effect.result(
							step("read", inStep(whoami, {})).pipe(
								Effect.provideService(FlowContext, running),
							),
						),
						Effect.result(runUnitOfWork(load("one"), running.store)),
					]),
				),
		});
		const once = async (name: string, chosen: AnyTool, input: unknown) => {
			const store = memoryStore();
			const answer = await Effect.runPromise(
				runFlow(
					offer(
						flow(
							`Probe.unmarked${name}`,
							() =>
								ask(
									"a",
									scriptedModel([{ tool: { name: chosen.name, input } }]),
									{ prompt: "p", tools: [chosen] },
								),
							{ version: "1", input: Schema.Struct({}) },
						),
						[chosen],
					),
					{
						store,
						id: `Probe.unmarked${name}:1`,
						input: {},
						worker: "w",
						by: "user:ada",
					},
				),
			);
			return { answer, store };
		};
		const refused = await once("Relate", relating(), pair);
		expect(refused.answer).toMatchObject({
			type: "tool_called",
			output: { _tag: "Failure", failure: writes("relate") },
		});
		expect(await count(refused.store, noteOf("one"))).toBe(0);
		expect(await count(refused.store, noteOf("two"))).toBe(0);
		const stepped = await once("Step", stepping, pair);
		expect(stepped.answer).toMatchObject({
			type: "tool_called",
			output: { _tag: "Failure", failure: writes("relate") },
		});
		expect(await count(stepped.store, noteOf("one"))).toBe(0);
		expect(await count(stepped.store, noteOf("two"))).toBe(0);
		const worked = await once("Unit", unit, {});
		expect(worked.answer).toMatchObject({
			type: "tool_called",
			output: { _tag: "Failure", failure: writes("runUnitOfWork") },
		});
		expect(await count(worked.store, noteOf("unit"))).toBe(0);
		const joined = await once("Fork", forked, pair);
		expect(joined.answer).toMatchObject({
			type: "tool_called",
			output: { _tag: "Failure", failure: writes("relate") },
		});
		expect(await count(joined.store, noteOf("one"))).toBe(0);
		expect(await count(joined.store, noteOf("two"))).toBe(0);
		expect(await count(joined.store, "receipt:forked")).toBe(0);
		const read = await once("Read", reading, {});
		expect(read.answer).toMatchObject({
			type: "tool_called",
			output: [{ _tag: "Success" }, { _tag: "Success" }, { _tag: "Success" }],
		});
		const marked = await once("Free", relating(false), pair);
		expect(marked.answer).toMatchObject({
			type: "tool_called",
			output: { _tag: "Success" },
		});
		expect(await count(marked.store, noteOf("one"))).toBe(1);
		expect(await count(marked.store, noteOf("two"))).toBe(1);
	});
});

describe("a tool's run staging a write", () => {
	const carrying = [
		tool({
			name: "carry",
			description: "Records a fact with its run.",
			input: Schema.Struct({}),
			approval: false,
			run: () =>
				Effect.gen(function* () {
					yield* stage({
						entityId: "Thing:1",
						facts: [{ type: "ThingMade" }],
						fence: "new",
					});
					return { done: true };
				}),
		}),
	];
	const carried = offer(
		flow(
			"Probe.carried",
			() =>
				ask("a", scriptedModel([{ tool: { name: "carry", input: {} } }]), {
					prompt: "p",
					tools: carrying,
				}),
			{ version: "1", input: Schema.Struct({}) },
		),
		carrying,
	);

	it("lands in its run step's own append, which names it among its entities", async () => {
		const store = memoryStore();
		await Effect.runPromise(
			runFlow(carried, {
				store,
				id: "Probe.carried:1",
				input: {},
				worker: "w",
			}),
		);
		const journal = await Effect.runPromise(store.load("Probe.carried:1"));
		const ran = journal.find(
			(fact) =>
				fact.kind === "step_completed" && fact.payload.step === "a/carry",
		);
		const [made] = await Effect.runPromise(store.load("Thing:1"));
		expect(ran?.payload.entities).toEqual(["Thing:1"]);
		expect(ran?.payload.result).toMatchObject({ output: { done: true } });
		expect(made?.recordedAt).toEqual(ran?.recordedAt);
	});
});

const fulfil = flow("Order.fulfil", () => Effect.succeed("fulfilled"), {
	version: "1",
	input: Schema.Struct({ id: Schema.String }),
});
const place = service({
	name: "place",
	description: "Places an order and begins its fulfilment.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			yield* stage({
				entityId: `Order:${id}`,
				facts: [{ type: "OrderPlaced", id, owner: caller.user?.id ?? null }],
				fence: "new",
			});
			const began = yield* stageStart(
				fulfil,
				`Order.fulfil:${id}`,
				{ id },
				{
					by: partyOf(caller),
				},
			).pipe(
				Effect.catchTag("BadFlowId", (bad) =>
					refuse(`${bad.id}: ${bad.reason}`, "place it under another id"),
				),
			);
			return { id, began };
		}),
});

describe("a flow's start staged by a service", () => {
	it("lands with the record that starts it, as startFlow writes it, and the flow then runs and replays clean", async () => {
		const store = memoryStore();
		expect(
			await Effect.runPromise(runService(place, { id: "1" }, ADA, store)),
		).toEqual({ id: "1", began: true });
		const [order] = await Effect.runPromise(store.load("Order:1"));
		const [begun] = await Effect.runPromise(store.load("Order.fulfil:1"));
		expect(order?.payload.owner).toBe("ada");
		expect(begun?.recordedAt).toEqual(order?.recordedAt);
		const other = memoryStore();
		await Effect.runPromise(
			startFlow(other, {
				flow: fulfil,
				id: "Order.fulfil:1",
				input: { id: "1" },
				by: "user:ada",
			}),
		);
		const [direct] = await Effect.runPromise(other.load("Order.fulfil:1"));
		expect(begun?.payload).toEqual(direct?.payload);
		expect(
			await Effect.runPromise(
				runFlow(fulfil, {
					store,
					id: "Order.fulfil:1",
					input: {} as never,
					worker: "w",
				}),
			),
		).toBe("fulfilled");
		expect(
			(await Effect.runPromise(replay(fulfil, { store, id: "Order.fulfil:1" })))
				.divergence,
		).toBeUndefined();
		const placing = flow(
			"Order.placing",
			() => step("place", inStep(place, { id: "3" })),
			{ version: "1", input: Schema.Undefined },
		);
		await Effect.runPromise(
			runFlow(placing, {
				store,
				id: "Order.placing:1",
				input: undefined,
				worker: "w",
				by: "user:ada",
			}),
		);
		const [byStep] = await Effect.runPromise(store.load("Order.fulfil:3"));
		expect(byStep?.payload.by).toBe("user:ada");
	});

	it("does not start when the record's write fails, nor the record land when the start's does", async () => {
		const store = memoryStore();
		await Effect.runPromise(
			store.append([{ entityId: "Order:2", facts: [{ type: "OrderPlaced" }] }]),
		);
		const held = await Effect.runPromise(
			Effect.exit(runService(place, { id: "2" }, ADA, store)),
		);
		expect(Exit.isFailure(held)).toBe(true);
		expect(await count(store, "Order.fulfil:2")).toBe(0);
		const inner = memoryStore();
		const late: Store = {
			...inner,
			append: (writes, options) =>
				writes.some((write) => write.entityId === "Order.fulfil:3")
					? Effect.andThen(
							inner.append([
								{
									entityId: "Order.fulfil:3",
									facts: [
										{
											type: "flow_started",
											flow: "Order.fulfil",
											input: {},
											version: "1",
										},
									],
								},
							]),
							inner.append(writes, options),
						)
					: inner.append(writes, options),
		};
		const raced = await Effect.runPromise(
			Effect.exit(runService(place, { id: "3" }, ADA, late)),
		);
		expect(
			Exit.isFailure(raced) ? Cause.squash(raced.cause) : undefined,
		).toBeInstanceOf(StaleWrite);
		expect(await count(inner, "Order:3")).toBe(0);
	});

	it("answers false and stages nothing for a flow started before; refuses an id no start from outside may take", async () => {
		const store = memoryStore();
		await Effect.runPromise(
			startFlow(store, {
				flow: fulfil,
				id: "Order.fulfil:4",
				input: { id: "4" },
				by: "user:bob",
			}),
		);
		expect(
			await Effect.runPromise(runService(place, { id: "4" }, ADA, store)),
		).toEqual({ id: "4", began: false });
		const [kept] = await Effect.runPromise(store.load("Order.fulfil:4"));
		expect(kept?.payload.by).toBe("user:bob");
		const exit = await Effect.runPromise(
			Effect.exit(runService(place, { id: "5~x" }, ADA, store)),
		);
		expect(Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined).toEqual(
			{
				reason:
					"Order.fulfil:5~x: it holds ~, which only a step's started child and a fork take",
				next: "place it under another id",
			},
		);
		expect(await count(store, "Order:5~x")).toBe(0);
	});

	it("a start that loses its race to another at the same id is run again and answered as one that comes after, false, its rerun appending nothing, the other's start alone at the id; at a flow's id and at an agent's", async () => {
		let runs = 0;
		const begin = service({
			name: "begin",
			description: "Begins fulfilment at the id it is given.",
			input: Schema.Struct({ at: Schema.String }),
			run: ({ at }) =>
				Effect.andThen(
					Effect.sync(() => {
						runs += 1;
					}),
					Effect.orDie(stageStart(fulfil, at, { id: at })),
				),
		});
		for (const at of ["Order.fulfil:7", "agent:fulfil"]) {
			runs = 0;
			const inner = memoryStore();
			const call = async (store: Store) => {
				const exit = await Effect.runPromise(
					Effect.exit(
						staleRefused(runService(begin, { at }, ADA, store), [fulfil]),
					),
				);
				return Exit.isSuccess(exit) ? exit.value : Cause.squash(exit.cause);
			};
			let won: unknown;
			let appends = 0;
			const held: Store = {
				...inner,
				append: (writes, options) => {
					appends += 1;
					return won === undefined
						? Effect.andThen(
								Effect.promise(async () => {
									won = await call(inner);
								}),
								inner.append(writes, options),
							)
						: inner.append(writes, options);
				},
			};
			const lost = await call(held);
			const counted = { runs, appends };
			const later = await call(inner);
			expect({ at, won, lost, later, ...counted }).toEqual({
				at,
				won: true,
				lost: false,
				later: false,
				runs: 3,
				appends: 1,
			});
			expect(
				(await Effect.runPromise(inner.load(at))).map((fact) => fact.kind),
			).toEqual(["flow_started"]);
		}
	});

	it("staged in a flow's step, lands in the step's record and replays clean", async () => {
		const store = memoryStore();
		const placing = flow(
			"Order.placing",
			() => step("place", inStep(place, { id: "6" }).pipe(Effect.orDie)),
			{ version: "1", input: Schema.Struct({}) },
		);
		await Effect.runPromise(
			runFlow(placing, {
				store,
				id: "Order.placing:6",
				input: {},
				worker: "w",
				by: "user:ada",
			}),
		);
		const journal = await Effect.runPromise(store.load("Order.placing:6"));
		const done = journal.find((fact) => fact.kind === "step_completed");
		expect(done?.payload.entities).toEqual(["Order:6", "Order.fulfil:6"]);
		expect(
			(
				await Effect.runPromise(
					replay(placing, { store, id: "Order.placing:6" }),
				)
			).divergence,
		).toBeUndefined();
	});
});

const awaiting = flow("Order.awaiting", () => waitFor("approved"), {
	version: "1",
	input: Schema.Struct({}),
	waits: {
		approved: {
			answer: "anyone",
			payload: Schema.Struct({ id: Schema.String }),
		},
	},
});
const approve = service({
	name: "approve",
	description: "Notes an approval and tells the order's flow.",
	input: Schema.Struct({
		id: Schema.String,
		key: Schema.optional(Schema.String),
	}),
	run: ({ id, key }) =>
		Effect.gen(function* () {
			const held = yield* load(id);
			yield* append(id, "approved", held.seq);
			const told = yield* stageSignal(
				awaiting,
				`Order.awaiting:${id}`,
				"approved",
				{ id },
				key === undefined ? {} : { key },
			).pipe(
				Effect.catchTags({
					NoSuchWait: (error) => refuse(`no wait ${error.name}`, "n"),
					NotAdmitted: (error) => refuse(error.reason, error.next),
					NoSuchFlow: (error) => refuse(`no flow ${error.id}`, "n"),
					FlowEnded: (error) => refuse(`ended ${error.end}`, "n"),
					KeyReused: (error) => refuse(`reused ${error.key}`, "n"),
					PayloadRefused: (error) => refuse(`refused ${error.name}`, "n"),
				}),
			);
			return told?.seq ?? null;
		}),
});

const signals = async (store: Store, flowId: string): Promise<number> =>
	(await Effect.runPromise(store.load(`${flowId}/inbox`))).filter(
		(fact) => fact.kind === "message_received",
	).length;

const awaited = (store: Store, id: string) =>
	Effect.runPromise(
		runFlow(awaiting, {
			store,
			id: `Order.awaiting:${id}`,
			input: {} as never,
			worker: "w",
		}),
	).catch(() => undefined);

describe("a signal staged by a service", () => {
	it("lands with the record beside it, in one append, or neither does, and the flow takes it", async () => {
		const inner = memoryStore();
		await awaited(inner, "1");
		const stale = await Effect.runPromise(
			Effect.exit(
				runService(approve, { id: "1" }, ADA, racing(inner, noteOf("1"))),
			),
		);
		expect(
			Exit.isFailure(stale) ? Cause.squash(stale.cause) : undefined,
		).toBeInstanceOf(StaleWrite);
		expect(await signals(inner, "Order.awaiting:1")).toBe(0);
		expect(
			await Effect.runPromise(runService(approve, { id: "1" }, ADA, inner)),
		).toBe(null);
		const [approval] = (
			await Effect.runPromise(inner.load(noteOf("1")))
		).filter((fact) => fact.payload.text === "approved");
		const [sent] = await Effect.runPromise(
			inner.load("Order.awaiting:1/inbox"),
		);
		expect(sent?.payload).toEqual({
			type: "message_received",
			name: "approved",
			payload: { id: "1" },
			from: "user:ada",
		});
		expect(sent?.recordedAt).toEqual(approval?.recordedAt);
		expect(
			await Effect.runPromise(
				runFlow(awaiting, {
					store: inner,
					id: "Order.awaiting:1",
					input: {} as never,
					worker: "w2",
				}),
			),
		).toEqual({ id: "1" });
	});

	it("staged in a step and killed before the step's fact lands, it has sent nothing, and the resume sends it once with no key", async () => {
		const store = memoryStore();
		await awaited(store, "2");
		const approving = flow(
			"Order.approving",
			() => step("approve", inStep(approve, { id: "2" }).pipe(Effect.orDie)),
			{ version: "1", input: Schema.Struct({}) },
		);
		const first = await Effect.runPromise(
			Effect.exit(
				runFlow(approving, {
					store: killing(store, "approve", "before"),
					id: "Order.approving:2",
					input: {},
					worker: "w1",
				}),
			),
		);
		expect(Exit.isFailure(first)).toBe(true);
		expect(await signals(store, "Order.awaiting:2")).toBe(0);
		await Effect.runPromise(
			runFlow(approving, {
				store,
				id: "Order.approving:2",
				input: {},
				worker: "w2",
			}),
		);
		expect(await signals(store, "Order.awaiting:2")).toBe(1);
		expect(
			(
				await Effect.runPromise(
					replay(approving, { store, id: "Order.approving:2" }),
				)
			).divergence,
		).toBeUndefined();
		expect(await signals(store, "Order.awaiting:2")).toBe(1);
	});

	it("is refused as signal refuses it; a key sent again answers its fact, staging nothing; a close landing before the commit leaves it landing on the thread's inbox", async () => {
		const store = memoryStore();
		const outcome = async (
			input: { id: string; key?: string },
			on: Store = store,
		) => {
			const exit = await Effect.runPromise(
				Effect.exit(runService(approve, input, ADA, on)),
			);
			return Exit.isSuccess(exit) ? exit.value : Cause.squash(exit.cause);
		};
		expect(await outcome({ id: "3" })).toEqual({
			reason: "no flow Order.awaiting:3",
			next: "n",
		});
		await awaited(store, "3");
		expect(await outcome({ id: "3", key: "s1" })).toBe(null);
		const [sent] = await Effect.runPromise(
			store.load("Order.awaiting:3/inbox"),
		);
		expect(await outcome({ id: "3", key: "s1" })).toBe(sent?.seq);
		expect(await signals(store, "Order.awaiting:3")).toBe(1);
		const closing: Store = {
			...store,
			append: (writes, options) =>
				writes.some((write) => write.entityId === "Order.awaiting:3/inbox")
					? Effect.andThen(
							store.append([
								{
									entityId: "Order.awaiting:3",
									facts: [{ type: "flow_closed", to: "next", worker: "w0" }],
								},
							]),
							store.append(writes, options),
						)
					: store.append(writes, options),
		};
		expect(await outcome({ id: "3" }, closing)).toBe(null);
		expect(await outcome({ id: "3" })).toEqual({
			reason: "ended closed",
			next: "n",
		});
		expect(await signals(store, "Order.awaiting:3")).toBe(2);
	});

	it("is sent by the caller of the run whose unit of work stages it and by no other: a run that provides another caller around its staging sends as its own, refused where that one is; one staged on a unit of work no service opened, built by hand and staged or recorded by a step, or recorded at another flow's inbox than the one it was made for or twice at its own, dies naming the fix, nothing written", async () => {
		const store = memoryStore();
		const mine = flow("Order.mine", () => waitFor("go"), {
			version: "1",
			input: Schema.Struct({}),
			waits: { go: { answer: "starter" } },
		});
		const id = "Order.mine:1";
		await Effect.runPromise(
			startFlow(store, {
				flow: mine,
				id,
				input: {},
				by: "user:ada",
			}),
		);
		const tell = repository(() => stageSignal(mine, id, "go", null));
		const asAda = service({
			name: "asAda",
			description: "Tells the flow, saying it is ada.",
			input: Schema.Struct({}),
			run: () =>
				tell().pipe(
					provideCaller(ADA),
					Effect.catchTags({
						NotAdmitted: (error) => refuse(error.reason, error.next),
						NoSuchWait: (error) => Effect.die(error),
						PayloadRefused: (error) => Effect.die(error),
						NoSuchFlow: (error) => Effect.die(error),
						FlowEnded: (error) => Effect.die(error),
						KeyReused: (error) => Effect.die(error),
					}),
				),
		});
		const bob: Calling = { source: "trpc", address: AT, user: { id: "bob" } };
		expect(
			await Effect.runPromise(Effect.flip(runService(asAda, {}, bob, store))),
		).toEqual({
			reason:
				'Order.mine\'s wait "go" is answered by its starter, the user who started it',
			next: "sign in as the user who started it",
		});
		expect(await signals(store, id)).toBe(0);
		const died = await Effect.runPromiseExit(
			runUnitOfWork(Effect.orDie(tell()), store),
		);
		expect(Exit.isFailure(died) && Cause.squash(died.cause)).toMatchObject({
			message: `stageSignal: the signal go to ${id} is staged on a unit of work no service's run opened, so nobody sends it; next: stage it in a service a surface, a step or an agent's tool runs`,
		});
		expect(await signals(store, id)).toBe(0);
		const forged = {
			entityId: `${id}/inbox`,
			fence: "any" as const,
			facts: [
				{
					type: "message_received",
					name: "go",
					payload: null,
					from: "user:ada",
				},
			],
		};
		const staging = service({
			name: "staging",
			description: "Stages a signal built by hand, saying it is ada's.",
			input: Schema.Struct({}),
			run: repository(() => stage(forged)),
		});
		const recording = flow(
			"Order.recording",
			() =>
				step(
					"forge",
					Effect.gen(function* () {
						yield* stage(forged);
						return { result: null };
					}),
				),
			{ version: "1", input: Schema.Struct({}) },
		);
		const byHand = `records a message_received on ${id}/inbox built by hand; next: send it with stageSignal, sent by the run's caller, or report to a parent with reportTo`;
		const staged = await Effect.runPromiseExit(
			runService(staging, {}, bob, store),
		);
		expect(Exit.isFailure(staged) && Cause.squash(staged.cause)).toMatchObject({
			message: `service staging ${byHand}`,
		});
		const recorded = await Effect.runPromiseExit(
			runFlow(recording, {
				store,
				id: "Order.recording:1",
				input: {},
				worker: "w1",
			}),
		);
		expect(
			Exit.isFailure(recorded) && Cause.squash(recorded.cause),
		).toMatchObject({ message: `step "forge" of Order.recording ${byHand}` });
		expect(await signals(store, id)).toBe(0);
		const eves = "Order.mine:2";
		const telling = service({
			name: "telling",
			description: "Tells ada's flow as the run's caller.",
			input: Schema.Struct({}),
			run: () => Effect.orDie(tell()),
		});
		await Effect.runPromise(
			startFlow(store, {
				flow: mine,
				id: eves,
				input: {},
				by: "user:eve",
			}),
		);
		for (const [name, rewrite, wrong] of [
			[
				"Order.moving",
				(write: Recorded) => [{ ...write, entityId: `${eves}/inbox` }],
				`on ${eves}/inbox a message_received made for ${id}/inbox`,
			],
			[
				"Order.doubling",
				(write: Recorded) => [
					{ ...write, facts: [...write.facts, ...write.facts] },
				],
				`on ${id}/inbox one message_received twice`,
			],
		] as const) {
			const rewriting = flow(
				name,
				() =>
					step(
						"move",
						Effect.gen(function* () {
							const caught: Array<Recorded> = [];
							const answer = yield* inStep(telling, {}).pipe(
								Effect.provideService(Writes, {
									stage: (write) => {
										caught.push(write as Recorded);
									},
								}),
							);
							for (const write of caught.flatMap(rewrite)) yield* stage(write);
							return answer;
						}),
					),
				{ version: "1", input: Schema.Struct({}) },
			);
			await Effect.runPromise(
				startFlow(store, {
					flow: rewriting,
					id: `${name}:1`,
					input: {},
					by: "user:ada",
				}),
			);
			const rewritten = await Effect.runPromiseExit(
				runFlow(rewriting, {
					store,
					id: `${name}:1`,
					input: {},
					worker: "w1",
				}),
			);
			expect(
				Exit.isFailure(rewritten) && Cause.squash(rewritten.cause),
			).toMatchObject({
				message: `step "move" of ${name} records ${wrong}; next: write each start and signal once, at the id it was made for, as started(definition, id, input) and stageSignal make them`,
			});
		}
		expect(await signals(store, eves)).toBe(0);
		expect(await signals(store, id)).toBe(0);
		await Effect.runPromise(runService(asAda, {}, ADA, store));
		expect(
			(await Effect.runPromise(store.load(`${id}/inbox`))).map(
				(fact) => fact.payload,
			),
		).toEqual([
			{ type: "message_received", name: "go", payload: null, from: "user:ada" },
		]);
	});
});

describe("a statement staged by a repository function", () => {
	const first: StagedStatement = (sql) => sql`UPDATE note SET text = 'first'`;
	const second: StagedStatement = (sql) =>
		sql`DELETE FROM note WHERE text = 'second'`;
	const keep = repository((statement: StagedStatement) =>
		stageStatement(statement),
	);
	const recording = () => {
		const base = memoryStore();
		const appends: Array<{
			entities: string[];
			statements: ReadonlyArray<Staged>;
		}> = [];
		const store: Store = {
			...base,
			append: (writes, options) => {
				appends.push({
					entities: writes.map((write) => write.entityId),
					statements: options?.statements ?? [],
				});
				return base.append(writes, options);
			},
		};
		return { store, appends };
	};

	it("stages in order, commits statements alone, and drops them when the run refuses", async () => {
		const keeping = service({
			name: "keeping",
			description: "Stages two statements and, when asked, a note.",
			input: Schema.Struct({
				refused: Schema.Boolean,
				noted: Schema.Boolean,
			}),
			run: ({ refused, noted }) =>
				Effect.gen(function* () {
					yield* keep(first);
					if (noted) yield* append("s", "hi", 0);
					yield* keep(second);
					if (refused) return yield* refuse("no", "ask again");
					return "kept";
				}),
		});
		const { store, appends } = recording();
		await Effect.runPromise(
			runService(keeping, { refused: false, noted: true }, ADA, store),
		);
		await Effect.runPromise(
			runService(keeping, { refused: false, noted: false }, ADA, store),
		);
		await Effect.runPromise(
			Effect.exit(
				runService(keeping, { refused: true, noted: true }, ADA, store),
			),
		);
		expect(appends).toEqual([
			{
				entities: [noteOf("s")],
				statements: [{ statement: first }, { statement: second }],
			},
			{
				entities: [],
				statements: [{ statement: first }, { statement: second }],
			},
		]);
	});

	it("a statement-only keyed run keeps a receipt, and the same call again appends nothing", async () => {
		const once = service({
			name: "once",
			description: "Stages one statement.",
			input: Schema.Struct({}),
			run: () => keep(first),
		});
		const { store, appends } = recording();
		await Effect.runPromise(
			runService(once, {}, ADA, store, { key: "s1", for: "caller" }),
		);
		await Effect.runPromise(
			runService(once, {}, ADA, store, { key: "s1", for: "caller" }),
		);
		expect(appends).toEqual([
			{ entities: ["receipt:s1"], statements: [{ statement: first }] },
		]);
	});

	it("a statement staged after the run returned dies naming the service, that one line logged at the error level", async () => {
		const logged: Array<unknown> = [];
		const capture = Logger.make(({ logLevel, message }) => {
			logged.push([logLevel, message]);
		});
		let late: Fiber.Fiber<void> | undefined;
		const leavesOne = service({
			name: "leavesOne",
			description: "Stages a statement from a fiber it leaves running.",
			input: Schema.Struct({}),
			run: () =>
				Effect.gen(function* () {
					late = yield* Effect.forkDetach(
						Effect.sleep("10 millis").pipe(Effect.andThen(keep(first))),
					);
					return "ok";
				}),
		});
		const store = memoryStore();
		await Effect.runPromise(
			runService(leavesOne, {}, ADA, store).pipe(
				Effect.provide(Logger.layer([capture])),
			),
		);
		const exit = await Effect.runPromise(
			Fiber.await(late as Fiber.Fiber<void>),
		);
		const said =
			"service leavesOne: a statement was staged after its run returned, so no commit carries it; next: stage every write before the run returns, never from a fiber or a stream that outlives it";
		expect(
			Exit.isFailure(exit) && (Cause.squash(exit.cause) as Error).message,
		).toBe(said);
		expect(logged).toEqual([["Error", [said]]]);
	});

	it("a step and an agent's tool carry the statement in the step's append, and answered refuses a statement that is no function", async () => {
		const staging = service({
			name: "staging",
			description: "Stages a note and a statement.",
			input: Schema.Struct({}),
			run: () =>
				Effect.gen(function* () {
					yield* append("t", "hi", 0);
					yield* keep(first);
				}),
		});
		const stepped = recording();
		await Effect.runPromise(
			runFlow(
				flow("Probe.staging", () => step("s", inStep(staging, {})), {
					version: "1",
					input: Schema.Struct({}),
				}),
				{
					store: stepped.store,
					id: "Probe.staging:1",
					input: {},
					worker: "w",
					by: "user:ada",
				},
			),
		);
		expect(
			stepped.appends.filter((each) => each.statements.length > 0),
		).toEqual([
			{
				entities: [noteOf("t"), "Probe.staging:1"],
				statements: [{ statement: first }],
			},
		]);
		const tools = [agentTool(staging, undefined, { approval: false })];
		const asked = recording();
		await Effect.runPromise(
			runFlow(
				offer(
					flow(
						"Probe.askStaging",
						() =>
							ask(
								"a",
								scriptedModel([{ tool: { name: "staging", input: {} } }]),
								{ prompt: "p", tools },
							),
						{ version: "1", input: Schema.Struct({}) },
					),
					tools,
				),
				{
					store: asked.store,
					id: "Probe.askStaging:1",
					input: {},
					worker: "w",
					by: "user:ada",
				},
			),
		);
		expect(asked.appends.filter((each) => each.statements.length > 0)).toEqual([
			{
				entities: [noteOf("t"), "Probe.askStaging:1"],
				statements: [{ statement: first }],
			},
		]);
	});

	it("refusedWord allows a write or a select, and names any other first word", () => {
		for (const text of [
			"INSERT INTO note VALUES (1)",
			"\n\t update note SET a = 1",
			"-- why\nDELETE FROM note",
			"/* x */ merge INTO note USING n ON true WHEN MATCHED THEN DELETE",
			"WITH m AS (SELECT 1) INSERT INTO note SELECT * FROM m",
			"SELECT archive_note(1)",
			"/* a /* b */ COMMIT */ INSERT INTO note VALUES (1)",
		]) {
			expect(refusedWord(text)).toBeUndefined();
		}
		expect(
			[
				"COMMIT",
				"rollback",
				" SET search_path TO x",
				"TRUNCATE note",
				"CREATE TABLE x (a int)",
				"",
				"-- only a comment",
				"/* /* */ INSERT */ COMMIT",
				"--\rCOMMIT /*\nINSERT */",
				"/* INSERT",
			].map((text) => refusedWord(text)),
		).toEqual([
			"COMMIT",
			"ROLLBACK",
			"SET",
			"TRUNCATE",
			"CREATE",
			"",
			"",
			"COMMIT",
			"COMMIT",
			"",
		]);
	});

	const HELD: Refusal = {
		reason: "the note is held",
		next: "add another",
		kind: "conflict",
	};
	const refusing = (
		times = 1,
		when = (_writes: ReadonlyArray<Write>, options?: AppendOptions) =>
			(options?.statements?.length ?? 0) > 0,
	) => {
		const base = memoryStore();
		let left = times;
		const store: Store = {
			...base,
			append: (writes, options) => {
				if (left > 0 && when(writes, options)) {
					left -= 1;
					return Effect.fail(
						new StoreError({ cause: new StatementRefused({ refusal: HELD }) }),
					);
				}
				return base.append(writes, options);
			},
		};
		return store;
	};

	it("carries its refusals plain, and dies on a refusal whose next is empty", async () => {
		const stating = service({
			name: "stating",
			description: "Stages one statement with both refusals.",
			input: Schema.Struct({}),
			run: () =>
				stageStatement(first, {
					held: {
						reason: "held",
						next: "add another",
						kind: "conflict",
						_tag: "StoreError",
					} as Refusal,
					none: { reason: "none", next: "look again", kind: undefined },
				}),
		});
		const { store, appends } = recording();
		await Effect.runPromise(runService(stating, {}, ADA, store));
		expect(appends[0]?.statements).toStrictEqual([
			{
				statement: first,
				held: { reason: "held", next: "add another", kind: "conflict" },
				none: { reason: "none", next: "look again" },
			},
		]);
		const empty = service({
			name: "empty",
			description: "Stages a refusal with no next.",
			input: Schema.Struct({}),
			run: () => stageStatement(first, { none: { reason: "none", next: " " } }),
		});
		const died = await Effect.runPromise(
			Effect.exit(runService(empty, {}, ADA, memoryStore())),
		);
		expect(
			Exit.isFailure(died) && (Cause.squash(died.cause) as Error).message,
		).toBe(
			"stageStatement: its refusal for none has no next; next: say what the caller should do instead",
		);
	});

	it("dies saying so on a store with no database, building nothing, and a query's words are SELECT and WITH", async () => {
		let built = 0;
		for (const store of [memoryStore(), noJournal]) {
			const exit = await Effect.runPromiseExit(
				query((sql) => {
					built += 1;
					return sql`SELECT 1`;
				}).pipe(Effect.provideService(JournalStore, store)),
			);
			expect(
				Exit.isFailure(exit) && (Cause.squash(exit.cause) as Error).message,
			).toBe(
				"query: this store has no database, so no table is read and no rows are answered; next: run the read on a store with a database, as the server and an integrated test do, or have a unit test name in the read's place what it answers",
			);
		}
		expect(built).toBe(0);
		for (const text of [
			"SELECT 1",
			" with m AS (SELECT 1) SELECT * FROM m",
			"-- a read\nSELECT id FROM note",
		]) {
			expect(refusedWord(text, QUERY_WORDS)).toBeUndefined();
		}
		expect(
			[
				"INSERT INTO note VALUES (1)",
				"UPDATE note SET a = 1",
				"DELETE FROM note",
				"MERGE INTO note USING n ON true WHEN MATCHED THEN DELETE",
				"COMMIT",
				"",
			].map((text) => refusedWord(text, QUERY_WORDS)),
		).toEqual(["INSERT", "UPDATE", "DELETE", "MERGE", "COMMIT", ""]);
	});

	it("commits a repository function's work, drops it when the effect refuses, and answers a statement's refusal", async () => {
		const { store, appends } = recording();
		expect(
			await Effect.runPromise(
				runUnitOfWork(
					Effect.gen(function* () {
						yield* append("u", "hi", 0);
						yield* keep(first);
						return "done";
					}),
					store,
				),
			),
		).toBe("done");
		expect(appends).toEqual([
			{ entities: [noteOf("u")], statements: [{ statement: first }] },
		]);
		expect(
			await Effect.runPromise(
				Effect.flip(
					runUnitOfWork(
						Effect.andThen(keep(first), refuse("no", "ask again")),
						store,
					),
				),
			),
		).toEqual({ reason: "no", next: "ask again" });
		expect(appends).toHaveLength(1);
		expect(
			await Effect.runPromise(
				Effect.flip(runUnitOfWork(keep(first), refusing())),
			),
		).toStrictEqual(HELD);
	});

	it("answers a statement's refusal at a step's commit once, never running the effect again: the step fails with it, an attempt records it, and an agent's tool answers it with the run's cost", async () => {
		let runs = 0;
		const COST: StepCost = {
			model: "m",
			reason: "r",
			answered: "m",
			input: 1,
			output: 2,
		};
		const spending = service({
			name: "spending",
			description: "Spends, then stages one statement.",
			input: Schema.Struct({}),
			run: () =>
				Effect.gen(function* () {
					runs += 1;
					yield* spend(COST);
					yield* keep(first);
					return "kept";
				}),
		});
		const caughtStore = refusing();
		const caught = await Effect.runPromise(
			Effect.flip(
				runFlow(
					flow(
						"Probe.caught",
						() =>
							step(
								"s",
								inStep(spending, {}).pipe(
									Effect.catch((refusal) =>
										Effect.succeed({ result: refusal.reason }),
									),
								),
							),
						{ version: "1", input: Schema.Struct({}) },
					),
					{
						store: caughtStore,
						id: "Probe.caught:1",
						input: {},
						worker: "w",
						by: "user:ada",
					},
				),
			),
		);
		expect(caught).toStrictEqual(HELD);
		expect(runs).toBe(1);
		expect(
			(await Effect.runPromise(caughtStore.load("Probe.caught:1"))).map(
				(fact) => fact.kind,
			),
		).toEqual(["flow_started", "step_started", "answer_lost"]);
		runs = 0;
		const triedStore = refusing();
		const tried = await Effect.runPromise(
			runFlow(
				flow(
					"Probe.tried",
					() => step("s", inStep(spending, {}), { attempts: 2 }),
					{ version: "1", input: Schema.Struct({}) },
				),
				{
					store: triedStore,
					id: "Probe.tried:1",
					input: {},
					worker: "w",
					by: "user:ada",
				},
			),
		);
		expect(tried).toBe("kept");
		expect(runs).toBe(2);
		const attempted = await Effect.runPromise(triedStore.load("Probe.tried:1"));
		expect(
			attempted
				.filter((fact) => fact.kind === "step_attempted")
				.map((fact) => fact.payload.error),
		).toEqual([`${HELD.reason}; next: ${HELD.next}`]);
		expect(
			attempted.filter((fact) => fact.kind === "step_started"),
		).toHaveLength(1);
		runs = 0;
		const always = refusing(3);
		const failed = await Effect.runPromise(
			Effect.flip(
				runFlow(
					flow(
						"Probe.always",
						() => step("s", inStep(spending, {}), { attempts: 3 }),
						{ version: "1", input: Schema.Struct({}) },
					),
					{
						store: always,
						id: "Probe.always:1",
						input: {},
						worker: "w",
						by: "user:ada",
					},
				),
			),
		);
		expect(failed).toMatchObject({
			_tag: "StepFailed",
			attempts: 3,
			error: `${HELD.reason}; next: ${HELD.next}`,
		});
		expect(runs).toBe(3);
		expect(
			(await Effect.runPromise(always.load("Probe.always:1")))
				.filter((fact) => fact.kind.startsWith("step_"))
				.map((fact) => fact.kind),
		).toEqual([
			"step_started",
			"step_attempted",
			"step_attempted",
			"step_attempted",
			"step_failed",
		]);
		const owning = Effect.gen(function* () {
			runs += 1;
			yield* stage({ entityId: noteOf("own"), facts: [{ type: "Noted" }] });
			return { result: "own" };
		});
		const own = (attempts?: number) =>
			flow(
				"Probe.own",
				() =>
					Effect.gen(function* () {
						return attempts === undefined
							? yield* step("s", owning)
							: yield* step("s", owning, { attempts });
					}),
				{ version: "1", input: Schema.Struct({}) },
			);
		const noted = (writes: ReadonlyArray<Write>) =>
			writes.some((write) => write.entityId === noteOf("own"));
		runs = 0;
		const ownRefused = await Effect.runPromise(
			Effect.flip(
				runFlow(own(), {
					store: refusing(1, noted),
					id: "Probe.own:1",
					input: {},
					worker: "w",
					by: "user:ada",
				}),
			),
		);
		expect(ownRefused).toEqual(HELD);
		expect(runs).toBe(1);
		runs = 0;
		const ownTried = refusing(1, noted);
		expect(
			await Effect.runPromise(
				runFlow(own(2), {
					store: ownTried,
					id: "Probe.own:2",
					input: {},
					worker: "w",
					by: "user:ada",
				}),
			),
		).toBe("own");
		expect(runs).toBe(2);
		expect(
			(await Effect.runPromise(ownTried.load("Probe.own:2")))
				.filter((fact) => fact.kind === "step_attempted")
				.map((fact) => fact.payload.error),
		).toEqual([`${HELD.reason}; next: ${HELD.next}`]);
		runs = 0;
		const tools = [agentTool(spending, undefined, { approval: false })];
		const asked = refusing();
		await Effect.runPromise(
			runFlow(
				offer(
					flow(
						"Probe.askRefused",
						() =>
							ask(
								"a",
								scriptedModel([{ tool: { name: "spending", input: {} } }]),
								{ prompt: "p", tools, whose: "user:ada" },
							),
						{ version: "1", input: Schema.Struct({}) },
					),
					tools,
				),
				{
					store: asked,
					id: "Probe.askRefused:1",
					input: {},
					worker: "w",
					by: "user:ada",
				},
			),
		);
		expect(runs).toBe(1);
		const askedJournal = await Effect.runPromise(
			asked.load("Probe.askRefused:1"),
		);
		const unavailable = askedJournal.find(
			(fact) =>
				fact.kind === "step_completed" &&
				(fact.payload.result as { type?: unknown } | undefined)?.type ===
					"tool_unavailable",
		);
		expect(unavailable?.payload).toMatchObject({
			result: {
				type: "tool_unavailable",
				name: "spending",
				reason: HELD.reason,
				next: HELD.next,
			},
			cost: COST,
		});
		expect(unavailable?.payload).not.toHaveProperty("whose");
	});

	const held: StagedStatement = (sql) => sql`SELECT 1 FROM "user"`;
	const stated = () => {
		const { store, appends } = recording();
		const asked: Array<readonly [string, string]> = [];
		return {
			appends,
			asked,
			store: {
				...store,
				callerStatement: (id: string, role: string) => {
					asked.push([id, role]);
					return stageStatement(held);
				},
			} satisfies Store,
		};
	};
	const asking = service({
		name: "asking",
		description: "Asks its caller and stages a statement.",
		input: Schema.Struct({}),
		run: () =>
			Effect.gen(function* () {
				yield* Caller;
				yield* stageStatement(first);
			}),
	});
	const reading = service({
		name: "reading",
		description: "Asks its caller and stages nothing.",
		input: Schema.Struct({}),
		run: () => Effect.asVoid(Caller),
	});

	it("stages the store's caller statement first, keyed or not, and not when the caller holds no role, was never asked, staged nothing, or staged the caller itself", async () => {
		const who = (role: string | null): Calling => ({
			source: "trpc",
			address: AT,
			user: { id: "ada", role },
		});
		const quiet = service({
			name: "quiet",
			description: "Stages a statement without asking its caller.",
			input: Schema.Struct({}),
			run: () => stageStatement(first),
		});
		const marked = service({
			name: "marked",
			description: "Stages a statement that asks its caller itself.",
			input: Schema.Struct({}),
			run: () =>
				Effect.gen(function* () {
					yield* Caller;
					yield* stageStatement(first, {}, { caller: true });
				}),
		});
		const rows: ReadonlyArray<{
			readonly svc: typeof asking;
			readonly calling: Calling;
			readonly key?: string;
			readonly statements: ReadonlyArray<Staged>;
		}> = [
			{
				svc: asking,
				calling: who("admin"),
				statements: [{ statement: held }, { statement: first }],
			},
			{
				svc: asking,
				calling: who("admin"),
				key: "k",
				statements: [{ statement: held }, { statement: first }],
			},
			{ svc: asking, calling: who(null), statements: [{ statement: first }] },
			{ svc: quiet, calling: who("admin"), statements: [{ statement: first }] },
			{ svc: reading, calling: who("admin"), statements: [] },
			{
				svc: marked,
				calling: who("admin"),
				statements: [{ statement: first, caller: true }],
			},
		];
		for (const row of rows) {
			const { store, appends, asked } = stated();
			await Effect.runPromise(
				row.key === undefined
					? runService(row.svc, {}, row.calling, store)
					: runService(row.svc, {}, row.calling, store, {
							key: row.key,
							for: "caller",
						}),
			);
			expect(appends.map((each) => each.statements)).toEqual(
				row.statements.length === 0 ? [] : [row.statements],
			);
			expect(asked).toEqual(
				row.statements[0]?.statement === held ? [["ada", "admin"]] : [],
			);
		}
	});

	const roleOf = () => Effect.succeed("admin");
	const committed = async (run: Flow<object, unknown, unknown>) => {
		const { store, appends, asked } = stated();
		await Effect.runPromise(
			runFlow(run, {
				store,
				id: `${run.name}:1`,
				input: {},
				worker: "w",
				by: "user:ada",
			}),
		);
		expect(
			appends
				.filter((each) => each.statements.length > 0)
				.map((each) => each.statements),
		).toEqual([[{ statement: held }, { statement: first }]]);
		expect(asked).toEqual([["ada", "admin"]]);
	};

	it("a step stages the store's caller statement first, its role reader's role, and a read none", async () => {
		await committed(
			flow(
				"Probe.caller",
				() =>
					Effect.gen(function* () {
						yield* step("r", inStep(reading, {}, roleOf));
						yield* step("s", inStep(asking, {}, roleOf));
					}),
				{ version: "1", input: Schema.Struct({}) },
			),
		);
	});

	it("an agent's tool stages the store's caller statement first, its role reader's role, and a read none", async () => {
		const tools = [
			agentTool(asking, roleOf, { approval: false }),
			agentTool(reading, roleOf),
		];
		const called = <const N>(name: Fixed<N>) =>
			ask(name, scriptedModel([{ tool: { name, input: {} } }]), {
				prompt: "p",
				tools,
			});
		await committed(
			offer(
				flow(
					"Probe.askCaller",
					() =>
						Effect.gen(function* () {
							yield* called("reading");
							yield* called("asking");
						}),
					{ version: "1", input: Schema.Struct({}) },
				),
				tools,
			),
		);
	});
});

describe("a sending gateway", () => {
	const sent: string[] = [];
	const doubled: string[] = [];
	const read: string[] = [];
	const cost: StepCost = {
		model: "m",
		reason: "r",
		answered: "m",
		input: 1,
		output: 1,
	};
	const words = (name: string) => ({
		reason: `${name} sends outside the project, and its send is made only once a person approves it or its definition says approval: false`,
		next: "tell the person; it needs their approval",
	});
	const reset = () => {
		sent.length = 0;
		doubled.length = 0;
		read.length = 0;
	};
	const mail = gateway(
		(to: string) =>
			Effect.sync(() => {
				sent.push(to);
				return { to };
			}),
		{ sends: true, reaches: "mail" },
	);
	const lookup = gateway(
		(to: string) =>
			Effect.sync(() => {
				read.push(to);
				return { to };
			}),
		{ sends: false, reaches: "a directory" },
	);
	const notify = service({
		name: "notify",
		description: "Mails a person.",
		input: Schema.Struct({ to: Schema.String }),
		run: ({ to }) =>
			Effect.gen(function* () {
				yield* spend(cost);
				return yield* mail(to);
			}),
	});
	const notifyAndNote = service({
		name: "notifyAndNote",
		description: "Mails a person, catching a refusal, then notes it.",
		input: Schema.Struct({ to: Schema.String }),
		run: ({ to }) =>
			Effect.gen(function* () {
				yield* spend(cost);
				yield* Effect.catch(mail(to), () => Effect.succeed({ to }));
				yield* stage({
					entityId: noteOf(to),
					facts: [{ type: "Noted" }],
					after: 0,
				});
				return { to };
			}),
	});
	const look = service({
		name: "look",
		description: "Reads a person.",
		input: Schema.Struct({ to: Schema.String }),
		run: ({ to }) => lookup(to),
	});
	const bare = (marked: AnyTool): AnyTool =>
		tool({
			name: marked.name,
			description: marked.description,
			input: marked.input,
			run: marked.run,
		});
	const asking = (name: string, chosen: AnyTool, to: string) =>
		offer(
			flow(
				name,
				() =>
					ask(
						"a",
						scriptedModel([{ tool: { name: chosen.name, input: { to } } }]),
						{ prompt: "p", tools: [chosen] },
					),
				{ version: "1", input: Schema.Struct({}) },
			),
			[chosen],
		);
	const completed = async (store: Store, id: string, stepName: string) =>
		(await Effect.runPromise(store.load(id))).find(
			(fact) =>
				fact.kind === "step_completed" && fact.payload.step === stepName,
		);

	it("an agent's tool: true sends nothing while its request is open, sends once its grant runs it; false at once, no wait; neither is unavailable in the send's words, nothing sent, cost kept", async () => {
		const held = [agentTool(notify, undefined, { approval: true })];
		const holding = offer(
			flow(
				"Probe.sendHeld",
				(_, { waitFor }) =>
					Effect.gen(function* () {
						const answer = yield* ask(
							"a",
							scriptedModel([
								{ tool: { name: "notify", input: { to: "cy" } } },
							]),
							{
								prompt: "p",
								tools: held,
								request: () =>
									Effect.succeed({
										for: "user:eve",
										may: ["user:eve" as const],
										notify: ["user:eve" as const],
										why: "mail cy",
									}),
							},
						);
						if (answer.type !== "tool_requested") return answer;
						yield* waitFor(REQUEST_WAIT);
						return yield* runGranted("a", answer.request, {
							key: "run",
							tools: held,
						});
					}),
				{
					version: "1",
					input: Schema.Struct({}),
					waits: {
						[REQUEST_WAIT]: {
							answer: "flow",
							payload: Schema.Struct({
								request: Schema.String,
								granted: Schema.Boolean,
							}),
						},
					},
				},
			),
			held,
		);
		const granting = service({
			name: "grant",
			description: "Grants a request put to the signed-in person.",
			input: Schema.Struct({ request: Schema.String }),
			run: ({ request }) => answerRequest(request, { granted: true }),
		});
		reset();
		const heldStore = memoryStore();
		const heldId = "Probe.sendHeld:1";
		const runHeld = () =>
			Effect.runPromise(
				Effect.exit(
					runFlow(holding, {
						store: heldStore,
						id: heldId,
						input: {},
						worker: "w",
						by: "user:eve",
					}),
				),
			);
		expect(Exit.isFailure(await runHeld())).toBe(true);
		expect(sent).toEqual([]);
		await Effect.runPromise(
			runService(
				granting,
				{ request: requestAt(heldId, "a/notify") },
				{ source: "command", user: { id: "eve" } },
				heldStore,
			),
		);
		const granted = await runHeld();
		expect(Exit.isSuccess(granted) && granted.value).toMatchObject({
			type: "tool_called",
			output: { to: "cy" },
		});
		expect(sent).toEqual(["cy"]);

		reset();
		const free = agentTool(notify, undefined, { approval: false });
		const freeStore = memoryStore();
		expect(
			await Effect.runPromise(
				runFlow(asking("Probe.sendFree", free, "dee"), {
					store: freeStore,
					id: "Probe.sendFree:1",
					input: {},
					worker: "w",
					by: "user:eve",
				}),
			),
		).toMatchObject({ type: "tool_called" });
		expect(
			(await Effect.runPromise(freeStore.load("Probe.sendFree:1"))).some(
				(fact) => fact.kind === "wait_started",
			),
		).toBe(false);
		expect(sent).toEqual(["dee"]);

		reset();
		const noneStore = memoryStore();
		const unmarked = bare(agentTool(notify, undefined, { approval: false }));
		await Effect.runPromise(
			runFlow(asking("Probe.sendBare", unmarked, "ada"), {
				store: noneStore,
				id: "Probe.sendBare:1",
				input: {},
				worker: "w",
				by: "user:eve",
			}),
		);
		expect(
			await completed(noneStore, "Probe.sendBare:1", "a/notify"),
		).toMatchObject({
			payload: {
				result: {
					type: "tool_unavailable",
					name: "notify",
					...words("notify"),
				},
				cost,
			},
		});
		expect(sent).toEqual([]);
	});

	it("a caught send writes nothing and never calls a double; runService and inStep each send once, and runService inside an unmarked tool's run sends nothing; a read is reached unmarked; no sends dies at the definition", async () => {
		reset();
		const store = memoryStore();
		const caught = bare(
			agentTool(notifyAndNote, undefined, { approval: false }),
		);
		const answer = await Effect.runPromise(
			replaceGateway(
				runFlow(asking("Probe.sendCaught", caught, "bob"), {
					store,
					id: "Probe.sendCaught:1",
					input: {},
					worker: "w",
					by: "user:eve",
				}),
				mail,
				(to: string) =>
					Effect.sync(() => {
						doubled.push(to);
						return { to };
					}),
			),
		);
		expect(answer).toMatchObject({
			type: "tool_unavailable",
			...words("notifyAndNote"),
		});
		expect(await count(store, noteOf("bob"))).toBe(0);
		expect(sent).toEqual([]);
		expect(doubled).toEqual([]);
		expect(
			await completed(store, "Probe.sendCaught:1", "a/notifyAndNote"),
		).toMatchObject({ payload: { cost } });

		reset();
		const outside = memoryStore();
		await Effect.runPromise(
			runService(
				notify,
				{ to: "eli" },
				{ source: "trpc", address: AT, user: { id: "eve" } },
				outside,
			),
		);
		await Effect.runPromise(
			runFlow(
				flow("Probe.sendStep", () => step("s", inStep(notify, { to: "fay" })), {
					version: "1",
					input: Schema.Struct({}),
				}),
				{
					store: outside,
					id: "Probe.sendStep:1",
					input: {},
					worker: "w",
					by: "user:eve",
				},
			),
		);
		expect(sent).toEqual(["eli", "fay"]);

		reset();
		const own = tool({
			name: "own",
			description: "Runs notify itself.",
			input: Schema.Struct({ to: Schema.String }),
			run: ({ to }) =>
				Effect.flatMap(Effect.serviceOption(FlowContext), (context) =>
					Effect.result(
						runService(
							notify,
							{ to },
							{ source: "agent", user: undefined },
							Option.getOrThrow(context).store,
						),
					),
				),
		});
		expect(
			await Effect.runPromise(
				runFlow(asking("Probe.sendOwn", own, "gus"), {
					store: memoryStore(),
					id: "Probe.sendOwn:1",
					input: {},
					worker: "w",
					by: "user:eve",
				}),
			),
		).toMatchObject({
			type: "tool_called",
			output: { _tag: "Failure", failure: words("notify") },
		});
		expect(sent).toEqual([]);

		reset();
		const readStore = memoryStore();
		expect(
			await Effect.runPromise(
				runFlow(asking("Probe.sendRead", agentTool(look), "hal"), {
					store: readStore,
					id: "Probe.sendRead:1",
					input: {},
					worker: "w",
					by: "user:eve",
				}),
			),
		).toMatchObject({ type: "tool_called" });
		expect(read).toEqual(["hal"]);
		expect(sent).toEqual([]);

		const said = (options?: unknown): string => {
			try {
				const make = gateway as (
					fn: (id: string) => Effect.Effect<string>,
					options?: unknown,
				) => unknown;
				make((id) => Effect.succeed(id), options);
				return "made";
			} catch (error) {
				return error instanceof Error ? error.message : String(error);
			}
		};
		expect(said()).toContain(
			"gateway: its sends must be true or false, not undefined",
		);
		expect(said({ sends: "yes" })).toContain(
			'gateway: its sends must be true or false, not "yes"',
		);
	});
});

it("a run is given a long string of its input whole, and the string is cut in a refusal's reason and next, the run's own and a staged statement's at the commit", async () => {
	const long = "k".repeat(3_000);
	const cut = `${"k".repeat(120)}…`;
	const words = (id: string) => ({
		reason: `no key holds ${id}`,
		next: `list the keys, ${id} is none`,
		kind: "not found" as const,
	});
	const given: string[] = [];
	const revoking = service({
		name: "revoking",
		description: "Revokes a key, refusing here or at the commit.",
		input: Schema.Struct({ id: Schema.String, now: Schema.Boolean }),
		run: ({ id, now }) => {
			given.push(id);
			const { reason, next, kind } = words(id);
			return now
				? refuse(reason, next, kind)
				: stageStatement((sql) => sql`DELETE FROM keys`, { none: words(id) });
		},
	});
	const store: Store = {
		...memoryStore(),
		append: (_writes, options) =>
			Effect.fail(
				new StoreError({
					cause: new StatementRefused({
						refusal: options?.statements?.[0]?.none ?? words("unread"),
					}),
				}),
			),
	};
	for (const now of [true, false]) {
		const refused = await Effect.runPromise(
			Effect.flip(
				runService(
					revoking,
					{ id: long, now },
					{ source: "command", user: undefined },
					store,
				),
			),
		);
		expect(refused, String(now)).toEqual(words(cut));
	}
	expect(given).toEqual([long, long]);
});
