import { performance } from "node:perf_hooks";
import {
	comingUp,
	DUE_COUNT_MOST,
	dueCounts,
	dueFlows,
	endedCount,
	endedPage,
	FLOW_COUNT_MOST,
	FLOW_ENDS,
	flowCounts,
	latestFacts,
	latestOfKind,
	postgresStore,
	startedInTheLastDay,
	statePage,
} from "@psytogen/flow";
import { Effect } from "effect";
import { instancesOf } from "../../dist/condition.js";
import { instancesOn } from "../../dist/store.js";
import { withTestDatabase } from "../database.ts";

const NAME = "Bench.chat";
const SOME = "Bench.some";
const RARE = "Bench.rare";

const APPENDS = 2_000;
const LANES = 8;
const ENDINGS = 500;

const ENDED_COUNTED = 1_000;

const SPANS_FROM = [
	0, 10_000, 30_000, 60_000, 300_000, 900_000, 3_600_000, 14_400_000,
	86_400_000,
];

const usage =
	"usage: node packages/flow/test/bench/instances.mjs <instances> <facts> [<failed> [<open> [<completed> [<closed>]]]], <instances> a whole number of at least 200, <facts> an even one of at least 6, <failed>, <open>, <completed> and <closed> whole numbers";

const [
	instancesArg,
	factsArg,
	failedArg = "0",
	openArg = "0",
	completedArg = "0",
	closedArg = "0",
] = process.argv.slice(2);
const instances = Number(instancesArg);
const facts = Number(factsArg);
const moreFailed = Number(failedArg);
const moreOpen = Number(openArg);
const moreCompleted = Number(completedArg);
const moreClosed = Number(closedArg);
if (
	!Number.isInteger(instances) ||
	instances < 200 ||
	!Number.isInteger(facts) ||
	facts < 6 ||
	facts % 2 !== 0 ||
	!Number.isInteger(moreFailed) ||
	moreFailed < 0 ||
	!Number.isInteger(moreOpen) ||
	moreOpen < 0 ||
	!Number.isInteger(moreCompleted) ||
	moreCompleted < 0 ||
	!Number.isInteger(moreClosed) ||
	moreClosed < 0
) {
	console.error(usage);
	process.exit(2);
}

const users = Math.floor(instances / 10);
const all = instances + moreFailed + moreOpen + moreCompleted + moreClosed;
const isOpen = (i) => i % 20 === 0;
const idOf = (i) => `${NAME}:${i}`;
const OPEN_COURSES = ["signal", "signal", "held", "failing", "timer"];
const MORE_COURSES = [
	"signal",
	"signal",
	"timer",
	"running",
	"failing",
	"held",
];
const isMoreOpen = (i) =>
	i > instances + moreFailed && i <= instances + moreFailed + moreOpen;

const courseOf = (i) =>
	i <= instances
		? isOpen(i)
			? OPEN_COURSES[(i / 20) % 5]
			: i % 100 === 50
				? "failed"
				: "completed"
		: i <= instances + moreFailed
			? "failed"
			: isMoreOpen(i)
				? MORE_COURSES[i % 6]
				: i <= instances + moreFailed + moreOpen + moreCompleted
					? "completed alone"
					: "closed";

const flowOf = (i) =>
	i <= instances
		? NAME
		: i % 1000 === 7
			? RARE
			: Math.floor(i / 6) % 10 < 3
				? SOME
				: NAME;

const failed = { type: "run_failed", error: "bench", worker: "bench" };

