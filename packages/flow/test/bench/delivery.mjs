import { fork } from "node:child_process";
import { performance } from "node:perf_hooks";
import {
	deliveryFlow,
	gateway,
	outboxOf,
	postgresStore,
	runService,
	runWorker,
	service,
	stageMessage,
} from "@psytogen/flow";
import { Effect, Fiber, Schema } from "effect";
import pg from "pg";
import { withTestDatabase } from "../database.ts";

const phase = process.argv[2];
const PARTY = (n) => `outside:Mail.send/p${n}@example.com`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (done, ms = 600_000) => {
	const deadline = Date.now() + ms;
	while (!(await done())) {
		if (Date.now() > deadline) throw new Error(`not settled in ${ms} ms`);
		await sleep(5);
	}
};
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const p95 = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length * 0.95)];
const f = (x) => x.toFixed(3);

const sending = service({
	name: "sending",
	description: "Sends a note to an outside party.",
	input: Schema.Struct({ to: Schema.String, n: Schema.Number }),
	run: ({ to, n }) => Effect.orDie(stageMessage(to, "note", { n })),
});
const bob = { source: "command", user: { id: "bob" } };

const inProcess = async (url, use, failing = new Map()) => {
	const calls = new Map();
	const mail = gateway(
		(delivery) =>
			Effect.suspend(() => {
				const at = performance.now();
				const list = calls.get(delivery.key) ?? [];
				list.push(at);
				calls.set(delivery.key, list);
				const left = failing.get(delivery.key) ?? 0;
				if (left > 0) {
					failing.set(delivery.key, left - 1);
					return Effect.fail("503");
				}
				return Effect.succeed({ id: delivery.key });
			}),
		{ sends: true, reaches: "mail" },
	);
	const delivering = deliveryFlow("Mail.send", mail, {
		waits: { retry: { answer: "anyone" } },
	});
	await Effect.runPromise(
		Effect.scoped(
			Effect.gen(function* () {
				const store = yield* postgresStore(url);
				yield* store.setup;
				const worker = yield* Effect.forkScoped(
					runWorker({ store, worker: "w", flows: [delivering] }),
				);
				const send = async (to, n) => {
					await Effect.runPromise(runService(sending, { to, n }, bob, store));
					return performance.now();
				};
				yield* Effect.promise(() => use({ store, send, calls }));
				yield* Fiber.interrupt(worker);
			}),
		),
	);
};

const delivered = async (store, like) =>
	Number(
		(
			await Effect.runPromise(
				store.sql`SELECT count(*)::int AS n FROM facts WHERE kind = 'step_completed'
					AND payload->>'step' LIKE 'deliver-%' AND entity_id LIKE ${like}`,
			)
		)[0].n,
	);

const latencyOf = async (send, calls, to, n) => {
	const key = `${to}@${n}`;
	const at = await send(to, n);
	await until(() => calls.has(key));
	return calls.get(key)[0] - at;
};

const phases = {
	latency: (url) =>
		inProcess(url, async ({ send, calls }) => {
			await latencyOf(send, calls, PARTY(0), 1);
			const waiting = [];
			for (let n = 2; n <= 201; n += 1) {
				waiting.push(await latencyOf(send, calls, PARTY(0), n));
			}
			const first = [];
			for (let p = 1; p <= 50; p += 1) {
				first.push(await latencyOf(send, calls, PARTY(p), 1));
			}
			console.log(
				`latency: a waiting delivery, commit to call, 200: median ${f(median(waiting))} ms, p95 ${f(p95(waiting))} ms, max ${f(Math.max(...waiting))} ms`,
			);
			console.log(
				`latency: a party's first message (its delivery started in the commit), 50: median ${f(median(first))} ms, p95 ${f(p95(first))} ms`,
			);
		}),
	parties: (url) =>
		inProcess(url, async ({ store, send, calls }) => {
			const commits = [];
			for (let p = 1; p <= 10_000; p += 1) {
				const before = performance.now();
				commits.push((await send(PARTY(p), 1)) - before);
			}
			await until(() => calls.size === 10_000);
			await until(async () => (await delivered(store, "outside:%")) === 10_000);
			const early = median(commits.slice(0, 200));
			const late = median(commits.slice(-200));
			const twice = [...calls.values()].filter(
				(list) => list.length > 1,
			).length;
			console.log(
				`parties: 10,000 parties: the send's commit, parties 1-200 median ${f(early)} ms, 9,801-10,000 ${f(late)} ms (${(late / early).toFixed(2)}x); gateway keys ${calls.size}, keys called twice ${twice}, recorded delivered ${await delivered(store, "outside:%")}`,
			);
		}),
	history: (url) =>
		inProcess(url, async ({ store, send, calls }) => {
			const to = PARTY(0);
			const outboxTimes = async () => {
				const times = [];
				for (let i = 0; i < 50; i += 1) {
					const before = performance.now();
					await Effect.runPromise(outboxOf(store, to));
					times.push(performance.now() - before);
				}
				return median(times);
			};
			const early = [];
			for (let n = 1; n <= 200; n += 1)
				early.push(await latencyOf(send, calls, to, n));
			const outboxEarly = await outboxTimes();
			for (let n = 201; n <= 9_800; n += 1) await send(to, n);
			await until(() => calls.has(`${to}@9800`));
			const late = [];
			for (let n = 9_801; n <= 10_000; n += 1)
				late.push(await latencyOf(send, calls, to, n));
			const outboxLate = await outboxTimes();
			const outbox = await Effect.runPromise(outboxOf(store, to));
			const order = [...calls.keys()].map((key) =>
				Number(key.split("@").at(-1)),
			);
			const inOrder = order.every((seq, at) => seq === at + 1);
			console.log(
				`history: one party, 10,000 messages: commit to call, 1-200 median ${f(median(early))} ms (p95 ${f(p95(early))}), 9,801-10,000 ${f(median(late))} ms (p95 ${f(p95(late))}), ${(median(late) / median(early)).toFixed(2)}x; outboxOf median of 50 at 200 ${f(outboxEarly)} ms, at 10,000 ${f(outboxLate)} ms; calls in seq order ${inOrder}; outbox ${outbox.instance?.id} ${outbox.instance?.state} next ${JSON.stringify(outbox.next)}; recorded delivered ${await delivered(store, "outside:%")}`,
			);
		}),
	fail: (url) => {
		const failing = new Map([[`${PARTY(0)}@1`, 3]]);
		return inProcess(
			url,
			async ({ store, send, calls }) => {
				await send(PARTY(0), 1);
				await until(
					async () => (await delivered(store, "outside:%")) === 1,
					60_000,
				);
				const attempted = Number(
					(
						await Effect.runPromise(
							store.sql`SELECT count(*)::int AS n FROM facts WHERE kind = 'step_attempted' AND entity_id LIKE 'outside:%'`,
						)
					)[0].n,
				);
				console.log(
					`fail: a gateway failing 3 times then accepting: calls ${calls.get(`${PARTY(0)}@1`).length}, step_attempted ${attempted}, recorded delivered ${await delivered(store, "outside:%")}`,
				);
			},
			failing,
		);
	},
	kill: (url) => children(url, "kill"),
	two: (url) => children(url, "two"),
};

