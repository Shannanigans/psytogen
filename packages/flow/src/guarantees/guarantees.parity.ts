import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Effect, type Result, Schema } from "effect";
import { afterAll, expect, test } from "vitest";
import { sentBy } from "../../test/fixtures/callers.ts";
import * as F from "../index.js";

type Verdict = "PASS" | "PART" | "FAIL";

interface Computed {
	readonly verdict: Verdict;
	readonly reason?: string | undefined;
}

interface Case {
	readonly code: string;
	readonly source: string;
	/** As Temporal's documentation holds it, word for word. */
	readonly sentence: string;
	readonly run: () => Effect.Effect<Computed, unknown, F.Caller>;
}

interface Entry {
	readonly code: string;
	readonly verdict: string;
	readonly reason?: string;
}

const W: F.FlowOptions<{ readonly [field: string]: unknown }> = {
	version: "1",
	input: Schema.Record(Schema.String, Schema.Unknown),
	waits: {
		msg: { answer: "anyone", payload: Schema.Unknown },
		retry: { answer: "anyone" },
	},
};

const holds = (held: boolean): Computed => ({
	verdict: held ? "PASS" : "FAIL",
});

const partly = (held: boolean, whole: boolean, reason: string): Computed =>
	!held
		? { verdict: "FAIL" }
		: whole
			? { verdict: "PASS" }
			: { verdict: "PART", reason };

const failedWith = (
	result: Result.Result<unknown, { readonly _tag: string }>,
): string | undefined =>
	result._tag === "Failure" ? result.failure._tag : undefined;

const count = (facts: ReadonlyArray<F.Fact>, kind: string): number =>
	facts.filter((fact) => fact.kind === kind).length;

const completed = (facts: ReadonlyArray<F.Fact>, name: string): boolean =>
	facts.some(
		(fact) => fact.kind === "step_completed" && fact.payload.step === name,
	);

const g1 = () =>
	Effect.gen(function* () {
		const store = F.memoryStore();
		let aEntered = 0;
		const definition = (die: boolean) =>
			F.flow(
				"G.one",
				() =>
					Effect.gen(function* () {
						yield* F.step(
							"a",
							Effect.sync(() => {
								aEntered += 1;
								return { result: 1 };
							}),
						);
						yield* F.step(
							"b",
							Effect.suspend(
								(): Effect.Effect<F.StepAnswer<number>> =>
									die
										? Effect.die(new Error("killed"))
										: Effect.succeed({ result: 2 }),
							),
						);
						return "done";
					}),
				W,
			);
		yield* F.startFlow(store, {
			flow: definition(true),
			id: "g1",
			input: {},
		});
		yield* Effect.exit(
			F.runFlow(definition(true), {
				store,
				id: "g1",
				input: {},
				worker: "w0",
			}),
		);
		const end = yield* Effect.result(
			F.runFlow(definition(false), {
				store,
				id: "g1",
				input: {},
				worker: "w1",
			}),
		);
		const bCommitted = (yield* store.load("g1")).filter(
			(fact) => fact.kind === "step_completed" && fact.payload.step === "b",
		).length;
		return holds(end._tag === "Success" && aEntered === 1 && bCommitted === 1);
	});

const g2 = () =>
	Effect.gen(function* () {
		const store = F.memoryStore();
		const definition = F.flow("G.two", () => F.waitFor("msg"), W);
		yield* F.startFlow(store, {
			flow: definition,
			id: "g2",
			input: {},
		});
		const first = yield* Effect.result(
			F.runFlow(definition, { store, id: "g2", input: {}, worker: "w0" }),
		);
		yield* F.signal(store, definition, "g2", "msg", { ok: true });
		const end = yield* Effect.result(
			F.runFlow(definition, { store, id: "g2", input: {}, worker: "w1" }),
		);
		return holds(
			first._tag === "Failure" &&
				first.failure._tag === "Waiting" &&
				first.failure.name === "msg" &&
				end._tag === "Success",
		);
	});