const endsOf = (i) => ({
	signal: [
		{ type: "wait_started", name: "go", kind: "signal", worker: "bench" },
	],
	timer: [
		{
			type: "wait_started",
			name: "later",
			until: isMoreOpen(i)
				? Date.now() + 60_000 + ((i * 7919) % 86_400) * 1000
				: Date.now() + 3_600_000,
			worker: "bench",
		},
	],
	running: [{ type: "step_started", step: "x", worker: "bench" }],
	held: [
		{ type: "step_started", step: "x", worker: "bench" },
		failed,
		{
			type: "flow_held",
			reason: "failures",
			failures: 1,
			error: "bench",
			inbox: 0,
			worker: "bench",
		},
	],
	failing: [
		{ type: "step_started", step: "x", worker: "bench" },
		failed,
		failed,
	],
	failed: [{ type: "flow_failed", error: "bench" }],
	"completed alone": [
		{ type: "flow_completed", result: null, worker: "bench" },
	],
	closed: [{ type: "flow_closed", to: `${idOf(i)}#2`, worker: "bench" }],
	completed: [
		{ type: "wait_started", name: "go", kind: "signal", worker: "bench" },
		{ type: "wait_ended", name: "go", signal: 1, worker: "bench" },
		{ type: "flow_completed", result: null, worker: "bench" },
	],
});

const journalOf = (i) => {
	const end = endsOf(i)[courseOf(i)];
	const pairs = i > instances ? 0 : (facts - 1 - end.length) / 2;
	return [
		{
			type: "flow_started",
			flow: flowOf(i),
			input: null,
			version: "1",
			by: `user:${i % users}`,
		},
		...Array.from({ length: pairs }, (_, k) => [
			{ type: "step_started", step: `s${k + 1}`, worker: "bench" },
			{
				type: "step_completed",
				step: `s${k + 1}`,
				result: k + 1,
				worker: "bench",
				entities: [],
			},
		]).flat(),
		...end,
	];
};

const appendAll = (store, n, writes) =>
	Effect.forEach(
		Array.from({ length: Math.ceil(n / 50) }, (_, chunk) => chunk),
		(chunk) =>
			store.append(
				Array.from({ length: Math.min(50, n - chunk * 50) }, (_, k) =>
					writes(chunk * 50 + k + 1),
				),
			),
		{ concurrency: 8, discard: true },
	);

const seed = (store) =>
	Effect.gen(function* () {
		yield* appendAll(store, all, (i) => ({
			entityId: idOf(i),
			facts: journalOf(i),
			after: 0,
		}));
		yield* appendAll(store, Math.floor(instances / 100), (k) => ({
			entityId: `${idOf(k * 100)}/inbox`,
			facts: [{ type: "message_received", name: "go", payload: null }],
		}));
		const back = (id) =>
			`(hashtext(${id}) & 2147483647)::float8 / 2147483647 * interval '30 days'`;
		yield* store.sql.unsafe(
			`UPDATE facts SET recorded_at = recorded_at - ${back("regexp_replace(entity_id, '/inbox$', '')")}`,
		);
		yield* store.sql.unsafe(
			`UPDATE instances SET started_at = started_at - ${back("id")}`,
		);
		yield* store.sql.unsafe("VACUUM (FULL, ANALYZE)");
	});

const capturing = (store, into) => ({
	...store,
	sql: new Proxy(store.sql, {
		apply(target, self, args) {
			const statement = Reflect.apply(target, self, args);
			const compiled = statement.compile();
			if (/^\s*(SELECT|WITH)\b/.test(compiled[0])) into.push(compiled);
			return statement;
		},
	}),
});

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const percentile = (xs, p) => {
	const sorted = [...xs].sort((a, b) => a - b);
	return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
};

const literal = (value) =>
	value === null || value === undefined
		? "NULL"
		: Array.isArray(value)
			? `'${`{${value.map((each) => `"${String(each).replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`).join(",")}}`.replaceAll("'", "''")}'`
			: value instanceof Date
				? `'${value.toISOString()}'`
				: typeof value === "number" || typeof value === "bigint"
					? String(value)
					: `'${String(value).replaceAll("'", "''")}'`;

