import { Effect, Option, Schedule, Schema } from "effect";
import { expect, test } from "vitest";
import { readHistory } from "../../src/eval.js";
import { flow, replay, runFlow, signal, step, wait } from "../../src/flow.js";
import { inboxOf, userParty } from "../../src/id.js";
import { exclusive } from "../../src/lock.js";
import { migrate, migration } from "../../src/migration.js";
import { runWorker } from "../../src/runner.js";
import { actsOn } from "../../src/running.js";
import { type PostgresStore, postgresStore } from "../../src/store.js";
import { withTestDatabase } from "../database.js";
import { sentBy } from "../fixtures/callers.js";

const ID = "Snap.kept:1";
const NEXT = `${ID}#2`;

const kept = flow(
	"Snap.kept",
	(_, { waitFor }) =>
		Effect.gen(function* () {
			yield* step("a", Effect.succeed({ result: 1 }));
			const one = yield* waitFor("m");
			yield* wait("t", "2 seconds");
			const two = yield* waitFor("m");
			return [one, two];
		}),
	{
		version: "1",
		input: Schema.Struct({}),
		waits: { m: { answer: "anyone", payload: Schema.String } },
	},
);

const send = (store: PostgresStore, id: string, payload: string, key: string) =>
	Effect.result(
		signal(store, kept, id, "m", payload, { key }).pipe(sentBy("ada")),
	);

const state = (store: PostgresStore, id: string) =>
	Effect.map(store.rows([id]), ([row]) => row?.state);

test("a worker takes up a segment opened from a snapshot: its timer keeps its time, a key answers once across it", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					const until = (id: string, reached: string) =>
						Effect.raceFirst(
							runWorker({
								store,
								worker: "w",
								flows: [kept],
								interval: "50 millis",
								start: id === ID ? [{ flow: kept, id, input: {} }] : [],
							}),
							Effect.gen(function* () {
								for (;;) {
									const facts = yield* store.load(id);
									if (
										facts.some(
											({ kind, payload }) =>
												`${kind} ${String(payload.name)}` === reached,
										)
									) {
										return;
									}
									yield* Effect.sleep("20 millis");
								}
							}),
						).pipe(Effect.timeout("10 seconds"));
					yield* until(ID, "wait_started m");
					yield* send(store, ID, "one", "k1");
					yield* until(ID, "wait_started t");
					yield* migrate(
						store,
						{ ...kept, migrations: { "1": migration() } },
						ID,
						{ apply: true },
					).pipe(
						Effect.retry({
							times: 50,
							schedule: Schedule.spaced("20 millis"),
							while: (error) => error._tag === "NotMigrated",
						}),
					);
					expect(yield* state(store, ID)).toBe("closed");
					expect(yield* state(store, NEXT)).toBe("open");

					expect((yield* send(store, ID, "two", "k2"))._tag).toBe("Success");
					yield* send(store, NEXT, "one", "k1");
					yield* send(store, NEXT, "two", "k2");
					expect(
						(yield* store.load(inboxOf(ID))).map(({ payload }) => payload.key),
					).toEqual(["k1", "k2"]);

					yield* until(NEXT, "flow_completed undefined");
					const [timer] = (yield* store.load(ID)).filter(
						({ kind, payload }) =>
							kind === "wait_started" && payload.name === "t",
					);
					const facts = yield* store.load(NEXT);
					expect(facts.map(({ kind }) => kind)).toEqual([
						"flow_started",
						"wait_started",
						"wait_ended",
						"wait_started",
						"wait_ended",
						"flow_completed",
					]);
					expect(facts[1]?.payload.until).toBe(timer?.payload.until);
					expect(facts.at(-1)?.payload.result).toEqual(["one", "two"]);
					expect(yield* state(store, NEXT)).toBe("completed");
					expect(
						(yield* replay(kept, { store, id: NEXT })).divergence,
					).toBeUndefined();
					const history = yield* Effect.promise(() =>
						readHistory(url, NEXT, { limit: 100, whole: true }),
					);
					expect(
						JSON.parse(history as string).facts[0].payload.snapshot,
					).toEqual(facts[0]?.payload.snapshot);
				}),
			),
		),
	);
});

