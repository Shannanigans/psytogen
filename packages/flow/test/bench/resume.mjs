import { performance } from "node:perf_hooks";
import {
	ask,
	capStarts,
	flatRate,
	flow,
	hasRole,
	inboxOf,
	offer,
	postgresStore,
	priced,
	rates,
	runFlow,
	runService,
	service,
	stageSignal,
	waitFor,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { withTestDatabase } from "../database.ts";

const NAME = "Bench.agent";
const LANES = 8;
const TIMED = 500;

const usage =
	"usage: node packages/flow/test/bench/resume.mjs <agents> [<messages>], each a whole number of at least 1";
const [agentsArg, messagesArg = "10000"] = process.argv.slice(2);
const agents = Number(agentsArg);
const messages = Number(messagesArg);
if (
	!Number.isInteger(agents) ||
	agents < 1 ||
	!Number.isInteger(messages) ||
	messages < 1
) {
	console.error(usage);
	process.exit(2);
}

const USED = { model: "scripted", input: 10, output: 5 };
const model = {
	id: "scripted",
	call: () => Effect.succeed({ text: "ok", usage: USED }),
};
const COST = {
	model: "scripted",
	reason: "the one model given",
	answered: "scripted",
	input: 10,
	output: 5,
	credits: 25,
};

const definition = priced(
	offer(
		flow(
			NAME,
			() =>
				Effect.gen(function* () {
					yield* ask("first", model, { prompt: "p" });
					yield* ask("second", model, { prompt: "p" });
					return yield* waitFor("message");
				}),
			{
				version: "1",
				input: Schema.Null,
				waits: {
					retry: { answer: "role:admin" },
					message: { answer: "flow", payload: Schema.Unknown },
				},
			},
		),
		[],
	),
	{
		rates: rates({
			scripted: flatRate({ input: 1_000_000, output: 3_000_000 }),
		}),
		budget: 25,
	},
);

const resume = service({
	name: "benchResume",
	description: "Resumes a held bench agent by its retry, an admin's.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.orDie(
			stageSignal(definition, id, "retry", {}, { admits: hasRole("admin") }),
		),
});

const ADMIN = { source: "command", user: { id: "root", role: "admin" } };

const heldJournal = () => [
	{
		type: "flow_started",
		flow: NAME,
		input: null,
		version: "1",
		by: "user:root",
	},
	{ type: "step_started", step: "first", worker: "bench" },
	{
		type: "step_completed",
		step: "first",
		result: { type: "model_answered", text: "ok" },
		cost: COST,
	},
	{ type: "step_started", step: "second", worker: "bench" },
	{ type: "run_failed", worker: "bench", error: "Spent" },
	{
		type: "flow_held",
		reason: "budget",
		step: "second",
		failures: 1,
		error: "Spent",
		inbox: 0,
		worker: "bench",
	},
];

const counted = (sql) =>
	sql`SELECT count(*)::int4 AS n FROM facts`.pipe(
		Effect.map((rows) => rows[0].n),
	);

const quantile = (values, q) => {
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
};

const round = (store, n) =>
	Effect.gen(function* () {
		const ids = Array.from({ length: n }, (_, i) => `agent:n${n}-${i}`);
		for (let at = 0; at < ids.length; at += 50) {
			yield* store.append(
				ids.slice(at, at + 50).map((id) => ({
					entityId: id,
					facts: heldJournal(),
					after: 0,
				})),
			);
		}
		const before = yield* counted(store.sql);
		const sending = performance.now();
		for (const id of ids) {
			yield* Effect.promise(() =>
				Effect.runPromise(runService(resume, { id }, ADMIN, store)),
			);
		}
		const sent = performance.now() - sending;
		const running = performance.now();
		const ran = yield* Effect.forEach(
			ids,
			(id) => Effect.exit(runFlow(definition, { store, id, worker: "bench" })),
			{ concurrency: LANES },
		);
		const run = performance.now() - running;
		const after = yield* counted(store.sql);
		const waiting = ran.filter(
			(exit) =>
				exit._tag === "Failure" &&
				JSON.stringify(exit.cause).includes('"name":"message"'),
		).length;
		const resumed =
			yield* store.sql`SELECT count(*)::int4 AS n FROM facts WHERE kind = 'flow_resumed' AND entity_id LIKE ${`agent:n${n}-%`}`;
		console.log(
			`resume.mjs: ${n} held agents: retries sent one at a time ${(sent / 1000).toFixed(2)} s (${(sent / n).toFixed(2)} ms each); runs ${LANES} at once ${(run / 1000).toFixed(2)} s (${(run / n).toFixed(2)} ms each); together ${((sent + run) / 1000).toFixed(2)} s; ${after - before} facts written (${((after - before) / n).toFixed(1)} each); ${resumed[0].n} resumed, ${waiting} waiting for their next message`,
		);
	});

