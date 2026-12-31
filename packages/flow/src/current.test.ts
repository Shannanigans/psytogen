import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { sentBy } from "../test/fixtures/callers.js";
import {
	continueAs,
	currentSegment,
	endFlow,
	flow,
	runFlow,
	signal,
	started,
	step,
	waitFor,
} from "./flow.js";
import { inboxOf } from "./id.js";
import { memoryStore } from "./memory.js";
import { migrate, migration } from "./migration.js";
import type { AnyFlow } from "./runner.js";
import type { Store } from "./store.js";

const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);
const ID = "Cur.a:1";
const NEXT = `${ID}#2`;
const same = migration();
const made = (version: string, migrations = {}) =>
	flow(
		"Cur.a",
		() =>
			Effect.gen(function* () {
				const said = yield* waitFor("m");
				return said === "close"
					? yield* step("close", continueAs({}))
					: { said };
			}),
		{
			version,
			input: Schema.Struct({}),
			migrations,
			waits: {
				m: { answer: "anyone", payload: Schema.Unknown },
				retry: { answer: "anyone" },
			},
		},
	);
const v1 = made("1");
const v2 = made("2", { "1": same });
const v3 = made("3", { "2": same });
const pass = (store: Store, of: AnyFlow, id: string) =>
	Effect.exit(
		runFlow(of as never, { store, id, input: {} as never, worker: "w" }),
	);
const send = (store: Store, id: string, payload: unknown, key?: string) =>
	signal(store, v1, id, "m", payload, { key }).pipe(sentBy("ada"));
const taken = (store: Store, id: string) =>
	Effect.map(store.load(id), (facts) =>
		facts.flatMap(({ kind, payload }) =>
			kind === "wait_ended" ? [payload.signal] : [],
		),
	);

const CROSSINGS = {
	close: (store: Store) =>
		Effect.gen(function* () {
			yield* send(store, ID, "close");
			yield* pass(store, v1, ID);
			return v1 as AnyFlow;
		}),
	migration: (store: Store) =>
		Effect.as(migrate(store, v2, ID, { apply: true }), v2 as AnyFlow),
} as const;