test("a migration is refused while the instance's lock is held, a dry one is not, and it is listed among the instance's acts", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					yield* Effect.flip(
						runFlow(kept, { store, id: ID, input: {}, worker: "w" }),
					);
					const by = userParty("ada");
					const moved = (apply: boolean) =>
						Effect.result(migrate(store, kept, ID, { apply, by }));
					const [dry, refused] = Option.getOrThrow(
						yield* exclusive(
							store.sql,
							ID,
							Effect.all([moved(false), moved(true)]),
						),
					);
					expect(dry).toMatchObject({ success: { live: "signal wait m" } });
					expect(refused).toMatchObject({
						failure: { reason: "it is running now; next: migrate it again" },
					});
					expect(yield* store.load(NEXT)).toEqual([]);

					expect(yield* moved(true)).toMatchObject({
						success: { applied: true },
					});
					expect(yield* actsOn(store, { id: ID, limit: 5 })).toMatchObject([
						{ kind: "flow_closed", payload: { to: NEXT, by } },
					]);
					expect(yield* state(store, ID)).toBe("closed");
				}),
			),
		),
	);
});

test("forty migrations at once on the store's own pool, two of each instance, beside a worker running steps on it: none waits for another's connection, and each instance crosses once", async () => {
	const older = flow(
		"Snap.many",
		(_, { waitFor }) =>
			Effect.gen(function* () {
				yield* step("a", Effect.succeed({ result: 1 }));
				return yield* waitFor("m");
			}),
		{
			version: "1",
			input: Schema.Struct({}),
			waits: { m: { answer: "anyone", payload: Schema.String } },
		},
	);
	const newer = {
		...older,
		version: "2",
		migrations: { "1": migration() },
	};
	const busy = flow(
		"Snap.busy",
		() =>
			Effect.forEach(
				["a", "b", "c", "d", "e"] as const,
				(name) =>
					step(name, Effect.as(Effect.sleep("20 millis"), { result: null })),
				{ discard: true },
			),
		{ version: "1", input: Schema.Struct({}) },
	);
	const ids = Array.from({ length: 20 }, (_, n) => `Snap.many:${n}`);
	const beside = Array.from({ length: 16 }, (_, n) => `Snap.busy:${n}`);
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					yield* Effect.forEach(ids, (id) =>
						Effect.exit(runFlow(older, { store, id, input: {}, worker: "w" })),
					);
					yield* Effect.forkScoped(
						runWorker({
							store,
							worker: "w",
							flows: [newer, busy],
							interval: "50 millis",
							start: beside.map((id) => ({
								flow: busy,
								id,
								input: {},
							})),
						}),
					);
					const reached = (id: string, wanted: string) =>
						Effect.repeat(state(store, id), {
							until: (seen) => seen === wanted,
							schedule: Schedule.spaced("20 millis"),
						});
					yield* Effect.raceAll(beside.map((id) => reached(id, "running")));
					const answers = yield* Effect.forEach(
						[...ids, ...ids],
						(id) => Effect.result(migrate(store, newer, id, { apply: true })),
						{ concurrency: "unbounded" },
					).pipe(Effect.timeoutOption("10 seconds"));
					expect(
						Option.getOrUndefined(answers)?.filter(
							({ _tag }) => _tag === "Success",
						),
					).toHaveLength(ids.length);
					yield* Effect.forEach(beside, (id) => reached(id, "completed")).pipe(
						Effect.timeout("10 seconds"),
					);
					for (const id of ids) {
						yield* reached(`${id}#2`, "waiting").pipe(
							Effect.timeout("10 seconds"),
						);
						expect(
							(yield* store.load(id)).filter(
								({ kind }) => kind === "flow_closed",
							),
						).toHaveLength(1);
						expect(
							(yield* store.load(`${id}#2`)).map(({ kind }) => kind),
						).toEqual(["flow_started", "wait_started"]);
						expect(yield* state(store, `${id}#3`)).toBeUndefined();
					}
				}),
			),
		),
	);
}, 40_000);
