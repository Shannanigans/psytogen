import { Deferred, Effect, Fiber, Option, Schedule, Schema } from "effect";
import { describe, expect, test } from "vitest";
import {
	endFlow,
	exclusive,
	flow,
	inboxOf,
	memoryStore,
	postgresStore,
	RETRY,
	runFlow,
	runWorker,
	type Store,
	signal,
	step,
	type WorkerEvent,
	waitFor,
} from "../../src/index.js";
import { ENDS } from "../../src/states.js";
import { withTestDatabase } from "../database.js";
import { sentBy } from "../fixtures/callers.js";

const NAME = "Probe.held";
const held = flow(NAME, () => step("call", Effect.succeed({ result: 1 })), {
	version: "1",
	input: Schema.Null,
	waits: { retry: { answer: "anyone" as const } },
});

const holdAt = (store: Store, id: string) =>
	store.append([
		{
			entityId: id,
			facts: [
				{ type: "flow_started", flow: NAME, input: null, version: "1" },
				{
					type: "flow_held",
					reason: "failures",
					failures: 5,
					error: "Boom {}",
					inbox: 0,
					worker: "w0",
				},
			],
			after: 0,
		},
	]);

const outcome = <A, E>(effect: Effect.Effect<A, E>) =>
	Effect.match(effect, {
		onSuccess: () => "landed",
		onFailure: (error) =>
			`refused ${(error as { _tag?: string })._tag ?? String(error)}`,
	});

const retry = (store: Store, id: string) =>
	outcome(signal(store, held, id, RETRY, {}).pipe(sentBy("ada")));

const end = (store: Store, id: string) =>
	outcome(endFlow(store, id, { reason: "stuck" }));

const after = (store: Store, id: string) =>
	Effect.gen(function* () {
		const journal = yield* store.load(id);
		const inbox = yield* store.load(inboxOf(id));
		const [row] = yield* store.rows([id]);
		return {
			row: row?.state,
			ended: journal.filter((fact) => fact.kind === "flow_failed").length,
			retries: inbox.filter((fact) => fact.payload.name === RETRY).length,
		};
	});

const gated = <S extends Store>(
	store: S,
	reads: { count: number; both: Deferred.Deferred<void> },
): S => ({
	...store,
	append: (writes, options) =>
		Effect.gen(function* () {
			reads.count += 1;
			if (reads.count === 2) yield* Deferred.succeed(reads.both, undefined);
			yield* Deferred.await(reads.both);
			return yield* store.append(writes, options);
		}),
});

describe("a hold's end and its resume, on Postgres", () => {
	test("in turn: a second retry is refused, and an end after a retry not yet taken lands, the retry left untaken", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const id = "Probe.held:in-turn";
						yield* holdAt(store, id);
						const first = yield* retry(store, id);
						const second = yield* retry(store, id);
						const ending = yield* end(store, id);
						expect({
							first,
							second,
							ending,
							...(yield* after(store, id)),
						}).toEqual({
							first: "landed",
							second: "refused NotAdmitted",
							ending: "landed",
							row: "ended",
							ended: 1,
							retries: 1,
						});
					}),
				),
			),
		);
	});

	test("at once: an end and a retry that both read the hold: the end lands, and the retry lands before it or not at all", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const id = "Probe.held:at-once";
						yield* holdAt(store, id);
						const both = yield* Deferred.make<void>();
						const reads = { count: 0, both };
						const racing = gated(store, reads);
						const [resumed, ending] = yield* Effect.all(
							[retry(racing, id), end(racing, id)],
							{ concurrency: 2 },
						);
						const state = yield* after(store, id);
						expect({ ending, ...state }).toEqual({
							ending: "landed",
							row: "ended",
							ended: 1,
							retries: resumed === "landed" ? 1 : 0,
						});
					}),
				),
			),
		);
	});

	test("at once: two retries that both read the hold, one lands", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const id = "Probe.held:two";
						yield* holdAt(store, id);
						const both = yield* Deferred.make<void>();
						const racing = gated(store, { count: 0, both });
						const answers = yield* Effect.all(
							[retry(racing, id), retry(racing, id)],
							{ concurrency: 2 },
						);
						expect({ answers, ...(yield* after(store, id)) }).toMatchObject({
							retries: 1,
						});
					}),
				),
			),
		);
	});

	test("an end and a retry on two pools of their own at once, many times: the end lands each time, and the retry before it or not at all", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const one = yield* postgresStore(url);
						yield* one.setup;
						const other = yield* postgresStore(url);
						for (let n = 0; n < 20; n += 1) {
							const id = `Probe.held:pools-${n}`;
							yield* holdAt(one, id);
							const [resumed, ending] = yield* Effect.all(
								[retry(one, id), end(other, id)],
								{ concurrency: 2 },
							);
							expect({ ending, ...(yield* after(one, id)) }).toEqual({
								ending: "landed",
								row: "ended",
								ended: 1,
								retries: resumed === "landed" ? 1 : 0,
							});
						}
					}),
				),
			),
		);
	});
});

const waiter = flow(
	"Probe.waits",
	() =>
		Effect.gen(function* () {
			yield* waitFor("go");
			yield* step(
				"work",
				Effect.as(Effect.sleep("20 millis"), { result: null }),
			);
		}),
	{
		version: "1",
		input: Schema.Struct({}),
		waits: { go: { answer: "anyone" as const } },
	},
);

