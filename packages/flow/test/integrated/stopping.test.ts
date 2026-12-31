import { Deferred, type Duration, Effect, Fiber, Schema } from "effect";
import { expect, test } from "vitest";
import {
	type AnyFlow,
	flow,
	type PostgresStore,
	postgresStore,
	runWorker,
	step,
	type WorkerOptions,
	wait,
} from "../../src/index.js";
import type { Fixed } from "../../src/separators.js";
import { withTestDatabase } from "../database.js";

const input = Schema.Struct({});

const one = (body: () => unknown) =>
	flow("Order.walk", body as never, { version: "1", input }) as AnyFlow;

const stopped = async (
	walk: AnyFlow,
	{
		ids = ["Order.walk:1"],
		within = 10_000,
		until,
		...rest
	}: Partial<WorkerOptions> & {
		readonly ids?: ReadonlyArray<string>;
		readonly within?: number;
		readonly until: (store: PostgresStore) => Effect.Effect<boolean, unknown>;
	},
) => {
	let seen:
		| {
				readonly left: ReadonlyArray<string>;
				readonly took: number;
				readonly before: ReadonlyArray<string>;
				readonly after: ReadonlyArray<string>;
		  }
		| undefined;
	await withTestDatabase(async (url) => {
		seen = await Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					const stopping = Deferred.makeUnsafe<Duration.Input>();
					const options = {
						store,
						flows: [walk],
						start: ids.map((id) => ({ flow: walk, id, input: {} })),
						...rest,
					};
					const old = yield* Effect.forkScoped(
						runWorker({ ...options, worker: "old", stopping }),
					);
					while (!(yield* until(store))) yield* Effect.sleep(20);
					const from = Date.now();
					yield* Deferred.succeed(stopping, within);
					const left = yield* Fiber.join(old);
					const took = Date.now() - from;
					const read = Effect.map(
						Effect.forEach(ids, (id) => store.load(id)),
						(journals) =>
							journals
								.flat()
								.map(({ kind, payload }) =>
									[kind, payload.step ?? payload.name, payload.worker]
										.filter((each) => each !== undefined)
										.join(" "),
								),
					);
					const before = yield* read;
					yield* runWorker({
						...options,
						start: [],
						worker: "new",
						interval: 50,
						untilIdle: true,
					});
					return { left, took, before, after: yield* read };
				}),
			),
		);
	});
	if (seen === undefined) throw new Error("not run");
	return seen;
};

const counting = () => {
	const ran: string[] = [];
	const work = <const N>(name: Fixed<N>, ms: number) =>
		step(
			name,
			Effect.suspend(() => {
				ran.push(name);
				return Effect.as(Effect.sleep(ms), { result: name });
			}),
		);
	return { ran, work, until: () => Effect.sync(() => ran.length > 0) };
};

test("the step it runs ends and is recorded once, the next is left to another worker", async () => {
	const { ran, work, until } = counting();
	const walk = one(() => Effect.andThen(work("a", 700), work("b", 10)));
	const { left, before, after } = await stopped(walk, { until });
	expect(left).toEqual([]);
	expect(before).toEqual([
		"flow_started",
		"step_started a old",
		"step_completed a old",
	]);
	expect(after.slice(3)).toEqual([
		"step_started b new",
		"step_completed b new",
		"flow_completed new",
	]);
	expect(ran).toEqual(["a", "b"]);
}, 60_000);

test("a flow whose last step ends as it stops is completed by it", async () => {
	const { work, until } = counting();
	const { before } = await stopped(
		one(() => work("a", 500)),
		{ until },
	);
	expect(before.at(-1)).toBe("flow_completed old");
}, 60_000);

test("a step beside one left before its start is not cut", async () => {
	const { ran, work, until } = counting();
	const walk = one(() =>
		Effect.all(
			[work("long", 900), Effect.andThen(work("short", 300), work("next", 10))],
			{ concurrency: "unbounded" },
		),
	);
	const { left, before } = await stopped(walk, { until });
	expect(left).toEqual([]);
	expect(before.slice(-2)).toEqual([
		"step_completed short old",
		"step_completed long old",
	]);
	expect(before).not.toContain("step_started next old");
	expect([...ran].sort()).toEqual(["long", "next", "short"]);
}, 60_000);

