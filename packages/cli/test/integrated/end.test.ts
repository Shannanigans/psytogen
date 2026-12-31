import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	flow,
	migrate,
	migration,
	type PostgresStore,
	postgresStore,
	provideCaller,
	runFlow,
	runWorker,
	signal,
	started,
	startFlow,
	step,
	waitFor,
} from "@psytogen/flow";
import { Effect, Fiber, Schema } from "effect";
import { expect, test } from "vitest";
import { withTestDatabase } from "../../../flow/test/database.js";

const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const CLI = join(REPO, "packages/cli/dist/main.js");
const ID = "Order.ship:1";

const SHIP = flow(
	"Order.ship",
	() =>
		Effect.gen(function* () {
			yield* step("pack", Effect.succeed({ result: "packed" }));
			yield* waitFor("go");
		}),
	{
		waits: { retry: { answer: "anyone" } },
		version: "1",
		input: Schema.Struct({}),
	},
);

const withStore = <A>(
	url: string,
	use: (store: PostgresStore) => Effect.Effect<A, unknown>,
): Promise<A> =>
	Effect.runPromise(Effect.scoped(Effect.flatMap(postgresStore(url), use)));

const journal = (url: string) =>
	withStore(url, (store) =>
		Effect.map(store.load(ID), (facts) =>
			facts.map((fact) => ({ seq: fact.seq, ...fact.payload })),
		),
	);

const states = (store: PostgresStore) =>
	Effect.forEach(["Order.whole:1", "Order.send:1", "Order.pack:1"], (id) =>
		Effect.map(store.instance(id), (row) => row?.state),
	);

const end = (...argv: string[]) =>
	spawnSync(process.execPath, [CLI, "end", ...argv], {
		cwd: REPO,
		encoding: "utf8",
		env: { ...process.env, NO_COLOR: "1" },
	});

test("a flow held for its body on Postgres is ended by psytogen end, exit 0, its journal's last fact the end, by nobody when no --by is given; ended, it is refused, exit 2, nothing written", async () => {
	await withTestDatabase(async (url) => {
		await withStore(url, (store) =>
			Effect.gen(function* () {
				yield* store.setup;
				yield* startFlow(store, {
					flow: SHIP,
					id: ID,
					input: {},
				});
				const worker = yield* Effect.forkChild(
					runWorker({
						store,
						worker: "test",
						flows: [SHIP],
						interval: "100 millis",
					}),
				);
				yield* Effect.sleep("1000 millis");
				yield* Fiber.interrupt(worker);
			}),
		);
		const held = await journal(url);
		expect(held.at(-1)).toMatchObject({ type: "flow_held", reason: "body" });
		const ended = end(ID, "--reason", "wrong order", "--database", url);
		expect(ended.stderr).toBe("");
		expect(ended.status).toBe(0);
		const after = await journal(url);
		expect(after).toHaveLength(held.length + 1);
		expect(after.at(-1)).toEqual({
			seq: held.length + 1,
			type: "flow_failed",
			error: "ended: wrong order",
			reason: "wrong order",
		});
		expect(ended.stdout).toBe(
			`ended ${ID} at seq ${held.length + 1}: wrong order\n`,
		);
		const again = end(ID, "--reason", "wrong order", "--database", url);
		expect(again.status).toBe(2);
		expect(again.stdout).toBe("");
		expect(again.stderr).toBe(
			`psytogen: end: ${ID} is not ended: it is over already (ended); next: end one that is not\n`,
		);
		expect(await journal(url)).toEqual(after);
	});
});

