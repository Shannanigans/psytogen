import { randomUUID } from "node:crypto";
import {
	type Calling,
	flowOn,
	migrate,
	type PostgresStore,
	postgresStore,
	runFlow,
	runService,
	runWorker,
	startFlow,
} from "@psytogen/flow";
import { type Duration, Effect } from "effect";
import { expect, test, vi } from "vitest";
import { callerStatement } from "../../src/modules/Auth/repository.ts";
import { testDeps } from "../../src/modules/Erasure/deps.ts";
import { definition, NAME } from "../../src/modules/Erasure/flows/walk.ts";
import { holdings } from "../../src/modules/Erasure/holdings.ts";
import {
	ASK_REFUSED,
	REQUESTS_REFUSED,
	WALK_REFUSED,
} from "../../src/modules/Erasure/rule.ts";
import { ask } from "../../src/modules/Erasure/services/ask.ts";
import { asked } from "../../src/modules/Erasure/services/asked.ts";
import { cancel } from "../../src/modules/Erasure/services/cancel.ts";
import { due } from "../../src/modules/Erasure/services/due.ts";
import {
	erasePerson,
	eraseRequested,
} from "../../src/modules/Erasure/services/erasePerson.ts";
import { requestsList } from "../../src/modules/Erasure/services/requestsList.ts";
import type { ErasureRequest } from "../../src/modules/Erasure/tables/erasureRequest.ts";
import { projected, useFlows } from "../../src/providers/offers/offers.ts";
import { ADMIN } from "../../src/providers/procedures/roles.ts";
import { registrations } from "../../src/wiring/worker/registrations.ts";
import { TEST_ADDRESS } from "../callers.ts";
import { withTestDatabase } from "../database.ts";

const callerOf = (
	id: string,
	role: string | null = null,
	source: "trpc" | "agent" = "trpc",
): Calling =>
	source === "agent"
		? { source, user: { id, role } }
		: { source, address: TEST_ADDRESS, user: { id, role } };

const root = callerOf(`root-${randomUUID()}`, ADMIN);

const NAMED = `NAMED-${randomUUID()}`;

type Asked = {
	readonly store: PostgresStore;
	readonly person: string;
	readonly caller: Calling;
	readonly row: () => Effect.Effect<ErasureRequest | undefined, unknown>;
};

const withPerson = (use: (given: Asked) => Effect.Effect<void, unknown>) =>
	withTestDatabase((url) => {
		useFlows(registrations.flatMap(({ flows }) => flows));
		const person = `ada-${randomUUID()}`;
		return Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = projected(
						yield* postgresStore(url, {
							callerStatement,
							facts: registrations.flatMap(({ facts }) => facts ?? []),
							rebuilds: registrations.flatMap((each) =>
								Object.values(each.rebuilds),
							),
							flows: registrations.flatMap(({ flows }) => flows),
						}),
						registrations,
					);
					yield* store.sql`INSERT INTO "user" (id, name, email, role, "updatedAt") VALUES (${person}, ${NAMED}, ${`${person}@example.com`}, NULL, now()), (${root.user?.id ?? ""}, 'root', 'root@example.com', ${ADMIN}, now())`;
					yield* use({
						store,
						person,
						caller: callerOf(person),
						row: () =>
							Effect.map(
								store.sql<ErasureRequest>`SELECT * FROM erasure_request ORDER BY asked_at DESC`,
								([row]) => row,
							),
					});
				}),
			),
		);
	});

const walked = (
	store: PostgresStore,
	id = randomUUID() as string,
	every: Duration.Input = "1 hour",
) =>
	Effect.result(
		runFlow(definition(testDeps({ every })), {
			store,
			id: flowOn(NAME, id),
			input: {},
			worker: "test",
			interval: "1 millis",
		}),
	);

const RESTS = { failure: { _tag: "Waiting" } };

const over = (store: PostgresStore, ms: number) =>
	store.sql`UPDATE erasure_request SET runs_at = ${new Date(Date.now() + ms).toISOString()}`;

