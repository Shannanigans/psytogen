import { Effect, type Scope } from "effect";
import { describe, expect, test } from "vitest";
import { FEED_START, readFeed } from "../../src/feed.js";
import {
	flow,
	type PostgresStore,
	postgresStore,
	ReactionInput,
	reactionsOf,
	rewind,
	runFeeder,
	runWorker,
	step,
} from "../../src/index.js";
import { withTestDatabase } from "../database.ts";

const TEST_MS = 30_000;

const sleep = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

const until = async (done: () => Promise<boolean> | boolean) => {
	const deadline = Date.now() + 15_000;
	while (!(await done())) {
		if (Date.now() > deadline) throw new Error("not settled in 15 s");
		await sleep(50);
	}
};

const onStore = (
	url: string,
	use: (store: PostgresStore) => Effect.Effect<void, unknown, Scope.Scope>,
) =>
	Effect.runPromise(
		Effect.scoped(
			Effect.gen(function* () {
				const store = yield* postgresStore(url);
				yield* store.setup;
				yield* use(store);
			}),
		),
	);

const read = (store: PostgresStore) =>
	store.sql<{
		id: string;
		state: string;
	}>`SELECT id, state FROM instances WHERE flow = 'Test.react' ORDER BY id`;

const rows = (store: PostgresStore) => Effect.runPromise(read(store));

const recorded = (store: PostgresStore, name: string) =>
	Effect.promise(() =>
		until(
			async () => (await Effect.runPromise(store.highest(`${name}/feed`))) > 0,
		),
	);

const message = (entityId: string) => ({
	entityId,
	facts: [
		{
			type: "message_received",
			name: "hello",
			from: "user:bob",
			payload: {},
		},
	],
});

