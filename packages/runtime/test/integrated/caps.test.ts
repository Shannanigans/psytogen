import {
	Caller,
	type Calling,
	flow,
	inboxOf,
	ipOf,
	type PostgresStore,
	partyOf,
	postgresStore,
	runService,
	type Service,
	type ServiceInput,
	type ServiceNeeds,
	type Store,
	service,
	stageSignal,
	stageStart,
	staleRefused,
	startFlow,
	userParty,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { describe, expect, test } from "vitest";
import { withTestDatabase } from "../../../flow/test/database.js";
import {
	type Caps,
	capped,
	TooManyRequests,
	UNCOUNTED,
	useAddressCaps,
} from "../../src/index.js";

const NAME = "Sample.capped";

const CAPS: Caps = {
	FLOWS: { [NAME]: { MOST_A_DAY: 1.5 } },
	ADDRESS_WINDOW: undefined,
	ADDRESS_STARTS: undefined,
	ADDRESS_SIGNALS: undefined,
	ADDRESSES: undefined,
};

const AT_ONCE = 16;

const sample = flow(NAME, () => Effect.succeed("done"), {
	version: "1",
	input: Schema.Struct({ id: Schema.String }),
	waits: {
		retry: { answer: "anyone" },
		go: { answer: "anyone", payload: Schema.Unknown },
	},
});

const beginning = service({
	name: "beginning",
	description: "Begins the sample flow for the user it names.",
	input: Schema.Struct({ id: Schema.String, by: Schema.String }),
	run: ({ id, by }) =>
		Effect.map(
			Effect.orDie(
				stageStart(sample, `${NAME}:${id}`, { id }, { by: userParty(by) }),
			),
			(begun) => ({ begun }),
		),
});

const sampleSignal = service({
	name: "sampleSignal",
	description: "Sends the sample flow a signal.",
	input: Schema.Struct({
		id: Schema.String,
		name: Schema.String,
		payload: Schema.Unknown,
		key: Schema.String,
	}),
	run: ({ id, name, payload, key }) =>
		Effect.gen(function* () {
			yield* Effect.orDie(
				stageSignal(sample, `${NAME}:${id}`, name, payload, { key }),
			);
			return { id };
		}),
});

const starting = service({
	name: "starting",
	description: "Begins the sample flow for its caller, as a flow's start does.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			const started = yield* Effect.orDie(
				stageStart(sample, `${NAME}:${id}`, { id }, { by: partyOf(caller) }),
			);
			return { id: `${NAME}:${id}`, started };
		}),
});

const ran = <S extends ServiceInput, O, R extends ServiceNeeds>(
	on: Store,
	svc: Service<S, O, R>,
	input: S["Type"],
	calling: Calling,
): Promise<O> =>
	Effect.runPromise(
		staleRefused(
			Effect.suspend(() => runService(svc, input, calling, on)),
			[sample],
		),
	);

const AT = ipOf({ ip: "192.0.2.1" });

function withCapped(
	use: (store: PostgresStore, served: Store) => Promise<void>,
): Promise<void> {
	return withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					yield* Effect.promise(() => use(store, capped(store, CAPS)));
				}),
			),
		),
	);
}