const g3 = () =>
	Effect.gen(function* () {
		let t = 1_000_000;
		const store = F.memoryStore({ clock: () => t });
		const definition = F.flow(
			"G.three",
			() =>
				Effect.gen(function* () {
					yield* F.wait("t", 200);
					return "woke";
				}),
			W,
		);
		yield* F.startFlow(store, {
			flow: definition,
			id: "g3",
			input: {},
		});
		const first = yield* Effect.result(
			F.runFlow(definition, {
				store,
				id: "g3",
				input: {},
				worker: "w0",
				interval: 50,
			}),
		);
		const before = yield* F.runnable(store, "g3");
		t += 250;
		const after = yield* F.runnable(store, "g3");
		const end = yield* Effect.result(
			F.runFlow(definition, {
				store,
				id: "g3",
				input: {},
				worker: "w1",
				interval: 50,
			}),
		);
		return holds(
			failedWith(first) === "Waiting" &&
				!before &&
				after &&
				end._tag === "Success" &&
				end.success === "woke",
		);
	});

const g4 = () =>
	Effect.gen(function* () {
		const store = F.memoryStore();
		const definition = F.flow(
			"G.four",
			() => F.waitFor<{ readonly early?: boolean }>("msg"),
			W,
		);
		yield* F.startFlow(store, {
			flow: definition,
			id: "g4",
			input: {},
		});
		yield* F.signal(store, definition, "g4", "msg", { early: true });
		const end = yield* Effect.result(
			F.runFlow(definition, { store, id: "g4", input: {}, worker: "w0" }),
		);
		return holds(end._tag === "Success" && end.success.early === true);
	});

const g5 = () =>
	Effect.gen(function* () {
		const store = F.memoryStore();
		const definition = F.flow("G.five", () => F.waitFor("msg"), W);
		yield* F.startFlow(store, {
			flow: definition,
			id: "g5",
			input: {},
		});
		yield* F.signal(store, definition, "g5", "msg", { n: 1 });
		yield* F.runFlow(definition, { store, id: "g5", input: {}, worker: "w0" });
		const late = yield* Effect.result(
			F.signal(store, definition, "g5", "msg", { n: 2 }),
		);
		const inbox = yield* store.load(F.inboxOf("g5"));
		return holds(failedWith(late) === "FlowEnded" && inbox.length === 1);
	});

const g6a = () =>
	Effect.gen(function* () {
		const store = F.memoryStore();
		const at = (version: string) =>
			F.flow("G.six", () => F.waitFor("msg"), {
				...W,
				version,
				input: Schema.Struct({}),
			});
		yield* F.startFlow(store, {
			flow: at("1"),
			id: "g6a",
			input: {},
		});
		yield* Effect.result(
			F.runFlow(at("1"), { store, id: "g6a", input: {}, worker: "w0" }),
		);
		yield* F.signal(store, at("1"), "g6a", "msg", {});
		const other = yield* Effect.result(
			F.runFlow(at("2"), { store, id: "g6a", input: {}, worker: "w1" }),
		);
		return holds(failedWith(other) === "VersionDiffers");
	});

const g6b = () =>
	Effect.gen(function* () {
		const store = F.memoryStore();
		const at = (version: string) =>
			F.offer(
				F.flow("G.sixb", () => F.waitFor("msg"), {
					...W,
					version,
					input: Schema.Struct({}),
				}),
				[],
			);
		yield* Effect.result(
			F.runFlow(at("1"), { store, id: "g6b", input: {}, worker: "w0" }),
		);
		const started = (yield* store.load("g6b")).find(
			(fact) => fact.kind === "flow_started",
		);
		yield* F.signal(store, at("1"), "g6b", "msg", {});
		const other = yield* Effect.result(
			F.runFlow(at("2"), { store, id: "g6b", input: {}, worker: "w1" }),
		);
		return holds(
			started?.payload.version === "1" &&
				failedWith(other) === "VersionDiffers",
		);
	});

const g7 = () =>
	Effect.gen(function* () {
		const store = F.memoryStore();
		const definition = F.flow(
			"G.seven",
			() =>
				Effect.gen(function* () {
					const first = yield* F.waitFor("msg");
					const second = yield* F.waitFor("msg");
					return [first, second];
				}),
			W,
		);
		const request = { request: "r-1", n: 1 };
		yield* F.startFlow(store, {
			flow: definition,
			id: "g7",
			input: {},
		});
		const sent = yield* F.signal(store, definition, "g7", "msg", request, {
			key: "r-1",
		});
		const retried = yield* F.signal(store, definition, "g7", "msg", request, {
			key: "r-1",
		});
		const run = yield* Effect.result(
			F.runFlow(definition, { store, id: "g7", input: {}, worker: "w0" }),
		);
		const inbox = yield* store.load(F.inboxOf("g7"));
		return holds(
			inbox.length === 1 &&
				retried.seq === sent.seq &&
				failedWith(run) === "Waiting",
		);
	});