test("a waiting flow of a version no worker runs is ended by psytogen end with its signal untaken on its inbox: its parent takes the end, its own child runs on, its timer never wakes it, and a signal after it is refused", async () => {
	const waits = { go: { answer: "anyone" as const } };
	const child = flow("Order.pack", () => waitFor("go"), {
		waits,
		version: "1",
		input: Schema.Struct({}),
	});
	const old = flow(
		"Order.send",
		() =>
			Effect.gen(function* () {
				yield* step(
					"start",
					started(child, "Order.pack:1", {}).pipe(Effect.as({ result: null })),
				);
				return yield* waitFor("go", { within: "2 seconds" });
			}),
		{ waits, version: "1", input: Schema.Struct({}) },
	);
	const parent = flow(
		"Order.whole",
		() =>
			Effect.gen(function* () {
				yield* step(
					"start",
					started(old, "Order.send:1", {}).pipe(Effect.as({ result: null })),
				);
				return yield* waitFor("sent", { from: "Order.send:1" });
			}),
		{
			waits: { sent: { answer: "flow" } },
			version: "1",
			input: Schema.Struct({}),
		},
	);
	await withTestDatabase(async (url) => {
		await withStore(url, (store) =>
			Effect.gen(function* () {
				yield* store.setup;
				for (const [definition, id] of [
					[parent, "Order.whole:1"],
					[old, "Order.send:1"],
					[child, "Order.pack:1"],
				] as const) {
					yield* Effect.exit(
						runFlow(definition, { store, id, input: {}, worker: "test" }),
					);
				}
				yield* signal(store, old, "Order.send:1", "go", null).pipe(
					provideCaller({ source: "command", user: { id: "person" } }),
				);
				expect(yield* states(store)).toEqual(["waiting", "waiting", "waiting"]);
			}),
		);
		const ended = end(
			"Order.send:1",
			...["--reason", "replaced", "--by", "user:ops", "--database", url],
		);
		expect([ended.status, ended.stderr]).toEqual([0, ""]);
		expect(ended.stdout).toMatch(
			/^ended Order\.send:1 at seq \d+: replaced\n$/,
		);
		await withStore(url, (store) =>
			Effect.gen(function* () {
				expect(yield* states(store)).toEqual(["waiting", "ended", "waiting"]);
				const before = yield* store.load("Order.send:1");
				expect(before.map((fact) => fact.kind).slice(-2)).toEqual([
					"wait_started",
					"flow_failed",
				]);
				const worker = yield* Effect.forkChild(
					runWorker({
						store,
						worker: "test",
						flows: [parent, old, child],
						interval: "100 millis",
					}),
				);
				yield* Effect.sleep("2500 millis");
				yield* Fiber.interrupt(worker);
				expect(yield* store.load("Order.send:1")).toEqual(before);
				expect(yield* states(store)).toEqual(["completed", "ended", "waiting"]);
				expect(
					(yield* store.load("Order.whole:1")).at(-1)?.payload,
				).toMatchObject({
					result: { ended: "failed", error: "ended by user:ops: replaced" },
				});
				expect(
					yield* Effect.flip(
						signal(store, old, "Order.send:1", "go", null).pipe(
							provideCaller({ source: "command", user: { id: "person" } }),
						),
					),
				).toMatchObject({ _tag: "FlowEnded", end: "ended" });
			}),
		);
	});
}, 30_000);

test("an instance a migration crossed is ended by the id it was started at, the line naming the segment ended, exit 0; asked again it is refused naming that one", async () => {
	const body = () => waitFor("go");
	const waits = { go: { answer: "anyone" as const } };
	const old = flow("Order.pick", body, {
		waits,
		version: "1",
		input: Schema.Struct({}),
	});
	const now = flow("Order.pick", body, {
		waits,
		version: "2",
		input: Schema.Struct({}),
		migrations: { "1": migration() },
	});
	const id = "Order.pick:1";
	await withTestDatabase(async (url) => {
		await withStore(url, (store) =>
			Effect.gen(function* () {
				yield* store.setup;
				yield* Effect.exit(
					runFlow(old, { store, id, input: {}, worker: "test" }),
				);
				yield* migrate(store, now, id, { apply: true });
			}),
		);
		const argv = [id, "--reason", "no stock", "--database", url];
		const ended = end(...argv);
		expect([ended.status, ended.stdout, ended.stderr]).toEqual([
			0,
			`ended ${id}#2 (the current segment of ${id}) at seq 2: no stock\n`,
			"",
		]);
		const again = end(...argv);
		expect([again.status, again.stderr]).toEqual([
			2,
			`psytogen: end: ${id}#2 is not ended: it is over already (ended); next: end one that is not\n`,
		]);
	});
});
