import { Deferred, Effect, Exit, Schema } from "effect";
import { expect, test } from "vitest";
import { flow, runFlow, step } from "../../src/flow.ts";
import { type Model, scriptedModel } from "../../src/model.ts";
import { flatRate } from "../../src/rate.ts";
import { runWorker } from "../../src/runner.ts";
import { completedSteps } from "../../src/running.ts";
import { type PostgresStore, postgresStore } from "../../src/store.ts";
import { ask, costOfSteps, priced } from "../../src/tool.ts";
import { withTestDatabase } from "../database.ts";

test("two holders of one step on Postgres: the one fenced out records its call while the other's is running, whose commit lands all the same, and the row stays completed", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					const usage = { model: "scripted", input: 1000, output: 0 };
					const id = "f:lost-1";
					const asking = (before: Effect.Effect<unknown>) => {
						const scripted = scriptedModel([{ text: "hi", usage }]);
						const model: Model = {
							id: "scripted",
							call: (request) => Effect.andThen(before, scripted.call(request)),
						};
						return priced(
							flow("asking", () => ask("a", model, { prompt: "hello" }), {
								version: "1",
								input: Schema.Undefined,
							}),
							{ rates: { scripted: flatRate({ input: 1, output: 1 }) } },
						);
					};
					const run = (before: Effect.Effect<unknown>, worker: string) =>
						Effect.exit(
							runFlow(asking(before), { store, id, input: undefined, worker }),
						);
					const overtaken = Promise.withResolvers<void>();
					const recorded = Promise.withResolvers<void>();
					const landing = Effect.sync(() => overtaken.resolve()).pipe(
						Effect.andThen(Effect.promise(() => recorded.promise)),
					);
					const second = Promise.withResolvers<Exit.Exit<unknown, unknown>>();
					const first = yield* run(
						Effect.promise(async () => {
							Effect.runPromise(run(landing, "w2")).then(second.resolve);
							await overtaken.promise;
						}),
						"w1",
					);
					expect(Exit.isFailure(first)).toBe(true);
					recorded.resolve();
					expect(
						Exit.isSuccess(yield* Effect.promise(() => second.promise)),
					).toBe(true);
					const { steps } = yield* completedSteps(store, {
						ids: [id],
						limit: 10,
					});
					expect(steps.map(({ kind }) => kind).sort()).toEqual([
						"answer_lost",
						"step_completed",
					]);
					expect(costOfSteps(steps)).toMatchObject({
						calls: 2,
						credits: 0.002,
					});
					expect((yield* store.rows([id]))[0]?.state).toBe("completed");
				}),
			),
		),
	);
}, 60_000);

test("a run's failure is recorded though a lost cost lands between its read and its write", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					const id = "f:lost-2";
					let late = false;
					const beside: PostgresStore = {
						...store,
						append: (writes, options) => {
							const failing = writes.some(({ facts }) =>
								facts.some(({ type }) => type === "run_failed"),
							);
							if (!failing || late) return store.append(writes, options);
							late = true;
							const lost = { type: "answer_lost", step: "a", cost: {} };
							return Effect.andThen(
								store.append([{ entityId: id, facts: [lost] }]),
								store.append(writes, options),
							);
						},
					};
					const refusing = flow(
						"refusing",
						() => step("a", Effect.fail("no")),
						{
							version: "1",
							input: Schema.Undefined,
						},
					);
					const failed = yield* Deferred.make<void>();
					yield* Effect.forkScoped(
						runWorker({
							store: beside,
							worker: "w1",
							flows: [refusing],
							start: [{ flow: refusing, id, input: undefined }],
							interval: "50 millis",
							onEvent: (event) => {
								if (event.type === "flow-failed") {
									Effect.runSync(Deferred.succeed(failed, undefined));
								}
							},
						}),
					);
					yield* Deferred.await(failed);
					expect(
						(yield* store.load(id)).slice(0, 4).map(({ kind }) => kind),
					).toEqual([
						"flow_started",
						"step_started",
						"answer_lost",
						"run_failed",
					]);
					expect((yield* store.rows([id]))[0]?.state).toBe("failing");
				}),
			),
		),
	);
}, 60_000);
