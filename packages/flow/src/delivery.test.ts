import { Effect, Exit, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { person } from "../test/fixtures/callers.ts";
import { type Delivery, deliveryFlow, outboxOf } from "./delivery.js";
import { flow, LastAttempt, nextMessage, runFlow } from "./flow.js";
import { flowIdProblem, inboxOf, type Recipient, recipientOf } from "./id.js";
import { memoryStore } from "./memory.js";
import { stageMessage } from "./messages.js";
import { migrate } from "./migration.js";
import { gateway, runService, service } from "./service.js";
import type { NewFact, Store } from "./store.js";

const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);

const PARTY = "outside:Mail.send/ada@example.com" as Recipient;

const sending = service({
	name: "sending",
	description: "Sends a message to a party.",
	input: Schema.Struct({
		to: Schema.String,
		name: Schema.String,
		n: Schema.Number,
	}),
	run: ({ to, name, n }) =>
		Effect.orDie(stageMessage(to as Recipient, name, { n })),
});

const send = (store: Store, n: number, name = "note", to = PARTY) =>
	run(Effect.exit(runService(sending, { to, name, n }, person("bob"), store)));

const gatewayOf = (failFirst = 0, refused?: number) => {
	const calls: Array<Delivery> = [];
	let failures = failFirst;
	const send = gateway(
		(delivery: Delivery) =>
			Effect.suspend((): Effect.Effect<unknown, unknown> => {
				calls.push(delivery);
				if ((delivery.payload as { n: number }).n === refused) {
					return Effect.fail(new LastAttempt({ error: "550 no mailbox" }));
				}
				if (failures > 0) {
					failures -= 1;
					return Effect.fail("503");
				}
				return Effect.succeed({ accepted: delivery.key });
			}),
		{ sends: true, reaches: "mail" },
	);
	return { calls, send };
};

const kinds = async (store: Store, id: string) =>
	(await run(store.load(id))).map((fact) => fact.kind);

