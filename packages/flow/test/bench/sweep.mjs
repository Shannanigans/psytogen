import { performance } from "node:perf_hooks";
import {
	flow,
	postgresStore,
	provideCaller,
	runWorker,
	signal,
	step,
	waitFor,
} from "@psytogen/flow";
import { Effect, Fiber, Schema } from "effect";
import { withTestDatabase } from "../database.ts";

const NAME = "Bench.wait";

const STEADY = 9;

const STREAM_MS = 10_000;
const STREAM_EVERY_MS = 20;

/** The pauses differ, so that the signals land at different points of the worker's cycle. */
const SIGNALS = 20;
const pauseMs = (i) => (i * 773) % 2000;

const SWEEP_BOUND_MS = 150;
const SIGNAL_BOUND_MS = 200;

const PHASE_MS = 180_000;

const usage =
	"usage: node packages/flow/test/bench/sweep.mjs <waiting> <facts> [<ended>], <waiting> a whole number of at least 1, <facts> an even one of at least 2 and <ended> a whole number";

const [waitingArg, factsArg, endedArg] = process.argv.slice(2);
const waiting = Number(waitingArg);
const facts = Number(factsArg);
const ended = endedArg === undefined ? 0 : Number(endedArg);
if (
	!Number.isInteger(waiting) ||
	waiting < 1 ||
	!Number.isInteger(facts) ||
	facts < 2 ||
	facts % 2 !== 0 ||
	!Number.isInteger(ended) ||
	ended < 0
) {
	console.error(usage);
	process.exit(2);
}

const steps = (facts - 2) / 2;

const bench = flow(
	NAME,
	() =>
		Effect.gen(function* () {
			for (let k = 1; k <= steps; k += 1) {
				yield* step("s", Effect.succeed({ result: k }), { key: k });
			}
			return yield* waitFor("go");
		}),
	{ version: "1", input: Schema.Null, waits: { go: { answer: "anyone" } } },
);

const journal = [
	{ type: "flow_started", flow: NAME, input: null, version: "1" },
	...Array.from({ length: steps }, (_, k) => [
		{ type: "step_started", step: `s-${k + 1}`, worker: "bench" },
		{
			type: "step_completed",
			step: `s-${k + 1}`,
			result: k + 1,
			worker: "bench",
			entities: [],
		},
	]).flat(),
	{ type: "wait_started", name: "go", kind: "signal", worker: "bench" },
];

const done = [
	...journal.slice(0, -1),
	{ type: "flow_completed", result: null, worker: "bench" },
];

const seeded = (store, count, from, facts) =>
	Effect.forEach(
		Array.from({ length: Math.ceil(count / 50) }, (_, chunk) => chunk),
		(chunk) =>
			store.append(
				Array.from({ length: Math.min(50, count - chunk * 50) }, (_, k) => ({
					entityId: `${NAME}:${from + chunk * 50 + k + 1}`,
					facts,
					after: 0,
				})),
			),
		{ concurrency: 8, discard: true },
	);

const seed = (store) =>
	Effect.andThen(
		seeded(store, waiting, 0, journal),
		seeded(store, ended, waiting, done),
	);

const events = [];

const timed = (what, effect) =>
	Effect.suspend(() => {
		const start = performance.now();
		return effect.pipe(
			Effect.ensuring(
				Effect.sync(() => events.push({ what, start, end: performance.now() })),
			),
		);
	});

const countedOf = (store) => ({
	...store,
	sql: new Proxy(store.sql, {
		apply: (target, self, args) =>
			timed("query", Reflect.apply(target, self, args)),
	}),
	load: (entityId, range) => timed("load", store.load(entityId, range)),
	highest: (entityId) => timed("highest", store.highest(entityId)),
	clock: timed("clock", store.clock),
});

const GAP_MS = 10;

const sweeps = () => {
	const runs = [];
	for (const event of [...events].sort((a, b) => a.start - b.start)) {
		const last = runs.at(-1);
		if (last !== undefined && event.start <= last.end + GAP_MS) {
			last.own.push(event);
			last.end = Math.max(last.end, event.end);
		} else {
			runs.push({ start: event.start, end: event.end, own: [event] });
		}
	}
	const queried = [];
	for (const run of runs) {
		const last = queried.at(-1);
		if (run.own.some((event) => event.what === "query") || last === undefined) {
			queried.push(run);
		} else {
			for (const event of run.own) last.own.push(event);
			last.end = Math.max(last.end, run.end);
		}
	}
	return queried.map((run, i) => ({
		start: run.start,
		done: i < queried.length - 1,
		ms: run.end - run.start,
		statements: run.own.length,
		loads: run.own.filter((event) => event.what === "load").length,
	}));
};

const median = (values) => {
	const sorted = [...values].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 === 1
		? sorted[middle]
		: ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
};