const accounts = (store: PostgresStore, person: string) =>
	Effect.map(
		store.sql`SELECT 1 FROM "user" WHERE id = ${person}`,
		(rows) => rows.length,
	);

const until = <A, E>(
	read: Effect.Effect<A, E>,
	held: (answer: A) => boolean,
): Effect.Effect<A, E> =>
	Effect.flatMap(read, (answer) =>
		held(answer)
			? Effect.succeed(answer)
			: Effect.andThen(Effect.sleep("100 millis"), until(read, held)),
	);

const holding = (store: PostgresStore, text: string) =>
	Effect.gen(function* () {
		const tables = yield* store.sql<{
			name: string;
		}>`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`;
		const found = yield* Effect.forEach(tables, ({ name }) =>
			Effect.map(
				store.sql<{
					row: string;
				}>`SELECT t::text AS row FROM ${store.sql(name)} t WHERE position(${text} in t::text) > 0`,
				(rows) => rows.map(({ row }) => `${name} ${row}`),
			),
		);
		return found.flat();
	});

test("a person asks once however often they ask, reads it, cancels it and asks again; the walk erases nobody who cancelled", () =>
	withPerson(({ store, person, caller, row }) =>
		Effect.gen(function* () {
			expect(yield* runService(asked, {}, caller, store)).toBeNull();
			const first = yield* runService(ask, {}, caller, store);
			expect(yield* runService(ask, {}, caller, store)).toEqual(first);
			expect(yield* runService(asked, {}, caller, store)).toMatchObject(first);
			const old = (yield* row())?.id ?? "";
			expect(yield* runService(cancel, {}, caller, store)).toEqual({
				state: "cancelled",
			});
			expect(
				yield* Effect.flip(runService(cancel, {}, caller, store)),
			).toMatchObject({ kind: "conflict" });
			yield* over(store, 0);
			expect(yield* walked(store)).toMatchObject(RESTS);
			expect(yield* accounts(store, person)).toBe(1);
			expect(yield* runService(ask, {}, caller, store)).toMatchObject({
				state: "asked",
			});
			expect((yield* row())?.id).not.toBe(old);
			const flows =
				yield* store.sql`SELECT 1 FROM facts WHERE kind = 'flow_started'`;
			expect(flows).toHaveLength(1);
		}),
	));

test("a period over erases the person at the walk's next wake, nobody pressing anything, and nothing names them", () =>
	withPerson(({ store, person, caller, row }) =>
		Effect.gen(function* () {
			yield* runService(ask, {}, caller, store);
			const { id } = (yield* row()) as ErasureRequest;
			expect(yield* holding(store, NAMED)).not.toEqual([]);
			yield* over(store, 60_000);
			expect(yield* walked(store, "one", "400 millis")).toMatchObject(RESTS);
			expect(yield* accounts(store, person)).toBe(1);
			yield* over(store, 0);
			yield* Effect.sleep("500 millis");
			expect(yield* walked(store, "one", "400 millis")).toMatchObject(RESTS);
			expect(yield* accounts(store, person)).toBe(0);
			expect(yield* row()).toMatchObject({ id, person: null, state: "erased" });
			expect(yield* holding(store, person)).toEqual([]);
			expect(yield* holding(store, NAMED)).toEqual([]);
			expect(yield* holding(store, id)).not.toEqual([]);
		}),
	));

test("a request left running by an admin's call that stopped is erased at the walk's next wake, one still under way passed over", () =>
	withPerson(({ store, person, caller, row }) =>
		Effect.gen(function* () {
			yield* runService(ask, {}, caller, store);
			yield* store.sql`UPDATE erasure_request SET state = 'running'`;
			yield* over(store, 60_000);
			expect(
				yield* Effect.flip(runService(cancel, {}, caller, store)),
			).toMatchObject({ kind: "conflict" });
			expect(yield* walked(store)).toMatchObject(RESTS);
			expect(yield* row()).toMatchObject({ person, state: "running" });
			yield* over(store, 0);
			expect(yield* walked(store)).toMatchObject(RESTS);
			expect(yield* row()).toMatchObject({ person: null, state: "erased" });
			expect(yield* accounts(store, person)).toBe(0);
		}),
	));