const flood = (store) =>
	Effect.gen(function* () {
		const agent = "agent:flood";
		const inbox = inboxOf(agent);
		yield* store.append([
			{
				entityId: agent,
				facts: [
					{
						type: "flow_started",
						flow: NAME,
						input: null,
						version: "1",
						by: "user:root",
					},
				],
				after: 0,
			},
		]);
		for (let at = 0; at < messages; at += 500) {
			yield* store.append([
				{
					entityId: inbox,
					facts: Array.from(
						{ length: Math.min(500, messages - at) },
						(_, k) => ({
							type: "message_received",
							name: "message",
							payload: { text: "hi" },
							from: `user:u${(at + k) % 100}`,
						}),
					),
				},
			]);
		}
		yield* store.sql.unsafe("VACUUM ANALYZE facts");
		const capped = capStarts(store, {
			mostOf: (flow) => (flow === NAME ? 1e9 : undefined),
			over: () => new Error("over"),
			sentOver: () => new Error("sent over"),
		});
		const timed = (on) =>
			Effect.gen(function* () {
				const times = [];
				for (let i = 0; i < TIMED; i += 1) {
					const start = performance.now();
					yield* on.append([
						{
							entityId: inbox,
							facts: [
								{
									type: "message_received",
									name: "message",
									payload: { text: "one more" },
									from: "user:u7",
								},
							],
						},
					]);
					times.push(performance.now() - start);
				}
				return `median ${quantile(times, 0.5).toFixed(2)} ms, p95 ${quantile(times, 0.95).toFixed(2)} ms`;
			});
		const explain = () =>
			store.sql.unsafe(
				`EXPLAIN (ANALYZE, BUFFERS) SELECT count(*)::int4 AS n FROM facts WHERE entity_id = '${inbox}' AND kind = 'message_received' AND payload ->> 'from' = 'user:u7' AND recorded_at > now() - interval '1 day' AND payload ->> 'name' = 'message'`,
			);
		const plain = yield* timed(store);
		const count = yield* timed(capped);
		const plan = yield* explain();
		console.log(
			`resume.mjs: one inbox of ${messages} messages from 100 senders, ${TIMED} appends of one message each: counted ${count}; uncounted ${plain}`,
		);
		console.log(plan.map((row) => `  ${row["QUERY PLAN"]}`).join("\n"));
		yield* store.sql.unsafe(
			`UPDATE facts SET recorded_at = recorded_at - interval '2 days' WHERE entity_id = '${inbox}' AND seq <= ${messages}`,
		);
		yield* store.sql.unsafe("VACUUM ANALYZE facts");
		const aged = yield* explain();
		console.log(
			"resume.mjs: the seeded messages two days old, the sender's day alone in range:",
		);
		console.log(aged.map((row) => `  ${row["QUERY PLAN"]}`).join("\n"));
	});

const program = (url) =>
	Effect.scoped(
		Effect.gen(function* () {
			const store = yield* postgresStore(url, { maxConnections: LANES + 4 });
			yield* store.setup;
			for (const n of [10, 100, agents].filter(
				(each, i, all) => all.indexOf(each) === i,
			)) {
				yield* round(store, n);
			}
			yield* flood(store);
		}),
	);

await withTestDatabase((url) => Effect.runPromise(program(url)));