describe("the server's store counts a user's starts of a day on Postgres, whatever offers them, a cap that is no whole number admitting up to the next", () => {
	test("a flow's start, a typed call and a route's call of a service that begins the flow share one count: one past it is refused TooManyRequests, which a surface answers 429, nothing written; another user's is taken; a start appended through the server's store that no request marks is counted all the same, and one the worker's store appends is not; a day on, one more", async () => {
		await withCapped(async (store, served) => {
			const typed = (id: string, by: string) =>
				ran(
					served,
					beginning,
					{ id, by },
					{ source: "trpc", user: undefined, address: AT },
				);
			const route = (id: string, by: string) =>
				ran(
					served,
					beginning,
					{ id, by },
					{ source: "http", user: undefined, address: AT },
				);
			const door = (id: string, by: string) =>
				ran(
					served,
					starting,
					{ id },
					{ source: "trpc", user: { id: by, role: null }, address: AT },
				);
			const facts = (id: string) =>
				Effect.runPromise(store.load(`${NAME}:${id}`));
			await expect(typed("a1", "ada")).resolves.toEqual({ begun: true });
			await expect(route("a2", "ada")).resolves.toEqual({ begun: true });
			await expect(door("a3", "ada")).rejects.toMatchObject({
				name: "TooManyRequests",
				message:
					"you have started this 2 times in the last day, the most a person may; next: try again in a day",
				cause: expect.objectContaining({
					message: `a user is past the 1.5 starts of ${NAME} a day; next: raise its MOST_A_DAY in backend/src/modules/Journal/limits.ts if users need more`,
				}),
			});
			await expect(typed("a4", "ada")).rejects.toBeInstanceOf(TooManyRequests);
			await expect(route("a5", "ada")).rejects.toBeInstanceOf(TooManyRequests);
			for (const id of ["a3", "a4", "a5"]) expect(await facts(id)).toEqual([]);
			await expect(door("g1", "grace")).resolves.toEqual({
				id: `${NAME}:g1`,
				started: true,
			});
			const unmarked = (on: Store, id: string) =>
				Effect.runPromise(
					startFlow(on, {
						flow: sample,
						id: `${NAME}:${id}`,
						input: { id },
						by: "user:ada",
					}),
				);
			await expect(unmarked(capped(store, CAPS), "a6")).rejects.toMatchObject({
				name: "TooManyRequests",
			});
			expect(await facts("a6")).toEqual([]);
			await expect(unmarked(store, "a7")).resolves.toBe(true);
			const aged = [`${NAME}:a1`, `${NAME}:a2`];
			await Effect.runPromise(
				store.sql`UPDATE facts SET recorded_at = recorded_at - interval '2 days' WHERE entity_id IN ${store.sql.in(aged)}`,
			);
			await Effect.runPromise(
				store.sql`UPDATE instances SET started_at = started_at - interval '2 days' WHERE id IN ${store.sql.in(aged)}`,
			);
			await expect(typed("a8", "ada")).resolves.toEqual({ begun: true });
		});
	});

	test("starts one user sends at once through a typed call are taken up to the count and no further", async () => {
		await withCapped(async (store, served) => {
			const settled = await Promise.allSettled(
				Array.from({ length: AT_ONCE }, (_, each) =>
					ran(
						served,
						beginning,
						{ id: `b${each}`, by: "bo" },
						{ source: "trpc", user: undefined, address: AT },
					),
				),
			);
			expect(
				settled.filter((each) => each.status === "fulfilled"),
			).toHaveLength(2);
			expect(
				settled.filter(
					(each) =>
						each.status === "rejected" &&
						each.reason instanceof TooManyRequests,
				),
			).toHaveLength(AT_ONCE - 2);
			const started = await Effect.runPromise(
				store.sql<{ readonly count: number }>`
					SELECT count(*)::int4 AS count FROM facts
					WHERE kind = 'flow_started' AND payload->>'by' = 'user:bo'`,
			);
			expect(started[0]?.count).toBe(2);
		});
	});

	test("signals one address sends at once to one inbox, a key each, are counted once each, however often a stale commit is run again: twenty-five past ADDRESS_SIGNALS 20, twenty taken", async () => {
		await withCapped(async (store, served) => {
			await Effect.runPromise(
				startFlow(store, {
					flow: sample,
					id: `${NAME}:inbox`,
					input: { id: "inbox" },
				}),
			);
			useAddressCaps({ ...UNCOUNTED, signals: 20 });
			try {
				const settled = await Promise.allSettled(
					Array.from({ length: 25 }, (_, each) =>
						ran(
							served,
							sampleSignal,
							{ id: "inbox", name: "go", payload: each, key: `k${each}` },
							{ source: "trpc", user: undefined, address: AT },
						),
					),
				);
				expect(
					settled.filter((each) => each.status === "fulfilled"),
				).toHaveLength(20);
				expect(
					await Effect.runPromise(store.load(`${NAME}:inbox/inbox`)),
				).toHaveLength(20);
			} finally {
				useAddressCaps(undefined);
			}
		});
	});
});

describe("the server's store counts a user's messages of a day to an agent at its party id, under its agent type's MOST_A_DAY", () => {
	test("a user's message past the count is refused TooManyRequests, nothing written; another user's is taken; a control signal and a message to a conversation are not counted; a day on, one more", async () => {
		await withCapped(async (store, served) => {
			const AGENT = "agent:support";
			const inbox = inboxOf(AGENT);
			await Effect.runPromise(
				startFlow(store, {
					flow: sample,
					id: AGENT,
					input: { id: "support" },
					by: "user:root",
				}),
			);
			const sent = (from: string, name = "message", to = inbox) =>
				Effect.runPromise(
					served.append([
						{
							entityId: to,
							facts: [
								{
									type: "message_received",
									name,
									payload: { text: "Hi" },
									from,
								},
							],
						},
					]),
				);
			const kept = async () =>
				(await Effect.runPromise(store.load(inbox))).length;
			await sent("user:ada");
			await sent("user:ada");
			await expect(sent("user:ada")).rejects.toMatchObject({
				name: "TooManyRequests",
				message:
					"you have sent this agent 2 messages in the last day, the most it takes from a person; next: try again in a day",
			});
			expect(await kept()).toBe(2);
			await sent("user:bob");
			await sent("user:ada", "end");
			await sent("user:ada", "message", inboxOf(`${NAME}:c-1`));
			expect(await kept()).toBe(4);
			await Effect.runPromise(
				store.sql`UPDATE facts SET recorded_at = recorded_at - interval '2 days' WHERE entity_id = ${inbox} AND seq = 1`,
			);
			await sent("user:ada");
			await expect(sent("user:ada")).rejects.toBeInstanceOf(TooManyRequests);
			expect(await kept()).toBe(5);
		});
	});
});
