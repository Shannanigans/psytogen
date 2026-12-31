import { Deferred, Effect, Fiber } from "effect";
import { expect, test } from "vitest";
import { inboxOf } from "../../src/id.js";
import {
	type Instance,
	rowOf,
	startsAFlow,
	type WrongRow,
} from "../../src/instances.js";
import { lifecycleOf, over } from "../../src/lifecycle.js";
import { memoryStore } from "../../src/memory.js";
import { dueFlows, type OpenFlow } from "../../src/runner.js";
import { statePage } from "../../src/running.js";
import {
	INSTANCES_LOCK,
	type PostgresStore,
	postgresStore,
	type Store,
	visible,
	type Write,
} from "../../src/store.js";
import { withTestDatabase } from "../database.ts";
import {
	FLOW,
	history,
	listsAreTheRows,
	rowsAreTheFold,
	type Written,
} from "../fixtures/histories.ts";

const HISTORIES = 40;
const LENGTH = 30;

const checked = (store: PostgresStore, written: Written, at: string) =>
	Effect.gen(function* () {
		const { now, due } = yield* rowsAreTheFold(store, written, at);
		const open: Array<OpenFlow> = [];
		for (const id of written.flows) {
			const journal = yield* store.load(id);
			const inbox = yield* store.load(inboxOf(id));
			const [held] = yield* store.sql<{
				readonly fold: unknown;
			}>`SELECT fold FROM instances WHERE id = ${id}`.pipe(Effect.orDie);
			expect(held?.fold, `${at}: ${id}`).toEqual(
				rowOf(id, journal, visible(journal), inbox).fold,
			);
			if (!over(lifecycleOf(visible(journal)))) open.push({ id, flow: FLOW });
		}
		const byId = (a: OpenFlow, b: OpenFlow) => a.id.localeCompare(b.id);
		const mine = <F extends OpenFlow>(flows: ReadonlyArray<F>) =>
			flows.filter((flow) => written.flows.has(flow.id)).sort(byId);
		open.sort(byId);
		expect(
			mine(
				(yield* statePage(store, { limit: 100_000 })).map(({ id, flow }) => ({
					id,
					flow,
				})),
			),
			at,
		).toEqual(open);
		expect(
			mine(yield* dueFlows(store, [{ name: FLOW, version: "1" }], now)).map(
				({ id }) => id,
			),
			at,
		).toEqual([...due].sort((a, b) => a.localeCompare(b)));
	});

test(`on Postgres, after every append and fork of ${HISTORIES} random histories of ${LENGTH}, each flow's row, its fold included, equals its journal and inbox folded whole, its due the rule's, no other entity has one, statePage lists exactly the flows not over and dueFlows exactly the flows the rule makes due; at each history's end each starter's list is exactly their current segments started from outside, newest first, paged alike`, async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					for (let seed = 1; seed <= HISTORIES; seed += 1) {
						const written = yield* history(store, seed, LENGTH, (each, at) =>
							checked(store, each, at),
						);
						yield* listsAreTheRows(store, written, `seed ${seed}, its end`);
					}
				}),
			),
		),
	);
}, 300_000);

const started = (flow: string, by: string, parent?: string) => ({
	type: "flow_started",
	flow,
	input: {},
	version: "1",
	by,
	...(parent === undefined ? {} : { parent }),
});

const listed = (store: Store) =>
	Effect.gen(function* () {
		const at = (entityId: string, fact: object, after = 0) =>
			store.append([{ entityId, after, facts: [fact as never] }]);
		const apart = Effect.promise(() => new Promise((r) => setTimeout(r, 5)));
		yield* at("L.f:q", started("L.f", "Q"));
		for (const id of ["L.f:p1", "L.f:p2", "L.f:tie"]) {
			yield* at(id, started("L.f", "user:P"));
			yield* apart;
		}
		for (const tag of ["Z", "a", "z", "\u00e9", "\uFF5E", "\u{1F600}", "0"]) {
			yield* store.fork("L.f:tie", 1, tag);
		}
		yield* at("L.f:p1~1", started("L.f", "user:P", "L.f:p1"));
		yield* at("L.o:p", started("L.o", "user:P"));
		yield* apart;
		yield* store.append([
			{
				entityId: "L.f:p2",
				after: 1,
				facts: [{ type: "flow_closed", to: "L.f:p2#2", worker: "w" }],
			},
			{
				entityId: "L.f:p2#2",
				after: 0,
				facts: [started("L.f", "user:P") as never],
			},
		]);
		yield* apart;
		yield* at("L.fx:1", started("L.f", "user:P"));
		yield* at("agent:p", started("L.f", "user:P"));
		yield* apart;
		yield* store.append([
			{
				entityId: "agent:p",
				after: 1,
				facts: [{ type: "flow_closed", to: "agent:p#2", worker: "w" }],
			},
			{
				entityId: "agent:p#2",
				after: 0,
				facts: [started("L.f", "user:P") as never],
			},
		]);
		const page = (before: string | undefined, limit: number) =>
			Effect.map(
				store.instances({ flow: "L.f", by: "user:P", before, limit }),
				(rows) => rows.map((row: Instance) => row.id),
			);
		const walks: Array<ReadonlyArray<string>> = [];
		for (const limit of [1, 2, 3, 4]) {
			const walked: Array<string> = [];
			let before: string | undefined;
			for (;;) {
				const ids = yield* page(before, limit);
				walked.push(...ids);
				if (ids.length < limit) break;
				before = ids.at(-1);
			}
			walks.push(walked);
		}
		return {
			whole: yield* page(undefined, 50),
			walks,
			cursors: [
				yield* page("L.f:none", 50),
				yield* page("L.f:q", 50),
				yield* page("L.o:p", 50),
				yield* page("agent:p#2", 50),
				yield* page("agent:p", 50),
				yield* page("L.fx:1", 50),
			],
		};
	});