const g8 = () =>
	Effect.gen(function* () {
		const waits: F.FlowOptions<{ readonly [field: string]: unknown }> = {
			version: "1",
			input: Schema.Record(Schema.String, Schema.Unknown),
			waits: {
				msg: { answer: "anyone", payload: Schema.Unknown },
				cancel: { answer: "anyone", payload: Schema.Unknown },
				retry: { answer: "anyone" },
			},
		};
		const body = (name: string, or: ReadonlyArray<string>) =>
			F.flow(
				name,
				() =>
					Effect.gen(function* () {
						const ended = yield* F.waitFor("msg", { or });
						if ("took" in ended && ended.took === "cancel") {
							yield* F.step("cleanup", Effect.succeed({ result: "released" }));
							return "cancelled";
						}
						return "answered";
					}),
				waits,
			);
		const storeA = F.memoryStore();
		const a = body("G.eightA", ["cancel"]);
		yield* F.startFlow(storeA, {
			flow: a,
			id: "g8a",
			input: {},
		});
		yield* Effect.result(
			F.runFlow(a, { store: storeA, id: "g8a", input: {}, worker: "w0" }),
		);
		yield* F.signal(storeA, a, "g8a", "cancel", {});
		const reached = yield* F.runnable(storeA, "g8a");
		const endA = yield* Effect.result(
			F.runFlow(a, { store: storeA, id: "g8a", input: {}, worker: "w0" }),
		);
		const journalA = yield* storeA.load("g8a");
		const tookCancel = journalA.some(
			(fact) => fact.kind === "wait_ended" && fact.payload.took === "cancel",
		);
		const storeB = F.memoryStore();
		const b = body("G.eightB", []);
		yield* F.startFlow(storeB, {
			flow: b,
			id: "g8b",
			input: {},
		});
		yield* Effect.result(
			F.runFlow(b, { store: storeB, id: "g8b", input: {}, worker: "w0" }),
		);
		yield* F.signal(storeB, b, "g8b", "cancel", {});
		const elsewhere = yield* F.runnable(storeB, "g8b");
		const endB = yield* Effect.result(
			F.runFlow(b, { store: storeB, id: "g8b", input: {}, worker: "w0" }),
		);
		return holds(
			reached &&
				endA._tag === "Success" &&
				endA.success === "cancelled" &&
				tookCancel &&
				completed(journalA, "cleanup") &&
				!elsewhere &&
				failedWith(endB) === "Waiting",
		);
	});

const g9 = () =>
	Effect.gen(function* () {
		const definition = F.flow("G.nine", () => F.waitFor("msg"), W);
		const stopped = (held: boolean) =>
			Effect.gen(function* () {
				const store = F.memoryStore();
				const run = F.runFlow(definition, {
					store,
					id: "g9",
					input: {},
					worker: "w0",
				});
				yield* Effect.result(run);
				if (held) {
					yield* store.append([
						{
							entityId: "g9",
							facts: [
								{
									type: "flow_held",
									reason: "failures",
									failures: 5,
									error: "x",
									inbox: 0,
									worker: "w0",
								},
							],
						},
					]);
				}
				const ended = yield* Effect.result(
					F.endFlow(store, "g9", { by: "user:parity", reason: "stopped" }),
				);
				const before = (yield* store.load("g9")).length;
				const ran = yield* Effect.result(run);
				const after = (yield* store.load("g9")).length;
				const replayed = yield* F.replay(definition, { store, id: "g9" });
				return (
					ended._tag === "Success" &&
					failedWith(ran) === "FlowFailed" &&
					before === after &&
					replayed.divergence === undefined
				);
			});
		const store = F.memoryStore();
		let wentOn = false;
		const midway = yield* Effect.result(
			F.runFlow(
				F.flow(
					"G.nineB",
					() =>
						F.step(
							"send",
							F.endFlow(store, "g9b", { reason: "stopped" }).pipe(
								Effect.map(() => {
									wentOn = true;
									return { result: null };
								}),
							),
						),
					W,
				),
				{ store, id: "g9b", input: {}, worker: "w0" },
			),
		);
		return partly(
			(yield* stopped(false)) &&
				(yield* stopped(true)) &&
				failedWith(midway) === "StaleWrite" &&
				(yield* store.load("g9b")).at(-1)?.kind === "flow_failed",
			!wentOn,
			"a step under way is not stopped: on Postgres the end is refused until the worker's run stops (endFlow), and with no lock the step goes on, its answer refused",
		);
	});