test("what an admin's erasure left of somebody who never asked is taken at the walk's next wake, and nobody calls it off", () =>
	withPerson(({ store, person, caller, row }) =>
		Effect.gen(function* () {
			vi.spyOn(holdings.streams, "erase").mockReturnValueOnce(
				Effect.succeed({
					erased: {
						"flows ended": 0,
						"requests withdrawn": 0,
						"facts emptied": 0,
						"messages not sent": 0,
					},
					left: [{ id: "a-flow", why: "a worker is running it" }],
					whenOver: [],
					kept: [],
				}),
			);
			expect(
				yield* runService(erasePerson, { person }, root, store),
			).toMatchObject({ state: "unfinished", left: [{ id: "a-flow" }] });
			expect(yield* accounts(store, person)).toBe(1);
			expect(
				yield* Effect.flip(runService(cancel, {}, caller, store)),
			).toMatchObject({ kind: "conflict" });
			expect(yield* walked(store)).toMatchObject(RESTS);
			expect(yield* row()).toMatchObject({ person: null, state: "erased" });
			expect(yield* accounts(store, person)).toBe(0);
		}),
	));

test(
	"people whose erasures keep failing, more than hold a flow, are each left unfinished with why, and everybody else is erased",
	() =>
		withPerson(({ store, person, caller }) =>
			Effect.scoped(
				Effect.gen(function* () {
					const failing = [
						person,
						...Array.from({ length: 5 }, () => `stuck-${randomUUID()}`),
					];
					const others = Array.from(
						{ length: 24 },
						() => `bob-${randomUUID()}`,
					);
					for (const each of [...failing, ...others]) {
						yield* runService(
							ask,
							{},
							{ ...caller, user: { id: each } },
							store,
						);
						if (each === person) continue;
						yield* store.sql`INSERT INTO "user" (id, name, email, "updatedAt") VALUES (${each}, ${NAMED}, ${`${each}@example.com`}, now())`;
					}
					yield* over(store, 0);
					yield* store.sql`CREATE TABLE kept (whose TEXT REFERENCES "user" (id))`;
					for (const each of failing) {
						yield* store.sql`INSERT INTO kept VALUES (${each})`;
					}
					const id = flowOn(NAME, "one");
					yield* startFlow(store, {
						flow: definition(testDeps({ every: "1 second" })),
						id,
						input: {},
					});
					yield* Effect.forkScoped(
						runWorker({
							store,
							worker: "test",
							flows: [definition(testDeps({ every: "1 second" }))],
						}),
					);
					const stuck = yield* until(
						Effect.map(
							runService(requestsList, {}, root, store),
							({ items }) => items,
						),
						(items) =>
							items.length === failing.length &&
							items.every(({ state }) => state === "unfinished"),
					);
					for (const { still_left } of stuck) {
						expect(still_left).toMatchObject([{ id: "erasure" }]);
						expect(still_left[0]?.why).toContain("stopped before it was done");
					}
					expect(yield* accounts(store, person)).toBe(1);
					const held =
						yield* store.sql`SELECT 1 FROM facts WHERE kind = 'flow_held'`;
					expect(held).toEqual([]);
					for (const each of failing) {
						const named = yield* holding(store, each);
						expect(named.filter((row) => row.startsWith("facts "))).toEqual([]);
					}
					yield* store.sql`DROP TABLE kept`;
					yield* until(
						store.sql`SELECT 1 FROM erasure_request WHERE state <> 'erased' OR person IS NOT NULL`,
						(rows) => rows.length === 0,
					);
					expect(yield* holding(store, NAMED)).toEqual([]);
				}),
			),
		),
	120_000,
);