test("the list on the memory store and on Postgres alike: a person's own current segments started from outside, newest first, ties of one instant by the id's UTF-8 bytes, any page size walking the same rows; a before naming no row, another person's or another flow's, none; a thread begun elsewhere than the flow's id on an entity, an agent's at its party id among them, neither listed nor a before", async () => {
	const memory = await Effect.runPromise(listed(memoryStore()));
	expect(memory.whole).toEqual([
		"L.f:p2#2",
		"L.f:tie~\u{1F600}",
		"L.f:tie~\uFF5E",
		"L.f:tie~\u00e9",
		"L.f:tie~z",
		"L.f:tie~a",
		"L.f:tie~Z",
		"L.f:tie~0",
		"L.f:tie",
		"L.f:p1",
	]);
	expect(memory.walks).toEqual([1, 2, 3, 4].map(() => memory.whole));
	expect(memory.cursors).toEqual([[], [], [], [], [], []]);
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					expect(yield* listed(store)).toEqual(memory);
				}),
			),
		),
	);
});

const held = (store: Store, write: Write) =>
	Effect.gen(function* () {
		const kept = yield* Deferred.make<void>();
		const go = yield* Deferred.make<void>();
		const fiber = yield* Effect.forkChild(
			store.append([write], {
				inline: [
					() =>
						Deferred.succeed(kept, undefined).pipe(
							Effect.andThen(Deferred.await(go)),
						),
				],
			}),
		);
		yield* Deferred.await(kept);
		return { fiber, go };
	});

const doneOrWaiting = (
	store: PostgresStore,
	fiber: Fiber.Fiber<unknown, unknown>,
) =>
	Effect.gen(function* () {
		for (let read = 0; read < 10_000; read += 1) {
			if (fiber.pollUnsafe() !== undefined) return "done";
			const [waiting] = yield* store.sql<{
				readonly n: number;
			}>`SELECT count(*)::int4 AS n
				FROM pg_locks WHERE locktype = 'advisory' AND NOT granted
				AND classid::int8 = ${INSTANCES_LOCK}::int8`.pipe(Effect.orDie);
			if ((waiting?.n ?? 0) > 0) return "waiting";
		}
		return "neither";
	});

const START = {
	type: "flow_started",
	flow: FLOW,
	input: {},
	version: "1",
};
const SIGNAL = { type: "message_received", name: "a", payload: 1 };
const ENDED = { type: "flow_completed", result: null };

test("on Postgres, a start and a write on its inbox appended at once wait for each other, the second reading what the first wrote, whichever holds its transaction open first", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					for (const [id, first, second] of [
						[
							"S.f:1",
							{ entityId: "S.f:1", facts: [START], after: 0 },
							{ entityId: inboxOf("S.f:1"), facts: [SIGNAL] },
						],
						[
							"S.f:2",
							{ entityId: inboxOf("S.f:2"), facts: [SIGNAL] },
							{ entityId: "S.f:2", facts: [START], after: 0 },
						],
					] as const) {
						const { fiber, go } = yield* held(store, first);
						const other = yield* Effect.forkChild(store.append([second]));
						const seen = yield* doneOrWaiting(store, other);
						yield* Deferred.succeed(go, undefined);
						yield* Fiber.join(fiber);
						yield* Fiber.join(other);
						yield* checked(
							store,
							{ flows: new Set([id]), others: new Set() },
							id,
						);
						expect((yield* store.instance(id))?.inbox, id).toBe(1);
						expect(seen, id).toBe("waiting");
					}
				}),
			),
		),
	);
});