const g10 = () =>
	Effect.gen(function* () {
		const base = F.memoryStore();
		const appends: Array<ReadonlyArray<string>> = [];
		const store: F.Store = {
			...base,
			append: (writes, options) => {
				appends.push(
					writes.map(
						(write) =>
							`${write.entityId}:${write.facts.map((fact) => fact.type).join("+")}`,
					),
				);
				return base.append(writes, options);
			},
		};
		const definition = F.flow(
			"G.ten",
			(input: { readonly summary?: ReadonlyArray<unknown> }) =>
				Effect.gen(function* () {
					const said: Array<unknown> = [];
					for (let turn = 0; turn < 3; turn++) {
						said.push(yield* F.waitFor("msg"));
					}
					if (input.summary !== undefined) {
						return { summary: input.summary, said };
					}
					const next = yield* F.step("close", F.continueAs({ summary: said }));
					return { continued: next };
				}),
			W,
		);
		yield* F.startFlow(store, {
			flow: definition,
			id: "g10",
			input: {},
		});
		for (let turn = 1; turn <= 3; turn++) {
			yield* Effect.result(
				F.runFlow(definition, { store, id: "g10", input: {}, worker: "w0" }),
			);
			yield* F.signal(store, definition, "g10", "msg", { turn });
		}
		yield* F.runFlow(definition, { store, id: "g10", input: {}, worker: "w0" });
		const atClose = yield* store.load("g10");
		const holder = yield* F.holderOf(store, "g10");
		const sent = yield* F.signal(store, definition, "g10", "msg", { turn: 4 });
		yield* Effect.result(
			F.runFlow(definition, { store, id: holder, input: {}, worker: "w0" }),
		);
		const next = yield* store.load(holder);
		const after = yield* store.load("g10");
		const closes = appends.filter((append) =>
			append.some((write) => write.endsWith(":flow_closed")),
		);
		return holds(
			isDeepStrictEqual(closes, [
				["g10#2:flow_started", "g10:step_completed", "g10:flow_closed"],
			]) &&
				holder === "g10#2" &&
				next.some(
					(fact) =>
						fact.kind === "wait_ended" && fact.payload.signal === sent.seq,
				) &&
				isDeepStrictEqual(after, atClose) &&
				after.at(-1)?.kind === "flow_closed" &&
				isDeepStrictEqual(next[0]?.payload.input, {
					summary: [{ turn: 1 }, { turn: 2 }, { turn: 3 }],
				}),
		);
	});

const g11 = () =>
	Effect.gen(function* () {
		const store = F.memoryStore();
		const child = F.flow(
			"G.child",
			(input) =>
				Effect.gen(function* () {
					yield* F.step(
						"report",
						Effect.gen(function* () {
							yield* Effect.orDie(
								F.reportTo(
									{ name: "G.parent", waits: W.waits ?? {} },
									String(input.parent),
									"msg",
									{ from: "child", v: 42 },
								),
							);
							return { result: 1 };
						}),
					);
					return "reported";
				}),
			W,
		);
		const parent = F.flow(
			"G.parent",
			() =>
				Effect.gen(function* () {
					yield* F.step(
						"spawn",
						Effect.gen(function* () {
							yield* F.started(child, "G.child:1", { parent: "g11" });
							return { result: "G.child:1" };
						}),
					);
					return yield* F.waitFor<{ readonly v?: number }>("msg");
				}),
			W,
		);
		yield* F.startFlow(store, {
			flow: parent,
			id: "g11",
			input: {},
		});
		yield* Effect.result(
			F.runFlow(parent, { store, id: "g11", input: {}, worker: "w0" }),
		);
		yield* F.runFlow(child, {
			store,
			id: "G.child:1",
			input: { parent: "g11" },
			worker: "w0",
		});
		const end = yield* Effect.result(
			F.runFlow(parent, { store, id: "g11", input: {}, worker: "w0" }),
		);
		return holds(end._tag === "Success" && end.success.v === 42);
	});