const explained = (store, [text, params], generic) =>
	Effect.gen(function* () {
		const runs = [];
		if (generic) {
			yield* store.sql.unsafe("SET LOCAL plan_cache_mode = force_generic_plan");
			yield* store.sql.unsafe(`PREPARE generic AS ${text}`);
		}
		for (let k = 0; k < 3; k += 1) {
			const [row] = yield* store.sql.unsafe(
				`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${generic ? `EXECUTE generic${params.length === 0 ? "" : `(${params.map(literal).join(", ")})`}` : text}`,
				generic ? [] : params,
			);
			runs.push(Object.values(row)[0][0]);
		}
		if (generic) yield* store.sql.unsafe("DEALLOCATE generic");
		const plan = runs.at(-1).Plan;
		return {
			ms: median(runs.map((run) => run["Execution Time"])),
			rows: plan["Actual Rows"],
			top: plan["Node Type"],
			scans: scansOf(plan),
			buffers: plan["Shared Hit Blocks"] + plan["Shared Read Blocks"],
			jit: runs.at(-1).JIT?.Timing?.Total,
		};
	});

const scansOf = (node) => [
	...((node["Index Name"] ?? node["Relation Name"])
		? [
				`${node["Node Type"]} on ${node["Index Name"] ?? node["Relation Name"]} (${node["Actual Rows"]}${node["Rows Removed by Filter"] ? `, ${node["Rows Removed by Filter"]} removed` : ""})`,
			]
		: []),
	...(node.Plans ?? []).flatMap(scansOf),
];

const report = (what, { ms, rows, top, scans, buffers, jit }) =>
	console.log(
		`${what}: ${ms.toFixed(2)} ms, ${rows} rows, ${top} over ${scans.join(", ")}, ${buffers} buffers${jit === undefined ? "" : `, JIT ${jit.toFixed(2)} ms`}`,
	);

const user = `user:${7 % users}`;

const appendOne = (store, heads, id, k) =>
	Effect.gen(function* () {
		const head = heads.get(id);
		const start = performance.now();
		if (k % 3 === 2) {
			yield* store.append([
				{
					entityId: `${id}/inbox`,
					facts: [{ type: "message_received", name: "go", payload: k }],
				},
			]);
		} else {
			const fact =
				k % 2 === 0
					? { type: "step_started", step: `x${k}`, worker: "bench" }
					: {
							type: "step_completed",
							step: `x${k - 1}`,
							result: k,
							worker: "bench",
							entities: [],
						};
			yield* store.append([{ entityId: id, facts: [fact], after: head }]);
			heads.set(id, head + 1);
		}
		return performance.now() - start;
	});