test("on Postgres, histories appended from several connections at once on the same flows, with signals sent to their inboxes as they start, leave each row equal to its journal folded whole, and the open lists exact", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					const seeds = [7, 7, 7, 8, 8];
					const signalled = new Set<string>();
					const signals = (seed: number) =>
						Effect.gen(function* () {
							for (let n = 1; n <= LENGTH; n += 1) {
								for (const id of [`H${seed}.f:${n}`, `H${seed}.f:${n}#2`]) {
									signalled.add(id);
									yield* store.append([
										{ entityId: inboxOf(id), facts: [SIGNAL] },
									]);
								}
							}
						});
					const ran = yield* Effect.all(
						[
							...seeds.map((seed) =>
								history(store, seed, LENGTH, () => Effect.void),
							),
							...[7, 8].map((seed) => Effect.as(signals(seed), undefined)),
						],
						{ concurrency: "unbounded" },
					);
					const ids = new Set(signalled);
					for (const written of ran) {
						for (const id of [
							...(written?.flows ?? []),
							...(written?.others ?? []),
						]) {
							ids.add(id);
						}
					}
					const settled: Written = { flows: new Set(), others: new Set() };
					for (const id of ids) {
						const journal = yield* store.load(id);
						(startsAFlow(journal) ? settled.flows : settled.others).add(id);
					}
					yield* checked(store, settled, "after every connection is done");
				}),
			),
		),
	);
}, 300_000);

const madeWrong = (store: PostgresStore, written: Written) =>
	Effect.gen(function* () {
		const { sql } = store;
		const ids = [...written.flows].sort();
		const edited = ids.filter((_, i) => i % 3 === 0);
		const deleted = ids.filter((_, i) => i % 3 === 1);
		yield* sql`UPDATE instances SET fold = jsonb_set(fold, '{failures}', '77'), due = NULL,
			state = 'open' WHERE id = ANY(${edited}::text[])`;
		yield* sql`DELETE FROM instances WHERE id = ANY(${deleted}::text[])`;
		yield* sql`INSERT INTO instances (id, flow, thread, segment, started_at, state, head, inbox, version, fold)
			SELECT 'Gone.f:1', flow, 'Gone.f:1', 1, started_at, state, head, inbox, version, fold
			FROM instances WHERE id = ${edited[0] as string}`;
		return new Map<string, string>([
			...edited.map((id) => [id, "differs"] as const),
			...deleted.map((id) => [id, "no-row"] as const),
			["Gone.f:1", "no-journal"],
		]);
	}).pipe(Effect.orDie);

const foundIn = (wrong: ReadonlyArray<WrongRow>) =>
	new Map(wrong.map(({ id, found }) => [id, found]));

test("on Postgres, refoldRows finds none wrong of random histories as the appends keep them; of rows edited, deleted and opened by no journal exactly those, whatever the page, nothing written until apply, each row then its journal's fold; a journal no row can be folded from is told and left", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					for (let seed = 1; seed <= 12; seed += 1) {
						const written = yield* history(
							store,
							seed,
							LENGTH,
							() => Effect.void,
						);
						const page = 1 + (seed % 7);
						const right = yield* store.refoldRows({ apply: false, page });
						expect(right.wrong, `seed ${seed}`).toEqual([]);
						const made = yield* madeWrong(store, written);
						for (const apply of [false, false, true]) {
							const { read, wrong } = yield* store.refoldRows({ apply, page });
							expect(read).toBe(right.read);
							expect(foundIn(wrong), `seed ${seed}`).toEqual(made);
						}
						yield* checked(store, written, `seed ${seed}, refolded`);
						expect(yield* store.instance("Gone.f:1")).toBeUndefined();
					}
					yield* store.sql`INSERT INTO facts (entity_id, seq, kind, payload, version)
						VALUES ('Old.f:1', 1, 'flow_started', '{"type":"flow_started","flow":"Old.f"}', 1)`;
					expect((yield* store.refoldRows({ apply: true })).wrong).toEqual([
						{
							found: "unreadable",
							id: "Old.f:1",
							problem: expect.stringContaining("it states no version"),
						},
					]);
				}),
			),
		),
	);
}, 300_000);

test("on Postgres, a refold of a wrong row waits for an append under way on its journal or its inbox, and writes the fold of what that landed", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					for (const [id, write] of [
						["S.f:1", { entityId: "S.f:1", facts: [ENDED], after: 1 }],
						["S.f:2", { entityId: inboxOf("S.f:2"), facts: [SIGNAL] }],
					] as const) {
						yield* store.append([{ entityId: id, facts: [START], after: 0 }]);
						yield* store.sql`UPDATE instances SET by = 'user:x' WHERE id = ${id}::text`.pipe(
							Effect.orDie,
						);
						const { fiber, go } = yield* held(store, write);
						const refold = yield* Effect.forkChild(
							store.refoldRows({ apply: true }),
						);
						const seen = yield* doneOrWaiting(store, refold);
						yield* Deferred.succeed(go, undefined);
						yield* Fiber.join(fiber);
						expect((yield* Fiber.join(refold)).wrong, id).toEqual([
							{ found: "differs", id, columns: ["by"] },
						]);
						yield* checked(
							store,
							{ flows: new Set([id]), others: new Set() },
							id,
						);
						expect(seen, id).toBe("waiting");
					}
				}),
			),
		),
	);
});
