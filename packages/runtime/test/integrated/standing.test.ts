import type { Fixed } from "@psytogen/flow";
import {
	type AnyFlow,
	continueAs,
	endFlow,
	FlowContext,
	flow,
	migrate,
	NotMigrated,
	type PostgresStore,
	postgresStore,
	StoreError,
	stage,
	step,
	type WorkerOptions,
	wait,
} from "@psytogen/flow";
import { ddl, requiredTables } from "@psytogen/flow/schema";
import { Effect, Schema } from "effect";
import { expect, test, vi } from "vitest";
import { withTestDatabase } from "../../../flow/test/database.js";
import type { Registration } from "../../src/registration.js";
import {
	mountWorker,
	type StopWork,
	unansweredStarts,
	workerStoppedSince,
} from "../../src/worker.js";

const starts = vi.hoisted(() => ({
	within: undefined as WorkerOptions["startTimeout"],
}));

vi.mock("@psytogen/flow", async (original) => {
	const actual = await original<typeof import("@psytogen/flow")>();
	return {
		...actual,
		runWorker: (options: WorkerOptions) =>
			actual.runWorker({ startTimeout: starts.within, ...options }),
	};
});

const ID = "Order.walk:standing";

const walkOf = (body: Effect.Effect<unknown, unknown, FlowContext>) =>
	flow("Order.walk", () => body, {
		version: "1",
		input: Schema.Struct({}),
		waits: { retry: { answer: "anyone" } },
	});

const look = step("look", Effect.succeed({ result: "seen" }));

const own = (walk: AnyFlow, standing: readonly string[]): Registration => ({
	flows: [walk],
	inline: [],
	followers: [],
	tables: [],
	rebuilds: {},
	standing,
});

const failingOnce = (store: PostgresStore, lands: boolean): PostgresStore => {
	let failed = false;
	return {
		...store,
		append: (writes, options) => {
			if (failed || writes[0]?.facts[0]?.type !== "flow_started")
				return store.append(writes, options);
			failed = true;
			const lost = Effect.fail(
				new StoreError({ cause: new Error("planted refusal") }),
			);
			return lands ? Effect.andThen(store.append(writes, options), lost) : lost;
		},
	};
};

const on = <A>(
	url: string,
	use: (store: PostgresStore) => Effect.Effect<A, unknown>,
) => Effect.runPromise(Effect.scoped(Effect.flatMap(postgresStore(url), use)));

const kindsOf = (url: string, id = ID) =>
	on(url, (store) =>
		Effect.map(store.load(id), (facts) => facts.map(({ kind }) => kind)),
	);

const withWorkers = (
	use: (
		url: string,
		mounted: (
			walk: AnyFlow,
			worker: string,
			wrap?: (store: PostgresStore) => PostgresStore,
			standing?: readonly string[],
		) => Promise<() => Promise<void>>,
		begins: ReadonlyArray<StopWork>,
	) => Promise<void>,
) =>
	withTestDatabase(async (url) => {
		const stops: Array<() => Promise<void>> = [];
		const begins: Array<StopWork> = [];
		await on(url, ({ sql }) =>
			Effect.gen(function* () {
				for (const table of Object.values(requiredTables))
					for (const statement of ddl(table)) yield* sql.unsafe(statement);
			}),
		);
		try {
			const mounted = async (
				walk: AnyFlow,
				worker: string,
				wrap = (store: PostgresStore) => store,
				standing: readonly string[] = ["Order.walk"],
			) => {
				let stop = async () => {};
				await mountWorker(
					[own(walk, standing)],
					{
						sessions: false,
						closing: (closing) => {
							stop = closing;
							stops.push(closing);
						},
						stopping: (begin) => begins.push(begin),
						close: () => {},
					},
					{
						open: () =>
							Effect.map(postgresStore(url), (store) => ({
								store: wrap(store),
							})),
						mismatchLines: () => [],
						limits: {
							STEP_TIMEOUT: undefined,
							FLOWS: {},
							ADDRESS_WINDOW: "1 hour",
							ADDRESS_STARTS: undefined,
							ADDRESS_SIGNALS: undefined,
							ADDRESSES: 1,
						},
						worker,
					},
				);
				return () => stop();
			};
			await use(url, mounted, begins);
		} finally {
			for (const stop of stops) await stop();
		}
	});