describe("a reaction", () => {
	test(
		"starts its flow once a fact of its kinds, at <flow>:<entity>@<seq>, with the fact's place; a message only on a party's own inbox; a page handed again starts nothing",
		async () => {
			await withTestDatabase((url) =>
				onStore(url, (store) =>
					Effect.gen(function* () {
						const reacting = flow(
							"Test.react",
							(input) => step("note", Effect.succeed({ result: input })),
							{
								version: "1",
								input: ReactionInput,
								on: ["Placed", "message_received"],
								waits: { retry: { answer: "anyone" } },
							},
						);
						const readers = reactionsOf(store, [reacting]);
						yield* runFeeder(store, readers, { interval: "1 second" });
						yield* recorded(store, "Test.react");
						yield* Effect.forkScoped(
							runWorker({ store, worker: "test", flows: [reacting] }),
						);
						yield* store.append([
							{
								entityId: "P:1",
								facts: [{ type: "Placed" }, { type: "Placed" }],
							},
							{ entityId: "P:2", facts: [{ type: "Other" }] },
						]);
						yield* store.append([message("user:ada/inbox")]);
						yield* store.append([message("F:1/inbox")]);
						yield* Effect.promise(() =>
							until(
								async () =>
									(await rows(store)).filter((r) => r.state === "completed")
										.length === 3,
							),
						);
						expect(yield* read(store)).toEqual([
							{ id: "Test.react:P:1@1", state: "completed" },
							{ id: "Test.react:P:1@2", state: "completed" },
							{ id: "Test.react:user:ada/inbox@1", state: "completed" },
						]);
						const [started] = yield* store.load("Test.react:P:1@2");
						expect(started?.payload).toMatchObject({
							flow: "Test.react",
							version: "1",
							input: { entityId: "P:1", seq: 2, kind: "Placed" },
						});
						expect(started?.payload).not.toHaveProperty("by");
						const facts = yield* store.load("P:1");
						const [reader] = readers;
						yield* reader?.take(store.sql, facts) ?? Effect.void;
						const starts = yield* store.sql<{
							n: number;
						}>`SELECT count(*)::int AS n FROM facts WHERE kind = 'flow_started' AND payload->>'flow' = 'Test.react'`;
						expect(starts[0]?.n).toBe(3);
					}),
				),
			);
		},
		TEST_MS,
	);

	test(
		"a fact whose flow fails is that flow's failed run, held as any, never the reader's: a later fact's flow starts and completes",
		async () => {
			await withTestDatabase((url) =>
				onStore(url, (store) =>
					Effect.gen(function* () {
						const reacting = flow(
							"Test.react",
							(input) =>
								step(
									"note",
									input.entityId === "P:bad"
										? Effect.fail(new Error("refused for good"))
										: Effect.succeed({ result: input.seq }),
									{ attempts: 1 },
								),
							{
								version: "1",
								input: ReactionInput,
								on: ["Placed"],
								waits: { retry: { answer: "anyone" } },
							},
						);
						yield* runFeeder(store, reactionsOf(store, [reacting]), {
							interval: "1 second",
						});
						yield* recorded(store, "Test.react");
						yield* Effect.forkScoped(
							runWorker({ store, worker: "test", flows: [reacting] }),
						);
						yield* store.append([
							{ entityId: "P:bad", facts: [{ type: "Placed" }] },
						]);
						yield* store.append([
							{ entityId: "P:good", facts: [{ type: "Placed" }] },
						]);
						yield* Effect.promise(() =>
							until(async () => {
								const now = await rows(store);
								return (
									now.some(
										(r) =>
											r.id === "Test.react:P:good@1" && r.state === "completed",
									) &&
									now.some(
										(r) => r.id === "Test.react:P:bad@1" && r.state === "held",
									)
								);
							}),
						);
						const kinds = (yield* store.load("Test.react:P:bad@1")).map(
							(fact) => fact.kind,
						);
						expect(kinds).toContain("run_failed");
						expect(kinds.at(-1)).toBe("flow_held");
					}),
				),
			);
		},
		TEST_MS,
	);

	test(
		"first fed, it records the horizon before it takes anything: no fact stored before starts a flow, every later one once, past a worker killed after its record and two starting it at once; renamed, it is new; a read model is handed every stored fact; its position rewound, it records the horizon again",
		async () => {
			await withTestDatabase((url) =>
				onStore(url, (store) =>
					Effect.gen(function* () {
						const reacting = (name: string) =>
							flow(
								name,
								(input) => step("note", Effect.succeed({ result: input })),
								{
									version: "1",
									input: ReactionInput,
									on: ["Placed"],
									waits: { retry: { answer: "anyone" } },
								},
							);
						const placed = (on: PostgresStore, entityId: string) =>
							on.append([{ entityId, facts: [{ type: "Placed" }] }]);
						const started = (name: string) =>
							store.sql<{
								id: string;
							}>`SELECT id FROM instances WHERE flow = ${name} ORDER BY id`.pipe(
								Effect.map((found) => found.map((row) => row.id)),
							);
						const flows = [reacting("Test.react"), reacting("Test.renamed")];
						yield* placed(store, "P:old");
						yield* placed(store, "P:old");
						const folded: string[] = [];
						const handed: string[] = [];
						const [first] = reactionsOf(store, flows);
						if (first === undefined) throw new Error("no reaction");
						yield* Effect.scoped(
							Effect.gen(function* () {
								yield* runFeeder(
									store,
									[
										{
											...first,
											take: (_sql, facts) => {
												for (const f of facts)
													handed.push(`${f.entityId}@${f.seq}`);
												return Effect.die(new Error("killed"));
											},
										},
										{
											name: "M.all",
											kinds: ["Placed"],
											from: "start",
											take: (_sql, facts) =>
												Effect.sync(() => {
													for (const f of facts)
														folded.push(`${f.entityId}@${f.seq}`);
												}),
										},
									],
									{ interval: "200 millis" },
								);
								yield* recorded(store, "Test.react");
								yield* placed(store, "P:new");
								yield* Effect.promise(() =>
									until(() => handed.includes("P:new@1")),
								);
							}),
						);
						expect(folded.slice(0, 2)).toEqual(["P:old@1", "P:old@2"]);
						expect(new Set(handed)).toEqual(new Set(["P:new@1"]));
						expect(yield* started("Test.react")).toEqual([]);
						let parked: (() => void) | undefined;
						const late: PostgresStore = {
							...store,
							append: (writes, options) =>
								writes[0]?.entityId === "Test.renamed/feed" &&
								parked === undefined
									? Effect.promise(
											() =>
												new Promise<void>((resume) => {
													parked = resume;
												}),
										).pipe(Effect.andThen(store.append(writes, options)))
									: store.append(writes, options),
						};
						yield* runFeeder(late, reactionsOf(late, flows), {
							interval: "200 millis",
						});
						yield* Effect.promise(() => until(() => parked !== undefined));
						yield* placed(store, "P:mid");
						const [mid] = yield* store.sql<{
							tx: string;
						}>`SELECT tx::text AS tx FROM facts WHERE entity_id = 'P:mid'`;
						if (mid === undefined) throw new Error("P:mid not stored");
						yield* Effect.promise(() =>
							until(
								async () =>
									BigInt(
										(await Effect.runPromise(readFeed(store, FEED_START, [])))
											.upTo.tx,
									) > BigInt(mid.tx),
							),
						);
						yield* runFeeder(store, reactionsOf(store, flows), {
							interval: "200 millis",
						});
						yield* recorded(store, "Test.renamed");
						parked?.();
						yield* placed(store, "P:new");
						yield* Effect.promise(() =>
							until(
								async () =>
									(await Effect.runPromise(started("Test.renamed"))).length ===
									1,
							),
						);
						yield* Effect.sleep("1 second");
						expect(yield* started("Test.react")).toEqual([
							"Test.react:P:mid@1",
							"Test.react:P:new@1",
							"Test.react:P:new@2",
						]);
						expect(yield* started("Test.renamed")).toEqual([
							"Test.renamed:P:new@2",
						]);
						expect(
							(yield* store.load("Test.renamed/feed")).map((f) => f.kind),
						).toEqual(["fed"]);
						const starts = yield* store.sql<{
							n: number;
						}>`SELECT count(*)::int AS n FROM facts WHERE kind = 'flow_started'`;
						expect(starts[0]?.n).toBe(4);
						yield* rewind(store, "Test.renamed/feed", 0);
						yield* runFeeder(store, reactionsOf(store, flows), {
							interval: "200 millis",
						});
						yield* placed(store, "P:last");
						yield* Effect.promise(() =>
							until(
								async () =>
									(await Effect.runPromise(started("Test.renamed"))).length >=
									2,
							),
						);
						yield* Effect.sleep("1 second");
						expect(yield* started("Test.renamed")).toEqual([
							"Test.renamed:P:last@1",
							"Test.renamed:P:new@2",
						]);
						expect(
							(yield* store.load("Test.renamed/feed")).map((f) => f.kind),
						).toEqual(["fed", "rewound", "fed"]);
					}),
				),
			);
		},
		TEST_MS,
	);
});
