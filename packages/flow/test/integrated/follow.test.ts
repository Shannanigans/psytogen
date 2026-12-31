import { Effect, Fiber, type Scope, Stream } from "effect";
import pg from "pg";
import { describe, expect, test } from "vitest";
import { follow, followers, postgresStore } from "../../src/index.js";
import { withTestDatabase } from "../database.ts";

const LISTENERS = `SELECT count(*)::int AS n FROM pg_stat_activity
	WHERE datname = current_database() AND query LIKE 'LISTEN%'`;

const SUBSCRIPTIONS = 5;
const POOL = 3;
const SIGN_MS = 5000;
const POLL_MS = 20;
const TEST_MS = 20_000;

const sleep = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

const until = (check: () => Promise<boolean>) =>
	Effect.promise(async () => {
		const end = Date.now() + SIGN_MS;
		while (Date.now() < end) {
			if (await check()) return true;
			await sleep(POLL_MS);
		}
		return false;
	});

const onDatabase = (
	use: (
		url: string,
		listeners: () => Promise<number>,
	) => Effect.Effect<void, unknown, Scope.Scope>,
) =>
	withTestDatabase(async (url) => {
		const admin = new pg.Client({ connectionString: url });
		await admin.connect();
		try {
			const listeners = async () =>
				Number((await admin.query(LISTENERS)).rows[0]?.n);
			await Effect.runPromise(Effect.scoped(use(url, listeners)));
		} finally {
			await admin.end();
		}
	});

describe("a Postgres store's subscriptions share one LISTEN", () => {
	test(
		`on a pool of ${POOL}, ${SUBSCRIPTIONS} subscriptions open and a load answers within 3 s; one LISTEN backend while they are open, none after`,
		async () => {
			await onDatabase((url, listeners) =>
				Effect.gen(function* () {
					const store = yield* postgresStore(url, { maxConnections: POOL });
					yield* store.setup;
					const fibers = [];
					for (let i = 0; i < SUBSCRIPTIONS; i++) {
						fibers.push(
							yield* Effect.forkChild(
								Stream.runDrain(store.subscribe(`e${i}`, { from: 0 })),
							),
						);
					}
					yield* Effect.sleep("500 millis");
					const loaded = yield* store
						.load("e0")
						.pipe(Effect.timeout("3 seconds"));
					expect(loaded).toEqual([]);
					const open = yield* Effect.promise(listeners);
					expect(open).toBe(1);
					for (const fiber of fibers) yield* Fiber.interrupt(fiber);
					expect(yield* until(async () => (await listeners()) === 0)).toBe(
						true,
					);
				}),
			);
		},
		TEST_MS,
	);
});

describe("follow on Postgres", () => {
	test(
		"yields the facts another pool appends, in seq order, and the progress the register is given, and ends at flow_completed; the register then holds no entry",
		async () => {
			await onDatabase((url, listeners) =>
				Effect.gen(function* () {
					const a = yield* postgresStore(url);
					yield* a.setup;
					const b = yield* postgresStore(url);
					const register = followers();
					const fiber = yield* Effect.forkChild(
						Stream.runCollect(follow(a, "flow:f-1", register)).pipe(
							Effect.timeout("3 seconds"),
						),
					);
					expect(
						yield* until(
							async () =>
								register.flows().includes("flow:f-1") &&
								(await listeners()) === 1,
						),
					).toBe(true);
					yield* b.append([
						{
							entityId: "flow:f-1",
							facts: [
								{ type: "flow_started", flow: "f", input: null, version: "1" },
							],
						},
					]);
					yield* register.publish({
						flow: "flow:f-1",
						step: "answer",
						text: "Hel",
					});
					yield* register.publish({
						flow: "flow:other",
						step: "answer",
						text: "not this flow's",
					});
					yield* b.append([
						{
							entityId: "flow:f-1",
							facts: [
								{
									type: "step_completed",
									step: "answer",
									result: { type: "model_answered", text: "Hel" },
								},
							],
						},
					]);
					yield* b.append([
						{
							entityId: "flow:f-1",
							facts: [{ type: "flow_completed", result: "Hel" }],
						},
					]);
					const events = yield* Fiber.join(fiber);
					const facts = events.flatMap((event) =>
						event.type === "fact" ? [[event.fact.seq, event.fact.kind]] : [],
					);
					expect(facts).toEqual([
						[1, "flow_started"],
						[2, "step_completed"],
						[3, "flow_completed"],
					]);
					expect(events.filter((event) => event.type === "progress")).toEqual([
						{ type: "progress", step: "answer", text: "Hel" },
					]);
					expect(events.at(-1)).toMatchObject({
						type: "fact",
						fact: { kind: "flow_completed" },
					});
					expect(register.flows()).toEqual([]);
				}),
			);
		},
		TEST_MS,
	);
});