const child = (url, name, kill) =>
	fork(
		new URL("./delivery-worker.mjs", import.meta.url),
		[url, name, String(kill)],
		{
			stdio: "inherit",
		},
	);

const exited = (process) =>
	new Promise((resolve) =>
		process.on("exit", (code, signal) => resolve(signal ?? code)),
	);

const children = async (url, mode) => {
	const client = new pg.Client({ connectionString: url });
	await client.connect();
	await Effect.runPromise(
		Effect.scoped(
			Effect.gen(function* () {
				const store = yield* postgresStore(url);
				yield* store.setup;
			}),
		),
	);
	await client.query(
		"CREATE TABLE outside_calls (n serial PRIMARY KEY, key text NOT NULL, worker text NOT NULL); CREATE TABLE outside_received (key text PRIMARY KEY)",
	);
	const sendAll = async (count) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					for (let n = 1; n <= count; n += 1) {
						yield* runService(sending, { to: PARTY(0), n }, bob, store);
					}
				}),
			),
		);
	const count = mode === "kill" ? 20 : 300;
	const workers =
		mode === "kill"
			? [child(url, "w1", 7)]
			: [child(url, "w1", 0), child(url, "w2", 0)];
	await sendAll(count);
	if (mode === "kill") {
		const how = await exited(workers[0]);
		console.log(`kill: the first worker exited by ${how}`);
		workers.push(child(url, "w2", 0));
	}
	await until(async () => {
		const { rows } = await client.query(
			"SELECT count(*)::int AS n FROM facts WHERE kind = 'step_completed' AND payload->>'step' LIKE 'deliver-%'",
		);
		return rows[0].n === count;
	}, 300_000);
	for (const each of workers) each.kill("SIGTERM");
	const calls = (
		await client.query("SELECT key, worker FROM outside_calls ORDER BY n")
	).rows;
	const received = (
		await client.query("SELECT count(*)::int AS n FROM outside_received")
	).rows[0].n;
	const recorded = (
		await client.query(
			"SELECT payload->>'step' AS step, count(*)::int AS n FROM facts WHERE kind = 'step_completed' AND payload->>'step' LIKE 'deliver-%' GROUP BY 1 HAVING count(*) > 1",
		)
	).rows.length;
	const firsts = [];
	for (const { key } of calls) {
		const seq = Number(key.split("@").at(-1));
		if (!firsts.includes(seq)) firsts.push(seq);
	}
	const ascending = firsts.every((seq, at) => seq === at + 1);
	const repeated = calls.length - firsts.length;
	const counts = new Map();
	for (const { worker } of calls)
		counts.set(worker, (counts.get(worker) ?? 0) + 1);
	const byWorker = [...counts];
	console.log(
		`${mode}: ${count} messages: gateway calls ${calls.length} (${repeated} a second time: ${
			calls
				.filter((c, at) => calls.findIndex((d) => d.key === c.key) !== at)
				.map((c) => `${c.key.split("@").at(-1)} by ${c.worker}`)
				.join(", ") || "none"
		}), by worker ${JSON.stringify(byWorker)}; keys the outside system kept ${received}; first calls in ascending seq order ${ascending}; messages recorded delivered more than once ${recorded}`,
	);
	await client.end();
};

await withTestDatabase(async (url) => {
	await phases[phase](url);
});