describe("an id a caller holds reaches its thread's current segment", () => {
	for (const how of ["close", "migration"] as const) {
		it(`after a ${how}: a signal, one keyed and sent again, a migration by a segment since closed and an end, and what ended is named`, async () => {
			const store = memoryStore();
			await run(
				Effect.gen(function* () {
					yield* pass(store, v1, ID);
					const of = yield* CROSSINGS[how](store);
					yield* pass(store, of, NEXT);
					expect(yield* currentSegment(store, ID)).toBe(NEXT);
					const sent = yield* send(store, ID, "close", "k");
					expect(yield* send(store, NEXT, "close", "k")).toEqual(sent);
					yield* pass(store, of, NEXT);
					expect(yield* taken(store, NEXT)).toEqual([sent.seq]);
					yield* pass(store, of, `${ID}#3`);

					const to = how === "close" ? v2 : v3;
					expect(
						yield* migrate(store, to, NEXT, { apply: true }),
					).toMatchObject({ id: `${ID}#3`, next: `${ID}#4` });
					expect(yield* endFlow(store, NEXT, { reason: "x" })).toMatchObject({
						entityId: `${ID}#4`,
						kind: "flow_failed",
					});
					for (const id of [ID, NEXT, `${ID}#4`]) {
						expect(yield* Effect.flip(send(store, id, "late"))).toMatchObject({
							_tag: "FlowEnded",
							id: `${ID}#4`,
							end: "ended",
						});
					}
					expect(yield* Effect.flip(send(store, `${ID}#5`, 1))).toMatchObject({
						_tag: "NoSuchFlow",
						id: `${ID}#5`,
					});
					expect(yield* store.load(inboxOf(ID))).toHaveLength(
						how === "close" ? 2 : 1,
					);
				}),
			);
		});

		it(`a ${how} landing between what a signal or an end reads and what it writes: the signal is on the inbox once and the next segment takes it, the end is the next one's, and a migration is refused`, async () => {
			for (const act of ["signal", "end", "migrate"] as const) {
				const inner = memoryStore();
				await run(
					Effect.gen(function* () {
						yield* pass(inner, v1, ID);
						if (how === "close") yield* send(inner, ID, "close");
						let crossed = false;
						const cross = Effect.suspend(() => {
							if (crossed) return Effect.void;
							crossed = true;
							return how === "close"
								? Effect.asVoid(pass(inner, v1, ID))
								: Effect.asVoid(Effect.orDie(CROSSINGS.migration(inner)));
						});
						const raced: Store = {
							...inner,
							current: (first) => Effect.tap(inner.current(first), () => cross),
						};
						if (act === "migrate") {
							expect(
								yield* Effect.flip(migrate(raced, v2, ID, { apply: true })),
							).toMatchObject({
								id: ID,
								reason: `it closed into ${NEXT} while it was read; next: migrate it again`,
							});
							expect(yield* inner.load(`${ID}#3`)).toEqual([]);
							return;
						}
						if (act === "end") {
							expect(
								(yield* endFlow(raced, ID, { reason: "x" })).entityId,
							).toBe(NEXT);
							return;
						}
						const sent = yield* send(raced, ID, "hello");
						yield* pass(inner, how === "close" ? v1 : v2, NEXT);
						expect(yield* taken(inner, NEXT)).toEqual([sent.seq]);
						expect(yield* taken(inner, ID)).not.toContain(sent.seq);
						expect(
							(yield* inner.load(inboxOf(ID))).filter(
								({ payload }) => payload.payload === "hello",
							),
						).toHaveLength(1);
					}),
				);
			}
		});
	}

	it("a child's end told to a parent that a migration crossed is taken by its next segment", async () => {
		const store = memoryStore();
		const parent = (version: string) =>
			flow(
				"Cur.p",
				() =>
					Effect.gen(function* () {
						yield* step(
							"start",
							Effect.as(started(v1, ID, {}), { result: null }),
						);
						return yield* waitFor("done", { from: ID });
					}),
				{
					version,
					input: Schema.Struct({}),
					migrations: version === "1" ? {} : { "1": same },
					waits: { done: { answer: "flow", payload: Schema.Unknown } },
				},
			);
		await run(
			Effect.gen(function* () {
				yield* pass(store, parent("1"), "Cur.p:1");
				yield* pass(store, v1, ID);
				expect(
					yield* migrate(store, parent("2"), "Cur.p:1", { apply: true }),
				).toMatchObject({ applied: true });
				yield* send(store, ID, "bye");
				yield* pass(store, v1, ID);
				yield* pass(store, parent("2"), "Cur.p:1#2");
				expect((yield* store.instance("Cur.p:1#2"))?.state).toBe("completed");
			}),
		);
	});

	it("an end that finds the segment ended beneath it is refused, not made on the one a delivery then opens", async () => {
		const inner = memoryStore();
		const party = "outside:Mail.send/ada";
		await run(
			Effect.gen(function* () {
				yield* inner.append([
					{
						entityId: party,
						facts: [
							{
								type: "flow_started",
								flow: "Mail.send",
								input: null,
								version: "1",
							},
						],
						after: 0,
					},
				]);
				let ended = false;
				const raced: Store = {
					...inner,
					current: (first) =>
						Effect.tap(inner.current(first), () => {
							if (ended) return Effect.void;
							ended = true;
							return Effect.orDie(endFlow(inner, party, { reason: "one" }));
						}),
				};
				expect(
					yield* Effect.flip(endFlow(raced, party, { reason: "two" })),
				).toMatchObject({ _tag: "NotEnded", id: party });
				expect((yield* inner.instance(`${party}#2`))?.state).toBe("open");
			}),
		);
	});

	for (const how of ["close", "migration"] as const) {
		it(`an end stops at an earlier end: a delivery's thread, a ${how} on each side of the end, is ended once by an id before it and then only by an id after it, while a signal by any id goes on reaching it`, async () => {
			const store = memoryStore();
			const party = "outside:Cur.a/ada";
			const end = (id: string) => endFlow(store, id, { reason: "x" });
			const cross = (id: string, to: AnyFlow) =>
				how === "close"
					? Effect.andThen(send(store, id, "close"), pass(store, v1, id))
					: migrate(store, to as typeof v1, id, { apply: true });
			await run(
				Effect.gen(function* () {
					yield* store.append([
						{
							entityId: party,
							facts: [
								{
									type: "flow_started",
									flow: "Cur.a",
									input: {},
									version: "1",
								},
							],
							after: 0,
						},
					]);
					yield* pass(store, v1, party);
					yield* cross(party, v2);
					const ended = yield* endFlow(store, party, {
						by: "user:ops",
						reason: "x",
					});
					expect(ended.entityId).toBe(`${party}#2`);
					yield* pass(store, how === "close" ? v1 : v2, `${party}#3`);

					const refused = (current: string) => ({
						_tag: "NotEnded",
						id: `${party}#2`,
						reason: `it was ended already, by user:ops at ${ended.recordedAt.toISOString()}, and its thread goes on as ${current}; next: give that id to end that one`,
					});
					for (const id of [party, `${party}#2`]) {
						expect(yield* Effect.flip(end(id))).toMatchObject(
							refused(`${party}#3`),
						);
					}
					yield* cross(how === "close" ? `${party}#3` : party, v3);
					expect(yield* Effect.flip(end(party))).toMatchObject(
						refused(`${party}#4`),
					);
					expect(yield* store.load(`${party}#5`)).toEqual([]);

					expect((yield* end(`${party}#3`)).entityId).toBe(`${party}#4`);
					expect((yield* end(`${party}#5`)).entityId).toBe(`${party}#5`);
					for (const n of [6, 7, 8, 9, 10]) yield* end(`${party}#${n}`);
					expect(yield* Effect.flip(end(`${party}#5`))).toMatchObject({
						id: `${party}#5`,
					});
					expect(yield* currentSegment(store, party)).toBe(`${party}#11`);
					const sent = yield* send(store, party, "hello");
					yield* pass(store, how === "close" ? v1 : v3, `${party}#11`);
					expect(yield* taken(store, `${party}#11`)).toContain(sent.seq);
				}),
			);
		});
	}
});