test(
	"workers starting at once, and one starting after, begin a flow listed standing once, and it runs",
	() =>
		withWorkers(async (url, mounted) => {
			const walk = walkOf(look);
			await Promise.all(
				["a", "b", "c", "d"].map((each) => mounted(walk, each)),
			);
			await vi.waitFor(
				async () => expect(await kindsOf(url)).toContain("flow_completed"),
				{ timeout: 20_000 },
			);
			const whole = await kindsOf(url);
			await mounted(walk, "later");
			expect(await kindsOf(url)).toEqual(whole);
			expect(whole.filter((kind) => kind === "flow_started")).toHaveLength(1);
		}),
	60_000,
);

test(
	"a worker told its server stops cuts a step that outlives the time given, told as one flow, for another to begin again, and keeps its store open until it closes",
	() =>
		withWorkers(async (url, mounted, begins) => {
			let runs = 0;
			const walk = walkOf(
				step(
					"look",
					Effect.suspend(() => {
						runs += 1;
						return runs === 1
							? Effect.never
							: Effect.succeed({ result: "seen" });
					}),
				),
			);
			let held: PostgresStore | undefined;
			const stop = await mounted(walk, "old", (store) => {
				held = store;
				return store;
			});
			const read = () =>
				Effect.runPromise(held?.load(ID) ?? Effect.die("not opened"));
			await vi.waitFor(() => expect(runs).toBe(1), { timeout: 20_000 });
			const told = Promise.all(begins.map((begin) => begin(500)));
			expect(await told).toEqual([1]);
			await mounted(walk, "new");
			await vi.waitFor(
				async () => expect(await kindsOf(url)).toContain("flow_completed"),
				{ timeout: 20_000 },
			);
			expect((await read()).map(({ kind }) => kind)).toEqual([
				"flow_started",
				"step_started",
				"step_started",
				"step_completed",
				"flow_completed",
			]);
			expect(runs).toBe(2);
			await stop();
			await expect(read()).rejects.toThrow();
		}),
	60_000,
);

test.each([2, 5])(
	"%i workers whose first start of a standing flow the store fails, before it lands or its answer lost, all mount and leave it begun and run once",
	(many) =>
		withWorkers(async (url, mounted) => {
			const printed = vi.spyOn(console, "error").mockImplementation(() => {});
			try {
				const walk = walkOf(look);
				await Promise.all(
					Array.from({ length: many }, (_, at) =>
						mounted(walk, `w${at}`, (store) =>
							failingOnce(store, many === 5 && at === 0),
						),
					),
				);
				await vi.waitFor(
					async () => expect(await kindsOf(url)).toContain("flow_completed"),
					{ timeout: 20_000 },
				);
				expect(await kindsOf(url)).toEqual([
					"flow_started",
					"step_started",
					"step_completed",
					"flow_completed",
				]);
				expect(printed.mock.calls.flat()).toContain(
					`flow ${ID} failed and its failure could not be recorded: planted refusal; tried again in 1 s`,
				);
			} finally {
				printed.mockRestore();
			}
		}),
	60_000,
);

test(
	"a standing flow's start the database leaves unanswered is listed by unansweredStarts until it answers, or the worker stops",
	() =>
		withWorkers(async (_url, mounted) => {
			const printed = vi.spyOn(console, "error").mockImplementation(() => {});
			starts.within = "1 second";
			try {
				const answer = Promise.withResolvers<void>();
				const silent = (store: PostgresStore): PostgresStore => ({
					...store,
					append: (writes, options) =>
						Effect.andThen(
							Effect.promise(() => answer.promise),
							store.append(writes, options),
						),
				});
				const listed = () => unansweredStarts().map(({ id }) => id);
				const told = () =>
					printed.mock.calls
						.splice(0)
						.flat()
						.filter((line) => line.startsWith("health: the start of"));
				const line = (words: string) =>
					expect.stringMatching(
						new RegExp(`^health: the start of ${ID}: ${words}`),
					);
				const unanswered = () =>
					vi.waitFor(() => expect(listed()).toEqual([ID]), { timeout: 10_000 });
				const stop = await mounted(walkOf(look), "a", silent);
				expect(listed()).toEqual([]);
				await unanswered();
				await stop();
				expect(listed()).toEqual([]);
				expect(told()).toEqual([
					line("since \\S+Z: the database has not answered it; "),
					line("waited for no more, after a trouble since \\S+Z$"),
				]);
				await mounted(walkOf(look), "b", silent);
				await unanswered();
				answer.resolve();
				await vi.waitFor(() => expect(listed()).toEqual([]), {
					timeout: 20_000,
				});
			} finally {
				starts.within = undefined;
				printed.mockRestore();
			}
		}),
	60_000,
);

