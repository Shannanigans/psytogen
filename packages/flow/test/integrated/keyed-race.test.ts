import { Deferred, Effect, Schema } from "effect";
import { describe, expect, test } from "vitest";
import {
	type Calling,
	flow,
	gateway,
	JournalStore,
	type PostgresStore,
	postgresStore,
	repository,
	runService,
	service,
	stage,
	stageStart,
	staleRefused,
	step,
} from "../../src/index.js";
import { withTestDatabase } from "../database.js";

const ADA: Calling = { source: "command", user: { id: "ada" } };

const outcome = <A, E>(effect: Effect.Effect<A, E>) =>
	Effect.match(effect, {
		onSuccess: (value) => `answered ${JSON.stringify(value)}`,
		onFailure: (error) =>
			`refused ${(error as { _tag?: string; kind?: string })._tag ?? (error as { kind?: string }).kind ?? String(error)}`,
	});

const gated = (
	store: PostgresStore,
	n: number,
	open: Deferred.Deferred<void>,
): PostgresStore => {
	let asked = 0;
	return {
		...store,
		append: (writes, options) =>
			Effect.gen(function* () {
				asked += 1;
				if (asked === n) yield* Deferred.succeed(open, undefined);
				yield* Deferred.await(open);
				return yield* store.append(writes, options);
			}),
	};
};

const noted = repository((id: string, text: string) =>
	Effect.gen(function* () {
		const store = yield* JournalStore;
		const seq = yield* store.highest(id);
		yield* stage({
			entityId: id,
			facts: [{ type: "noted", text }],
			after: seq,
		});
		return seq + 1;
	}).pipe(Effect.orDie),
);

const note = service({
	name: "note",
	description: "Notes a text on an entity.",
	input: Schema.Struct({ id: Schema.String, text: Schema.String }),
	run: ({ id, text }) => noted(id, text),
});

describe("keyed calls and a stale run's sends, on Postgres", () => {
	test("two identical keyed calls at once: the loser is answered the winner's result, one receipt, one write", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const open = yield* Deferred.make<void>();
						const racing = gated(store, 2, open);
						const call = () =>
							outcome(
								staleRefused(
									runService(note, { id: "Note:1", text: "hi" }, ADA, racing, {
										key: "k1",
										for: "caller",
									}),
									[],
								),
							);
						const answers = yield* Effect.all([call(), call()], {
							concurrency: 2,
						});
						const receipts = (yield* store.load("receipt:k1")).length;
						const notes = (yield* store.load("Note:1")).length;
						expect({ answers, receipts, notes }).toEqual({
							answers: ["answered 1", "answered 1"],
							receipts: 1,
							notes: 1,
						});
					}),
				),
			),
		);
	});

	test("a start that loses its race at a flow's id after its run reached a sending gateway is refused conflict, never run again, so it sends once", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						let sent = 0;
						const send = gateway(
							(_: string) =>
								Effect.sync(() => {
									sent += 1;
								}),
							{ sends: true, reaches: "Mail" },
						);
						const fulfil = flow(
							"Order.fulfil",
							() => step("s", Effect.succeed({ result: 1 })),
							{ version: "1", input: Schema.Null },
						);
						const begin = service({
							name: "begin",
							description: "Mails, then starts the order's fulfilment.",
							input: Schema.Struct({ id: Schema.String }),
							run: ({ id }) =>
								Effect.gen(function* () {
									yield* send(id);
									return yield* stageStart(
										fulfil,
										`Order.fulfil:${id}`,
										null,
									).pipe(Effect.orDie);
								}),
						});
						const open = yield* Deferred.make<void>();
						const racing = gated(store, 2, open);
						const call = () =>
							outcome(
								staleRefused(runService(begin, { id: "7" }, ADA, racing), [
									fulfil,
								]),
							);
						const answers = yield* Effect.all([call(), call()], {
							concurrency: 2,
						});
						expect({ answers: [...answers].sort(), sent }).toEqual({
							answers: ["answered true", "refused conflict"],
							sent: 2,
						});
					}),
				),
			),
		);
	});
});