describe("a message to an outside party is delivered through its gateway", () => {
	it("an outside party is outside:<name>/<destination>, its delivery's flow id, started by its messages alone", () => {
		expect(recipientOf(PARTY)).toBe(PARTY);
		for (const text of [
			"outside:Mail.send",
			"outside:/x",
			"outside:M.g/",
			"outside:M.g/x#2",
			"outside:M.g/x/inbox",
		]) {
			expect(recipientOf(text), text).toHaveProperty("problem");
		}
		expect(flowIdProblem(PARTY)).toMatch(/its first message starts/);
		expect(() =>
			deliveryFlow("Mail/send", gatewayOf().send, { waits: {} }),
		).toThrow(/holds no \//);
		expect(() =>
			flow("M.f", () => nextMessage(), {
				version: "1",
				input: Schema.Null,
				waits: { "*": { answer: "anyone" } },
			}),
		).toThrow(/the engine's/);
	});

	it("its first message starts its delivery once; each message is handed to the gateway in order, once, with its key, the journal copying no payload; a failing call is tried again until it is accepted, one delivery recorded", async () => {
		const store = memoryStore();
		const { calls, send: mail } = gatewayOf(2);
		const subject = deliveryFlow("Mail.send", mail, {
			waits: { retry: { answer: "anyone" } },
		});
		expect(await send(store, 1)).toEqual(Exit.succeed(undefined));
		expect(await send(store, 2, "reply")).toEqual(Exit.succeed(undefined));
		expect(await kinds(store, PARTY)).toEqual(["flow_started"]);
		expect(Exit.isFailure(await send(store, 3, "retry"))).toBe(true);
		const ran = await run(
			Effect.exit(
				runFlow(subject, { store, id: PARTY, input: null, worker: "test" }),
			),
		);
		expect(Exit.isFailure(ran)).toBe(true);
		expect(
			calls.map((call) => [
				call.key,
				call.name,
				call.payload,
				call.from,
				call.destination,
			]),
		).toEqual([
			[`${PARTY}@1`, "note", { n: 1 }, "user:bob", "ada@example.com"],
			[`${PARTY}@1`, "note", { n: 1 }, "user:bob", "ada@example.com"],
			[`${PARTY}@1`, "note", { n: 1 }, "user:bob", "ada@example.com"],
			[`${PARTY}@2`, "reply", { n: 2 }, "user:bob", "ada@example.com"],
		]);
		const journal = await run(store.load(PARTY));
		expect(
			journal
				.filter((fact) => fact.kind === "step_completed")
				.map((fact) => fact.payload.step),
		).toEqual(["deliver-1", "deliver-2"]);
		const ends = journal.filter((fact) => fact.kind === "wait_ended");
		expect(
			ends.map((fact) => [
				fact.payload.signal,
				fact.payload.took,
				"payload" in fact.payload,
			]),
		).toEqual([
			[1, "note", false],
			[2, "reply", false],
		]);
		const outbox = await run(outboxOf(store, PARTY));
		expect([outbox.instance?.state, outbox.next]).toEqual([
			"waiting",
			undefined,
		]);
		expect(await send(store, 4)).toEqual(Exit.succeed(undefined));
		expect(await kinds(store, PARTY)).toHaveLength(journal.length);
		expect((await run(outboxOf(store, PARTY))).next).toEqual({
			seq: 3,
			state: "waiting",
		});
		await run(
			Effect.exit(
				runFlow(subject, { store, id: PARTY, input: null, worker: "test" }),
			),
		);
		expect(calls.map((call) => call.key).at(-1)).toBe(`${PARTY}@3`);
	});

	it("a delivery of version 1, its steps named deliver <seq>, crosses to this one with no message sent again", async () => {
		const { calls, send: mail } = gatewayOf();
		const subject = deliveryFlow("Mail.send", mail, { waits: {} });
		const delivered = (store: Store, id: string = PARTY) =>
			run(
				Effect.exit(
					runFlow(subject, { store, id, input: null, worker: "test" }),
				),
			);
		const now = memoryStore();
		await send(now, 1);
		await send(now, 2);
		await delivered(now);
		const old = memoryStore();
		for (const id of [inboxOf(PARTY), PARTY]) {
			const facts = (await run(now.load(id))).map(
				({ kind, payload }): NewFact => ({
					...payload,
					type: kind,
					...(kind === "flow_started" ? { version: "1" } : {}),
					...(payload.step === undefined
						? {}
						: { step: String(payload.step).replace("-", " ") }),
				}),
			);
			await run(old.append([{ entityId: id, facts }]));
		}
		await send(old, 3);
		expect(calls).toHaveLength(2);
		const crossed = await run(migrate(old, subject, PARTY, { apply: true }));
		expect(crossed).toMatchObject({ from: "1", to: "2", unreached: [] });
		expect(crossed.problem).toBeUndefined();
		await delivered(old, crossed.next);
		expect(calls.map(({ key }) => key)).toEqual([
			`${PARTY}@1`,
			`${PARTY}@2`,
			`${PARTY}@3`,
		]);
	});

	it("a message taken whose step has not yet begun is still being delivered, and past once its step completes", async () => {
		const store = memoryStore();
		await send(store, 1);
		const next = async (...facts: Array<NewFact>) => {
			await run(store.append([{ entityId: PARTY, facts }]));
			return (await run(outboxOf(store, PARTY))).next;
		};
		const taken = { type: "wait_ended", name: "*", took: "note", signal: 1 };
		expect(await next({ type: "wait_started", name: "*" }, taken)).toEqual({
			seq: 1,
			state: "sending",
		});
		const step = { step: "deliver-1", worker: "test" };
		expect(
			await next(
				{ type: "step_started", ...step },
				{ type: "step_completed", ...step, result: null },
			),
		).toBeUndefined();
	});

	it("given a caller, the outbox answers the first message that caller sent not yet delivered, sending or waiting, and nothing of another's", async () => {
		const store = memoryStore();
		await send(store, 1);
		await run(
			runService(
				sending,
				{ to: PARTY, name: "note", n: 2 },
				person("ada"),
				store,
			),
		);
		const next = (caller?: string) =>
			Effect.map(
				outboxOf(
					store,
					PARTY,
					caller === undefined ? undefined : person(caller),
				),
				(outbox) => outbox.next,
			);
		const readings = () =>
			Effect.all([next(), next("bob"), next("ada"), next("eve")]);
		expect(await run(readings())).toEqual([
			{ seq: 1, state: "waiting" },
			{ seq: 1, state: "waiting" },
			{ seq: 2, state: "waiting" },
			undefined,
		]);
		const during: Array<unknown> = [];
		const mail = gateway(
			(delivery: Delivery) =>
				Effect.map(Effect.orDie(readings()), (read) => {
					during.push(read);
					return { accepted: delivery.key };
				}),
			{ sends: true, reaches: "mail" },
		);
		await run(
			Effect.exit(
				runFlow(deliveryFlow("Mail.send", mail, { waits: {} }), {
					store,
					id: PARTY,
					input: null,
					worker: "test",
				}),
			),
		);
		expect(during[0]).toEqual([
			{ seq: 1, state: "sending" },
			{ seq: 1, state: "sending" },
			{ seq: 2, state: "waiting" },
			undefined,
		]);
	});

	it("a gateway's LastAttempt is the step's last attempt: called once, its step failed at once, which a worker holds", async () => {
		const store = memoryStore();
		const { calls, send: mail } = gatewayOf(0, 1);
		const subject = deliveryFlow("Mail.send", mail, {
			waits: { retry: { answer: "anyone" } },
		});
		expect(await send(store, 1)).toEqual(Exit.succeed(undefined));
		const ran = await run(
			Effect.exit(
				runFlow(subject, { store, id: PARTY, input: null, worker: "test" }),
			),
		);
		expect(String(ran)).toMatch(/StepFailed/);
		expect(calls).toHaveLength(1);
		const failed = (await run(store.load(PARTY))).filter(
			(fact) => fact.kind === "step_failed",
		);
		expect(
			failed.map((fact) => [fact.payload.attempts, fact.payload.error]),
		).toEqual([[1, "550 no mailbox"]]);
	});
});