test(
	"workerStoppedSince: since the mount until the worker has outlived an interval, one that dies as it begins never; since a sweep first failed until one reads again; since its stop",
	() =>
		withWorkers(async (_url, mounted) => {
			const printed = vi.spyOn(console, "error").mockImplementation(() => {});
			const told = () =>
				printed.mock.calls
					.splice(0)
					.flat()
					.filter((line) => line.startsWith("health: the worker"));
			let connections = 2;
			let begun = 0;
			let reads = true;
			const planted = (store: PostgresStore): PostgresStore => ({
				...store,
				get maxConnections() {
					begun += 1;
					return connections;
				},
				clock: Effect.suspend(() =>
					reads
						? store.clock
						: Effect.fail(new StoreError({ cause: new Error("planted") })),
				),
			});
			const until = (stopped: boolean) =>
				vi.waitFor(
					() => expect(workerStoppedSince() !== undefined).toBe(stopped),
					{ timeout: 20_000 },
				);
			try {
				const before = Date.now();
				const stop = await mounted(walkOf(look), "a", planted, []);
				const since = workerStoppedSince();
				expect(since?.getTime()).toBeGreaterThanOrEqual(before);
				await vi.waitFor(() => expect(begun).toBeGreaterThan(2), {
					timeout: 20_000,
				});
				expect(workerStoppedSince()).toBe(since);
				const from = `since ${since?.toISOString()}`;
				expect(told()).toEqual([
					expect.stringContaining(`: ${from}: it failed: `),
				]);
				connections = 10;
				await until(false);
				expect(told()).toEqual([
					`health: the worker: well again, after a trouble ${from}`,
				]);
				reads = false;
				await until(true);
				reads = true;
				await until(false);
				expect(told()).toEqual([
					expect.stringContaining("the sweep cannot read the journal: "),
					expect.stringContaining("well again, after a trouble since "),
				]);
				await stop();
				expect(workerStoppedSince()).toBeDefined();
			} finally {
				printed.mockRestore();
			}
		}),
	60_000,
);

const NEXT = `${ID}#2`;

const begun = (url: string, walk: AnyFlow, by: "user:ada" | "user:ben") =>
	on(url, (store) =>
		migrate(store, walk, ID, { standing: true, apply: true, by }),
	);

test.each([
	{
		stands: "held",
		look: step("look", Effect.fail("no column"), { attempts: 1 }),
		landed: "flow_held",
		says: [
			expect.stringMatching(
				/^flow .*#2 held: step "look" failed.*; nothing does/s,
			),
		],
	},
	{ stands: "waiting", look, landed: "wait_started", says: [] },
])(
	"the next boot says of a standing flow whose thread's current segment is $stands what an engineer must know, and that one ended is; migrated, once however many ask, a worker runs it on",
	({ look, landed, says }) =>
		withWorkers(async (url, mounted) => {
			const printed = vi.spyOn(console, "error").mockImplementation(() => {});
			const walk = walkOf(
				Effect.gen(function* () {
					const { id } = yield* FlowContext;
					if (id === ID) return yield* step("close", continueAs({}));
					yield* look;
					yield* wait("rest", "1 hour");
				}),
			);
			const boot = async (worker: string) => {
				const stop = await mounted(walk, worker);
				await vi.waitFor(
					async () => expect(await kindsOf(url, NEXT)).toContain(landed),
					{ timeout: 20_000 },
				);
				await new Promise((resolve) => setTimeout(resolve, 500));
				await stop();
				return printed.mock.calls.splice(0).flat();
			};
			try {
				await boot("a");
				expect(await boot("b")).toEqual(says);
				await on(url, (store) => endFlow(store, ID, { reason: "not wanted" }));
				expect(await boot("c")).toEqual([
					`flow ${NEXT} failed: ended: not wanted; nothing does this standing flow's work until it runs again; next: psytogen migrate ${NEXT} --apply --by user:<id>`,
				]);
				const booted = mounted(walk, "during");
				const again = await Promise.allSettled(
					(["user:ada", "user:ben"] as const).map((by) => begun(url, walk, by)),
				);
				await booted;
				expect(
					again.filter(({ status }) => status === "fulfilled"),
				).toHaveLength(1);
				expect((await kindsOf(url, NEXT)).at(-1)).toBe("flow_closed");
				expect((await kindsOf(url, `${ID}#3`))[0]).toBe("flow_started");
				await mounted(walk, "d");
				await mounted(walk, "e");
				await vi.waitFor(
					async () => expect(await kindsOf(url, `${ID}#3`)).toContain(landed),
					{ timeout: 20_000 },
				);
				expect(await kindsOf(url, `${ID}#4`)).toEqual([]);
			} finally {
				printed.mockRestore();
			}
		}),
	60_000,
);

