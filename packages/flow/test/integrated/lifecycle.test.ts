import { Effect, Exit, Schema } from "effect";
import { expect, test } from "vitest";
import {
	continueAs,
	dueFlows,
	flow,
	step as flowStep,
	postgresStore,
	runFlow,
	runnable,
	type Store,
	statePage,
	waitFor,
} from "../../src/index.js";
import { withTestDatabase } from "../database.ts";

test("a segment whose run dies the moment its close lands is ended closed on Postgres: statePage and dueFlows list its next segment alone, the closed segment does not run, and its journal ends at flow_closed", async () => {
	const segmented = flow(
		"L.segment",
		(input) =>
			Effect.gen(function* () {
				if (input?.segment === 2) return yield* waitFor("msg");
				return yield* flowStep("close", continueAs({ segment: 2 }));
			}),
		{
			version: "1",
			input: Schema.Union([
				Schema.Struct({ segment: Schema.optional(Schema.Number) }),
				Schema.Undefined,
			]),
			waits: { msg: { answer: "anyone", payload: Schema.Unknown } },
		},
	);
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					let dead = false;
					const dying: Store = {
						...store,
						append: (writes, options) =>
							dead
								? Effect.die(new Error("the process died"))
								: store.append(writes, options).pipe(
										Effect.tap(() =>
											Effect.sync(() => {
												dead = writes.some((write) =>
													write.facts.some(
														(fact) => fact.type === "thread_held",
													),
												);
											}),
										),
									),
					};
					const id = "L.segment:1";
					const ran = yield* Effect.exit(
						runFlow(segmented, {
							store: dying,
							id,
							input: undefined,
							worker: "w0",
						}),
					);
					const facts = yield* store.load(id);
					expect({
						ran: Exit.isSuccess(ran) ? ran.value : "died",
						open: (yield* statePage(store, { limit: 1000 })).map(
							(row) => row.id,
						),
						due: (yield* dueFlows(store, [segmented], yield* store.clock)).map(
							(flow) => flow.id,
						),
						runs: yield* runnable(store, id),
						last: facts.at(-1)?.kind,
					}).toEqual({
						ran: `${id}#2`,
						open: [`${id}#2`],
						due: [`${id}#2`],
						runs: false,
						last: "flow_closed",
					});
				}),
			),
		),
	);
});