const g12 = () =>
	Effect.gen(function* () {
		const store = F.memoryStore();
		const definition = (name: "a" | "b") =>
			F.flow(
				"G.twelve",
				() =>
					Effect.gen(function* () {
						yield* F.step(name, Effect.succeed({ result: 1 }));
						return "x";
					}),
				W,
			);
		yield* F.runFlow(definition("a"), {
			store,
			id: "g12",
			input: {},
			worker: "w0",
		});
		const same = yield* F.replay(definition("a"), { store, id: "g12" });
		const changed = yield* F.replay(definition("b"), { store, id: "g12" });
		return holds(
			same.divergence === undefined && changed.divergence !== undefined,
		);
	});

const g13 = () =>
	Effect.gen(function* () {
		const store = F.memoryStore();
		let tries = 0;
		const definition = F.flow(
			"G.thirteen",
			() =>
				F.step(
					"fetch",
					Effect.suspend((): Effect.Effect<F.StepAnswer<number>, Error> => {
						tries += 1;
						return tries < 3
							? Effect.fail(new Error("flaky"))
							: Effect.succeed({ result: tries });
					}),
					{ attempts: 3 },
				),
			W,
		);
		const end = yield* Effect.result(
			F.runFlow(definition, { store, id: "g13", input: {}, worker: "w0" }),
		);
		const attempted = count(yield* store.load("g13"), "step_attempted");
		return holds(end._tag === "Success" && attempted === 2);
	});

const g14 = () =>
	Effect.gen(function* () {
		let t = 1_000_000;
		const store = F.memoryStore({ clock: () => t });
		const body = F.flow(
			"G.fourteen",
			() =>
				Effect.gen(function* () {
					const ended = yield* F.waitFor("msg", { within: 200 });
					return "timedOut" in ended ? "timed out" : "answered";
				}),
			W,
		);
		const runs = (id: string) =>
			Effect.result(
				F.runFlow(body, { store, id, input: {}, worker: "w0", interval: 50 }),
			);
		yield* F.startFlow(store, {
			flow: body,
			id: "g14",
			input: {},
		});
		const first = yield* runs("g14");
		const before = yield* F.runnable(store, "g14");
		t += 250;
		const after = yield* F.runnable(store, "g14");
		const end = yield* runs("g14");
		const inbox = yield* store.load(F.inboxOf("g14"));
		yield* F.startFlow(store, {
			flow: body,
			id: "g14f",
			input: {},
		});
		yield* runs("g14f");
		yield* F.signal(store, body, "g14f", "msg", { timedOut: true }).pipe(
			sentBy("u-7"),
		);
		const forged = yield* runs("g14f");
		return holds(
			failedWith(first) === "Waiting" &&
				!before &&
				after &&
				end._tag === "Success" &&
				end.success === "timed out" &&
				inbox.length === 0 &&
				forged._tag === "Success" &&
				forged.success === "answered",
		);
	});

