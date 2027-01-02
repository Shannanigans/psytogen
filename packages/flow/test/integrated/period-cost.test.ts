import { Cause, Effect, Exit } from "effect";
import { expect, test } from "vitest";
import {
	type CostParts,
	completedSteps,
	correctCosts,
	costOfSteps,
	type NewFact,
	type PostgresStore,
	periodCost,
	postgresStore,
	recordCalls,
	type StepCost,
} from "../../src/index.js";
import { withTestDatabase } from "../database.js";

const HOUR = 3_600_000;
const MARCH = Date.UTC(2030, 2, 1);
const hour = (n: number) => new Date(MARCH + n * HOUR);

const onPostgres = (
	use: (store: PostgresStore) => Effect.Effect<unknown, unknown>,
): Promise<void> =>
	withTestDatabase(async (url) => {
		await Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					yield* use(store);
				}),
			),
		);
	});

const cost = (model: string, at: string, credits?: number): StepCost => ({
	model,
	answered: model,
	reason: "r",
	input: 10,
	output: 5,
	at,
	...(credits === undefined ? {} : { credits }),
});

const NANO = 1e9;
const toNano = <A>(spent: A): A =>
	JSON.parse(JSON.stringify(spent), (key, value) =>
		key === "credits" ? Math.round(value * NANO) / NANO : value,
	);

const current = ({ rewound, models: _, ...spent }: CostParts) =>
	toNano({
		calls: spent.calls - rewound.calls,
		unpriced: spent.unpriced - rewound.unpriced,
		credits: spent.credits - rewound.credits,
		input: spent.input - rewound.input,
		output: spent.output - rewound.output,
	});

const withoutModels = ({
	models: _,
	...spent
}: ReturnType<typeof costOfSteps>) => spent;

const kept = (store: PostgresStore) =>
	store.sql`SELECT * FROM model_costs WHERE calls <> 0 ORDER BY hour, caller, name, model`;

test("over seeded journals appended a few facts at a time, of calls priced or not, corrections and rewinds over both, the cost kept is every call recorded, those rewound a figure of their own at their last price, the rest what the same journals' steps give, whole and by flow, the one each hour's calls give, and the one the journals give when it is worked out again", () =>
	onPostgres((store) =>
		Effect.gen(function* () {
			let state = 7;
			const below = (most: number) => {
				state = (state * 48_271) % 2_147_483_647;
				return state % most;
			};
			const ids = Array.from({ length: 60 }, (_, n) => `M.f${n % 3}:${n}`);
			const corrected = (of: number, from?: string): NewFact => ({
				type: "cost_corrected",
				of,
				step: "s",
				credits: below(1_000) / 1_000,
				reason: "r",
				...(from === undefined ? {} : { from }),
			});
			for (const id of ids) {
				const facts: Array<NewFact> = [
					{
						type: "flow_started",
						flow: id.split(":", 1)[0],
						input: null,
						version: "1",
					},
				];
				while (facts.length < 20) {
					const at = facts.length;
					const does = below(10);
					facts.push(
						does < 5 || at === 1
							? {
									type: ["step_completed", "answer_misfit", "answer_lost"][
										below(3)
									] as string,
									step: "s",
									worker: "w",
									cost: cost(
										`m-${below(3)}`,
										hour(below(48)).toISOString(),
										below(4) === 0 ? undefined : below(1_000) / 1_000,
									),
								}
							: does < 8
								? corrected(1 + below(at))
								: does < 9
									? corrected(1 + below(at), "other:1")
									: { type: "rewound", to: at - below(Math.min(at, 4)) },
					);
				}
				for (let after = 0; after < facts.length; ) {
					const own = facts.slice(after, after + 1 + below(4));
					yield* store.append([{ entityId: id, facts: own, after }]);
					after += own.length;
				}
			}
			expect(yield* store.refoldCosts({ apply: false })).toMatchObject({
				wrong: 0,
			});
			yield* store.sql`UPDATE facts SET payload = jsonb_set(payload, '{cost,at}', '"2030-02-30T01:00:00.000Z"'), recorded_at = ${hour(50).toISOString()}::timestamptz WHERE entity_id = 'M.f0:0' AND seq = 2`;
			const own = (of: ReadonlyArray<string>) =>
				Effect.map(
					completedSteps(store, { ids: of, limit: 2_000 }),
					({ steps }) => toNano(costOfSteps(steps)),
				);
			const since = hour(0);
			const all = { since, until: hour(72) };
			expect(yield* store.refoldCosts({ apply: false })).toMatchObject({
				wrong: expect.toSatisfy((wrong: number) => wrong > 0),
			});
			yield* store.refoldCosts({ apply: true });

			const whole = yield* own(ids);
			expect(whole.calls).toBeGreaterThan(300);
			expect(whole.unpriced).toBeGreaterThan(30);
			const read = yield* periodCost(store, { ...all, by: "hour" });
			const { buckets, flows, services, ...total } = read;
			expect(current(read)).toEqual(withoutModels(whole));
			for (const { flow, ...spent } of flows) {
				expect(current({ ...spent, flows, services })).toEqual(
					withoutModels(
						yield* own(ids.filter((id) => id.startsWith(`${flow}:`))),
					),
				);
			}
			const hidden: Array<{ readonly cost: unknown }> = [];
			let every = 0;
			for (const id of ids) {
				const journal = yield* store.load(id);
				const turns = journal.filter(({ kind }) => kind === "rewound");
				const over = (seq: number) =>
					turns.some((turn) => turn.seq > seq && Number(turn.payload.to) < seq);
				for (const { seq, payload } of journal) {
					if (payload.cost === undefined) continue;
					every += 1;
					if (!over(seq)) continue;
					const last = journal.findLast(
						(fact) =>
							fact.kind === "cost_corrected" &&
							fact.payload.from === undefined &&
							fact.payload.of === seq &&
							over(fact.seq),
					);
					hidden.push({
						cost: {
							...(payload.cost as object),
							...(last === undefined ? {} : { credits: last.payload.credits }),
						},
					});
				}
			}
			expect(toNano(read.rewound)).toEqual(
				toNano(withoutModels(costOfSteps(hidden))),
			);
			expect(read.rewound.calls).toBeGreaterThan(50);
			expect(total.calls).toBe(every);
			expect([flows.length, services]).toEqual([3, []]);
			expect(buckets.at(-1)).toMatchObject({ from: hour(50), calls: 1 });
			expect(buckets.reduce((sum, { calls }) => sum + calls, 0)).toBe(every);
			for (const { from, ...bucket } of buckets) {
				const { buckets: _, ...one } = yield* periodCost(store, {
					since: from,
					until: new Date(from.getTime() + HOUR),
				});
				expect(toNano(bucket)).toEqual(toNano(one));
			}
		}),
	));