const ms = (value) => value.toFixed(1);

const until = (what, done) =>
	Effect.gen(function* () {
		const begun = performance.now();
		while (!(yield* done)) {
			if (performance.now() - begun > PHASE_MS) {
				return yield* Effect.die(new Error(`sweep.mjs: ${what} took too long`));
			}
			yield* Effect.sleep("10 millis");
		}
	});

const program = (url) =>
	Effect.scoped(
		Effect.gen(function* () {
			const store = yield* postgresStore(url);
			yield* store.setup;
			const seeding = performance.now();
			yield* seed(store);
			console.log(
				`sweep.mjs: ${waiting} waiting flows and ${ended} ended of ${facts} facts each, seeded in ${ms(performance.now() - seeding)} ms`,
			);

			const worker = yield* Effect.forkChild(
				runWorker({ store: countedOf(store), worker: "bench", flows: [bench] }),
			);

			yield* until(
				"the first sweeps",
				Effect.sync(
					() => sweeps().filter((sweep) => sweep.done).length >= 1 + STEADY,
				),
			);
			const [first, ...rest] = sweeps();
			const steady = rest.slice(0, STEADY);
			console.log(
				`first sweep: ${ms(first.ms)} ms, ${first.statements} statements, ${first.loads} loads`,
			);
			for (const [i, sweep] of steady.entries()) {
				console.log(
					`steady sweep ${i + 1}: ${ms(sweep.ms)} ms, ${sweep.statements} statements, ${sweep.loads} loads`,
				);
			}
			const steadyMedian = median(steady.map((sweep) => sweep.ms));
			console.log(
				`steady sweeps: median ${ms(steadyMedian)} ms, max ${ms(Math.max(...steady.map((sweep) => sweep.ms)))} ms`,
			);

			const streamed = performance.now();
			let written = 0;
			while (performance.now() - streamed < STREAM_MS) {
				written += 1;
				yield* store.append([
					{ entityId: `Bench.noise:${written}`, facts: [{ type: "noted" }] },
				]);
				const due = streamed + written * STREAM_EVERY_MS;
				const left = due - performance.now();
				if (left > 0) yield* Effect.sleep(`${Math.ceil(left)} millis`);
			}
			const stopped = performance.now();
			yield* Effect.sleep("1 second");
			const during = sweeps().filter(
				(sweep) => sweep.start >= streamed && sweep.start < stopped,
			);
			console.log(
				`queries in ${STREAM_MS / 1000} s with a new entity every ${STREAM_EVERY_MS} ms (${written} written): ${during.length}, mean ${ms(during.reduce((sum, sweep) => sum + sweep.ms, 0) / Math.max(1, during.length))} ms`,
			);

			const latencies = [];
			for (let i = 1; i <= SIGNALS; i += 1) {
				const id = `${NAME}:${i}`;
				yield* signal(store, bench, id, "go", null).pipe(
					provideCaller({ source: "command", user: undefined }),
				);
				yield* until(
					`${id}'s completion`,
					store.sql`SELECT 1 FROM facts WHERE entity_id = ${id} AND kind = 'flow_completed'`.pipe(
						Effect.map((rows) => rows.length > 0),
					),
				);
				const [row] = yield* store.sql`
					SELECT extract(epoch FROM (c.recorded_at - s.recorded_at)) * 1000 AS ms
					FROM facts c, facts s
					WHERE c.entity_id = ${id} AND c.kind = 'flow_completed'
					AND s.entity_id = ${`${id}/inbox`} AND s.kind = 'message_received'`;
				latencies.push(Number(row?.ms));
				yield* Effect.sleep(`${pauseMs(i)} millis`);
			}
			console.log(
				`signals, ms from message_received to flow_completed: ${latencies.map(ms).join(", ")}`,
			);
			console.log(
				`signals: median ${ms(median(latencies))} ms, max ${ms(Math.max(...latencies))} ms`,
			);
			yield* Fiber.interrupt(worker);

			const sweepHeld = steadyMedian <= SWEEP_BOUND_MS;
			const signalsHeld = latencies.every(
				(latency) => latency < SIGNAL_BOUND_MS,
			);
			console.log(
				`bound: the median steady sweep at most ${SWEEP_BOUND_MS} ms: ${sweepHeld ? "held" : "missed"} (${ms(steadyMedian)} ms)`,
			);
			console.log(
				`bound: each signal under ${SIGNAL_BOUND_MS} ms: ${signalsHeld ? "held" : "missed"} (max ${ms(Math.max(...latencies))} ms)`,
			);
			return sweepHeld && signalsHeld;
		}),
	);

let held = false;
await withTestDatabase(async (url) => {
	held = await Effect.runPromise(program(url));
});
process.exit(held ? 0 : 1);