const signalled = (store: Store, id: string) =>
	Effect.gen(function* () {
		yield* Effect.exit(runFlow(waiter, { store, id, input: {}, worker: "w0" }));
		yield* signal(store, waiter, id, "go", null).pipe(sentBy("ada"));
	});

const kindsOf = (store: Store, id: string) =>
	Effect.map(store.load(id), (facts) => facts.map((fact) => fact.kind));

describe("an end and the run of a waiting flow, on Postgres", () => {
	test("while a worker holds the flow's lock the end is refused, nothing written, and once it is free the end lands", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const id = "Probe.waits:locked";
						yield* signalled(store, id);
						const before = yield* kindsOf(store, id);
						const refused = Option.getOrThrow(
							yield* exclusive(
								store.sql,
								id,
								Effect.flip(endFlow(store, id, { reason: "stuck" })),
							),
						);
						expect(refused).toMatchObject({
							_tag: "NotEnded",
							reason: "it is running now; next: end it again",
						});
						expect(yield* kindsOf(store, id)).toEqual(before);
						expect(yield* end(store, id)).toBe("landed");
						expect(yield* kindsOf(store, id)).toEqual([
							...before,
							"flow_failed",
						]);
					}),
				),
			),
		);
	});

	test("more ends at once than the store has connections each land, none waiting for another's", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url, { maxConnections: 2 });
						yield* store.setup;
						const ids = Array.from({ length: 6 }, (_, n) => `Probe.held:${n}`);
						yield* Effect.forEach(ids, (id) => holdAt(store, id));
						const ended = yield* Effect.forEach(ids, (id) => end(store, id), {
							concurrency: "unbounded",
						}).pipe(Effect.timeoutOption("10 seconds"));
						expect(Option.getOrUndefined(ended)).toEqual(
							ids.map(() => "landed"),
						);
					}),
				),
			),
		);
	});

	test("the end and a worker that picks the flow up on another pool at once, many times: one takes it and the other writes nothing", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const other = yield* postgresStore(url);
						const go = yield* Deferred.make<void>();
						const ids = Array.from(
							{ length: 20 },
							(_, n) => `Probe.waits:${n}`,
						);
						yield* Effect.forEach(ids, (id) => signalled(store, id));
						const told: Array<WorkerEvent> = [];
						const worker = yield* Effect.forkChild(
							runWorker({
								store: other,
								worker: "w1",
								flows: [waiter],
								interval: "50 millis",
								onEvent: (event) => {
									told.push(event);
									if (event.type === "flow-done") {
										Effect.runSync(Deferred.succeed(go, undefined));
									}
								},
							}),
						);
						yield* Deferred.await(go);
						for (const id of ids.toReversed()) {
							const ending = yield* end(store, id);
							yield* Effect.repeat(store.instance(id), {
								until: (row) => row?.due === undefined,
								schedule: Schedule.spaced("20 millis"),
							});
							const kinds = yield* kindsOf(store, id);
							expect(kinds.filter((kind) => Object.hasOwn(ENDS, kind))).toEqual(
								[ending === "landed" ? "flow_failed" : "flow_completed"],
							);
							expect(ENDS).toHaveProperty(String(kinds.at(-1)));
							expect(ending).toBeOneOf(["landed", "refused NotEnded"]);
						}
						yield* Fiber.interrupt(worker);
						expect(told.filter(({ type }) => type === "flow-failed")).toEqual(
							[],
						);
					}),
				),
			),
		);
	}, 30_000);
});

describe("a write of no facts with after fences its entity, alike on both stores", () => {
	const fences = (store: Store) =>
		Effect.gen(function* () {
			const loose = yield* Effect.forEach(
				[
					"user:ada/inbox",
					"Probe.held:1/thread",
					"Probe.held:1",
					"Probe.held:1/inbox",
				],
				(entityId) =>
					Effect.exit(store.append([{ entityId, facts: [], after: 0 }])).pipe(
						Effect.map((exit) => `${entityId} ${exit._tag}`),
					),
			);
			yield* store.append([
				{ entityId: "Order:1", facts: [{ type: "made" }], after: 0 },
			]);
			const fence = { entityId: "Order:1", facts: [], after: 1 };
			const write = {
				entityId: "Order:1",
				facts: [{ type: "noted" }],
				after: 1,
			};
			const own = yield* Effect.forEach(
				[
					[fence, write],
					[write, fence],
				],
				(writes) => outcome(store.append(writes)),
			);
			const stale = yield* outcome(
				store.append([{ entityId: "Order:1", facts: [], after: 0 }]),
			);
			const held = yield* outcome(
				store.append([{ entityId: "Order:1", facts: [], after: 1 }]),
			);
			return {
				loose,
				own,
				stale,
				held,
				facts: (yield* store.load("Order:1")).length,
			};
		});

	test("dies on an entity no instance's lock holds, fails StaleWrite past its after, its own append's writes counted, and lands nothing", async () => {
		const memory = await Effect.runPromise(fences(memoryStore()));
		expect(memory).toEqual({
			loose: [
				"user:ada/inbox Failure",
				"Probe.held:1/thread Failure",
				"Probe.held:1 Success",
				"Probe.held:1/inbox Success",
			],
			own: ["refused StaleWrite", "refused StaleWrite"],
			stale: "refused StaleWrite",
			held: "landed",
			facts: 1,
		});
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						expect(yield* fences(store)).toEqual(memory);
					}),
				),
			),
		);
	});
});