test("the cost kept by each append is the one worked out from the journals: a call, its correction moved to the call's own hour, a correction rewound, a call rewound and still counted as spent, a fork's calls, a service's, and 32 at once of one hour; the table made anew holds the same", () =>
	onPostgres((store) =>
		Effect.gen(function* () {
			const right = (read: number) =>
				Effect.map(store.refoldCosts({ apply: false }), (found) =>
					expect(found).toEqual({ read, wrong: 0 }),
				);
			const at = hour(1).toISOString();
			const id = "M.a:1";
			yield* store.append([
				{
					entityId: id,
					facts: [
						{ type: "flow_started", flow: "M.a", input: null, version: "1" },
						{ type: "step_completed", step: "one", cost: cost("m", at, 1) },
						{ type: "step_completed", step: "two", cost: cost("m", at) },
					],
					after: 0,
				},
			]);
			yield* right(1);
			const spent = (unit: "hour" | "day" = "hour") =>
				Effect.map(
					periodCost(store, { since: hour(0), until: hour(24), by: unit }),
					({ credits, unpriced, rewound, buckets }) => ({
						credits,
						rewound: rewound.credits,
						unpriced,
						from: buckets.map(({ from }) => from),
					}),
				);
			expect(yield* spent()).toEqual({
				credits: 1,
				rewound: 0,
				unpriced: 1,
				from: [hour(1)],
			});
			yield* correctCosts(store, id, new Map([[3, 4]]), {
				reason: "the page",
				by: "user:ada",
			});
			expect((yield* store.load(id)).at(-1)?.payload).toMatchObject({
				by: "user:ada",
			});
			expect(yield* spent("day")).toEqual({
				credits: 5,
				rewound: 0,
				unpriced: 0,
				from: [hour(0)],
			});
			yield* right(1);
			yield* store.append([
				{ entityId: id, facts: [{ type: "rewound", to: 3 }], after: 4 },
			]);
			expect(yield* spent()).toMatchObject({ credits: 1, unpriced: 1 });
			yield* store.append([
				{ entityId: id, facts: [{ type: "rewound", to: 2 }], after: 5 },
			]);
			expect(yield* spent()).toMatchObject({
				credits: 5,
				rewound: 4,
				unpriced: 0,
			});
			yield* right(2);
			yield* store.fork(id, 6, "f1");
			yield* right(2);
			const before = yield* kept(store);
			yield* Effect.forEach(
				Array.from({ length: 32 }, (_, n) => n),
				() =>
					recordCalls(
						store,
						{
							service: "search",
							caller: { source: "command", user: { id: "ada" } },
						},
						[cost("m", at, 0.1)],
					),
				{ concurrency: "unbounded" },
			);
			yield* right(3);
			expect(yield* kept(store)).toHaveLength(before.length + 1);
			yield* store.sql`DROP TABLE model_costs`;
			yield* store.setup;
			yield* right(3);
			const { services } = yield* periodCost(store, {
				since: hour(1),
				until: hour(2),
			});
			expect(services).toMatchObject([
				{ service: "search", calls: 32, credits: 3.2, input: 320, output: 160 },
			]);
		}),
	));

test("a period that is not whole hours or days, or asks more buckets than one reading answers, is refused with what to ask", () =>
	onPostgres((store) =>
		Effect.gen(function* () {
			for (const [query, said] of [
				[{ since: hour(1), until: hour(1) }, "is not before until"],
				[
					{ since: new Date(MARCH + 1), until: hour(1) },
					"is not whole hours in UTC",
				],
				[
					{ since: hour(1), until: hour(25), by: "day" },
					"is not whole days in UTC",
				],
				[
					{ since: hour(0), until: hour(1_001), by: "hour" },
					"1001 hours are over the 1000",
				],
			] as const) {
				const exit = yield* Effect.exit(periodCost(store, query));
				expect(
					Exit.isFailure(exit) && String(Cause.squash(exit.cause)),
				).toContain(said);
			}
		}),
	));