test("a walk stopped in the middle of an erasure, its server gone, leaves that request with why and erases it at the next wake", () =>
	withPerson(({ store, person, caller, row }) =>
		Effect.gen(function* () {
			yield* runService(ask, {}, caller, store);
			yield* over(store, 60_000);
			yield* store.sql`UPDATE erasure_request SET state = 'running', walked = true`;
			const { id } = (yield* row()) as ErasureRequest;
			const step: Calling = {
				source: "step",
				user: undefined,
				flow: `${flowOn(NAME, "standing")}#2`,
			};
			const again = runService(eraseRequested, { id }, step, store);
			expect(yield* again).toEqual({ state: "unfinished" });
			expect(yield* row()).toMatchObject({
				person,
				state: "unfinished",
				still_left: [{ id: "erasure" }],
			});
			expect(yield* again).toEqual({ state: "erased" });
			expect(yield* row()).toMatchObject({ person: null, still_left: [] });
			expect(yield* accounts(store, person)).toBe(0);
		}),
	));

test("a walk of version 2 killed as it erased somebody crosses to this version, begins its list again and erases them", () =>
	withPerson(({ store, person, caller, row }) =>
		Effect.gen(function* () {
			yield* runService(ask, {}, caller, store);
			yield* store.sql`UPDATE erasure_request SET state = 'running', walked = true`;
			yield* over(store, 0);
			const { id } = (yield* row()) as ErasureRequest;
			const standing = flowOn(NAME, "standing");
			const worker = "w";
			yield* store.append([
				{
					entityId: standing,
					facts: [
						{ type: "flow_started", flow: NAME, input: {}, version: "2" },
						{ type: "step_started", step: "due 1", worker },
						{
							type: "step_completed",
							step: "due 1",
							result: { ids: [id] },
							worker,
							entities: [],
						},
						{ type: "step_started", step: `erase 1 ${id}`, worker },
					],
					after: 0,
				},
			]);
			const subject = definition(testDeps({ every: "1 hour" }));
			const crossed = yield* migrate(store, subject, standing, { apply: true });
			expect(crossed).toMatchObject({ from: "2", to: "3" });
			expect(crossed.problem).toBeUndefined();
			expect(yield* walked(store, "standing#2", "1 millis")).toBeDefined();
			expect(yield* row()).toMatchObject({ person: null, state: "erased" });
			expect(yield* accounts(store, person)).toBe(0);
		}),
	));

test("nobody runs the walk's own steps, whoever calls and however: their request stays as it was", () =>
	withPerson(({ store, person, caller, row }) =>
		Effect.gen(function* () {
			yield* runService(ask, {}, caller, store);
			yield* over(store, 0);
			const { id } = (yield* row()) as ErasureRequest;
			for (const who of [
				{ source: "http", address: TEST_ADDRESS, user: undefined },
				caller,
				root,
				callerOf(person, null, "agent"),
				{ source: "agent", user: undefined, flow: flowOn(NAME, "standing") },
				{ source: "step", user: undefined, flow: "Order.walk:standing" },
				{ source: "command", user: undefined },
			] satisfies Calling[]) {
				expect(
					yield* Effect.flip(runService(eraseRequested, { id }, who, store)),
				).toMatchObject(WALK_REFUSED);
				expect(
					yield* Effect.flip(runService(due, {}, who, store)),
				).toMatchObject(WALK_REFUSED);
			}
			expect(yield* row()).toMatchObject({ person, state: "asked" });
		}),
	));

test("an agent acting for a person asks, reads and cancels as they do; one acting for itself, and nobody signed in, are refused", () =>
	withPerson(({ store, person, row }) =>
		Effect.gen(function* () {
			const forThem: Calling = {
				source: "agent",
				user: { id: person, role: null },
				agent: { id: "helper", acts: "sender" },
			};
			const itself: Calling = {
				source: "agent",
				user: undefined,
				agent: { id: "helper", acts: "itself", role: ADMIN },
			};
			const stranger: Calling = {
				source: "trpc",
				address: TEST_ADDRESS,
				user: undefined,
			};
			for (const who of [itself, stranger]) {
				for (const each of [ask, asked, cancel]) {
					expect(
						yield* Effect.flip(runService(each, {}, who, store)),
					).toMatchObject(ASK_REFUSED);
				}
			}
			yield* runService(ask, {}, forThem, store);
			expect(yield* row()).toMatchObject({ person, state: "asked" });
			expect(yield* runService(asked, {}, forThem, store)).toMatchObject({
				state: "asked",
			});
			expect(yield* runService(cancel, {}, forThem, store)).toEqual({
				state: "cancelled",
			});
		}),
	));