test("a step within the step it runs is run, and both recorded", async () => {
	const { ran, work, until } = counting();
	const outer = step(
		"outer",
		Effect.andThen(
			work("before", 500),
			Effect.as(work("inner", 10), { result: null }),
		),
	);
	const { left, before } = await stopped(
		one(() => outer),
		{ until },
	);
	expect(left).toEqual([]);
	expect(ran).toEqual(["before", "inner"]);
	expect(before.slice(-3)).toEqual([
		"step_completed inner old",
		"step_completed outer old",
		"flow_completed old",
	]);
}, 60_000);

test("a step that fails beside one left is recorded as the run's failure", async () => {
	let ran = 0;
	const { work } = counting();
	const dies = step(
		"dies",
		Effect.suspend(() => {
			ran += 1;
			return ran === 1
				? Effect.andThen(Effect.sleep(900), Effect.die(new Error("no")))
				: Effect.succeed({ result: ran });
		}),
	);
	const walk = one(() =>
		Effect.all([dies, Effect.andThen(work("short", 500), work("next", 10))], {
			concurrency: "unbounded",
		}),
	);
	const { left, before } = await stopped(walk, {
		until: () => Effect.sync(() => ran > 0),
	});
	expect(left).toEqual([]);
	expect(before.at(-1)).toBe("run_failed old");
}, 60_000);

test("a failure the body caught is recorded, and its step not run again", async () => {
	let ran = 0;
	const { work } = counting();
	const fails = Effect.exit(
		step(
			"fails",
			Effect.suspend(() => {
				ran += 1;
				return Effect.andThen(Effect.sleep(500), Effect.fail("no"));
			}),
		),
	);
	const until = () => Effect.sync(() => ran > 0);
	for (const walk of [
		one(() => Effect.andThen(fails, work("next", 10))),
		one(() =>
			Effect.all(
				[fails, Effect.andThen(work("short", 200), work("next", 10))],
				{ concurrency: "unbounded" },
			),
		),
	]) {
		ran = 0;
		const { left, before, after } = await stopped(walk, { until });
		expect(left).toEqual([]);
		expect(before.at(-1)).toBe("step_failed fails");
		expect(after.at(-1)).toBe("flow_completed new");
		expect(ran).toBe(1);
	}
}, 60_000);

test("an attempt's failure is recorded, its next attempt left with the delay before it, and a timer is not waited out", async () => {
	let tries = 0;
	const attempted = one(() =>
		step(
			"a",
			Effect.suspend(() => {
				tries += 1;
				return tries === 1
					? Effect.andThen(Effect.sleep(300), Effect.fail(new Error("no")))
					: Effect.succeed({ result: tries });
			}),
			{ attempts: 3 },
		),
	);
	const first = await stopped(attempted, {
		until: () => Effect.sync(() => tries > 0),
	});
	expect(first.took).toBeLessThan(900);
	expect(first.before).toEqual([
		"flow_started",
		"step_started a old",
		"step_attempted a",
	]);
	expect(tries).toBe(2);
	const second = await stopped(
		one(() => wait("rest", "1900 millis")),
		{
			until: (store) =>
				Effect.map(store.load("Order.walk:1"), (facts) => facts.length > 1),
		},
	);
	expect(second.took).toBeLessThan(900);
	expect(second.before.at(-1)).toBe("wait_started rest old");
	expect(second.after.at(-1)).toBe("flow_completed new");
}, 60_000);

test("a flow waiting for a slot is not begun", async () => {
	const { ran, work, until } = counting();
	const { left, before } = await stopped(
		one(() => work("a", 700)),
		{ until, ids: ["Order.walk:1", "Order.walk:2"], concurrency: 1 },
	);
	expect(left).toEqual([]);
	expect(before.filter((each) => each.startsWith("step_started"))).toHaveLength(
		1,
	);
	expect(ran).toHaveLength(2);
}, 60_000);

test("a step that outlives the time given is cut and answered, nothing recorded of it but its start, and begun again", async () => {
	let ran = 0;
	const walk = one(() =>
		step(
			"a",
			Effect.suspend(() => {
				ran += 1;
				return ran === 1 ? Effect.never : Effect.succeed({ result: ran });
			}),
		),
	);
	const { left, took, before, after } = await stopped(walk, {
		within: 600,
		until: () => Effect.sync(() => ran > 0),
	});
	expect(left).toEqual(["Order.walk:1"]);
	expect(took).toBeGreaterThanOrEqual(590);
	expect(before).toEqual(["flow_started", "step_started a old"]);
	expect(after.slice(2)).toEqual([
		"step_started a new",
		"step_completed a new",
		"flow_completed new",
	]);
}, 60_000);