const program = (url) =>
	Effect.scoped(
		Effect.gen(function* () {
			const store = yield* postgresStore(url, { maxConnections: LANES + 4 });
			yield* store.setup;
			const began = performance.now();
			yield* seed(store);
			const [size] = yield* store.sql.unsafe(
				"SELECT (SELECT count(*)::int4 FROM facts) AS facts, (SELECT count(*)::int4 FROM instances) AS rows, pg_size_pretty(pg_total_relation_size('facts')) AS journal, pg_size_pretty(pg_total_relation_size('instances')) AS kept",
			);
			console.log(
				`instances.mjs: ${instances} instances of ${facts} facts, ${moreFailed} failed and ${moreOpen} open more, ${size.facts} facts (${size.journal}), ${size.rows} rows (${size.kept}), ${users} users, seeded in ${((performance.now() - began) / 1000).toFixed(1)} s`,
			);
			const byState = yield* store.sql.unsafe(
				'SELECT state, count(*)::int4 AS count FROM instances GROUP BY state ORDER BY state COLLATE "C"',
			);
			console.log(
				`rows by state: ${byState.map(({ state, count }) => `${state} ${count}`).join(", ")}`,
			);
			const fifth = (yield* store.instances({
				flow: NAME,
				by: user,
				limit: 5,
			}))[4]?.id;
			const counted = (c) => `${c.count}${c.more ? "+" : ""}`;
			const counts = yield* flowCounts(store, { limit: FLOW_COUNT_MOST });
			console.log(
				`rows by flow, the first page to ${FLOW_COUNT_MOST}: ${counts.flows
					.map(
						({ flow, open, ended }) =>
							`${flow} ${Object.entries(open)
								.map(([state, c]) => `${state} ${counted(c)}`)
								.join(" ")} ended ${counted(ended)}`,
					)
					.join(", ")}`,
			);
			const waiting = (yield* statePage(store, {
				state: "waiting",
				flow: NAME,
				limit: 50,
			})).at(-1);
			const fiftieth = (yield* statePage(store, { limit: 50 })).at(-1);
			const [lastHeld] = yield* store.sql.unsafe(
				`SELECT id, state, due FROM instances WHERE state = 'held' ORDER BY coalesce(due, 'infinity'::timestamptz) DESC, id COLLATE "C" DESC LIMIT 1`,
			);
			const next = (yield* comingUp(store, { limit: 20 })).at(-1);
			const lastEnded = new Map();
			for (const state of [undefined, ...FLOW_ENDS]) {
				lastEnded.set(
					state,
					(yield* endedPage(store, { state, limit: 50 })).at(-1),
				);
			}
			const newest = (yield* latestFacts(store, { limit: 50 })).at(-1);
			const message = (yield* latestOfKind(store, {
				kind: "message_received",
				limit: 20,
			})).at(-1);

			const now = Date.now();
			const reads = {
				"the due rows (dueFlows)": (s) =>
					dueFlows(s, [{ name: NAME, version: "1" }], Date.now()),
				"a starter's day (startedInTheLastDay)": (s) =>
					startedInTheLastDay(s, NAME, user),
				"the view's ids (instancesOf)": (s) => instancesOf(s, [NAME]),
				"a person's list (instances)": (s) =>
					instancesOn(s.sql, { flow: NAME, by: user, limit: 20 }),
				"a person's page after a row (instances, before)": (s) =>
					instancesOn(s.sql, {
						flow: NAME,
						by: user,
						before: fifth,
						limit: 20,
					}),
				"the counts of the first page of flows (flowCounts)": (s) =>
					flowCounts(s, { limit: FLOW_COUNT_MOST }),
				"the open rows, held and failing first (statePage)": (s) =>
					statePage(s, { limit: 50 }),
				"the open rows after the fiftieth (statePage, before)": (s) =>
					statePage(s, { before: fiftieth, limit: 50 }),
				"the open rows after the last held one (statePage, before)": (s) =>
					statePage(s, { before: lastHeld, limit: 50 }),
				"the held rows (statePage)": (s) =>
					statePage(s, { state: "held", limit: 50 }),
				"the waiting rows (statePage)": (s) =>
					statePage(s, { state: "waiting", limit: 50 }),
				"the running rows (statePage)": (s) =>
					statePage(s, { state: "running", limit: 50 }),
				[`${NAME}'s open rows (statePage)`]: (s) =>
					statePage(s, { flow: NAME, limit: 50 }),
				[`${SOME}'s open rows (statePage)`]: (s) =>
					statePage(s, { flow: SOME, limit: 50 }),
				[`${RARE}'s open rows (statePage)`]: (s) =>
					statePage(s, { flow: RARE, limit: 50 }),
				"a flow's waiting rows after its fiftieth (statePage, before)": (s) =>
					statePage(s, {
						state: "waiting",
						flow: NAME,
						before: waiting,
						limit: 50,
					}),
				...Object.fromEntries(
					[undefined, ...FLOW_ENDS].flatMap((state) => [
						[
							`the ${state ?? "ended"} rows, newest first (endedPage)`,
							(s) => endedPage(s, { state, limit: 50 }),
						],
						[
							`the ${state ?? "ended"} rows after the fiftieth (endedPage, before)`,
							(s) =>
								endedPage(s, {
									state,
									before: lastEnded.get(state),
									limit: 50,
								}),
						],
						...(state === undefined
							? []
							: [
									[
										`the ${state} rows, counted to ${ENDED_COUNTED} (endedCount)`,
										(s) => endedCount(s, { state, limit: ENDED_COUNTED }),
									],
								]),
					]),
				),
				"the rows by due (comingUp)": (s) => comingUp(s, { limit: 20 }),
				"the rows by due after the twentieth (comingUp, before)": (s) =>
					comingUp(s, { before: next, limit: 20 }),
				[`the rows with a due in ${SPANS_FROM.length + 1} spans, each counted to ${DUE_COUNT_MOST / (SPANS_FROM.length + 1)} (dueCounts)`]:
					(s) =>
						dueCounts(s, {
							bounds: SPANS_FROM.map((ms) => new Date(now + ms)),
							limit: DUE_COUNT_MOST / (SPANS_FROM.length + 1),
						}),
				"the newest facts (latestFacts)": (s) => latestFacts(s, { limit: 50 }),
				"the facts after the fiftieth newest (latestFacts, before)": (s) =>
					latestFacts(s, {
						before: newest,
						limit: 50,
					}),
				"the newest messages (latestOfKind)": (s) =>
					latestOfKind(s, { kind: "message_received", limit: 20 }),
				"the messages after the twentieth newest (latestOfKind, before)": (s) =>
					latestOfKind(s, {
						kind: "message_received",
						before: message,
						limit: 20,
					}),
			};
			for (const [what, read] of Object.entries(reads)) {
				const issued = [];
				yield* read(capturing(store, issued));
				for (const statement of issued) {
					report(what, yield* explained(store, statement, false));
					report(
						`${what}, generic`,
						yield* store.sql.withTransaction(explained(store, statement, true)),
					);
				}
			}

			const open = Array.from({ length: instances / 20 }, (_, k) =>
				idOf((k + 1) * 20),
			);
			const heads = new Map(open.map((id) => [id, facts]));
			const alone = [];
			for (let k = 0; k < APPENDS; k += 1) {
				alone.push(yield* appendOne(store, heads, open[k % open.length], k));
			}
			const began8 = performance.now();
			const together = (yield* Effect.forEach(
				Array.from({ length: LANES }, (_, lane) => lane),
				(lane) =>
					Effect.gen(function* () {
						const mine = open.filter((_, k) => k % LANES === lane);
						const times = [];
						for (let k = lane; k < APPENDS; k += LANES) {
							times.push(
								yield* appendOne(
									store,
									heads,
									mine[Math.floor(k / LANES) % mine.length],
									k,
								),
							);
						}
						return times;
					}),
				{ concurrency: "unbounded" },
			)).flat();
			const wall = performance.now() - began8;
			const endings = [];
			for (const id of open.slice(0, ENDINGS)) {
				const start = performance.now();
				yield* store.append([
					{
						entityId: id,
						facts: [{ type: "flow_failed", error: "bench" }],
						after: heads.get(id),
					},
				]);
				endings.push(performance.now() - start);
			}
			const completings = [];
			for (
				let i = instances + moreFailed + 1;
				isMoreOpen(i) && completings.length < ENDINGS;
				i += 1
			) {
				if (MORE_COURSES[i % 6] !== "signal") continue;
				const start = performance.now();
				yield* store.append([
					{
						entityId: idOf(i),
						facts: [{ type: "flow_completed", result: null, worker: "bench" }],
						after: 2,
					},
				]);
				completings.push(performance.now() - start);
			}
			console.log(
				`an append, one at a time: median ${median(alone).toFixed(2)} ms, p95 ${percentile(alone, 0.95).toFixed(2)} ms`,
			);
			console.log(
				`an append, ${LANES} at once: median ${median(together).toFixed(2)} ms, p95 ${percentile(together, 0.95).toFixed(2)} ms, ${((APPENDS / wall) * 1000).toFixed(0)} appends a second`,
			);
			console.log(
				`a failing transition, one at a time over ${endings.length}: median ${median(endings).toFixed(2)} ms, p95 ${percentile(endings, 0.95).toFixed(2)} ms`,
			);
			if (completings.length > 0) {
				console.log(
					`a completing transition, one at a time over ${completings.length}: median ${median(completings).toFixed(2)} ms, p95 ${percentile(completings, 0.95).toFixed(2)} ms`,
				);
			}
		}),
	);

await withTestDatabase((url) => Effect.runPromise(program(url)));