const CASES: ReadonlyArray<Case> = [
	{
		code: "G1",
		source: "Temporal's positioning: durable execution",
		sentence:
			"Durable Execution runs your code to completion across crashes and outages",
		run: g1,
	},
	{
		code: "G2",
		source: "Temporal: a waiting workflow holds no compute",
		sentence: "while waiting, the agent consumes no compute resources",
		run: g2,
	},
	{
		code: "G3",
		source: "Temporal: timers on human-in-the-loop steps",
		sentence:
			"Time limits placed on human-in-the-loop steps survive any execution disruptions",
		run: g3,
	},
	{
		code: "G4",
		source: "Temporal: signals buffered before the workflow starts",
		sentence:
			"Signals sent to a delayed Workflow are buffered but the Workflow code has not started",
		run: g4,
	},
	{
		code: "G5",
		source: "Temporal: a signal to a completed workflow",
		sentence: 'they will get a "workflow execution already completed" error',
		run: g5,
	},
	{
		code: "G6a",
		source: "Temporal's worker versioning: a pinned workflow",
		sentence:
			"A Pinned Workflow is guaranteed to complete on a single Worker Deployment Version",
		run: g6a,
	},
	{
		code: "G6b",
		source:
			"Temporal's worker versioning: a pinned workflow, for a flow that offers tools",
		sentence:
			"A Pinned Workflow is guaranteed to complete on a single Worker Deployment Version",
		run: g6b,
	},
	{
		code: "G7",
		source: "Temporal: updates deduplicated by their id",
		sentence:
			"the Server deduplicates retried Updates automatically by Update ID, so a retry does not run the handler twice",
		run: g7,
	},
	{
		code: "G8",
		source: "Temporal: cancellation",
		sentence:
			"Cancellation allows cleanup logic to run before the Workflow completes",
		run: g8,
	},
	{
		code: "G9",
		source: "Temporal: termination",
		sentence: "Termination stops the Workflow immediately with no cleanup",
		run: g9,
	},
	{
		code: "G10",
		source: "Temporal: continue-as-new",
		sentence:
			"The new Workflow Execution has the same Workflow Id, but a different Run Id, and has its own Event History",
		run: g10,
	},
	{
		code: "G11",
		source: "Temporal: child workflows",
		sentence:
			"A Workflow Execution can be both a Parent and a Child Workflow Execution because any Workflow can spawn another Workflow",
		run: g11,
	},
	{
		code: "G12",
		source: "Temporal's worker versioning: replay safety",
		sentence:
			"Workflow state is replay safe, so history survives Worker restarts within a run",
		run: g12,
	},
	{
		code: "G13",
		source: "a customer's reason on Temporal's pages: retries",
		sentence:
			"Retries, durable state, multi-day timers, deployment safety, partial failure, concurrency, and side-effect safety",
		run: g13,
	},
	{
		code: "G14",
		source: "Temporal's TypeScript SDK: condition with a timeout",
		sentence:
			"`condition()` takes a predicate and a timeout, returning `false` on timeout",
		run: g14,
	},
];

const codeOf = (entry: unknown): string =>
	typeof entry === "object" && entry !== null && "code" in entry
		? String(entry.code)
		: "an entry with no code";

const committedEntries = (
	path: string,
	codes: ReadonlyArray<string>,
): ReadonlyMap<string, Entry> => {
	if (!existsSync(path)) {
		throw new Error(
			`guarantees.json, the committed result, is missing beside this file (${path}); next: write it by hand, one entry per case in this file's order: its "code", its "verdict" and a PART's "reason"`,
		);
	}
	const read: unknown = JSON.parse(readFileSync(path, "utf8"));
	const listed: ReadonlyArray<unknown> =
		typeof read === "object" &&
		read !== null &&
		"guarantees" in read &&
		Array.isArray(read.guarantees)
			? read.guarantees
			: [];
	const held = listed.map(codeOf);
	const problems = [
		...codes
			.filter((code) => !held.includes(code))
			.map((code) => `${code} has no entry`),
		...held
			.filter((code) => !codes.includes(code))
			.map((code) => `${code} is no case of this file`),
		...[...new Set(held)]
			.filter((code) => held.indexOf(code) !== held.lastIndexOf(code))
			.map((code) => `${code} has more than one entry`),
	];
	if (problems.length === 0) {
		const at = held.findIndex((code, index) => code !== codes[index]);
		if (at !== -1) {
			problems.push(
				`${held[at]} is out of order: entry ${at + 1} is ${codes[at]}'s`,
			);
		}
	}
	if (problems.length > 0) {
		throw new Error(
			`guarantees.json does not hold this file's ${codes.length} guarantees in order: ${problems.join("; ")}; next: one entry per case, in this file's order`,
		);
	}
	return new Map(listed.map((entry) => [codeOf(entry), entry as Entry]));
};

const committed = committedEntries(
	join(import.meta.dirname, "guarantees.json"),
	CASES.map((each) => each.code),
);
const computed: Array<Verdict> = [];

for (const each of CASES) {
	const entry = committed.get(each.code);
	test(`${each.code} ${entry?.verdict} · ${each.source}: "${each.sentence}"`, async () => {
		const { verdict, reason } = await Effect.runPromise(
			each.run().pipe(sentBy()),
		);
		computed.push(verdict);
		expect(
			{ code: each.code, verdict, reason },
			`guarantees.json's ${each.code} entry`,
		).toEqual(entry);
	});
}

afterAll(() => {
	const scored = (verdict: Verdict) =>
		computed.filter((each) => each === verdict).length;
	console.log(
		`score: PASS ${scored("PASS")}, PART ${scored("PART")}, FAIL ${scored("FAIL")} of ${computed.length}`,
	);
});
