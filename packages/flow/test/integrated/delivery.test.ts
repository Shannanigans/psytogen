import { Effect, Fiber, Result, Schedule, Schema, type Scope } from "effect";
import { describe, expect, test } from "vitest";
import { provideCaller } from "../../src/door.js";
import type { Recipient } from "../../src/id.js";
import {
	type Delivery,
	deliveryFlow,
	endFlow,
	gateway,
	LastAttempt,
	outboxOf,
	type PostgresStore,
	postgresStore,
	runService,
	runWorker,
	service,
	signal,
	stageMessage,
	type WorkerEvent,
} from "../../src/index.js";
import { withTestDatabase } from "../database.ts";
import { person } from "../fixtures/callers.ts";

const TEST_MS = 90_000;

const PARTY = "outside:Mail.send/ada@example.com" as Recipient;

const sleep = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

const until = async (done: () => Promise<boolean> | boolean) => {
	const deadline = Date.now() + 40_000;
	while (!(await done())) {
		if (Date.now() > deadline) throw new Error("not settled in 40 s");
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

const sending = service({
	name: "sending",
	description: "Sends a note to a party.",
	input: Schema.Struct({ n: Schema.Number, to: Schema.String }),
	run: ({ n, to }) =>
		Effect.orDie(stageMessage(to as Recipient, "note", { n })),
});

const send = (store: PostgresStore, n: number, to: string = PARTY) =>
	runService(sending, { n, to }, person("bob"), store);

describe("a delivery", () => {
	test(
		"a message refused five times holds its party's later ones; a retry delivers it and them, in order, the retry counted as no message; one refused for good holds at once, and the end of a held delivery sets it aside and the later ones go; a party no delivery of the worker names is told",
		async () => {
			await withTestDatabase((url) =>
				onStore(url, (store) =>
					Effect.gen(function* () {
						const calls: Array<string> = [];
						const refused = new Set<number>([1]);
						const mail = gateway(
							(delivery: Delivery) =>
								Effect.suspend((): Effect.Effect<unknown, unknown> => {
									calls.push(delivery.key);
									const n = (delivery.payload as { n: number }).n;
									if (n === 3) {
										return Effect.fail(new LastAttempt({ error: "550" }));
									}
									return refused.has(n)
										? Effect.fail(`refused ${n}`)
										: Effect.succeed({ id: delivery.key });
								}),
							{ sends: true, reaches: "mail" },
						);
						const delivering = deliveryFlow("Mail.send", mail, {
							waits: { retry: { answer: "anyone" } },
						});
						const told: Array<WorkerEvent> = [];
						const work = runWorker({
							store,
							worker: "test",
							flows: [delivering],
							onEvent: (event) => told.push(event),
						});
						const worker = yield* Effect.forkScoped(work);
						yield* send(store, 1);
						yield* send(store, 2);
						const outbox = () => Effect.runPromise(outboxOf(store, PARTY));
						yield* Effect.promise(() =>
							until(async () => (await outbox()).instance?.state === "held"),
						);
						expect(calls).toEqual(Array(5).fill(`${PARTY}@1`));
						refused.delete(1);
						yield* signal(store, delivering, PARTY, "retry", null).pipe(
							provideCaller(person("ops")),
						);
						yield* Effect.promise(() =>
							until(async () => {
								const now = await outbox();
								return (
									calls.includes(`${PARTY}@2`) &&
									now.instance?.state === "waiting"
								);
							}),
						);
						expect((yield* outboxOf(store, PARTY)).next).toBeUndefined();
						yield* send(store, 3);
						yield* send(store, 4);
						yield* Effect.promise(() =>
							until(async () => (await outbox()).instance?.state === "held"),
						);
						const held = yield* outboxOf(store, PARTY);
						expect(held.next).toEqual({ seq: 4, state: "held" });
						// The run that held it may still hold its lock, and an end is refused till it lets go.
						yield* Fiber.interrupt(worker);
						yield* Effect.forkScoped(work);
						yield* endFlow(store, held.instance?.id as string, {
							by: "user:ops",
							reason: "the address bounces",
						});
						yield* Effect.promise(() =>
							until(async () => {
								const now = await outbox();
								return (
									calls.includes(`${PARTY}@5`) &&
									now.instance?.state === "waiting"
								);
							}),
						);
						expect(calls).toEqual([
							...Array(5).fill(`${PARTY}@1`),
							`${PARTY}@1`,
							`${PARTY}@2`,
							`${PARTY}@4`,
							`${PARTY}@5`,
						]);
						const after = yield* outboxOf(store, PARTY);
						expect([
							after.instance?.id,
							after.instance?.state,
							after.next,
						]).toEqual([`${PARTY}#2`, "waiting", undefined]);
						const sms = "outside:Sms.send/+15550100";
						yield* send(store, 6, sms);
						yield* send(store, 7, sms);
						yield* Effect.promise(() =>
							until(() => told.some((each) => each.type === "flow-unrun")),
						);
						yield* Effect.sleep("2500 millis");
						expect(told.filter((each) => each.type === "flow-unrun")).toEqual([
							{
								type: "flow-unrun",
								id: sms,
								flow: "Sms.send",
								version: "2",
								runs: [],
							},
						]);
					}),
				),
			);
		},
		TEST_MS,
	);

	test(
		"a delivery ended between two attempts at a message: the message is never sent again, and the next one goes",
		async () => {
			await withTestDatabase((url) =>
				onStore(url, (store) =>
					Effect.gen(function* () {
						const calls: Array<string> = [];
						const mail = gateway(
							({ key, payload }: Delivery) =>
								Effect.suspend(() => {
									calls.push(key);
									return (payload as { n: number }).n === 1
										? Effect.fail("busy")
										: Effect.succeed({ id: key });
								}),
							{ sends: true, reaches: "mail" },
						);
						const delivering = deliveryFlow("Mail.send", mail, {
							waits: { retry: { answer: "anyone" } },
						});
						yield* send(store, 1);
						yield* send(store, 2);
						yield* Effect.forkScoped(
							runWorker({
								store,
								worker: "test",
								flows: [delivering],
								interval: "100 millis",
							}),
						);
						const state = () =>
							Effect.runPromise(store.instance(PARTY)).then(
								(row) => row?.state,
							);
						yield* Effect.promise(() =>
							until(async () => (await state()) === "retrying"),
						);
						yield* endFlow(store, PARTY, { reason: "stop" }).pipe(
							Effect.retry({
								times: 100,
								while: (error) => error._tag === "NotEnded",
								schedule: Schedule.spaced("5 millis"),
							}),
						);
						const tried = calls.length;
						yield* Effect.promise(() =>
							until(() => calls.includes(`${PARTY}@2`)),
						);
						yield* Effect.sleep("2500 millis");
						expect(calls.slice(tried)).toEqual([`${PARTY}@2`]);
						expect(yield* Effect.promise(state)).toBe("ended");
					}),
				),
			);
		},
		TEST_MS,
	);

	test("ends at once by one party's id: one lands, every other and one after them is refused, and the next message's segment is left open", async () => {
		await withTestDatabase((url) =>
			onStore(url, (store) =>
				Effect.gen(function* () {
					yield* send(store, 1);
					const end = Effect.result(endFlow(store, PARTY, { reason: "stop" }));
					const ends = yield* Effect.all(
						Array.from({ length: 8 }, () => end),
						{
							concurrency: "unbounded",
						},
					);
					expect(ends.filter(Result.isSuccess)).toHaveLength(1);
					expect(
						[...ends, yield* end].flatMap((ended) =>
							Result.isFailure(ended) ? [ended.failure._tag] : [],
						),
					).toEqual(Array(8).fill("NotEnded"));
					const rows = yield* store.rows([PARTY, `${PARTY}#2`, `${PARTY}#3`]);
					expect(rows.map(({ state }) => state)).toEqual(["ended", "open"]);
				}),
			),
		);
	});
});
