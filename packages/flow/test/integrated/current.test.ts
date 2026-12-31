import { Duration, Effect, Schedule, Schema } from "effect";
import { expect, test } from "vitest";
import {
	continueAs,
	flow,
	inboxOf,
	migrate,
	migration,
	postgresStore,
	repository,
	runFlow,
	runService,
	runWorker,
	service,
	stageSignal,
	step,
	waitFor,
} from "../../src/index.js";
import { withTestDatabase } from "../database.js";
import { person } from "../fixtures/callers.js";

const same = migration();
const talk = (version: string, migrations = {}) =>
	flow(
		"Cur.talk",
		(input) =>
			Effect.gen(function* () {
				for (let n = input.heard ?? 0; ; n += 1) {
					const said = yield* waitFor("m");
					if (said === "bye") return n;
					if (n === 2) {
						return yield* step("close", continueAs({ heard: n + 1 }));
					}
				}
			}),
		{
			version,
			input: Schema.Struct({ heard: Schema.optional(Schema.Number) }),
			migrations,
			waits: { m: { answer: "anyone", payload: Schema.Unknown } },
		},
	);
const older = talk("1");
const newer = talk("2", { "1": same });

const staged = repository((id: string, payload: string, key: string) =>
	Effect.orDie(stageSignal(older, id, "m", payload, { key })),
);
const say = service({
	name: "say",
	description: "Says something to a talk.",
	input: Schema.Struct({
		id: Schema.String,
		payload: Schema.String,
		key: Schema.String,
	}),
	run: ({ id, payload, key }) => staged(id, payload, key),
});

test("signals sent through a service to the first id of twenty instances while each closes and is migrated beneath them: each lands once and one segment takes it, in order, none lost; the current segment is one read of its index among 100,000 rows", async () => {
	const ids = Array.from({ length: 20 }, (_, n) => `Cur.talk:${n}`);
	const words = ["a", "b", "c", "d", "e"];
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					const outside = yield* postgresStore(url);
					yield* store.setup;
					yield* Effect.forEach(ids, (id) =>
						Effect.exit(runFlow(older, { store, id, input: {}, worker: "w" })),
					);
					for (const [worker, of] of [
						["old", older],
						["new", newer],
					] as const) {
						yield* Effect.forkScoped(
							runWorker({
								store: yield* postgresStore(url),
								worker,
								flows: [of],
								interval: "10 millis",
							}),
						);
					}
					const saying = (said: ReadonlyArray<string>) =>
						Effect.forEach(
							ids,
							(id) =>
								Effect.forEach(said, (payload) =>
									runService(
										say,
										{ id, payload, key: payload },
										person("ada"),
										outside,
									).pipe(
										Effect.retry({
											while: (error) =>
												(error as { _tag?: string })._tag === "StaleWrite",
										}),
										Effect.andThen(Effect.sleep(Duration.millis(5))),
									),
								),
							{ concurrency: "unbounded" },
						);
					const crossing = Effect.forEach(
						ids,
						(id) =>
							migrate(outside, newer, id, { apply: true }).pipe(
								Effect.retry({
									schedule: Schedule.spaced("3 millis"),
								}),
								Effect.timeout("10 seconds"),
							),
						{ concurrency: "unbounded" },
					);
					const [, crossed] = yield* Effect.all([saying(words), crossing], {
						concurrency: "unbounded",
					});
					yield* saying(["bye"]);
					expect(crossed.map(({ from, to }) => [from, to])).toEqual(
						ids.map(() => ["1", "2"]),
					);
					for (const id of ids) {
						yield* Effect.repeat(
							Effect.flatMap(store.current(id), (at) =>
								Effect.map(store.instance(at ?? id), (row) => row?.state),
							),
							{
								until: (state) => state === "completed",
								schedule: Schedule.spaced("20 millis"),
							},
						).pipe(Effect.timeout("10 seconds"));
						const inbox = yield* store.load(inboxOf(id));
						expect(inbox.map(({ payload }) => payload.payload)).toEqual([
							...words,
							"bye",
						]);
						const segments = yield* store.sql<{
							readonly id: string;
						}>`SELECT id FROM instances WHERE thread = ${id} ORDER BY segment`;
						expect(segments).toHaveLength(3);
						const taken = yield* Effect.forEach(segments, (segment) =>
							Effect.map(store.load(segment.id), (facts) =>
								facts.flatMap(({ kind, payload }) =>
									kind === "wait_ended" ? [payload.signal] : [],
								),
							),
						);
						expect(taken.flat()).toEqual(inbox.map(({ seq }) => seq));
					}
					yield* store.sql`INSERT INTO instances
						SELECT (jsonb_populate_record(i, jsonb_build_object(
							'id', 'Cur.many:' || n, 'thread', 'Cur.many:' || n))).*
						FROM instances i, generate_series(1, 100000) AS n
						WHERE i.id = ${ids[0] ?? ""}`;
					yield* store.sql`ANALYZE instances`;
					const plan = yield* store.sql<{
						readonly "QUERY PLAN": string;
					}>`EXPLAIN SELECT id FROM instances WHERE thread = ${ids[0] ?? ""}
						ORDER BY segment DESC LIMIT 1`;
					expect(plan.map((row) => row["QUERY PLAN"]).join("\n")).toMatch(
						/^Limit[^\n]*\n\s*->\s+Index Scan Backward using instances_thread/,
					);
				}),
			),
		),
	);
}, 40_000);