test(
	"a standing flow ended in the middle of a step that writes goes on at that step, each write made once; out of standing and ended, a boot says nothing of it and nothing begins it again",
	() =>
		withWorkers(async (url, mounted) => {
			const printed = vi.spyOn(console, "error").mockImplementation(() => {});
			try {
				const midway = Promise.withResolvers<void>();
				let runs = 0;
				const writes = <const N>(
					name: Fixed<N>,
					after: Effect.Effect<unknown> = Effect.void,
				) =>
					step(
						name,
						Effect.gen(function* () {
							yield* stage({
								entityId: `Order:${name}`,
								facts: [{ type: "Made" }],
							});
							yield* after;
							return { result: name };
						}),
					);
				const stopped = Effect.suspend(() => {
					runs += 1;
					if (runs > 1) return Effect.void;
					midway.resolve();
					return Effect.never;
				});
				const walk = walkOf(
					Effect.gen(function* () {
						yield* writes("first");
						yield* writes("second", stopped);
						yield* writes("third");
						yield* wait("rest", "1 hour");
					}),
				);
				const made = async () =>
					(
						await Promise.all(
							["first", "second", "third"].map((name) =>
								kindsOf(url, `Order:${name}`),
							),
						)
					).map((kinds) => kinds.length);
				const stop = await mounted(walk, "a");
				await midway.promise;
				await stop();
				await on(url, (store) => endFlow(store, ID, { reason: "wrong id" }));
				expect(await made()).toEqual([1, 0, 0]);
				await begun(url, walk, "user:ada");
				const second = await mounted(walk, "b");
				await vi.waitFor(
					async () =>
						expect(await kindsOf(url, NEXT)).toContain("wait_started"),
					{ timeout: 20_000 },
				);
				await second();
				expect([await made(), runs]).toEqual([[1, 1, 1], 2]);

				await on(url, (store) => endFlow(store, ID, { reason: "not wanted" }));
				const kept = await kindsOf(url, NEXT);
				printed.mockClear();
				await mounted(walk, "c", undefined, []);
				await new Promise((resolve) => setTimeout(resolve, 500));
				expect(printed.mock.calls).toEqual([]);
				await expect(
					on(url, (store) => migrate(store, walk, ID, { apply: true })),
				).rejects.toThrow(NotMigrated);
				expect(await kindsOf(url, NEXT)).toEqual(kept);
			} finally {
				printed.mockRestore();
			}
		}),
	60_000,
);

test(
	"a standing flow its own body fails for good is said as it fails, with what begins it again",
	() =>
		withWorkers(async (_url, mounted) => {
			const printed = vi.spyOn(console, "error").mockImplementation(() => {});
			try {
				await mounted(
					walkOf(step("look", Effect.fail("no"), { attempts: 1, final: true })),
					"a",
				);
				await vi.waitFor(() => expect(printed).toHaveBeenCalled(), {
					timeout: 20_000,
				});
				expect(printed.mock.calls.flat()).toEqual([
					expect.stringMatching(
						/^flow Order\.walk:standing failed: .*; nothing does .*; next: psytogen migrate Order\.walk:standing --apply --by user:<id>$/s,
					),
				]);
			} finally {
				printed.mockRestore();
			}
		}),
	60_000,
);
