import { Cause, Effect, Exit, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { sentBy } from "../test/fixtures/callers.ts";
import { flow, runFlow, signal, step } from "./flow.js";
import { inboxOf } from "./id.js";
import { memoryStore } from "./memory.js";
import type { Store } from "./store.js";

const ID = "f:charge-1";

const Approval = Schema.Struct({ amount: Schema.Number });

const Loose = Schema.Struct({
	amount: Schema.Union([Schema.Number, Schema.NumberFromString]),
});

const charge = (
	payload: typeof Approval | typeof Loose | typeof Schema.Unknown = Approval,
) =>
	flow(
		"Order.charge",
		(_, { waitFor }) =>
			Effect.gen(function* () {
				const approval = yield* waitFor("approval");
				yield* waitFor("done");
				return yield* step(
					"charge",
					Effect.succeed({ result: JSON.stringify(approval) }),
				);
			}),
		{
			version: "1",
			input: Schema.Undefined,
			waits: {
				approval: { answer: "anyone", payload },
				done: { answer: "anyone" },
				retry: { answer: "anyone" },
			},
		},
	);

const run = (store: Store, definition = charge()) =>
	Effect.runPromiseExit(
		runFlow(definition, { store, id: ID, input: undefined, worker: "test" }),
	);

const sent = (
	store: Store,
	name: string,
	payload: unknown,
	definition = charge(),
) =>
	Effect.runPromiseExit(
		signal(store, definition, ID, name, payload).pipe(sentBy()),
	);

const inbox = async (store: Store) =>
	(await Effect.runPromise(store.load(inboxOf(ID)))).map(
		(fact) => fact.payload,
	);

const failure = (exit: Exit.Exit<unknown, unknown>) =>
	Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined;

describe("a wait states its payload's schema", () => {
	it("a payload its wait's schema does not read is refused PayloadRefused at the door, in the schema's words and never the payload's values, nothing recorded; one that reads is recorded as sent", async () => {
		const store = memoryStore();
		await run(store);
		const refused = failure(
			await sent(store, "approval", { amount: "ten-secret" }),
		);
		expect(refused).toMatchObject({
			_tag: "PayloadRefused",
			flow: "Order.charge",
			name: "approval",
			issues: "amount: Expected number",
		});
		expect(String((refused as Error).message)).not.toContain("ten-secret");
		expect(await inbox(store)).toEqual([]);
		expect(Exit.isSuccess(await sent(store, "approval", { amount: 10 }))).toBe(
			true,
		);
		expect(await inbox(store)).toEqual([
			{ type: "message_received", name: "approval", payload: { amount: 10 } },
		]);
	});

	it("a wait stating no payload takes none, null or undefined: anything else is refused, nothing recorded; retry, the engine's, is never read", async () => {
		const store = memoryStore();
		await run(store);
		for (const payload of [{}, 0]) {
			expect(failure(await sent(store, "done", payload))).toMatchObject({
				_tag: "PayloadRefused",
				name: "done",
				issues: "the wait takes no payload, null or none",
			});
		}
		expect(await inbox(store)).toEqual([]);
		expect(Exit.isSuccess(await sent(store, "done", null))).toBe(true);
		expect(Exit.isSuccess(await sent(store, "done", undefined))).toBe(true);
		await Effect.runPromise(
			store.append([
				{
					entityId: ID,
					facts: [{ type: "flow_held", reason: "step", step: "charge" }],
				},
			]),
		);
		expect(Exit.isSuccess(await sent(store, "retry", { from: "x" }))).toBe(
			true,
		);
		expect(() =>
			flow("Order.bad", () => Effect.void, {
				version: "1",
				input: Schema.Null,
				waits: { retry: { answer: "anyone", payload: Approval } },
			}),
		).toThrow("the wait retry is the engine's and takes no payload");
	});

	it("a signal recorded before its wait's schema changed, which the schema does not read, fails the run PayloadUnread naming it, the body going no further and the signal kept; a schema that reads it carries the flow on, the body given the decoded value", async () => {
		const store = memoryStore();
		const before = charge(Schema.Unknown);
		await run(store, before);
		await sent(store, "approval", { amount: "12" }, before);
		await sent(store, "done", undefined, before);
		expect(failure(await run(store))).toMatchObject({
			_tag: "PayloadUnread",
			flow: "Order.charge",
			name: "approval",
			signal: 1,
			issues: "amount: Expected number",
		});
		const kinds = async () =>
			(await Effect.runPromise(store.load(ID))).map((fact) => fact.kind);
		expect(await kinds()).toEqual([
			"flow_started",
			"wait_started",
			"wait_ended",
		]);
		expect(await run(store, charge(Loose))).toEqual(
			Exit.succeed('{"amount":12}'),
		);
	});
});
