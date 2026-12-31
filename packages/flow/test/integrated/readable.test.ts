import { Cause, Effect, Exit, Schema } from "effect";
import { describe, expect, test } from "vitest";
import type { Caller, Fact, PostgresStore } from "../../src/index.js";
import {
	flow,
	inStep,
	JournalStore,
	postgresStore,
	readFact,
	runFlow,
	runService,
	service,
	signal,
	stage,
	startFlow,
	step,
	waitFor,
} from "../../src/index.js";
import { withTestDatabase } from "../database.ts";
import { sentBy } from "../fixtures/callers.ts";

const Proposed = Schema.Struct({
	type: Schema.Literal("Proposed"),
	resolution: Schema.String,
});

const Scored = Schema.Struct({
	type: Schema.Literal("Scored"),
	score: Schema.Number,
});

const facts = Schema.Union([Proposed, Scored]);

const resolutions = (id: string) =>
	Effect.gen(function* () {
		const store = yield* JournalStore;
		const held: ReadonlyArray<Fact> = yield* Effect.orDie(
			store.load(`Ticket:${id}`),
		);
		return {
			read: held.flatMap((fact) => {
				const each = readFact(fact, facts, { versions: {}, upcast: {} });
				return each?.type === "Proposed" ? [each.resolution] : [];
			}),
			seq: held.at(-1)?.seq ?? 0,
		};
	});

const proposing = (resolution: Schema.Codec<unknown, unknown>) =>
	service({
		name: "propose",
		description: "Records a proposed resolution on a ticket.",
		input: Schema.Struct({ id: Schema.String, resolution }),
		run: ({ id, resolution }) =>
			Effect.gen(function* () {
				ran += 1;
				const { seq } = yield* resolutions(id);
				yield* stage({
					entityId: `Ticket:${id}`,
					facts: [{ type: "Proposed", resolution }],
					after: seq,
					versions: { Proposed: 1 },
					schema: facts,
				});
				return seq + 1;
			}),
	});

let ran = 0;

const closing = (propose: ReturnType<typeof proposing>) =>
	flow(
		"Ticket.close",
		(input) =>
			Effect.gen(function* () {
				const next = yield* waitFor<{ resolution: string }>("propose");
				return yield* step(
					"propose",
					inStep(propose, { id: input.id, resolution: next.resolution }),
					{ attempts: 1, final: true },
				);
			}),
		{
			version: "1",
			input: Schema.Struct({ id: Schema.String }),
			waits: { propose: { answer: "anyone", payload: Schema.Unknown } },
		},
	);

const ID = "Ticket.close:t";

const onPostgres = (
	use: (store: PostgresStore) => Effect.Effect<void, unknown, Caller>,
) =>
	withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					yield* use(store);
				}),
			).pipe(sentBy()),
		),
	);

const proposed = (
	store: PostgresStore,
	payload: unknown,
	propose: ReturnType<typeof proposing>,
) =>
	Effect.gen(function* () {
		ran = 0;
		const close = closing(propose);
		const options = { store, id: ID, input: { id: "t" }, worker: "w" };
		yield* startFlow(store, {
			flow: close,
			id: ID,
			input: { id: "t" },
		});
		yield* Effect.flip(runFlow(close, options));
		yield* signal(store, close, ID, "propose", payload);
		return yield* Effect.exit(runFlow(close, options));
	});

describe("nothing is journalled that will not read back", () => {
	test("a signal's payload a step hands to inStep that the service's schema refuses fails the step invalid, naming the field, before the service runs: the flow ends failed, the entity holds nothing and still reads", async () => {
		await onPostgres((store) =>
			Effect.gen(function* () {
				const exit = yield* proposed(store, {}, proposing(Schema.String));
				expect(Exit.isFailure(exit)).toBe(true);
				expect(ran).toBe(0);
				const failed = (yield* store.load(ID)).filter(
					(fact) => fact.kind === "step_failed",
				);
				expect(failed).toHaveLength(1);
				expect(String(failed[0]?.payload.error)).toBe(
					'propose: its input does not match its schema (Expected string at ["resolution"]); next: give propose an input its schema reads: check a value from a signal, a report or a model before the step',
				);
				expect((yield* store.load(ID)).at(-1)?.kind).toBe("flow_failed");
				expect(yield* store.load("Ticket:t")).toEqual([]);
				expect(
					yield* runService(
						service({
							name: "read",
							description: "Reads a ticket's resolutions.",
							input: Schema.Struct({}),
							run: () => Effect.map(resolutions("t"), ({ read }) => read),
						}),
						{},
						{ source: "command", user: undefined },
						store,
					),
				).toEqual([]);
			}),
		);
	});

	test("a fact its module's schema does not read dies the commit naming the kind and why, nothing landing, through a step and through runService, read as the store will hold it (a NaN held as null); one it reads lands", async () => {
		await onPostgres((store) =>
			Effect.gen(function* () {
				const loose = proposing(Schema.Unknown);
				const exit = yield* proposed(store, {}, loose);
				expect(ran).toBe(1);
				const message = Exit.isFailure(exit)
					? String(Cause.squash(exit.cause))
					: "";
				expect(message).toContain(
					"records a Proposed on Ticket:t that its module's facts do not read: resolution: Missing key",
				);
				expect(yield* store.load("Ticket:t")).toEqual([]);
				expect(
					(yield* store.load(ID)).some(
						(fact) => fact.kind === "step_completed",
					),
				).toBe(false);
				const outside = yield* Effect.exit(
					runService(
						loose,
						{ id: "u", resolution: 7 },
						{ source: "command", user: undefined },
						store,
					),
				);
				expect(
					String(Exit.isFailure(outside) && Cause.squash(outside.cause)),
				).toContain(
					"records a Proposed on Ticket:u that its module's facts do not read: resolution: Expected string",
				);
				expect(
					yield* runService(
						loose,
						{ id: "u", resolution: "ok" },
						{ source: "command", user: undefined },
						store,
					),
				).toBe(1);
				expect(
					(yield* store.load("Ticket:u")).map((fact) => fact.payload),
				).toEqual([{ type: "Proposed", resolution: "ok" }]);
				const scored = yield* Effect.exit(
					runService(
						service({
							name: "score",
							description: "Records a ticket's score.",
							input: Schema.Struct({ score: Schema.Number }),
							run: ({ score }) =>
								stage({
									entityId: "Ticket:v",
									facts: [{ type: "Scored", score }],
									after: 0,
									versions: { Scored: 1 },
									schema: facts,
								}),
						}),
						{ score: Number.NaN },
						{ source: "command", user: undefined },
						store,
					),
				);
				expect(
					String(Exit.isFailure(scored) && Cause.squash(scored.cause)),
				).toContain(
					"records a Scored on Ticket:v that its module's facts do not read: score: Expected number",
				);
				expect(yield* store.load("Ticket:v")).toEqual([]);
			}),
		);
	});
});