test("the walk goes on for good, one journal closing into the next", () =>
	withPerson(({ store }) =>
		Effect.gen(function* () {
			expect(yield* walked(store, "one", "0 millis")).toMatchObject({
				success: `${flowOn(NAME, "one")}#2`,
			});
		}),
	));

test("an admin lists the open requests by cursor; nobody else does", () =>
	withPerson(({ store, person, caller }) =>
		Effect.gen(function* () {
			const bob = callerOf(`bob-${randomUUID()}`);
			yield* runService(ask, {}, caller, store);
			yield* runService(ask, {}, bob, store);
			for (const who of [caller, callerOf(person, null, "agent")]) {
				expect(
					yield* Effect.flip(runService(requestsList, {}, who, store)),
				).toMatchObject(REQUESTS_REFUSED);
			}
			const one = yield* runService(requestsList, { limit: 1 }, root, store);
			const two = yield* runService(
				requestsList,
				{ limit: 1, before: one.next },
				root,
				store,
			);
			expect(
				[...one.items, ...two.items].map((each) => each.person).sort(),
			).toEqual([person, bob.user?.id].sort());
			yield* runService(erasePerson, { person }, root, store);
			expect(
				(yield* runService(requestsList, {}, root, store)).items.map(
					(each) => each.person,
				),
			).toEqual([bob.user?.id]);
		}),
	));

test("a cancel and the walk at once: one holds, the person told which, and one who cancelled is neither erased nor signed out", () =>
	withPerson(({ store, person, caller, row }) =>
		Effect.gen(function* () {
			yield* store.sql`INSERT INTO session (id, "expiresAt", token, "updatedAt", "userId") VALUES (${person}, now() + interval '1 day', ${person}, now(), ${person})`;
			for (const _ of Array.from({ length: 12 })) {
				yield* runService(ask, {}, caller, store);
				yield* over(store, 0);
				const [cancelled] = yield* Effect.all(
					[Effect.result(runService(cancel, {}, caller, store)), walked(store)],
					{ concurrency: "unbounded" },
				);
				const state = (yield* row())?.state;
				if (cancelled._tag === "Failure") {
					expect(cancelled.failure).toMatchObject({ kind: "conflict" });
					expect(state).toBe("erased");
					expect(yield* accounts(store, person)).toBe(0);
					return;
				}
				expect(state).toBe("cancelled");
				expect(yield* accounts(store, person)).toBe(1);
				expect(yield* store.sql`SELECT 1 FROM session`).toHaveLength(1);
			}
		}),
	));

test("two admins' erasures and the walk's own at once, of one person: none fails, and the request ends erased", () =>
	withPerson(({ store }) =>
		Effect.gen(function* () {
			for (const n of Array.from({ length: 10 }, (_, at) => at)) {
				const person = `eve-${n}-${randomUUID()}`;
				yield* store.sql`INSERT INTO "user" (id, name, email, "updatedAt") VALUES (${person}, ${NAMED}, ${`${person}@example.com`}, now())`;
				yield* runService(ask, {}, callerOf(person), store);
				yield* over(store, 0);
				const call = runService(erasePerson, { person }, root, store);
				const [walk, ...calls] = yield* Effect.all(
					[walked(store), Effect.result(call), Effect.result(call)],
					{ concurrency: "unbounded" },
				);
				expect(walk).toMatchObject(RESTS);
				expect(calls).toMatchObject([
					{ success: { state: "erased" } },
					{ success: { state: "erased" } },
				]);
				expect(yield* accounts(store, person)).toBe(0);
				expect(yield* holding(store, person)).toEqual([]);
			}
			const states =
				yield* store.sql`SELECT DISTINCT state, person FROM erasure_request`;
			expect(states).toEqual([{ state: "erased", person: null }]);
		}),
	));
