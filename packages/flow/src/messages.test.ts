import { Cause, Effect, Exit, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { person } from "../test/fixtures/callers.ts";
import { type Calling, provideCaller, stage } from "./door.js";
import {
	continueAs,
	flow,
	runFlow,
	signal,
	startOf,
	step,
	waitFor,
} from "./flow.js";
import {
	addressedTo,
	flowIdOf,
	flowIdProblem,
	inboxOf,
	inboxOfParty,
	isSignal,
	type Recipient,
	recipientIn,
	recipientOf,
	startIdProblem,
} from "./id.js";
import { memoryStore } from "./memory.js";
import {
	inboxPage,
	readUpTo,
	stageMessage,
	stageRead,
	unread,
} from "./messages.js";
import { inStep, refuse, runService, service } from "./service.js";
import { startsAndSignalsIn } from "./starts.js";
import type { Store } from "./store.js";
import { staleRefused } from "./surface.js";

const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);

const sending = service({
	name: "sending",
	description:
		"Sends a message to a party, refusing after it stages when told to.",
	input: Schema.Struct({
		to: Schema.String,
		text: Schema.String,
		key: Schema.optional(Schema.String),
		refuse: Schema.optional(Schema.Boolean),
	}),
	run: ({ to, text, key, refuse: refusing }) =>
		Effect.gen(function* () {
			const recorded = yield* stageMessage(
				to as Recipient,
				"note",
				{ text },
				{ key },
			).pipe(
				Effect.catchTag("KeyReused", () =>
					refuse("the key names another message", "send another key"),
				),
			);
			if (refusing === true) return yield* refuse("refused", "do not");
			return recorded?.seq;
		}),
});

const reading = service({
	name: "reading",
	description: "Marks the caller's inbox read up to a message.",
	input: Schema.Struct({ upTo: Schema.Number }),
	run: ({ upTo }) => stageRead(upTo),
});

const noting = service({
	name: "noting",
	description: "Writes a fact of its own on a party's inbox or reading.",
	input: Schema.Struct({ entity: Schema.String }),
	run: ({ entity }) =>
		stage({ entityId: entity, facts: [{ type: "note" }], fence: "any" }),
});

const inbox = service({
	name: "inbox",
	description:
		"Reads the caller's inbox: a page, its reading and its unread count.",
	input: Schema.Struct({ before: Schema.optional(Schema.Number) }),
	run: ({ before }) =>
		Effect.all({ page: inboxPage(before), upTo: readUpTo(), unread: unread() }),
});

const send = (store: Store, from: string, input: typeof sending.input.Type) =>
	run(Effect.exit(runService(sending, input, person(from), store)));

const read = (store: Store, caller: Calling, before?: number) =>
	run(
		Effect.exit(
			runService(inbox, before === undefined ? {} : { before }, caller, store),
		),
	);

const readAs = async (store: Store, caller: Calling, before?: number) => {
	const exit = await read(store, caller, before);
	if (Exit.isFailure(exit)) throw Cause.squash(exit.cause);
	return exit.value;
};

describe("every party has an inbox", () => {
	it("a party id is <kind>:<name> and nothing else; a flow id taking a recipient's prefix is refused, so no flow's inbox is a party's and flow:<id> names the flow at <id> alone, a journal already at one still read as a flow's; a start's by is a party id or nothing", () => {
		expect(recipientOf("user:ada")).toBe("user:ada");
		expect(recipientOf("outside:Mail.send/ada@example.com")).toBe(
			"outside:Mail.send/ada@example.com",
		);
		expect(recipientOf("agent:support")).toBe("agent:support");
		expect(recipientOf("flow:refund-1")).toBe("flow:refund-1");
		for (const text of [
			"ada",
			"user:",
			"role:admin",
			"signed-in",
			"",
			"flow:refund-1#2",
			"flow:agent:support",
			"flow:user:ada",
			"agent:support#2",
			"agent:support/inbox",
			"Order.fulfil:o1",
		]) {
			expect(recipientOf(text), text).toHaveProperty("problem");
		}
		for (const id of ["user:ada", "outside:Mail.send/x", "flow:refund-1"]) {
			expect(flowIdProblem(id), id).toMatch(/a party's id/);
			expect(startIdProblem(id), id).toMatch(/a party's id/);
		}
		expect(flowIdProblem("flow:refund-1")).toBe(
			"it begins flow:, a party's id, naming the flow at the id after it",
		);
		expect(flowIdOf("flow:refund-1")).toBe("flow:refund-1");
		const start = {
			flow: "F.f",
			input: null,
			takes: Schema.Null,
			version: "1",
		};
		expect(
			Effect.runSync(startOf("s", "F.f:1", { ...start, by: "user:ada" })).by,
		).toBe("user:ada");
		expect(() =>
			Effect.runSync(
				startOf("s", "F.f:1", { ...start, by: "ada" as "user:ada" }),
			),
		).toThrow(/no party id/);
	});

	it("a message to an agent or to a flow's party is sent as to any party: one fact on its flow's thread's inbox, whichever segment is open, from the sender's party id; named other than message it dies, writing nothing", async () => {
		const store = memoryStore();
		const telling = service({
			name: "telling",
			description: "Tells a party something, by a name.",
			input: Schema.Struct({ to: Schema.String, name: Schema.String }),
			run: ({ to, name }) =>
				Effect.orDie(stageMessage(to as Recipient, name, { text: "hello" })),
		});
		const tell = (name: string, to = "agent:support") =>
			run(Effect.exit(runService(telling, { to, name }, person("ada"), store)));
		expect(inboxOf("agent:support#3")).toBe("agent:support/inbox");
		expect(inboxOfParty("user:ada#2")).toBe("user:ada#2/inbox");
		expect(await tell("message")).toEqual(Exit.succeed(undefined));
		expect(await tell("message", "flow:Order.talk:t1")).toEqual(
			Exit.succeed(undefined),
		);
		for (const to of ["agent:support", "flow:Order.talk:t1"]) {
			const ended = await tell("end", to);
			expect(Exit.isFailure(ended) && Cause.squash(ended.cause)).toMatchObject({
				message: expect.stringMatching(
					new RegExp(
						`^stageMessage: a message to ${to} is named end, and a flow takes a party's message by the name message alone`,
					),
				),
			});
		}
		for (const inbox of ["agent:support/inbox", "Order.talk:t1/inbox"]) {
			expect(
				(await run(store.load(inbox))).map((fact) => fact.payload),
				inbox,
			).toEqual([
				{
					type: "message_received",
					name: "message",
					payload: { text: "hello" },
					from: "user:ada",
				},
			]);
		}
	});

	it("of a stored message the engine reads alone whose inbox it is on, a plain flow's among them, and whether it is a signal: one addressed to a wait of the flow there, taken or not, never a message the wait message takes nor one to a person or delivered outside; a flow's journal already at an id beginning flow:, where no start lands, is no party, and takes signals alone; the day's count of a person's messages to an agent counts no signal", async () => {
		const store = memoryStore();
		const telling = service({
			name: "telling",
			description: "Tells a party something, by a name.",
			input: Schema.Struct({ to: Schema.String, name: Schema.String }),
			run: ({ to, name }) =>
				Effect.orDie(stageMessage(to as Recipient, name, { text: "hi" })),
		});
		const tell = (to: string, name: string) =>
			run(runService(telling, { to, name }, person("ada"), store));
		const ask = flow(
			"Plain.ask",
			() =>
				Effect.gen(function* () {
					yield* waitFor("approve");
					return yield* waitFor("message");
				}),
			{
				version: "1",
				input: Schema.Struct({}),
				waits: {
					approve: { answer: "anyone", payload: Schema.Unknown },
					message: { answer: "flow", payload: Schema.Unknown },
				},
			},
		);
		const go = (id: string) =>
			run(Effect.exit(runFlow(ask, { store, id, input: {}, worker: "t" })));
		const approve = (id: string) =>
			run(
				signal(store, ask, id, "approve", { ok: true }).pipe(
					provideCaller(person("ada")),
				),
			);
		const outside = "outside:Mail.send/bob@example.com";
		await tell("user:bob", "note");
		await tell(outside, "note");
		await tell("agent:support", "message");
		for (const id of ["Plain.ask:a1", "Plain.ask:a2"]) {
			await go(id);
			await approve(id);
			await go(id);
		}
		await tell("flow:Plain.ask:a1", "message");
		expect(Exit.isSuccess(await go("Plain.ask:a1"))).toBe(true);
		await approve("Plain.ask:a2");
		await go("Plain.ask:a2");
		const taken = async (id: string) =>
			(await run(store.load(id)))
				.filter((fact) => fact.kind === "wait_ended")
				.map((fact) => fact.payload.signal);
		expect([await taken("Plain.ask:a1"), await taken("Plain.ask:a2")]).toEqual([
			[1, 2],
			[1],
		]);
		await run(
			runService(noting, { entity: "Note:x/inbox" }, person("bob"), store),
		);
		const stored = (
			await Promise.all(
				[
					"user:bob/inbox",
					`${outside}/inbox`,
					"agent:support/inbox",
					"Plain.ask:a1/inbox",
					"Plain.ask:a2/inbox",
					"Note:x/inbox",
				].map((inbox) => run(store.load(inbox))),
			)
		).flat();
		expect(
			stored.map((fact) => [
				`${fact.entityId}#${fact.seq} ${String(fact.payload.name ?? fact.kind)}`,
				addressedTo(fact),
				recipientIn(fact.entityId),
			]),
		).toEqual([
			["user:bob/inbox#1 note", "user:bob", "user:bob"],
			[`${outside}/inbox#1 note`, outside, outside],
			["agent:support/inbox#1 message", "agent:support", "agent:support"],
			["Plain.ask:a1/inbox#1 approve", "flow:Plain.ask:a1", undefined],
			["Plain.ask:a1/inbox#2 message", "flow:Plain.ask:a1", undefined],
			["Plain.ask:a2/inbox#1 approve", "flow:Plain.ask:a2", undefined],
			["Plain.ask:a2/inbox#2 approve", "flow:Plain.ask:a2", undefined],
			["Note:x/inbox#1 note", undefined, undefined],
		]);
		expect(stored.map(isSignal)).toEqual([
			false,
			false,
			false,
			true,
			false,
			true,
			true,
			false,
		]);
		expect(
			startsAndSignalsIn([
				{
					entityId: "agent:support/inbox",
					facts: [
						["message", "user:ada"],
						["approve", "user:bob"],
					].map(([name, from]) => ({ type: "message_received", name, from })),
				},
			]).messages,
		).toEqual([{ agent: "agent:support", by: "user:ada" }]);
		const message = (entityId: string, name: string) => ({
			entityId,
			kind: "message_received",
			payload: { type: "message_received", name },
		});
		expect(
			[`${outside}/inbox`, "user:bob/inbox"].flatMap((inbox) =>
				["retry", "ended:Plain.ask:a1", "note"].map((name) =>
					isSignal(message(inbox, name)),
				),
			),
		).toEqual([true, true, false, false, false, false]);
		for (const name of ["retry", "ended:Plain.ask:a1"]) {
			const exit = await run(
				Effect.exit(
					runService(telling, { to: outside, name }, person("ada"), store),
				),
			);
			expect(
				String(Exit.isFailure(exit) && Cause.squash(exit.cause)),
			).toContain("would be taken as its delivery's");
		}
		expect(await run(store.highest(`${outside}/inbox`))).toBe(1);
		const nobody = ["Plain.ask:a1#2/inbox", "user:bob/delivery"];
		expect(
			nobody.map((entity) => addressedTo(message(entity, "approve"))),
		).toEqual([undefined, undefined]);
		expect(nobody.map(recipientIn)).toEqual([undefined, "user:bob"]);
		await run(
			store.append([
				{
					entityId: "flow:Plain.ask:a3",
					after: 0,
					facts: [
						Effect.runSync(
							startOf("s", "flow:Plain.ask:a3", {
								flow: "Plain.ask",
								input: {},
								takes: Schema.Struct({}),
								version: "1",
							}),
						),
					],
				},
			]),
		);
		await go("flow:Plain.ask:a3");
		expect(
			(await run(store.load("flow:Plain.ask:a3"))).map((fact) => fact.kind),
		).toContain("wait_started");
		await approve("flow:Plain.ask:a3");
		expect(
			(await run(store.load("flow:Plain.ask:a3/inbox"))).map((fact) => [
				addressedTo(fact),
				isSignal(fact),
				recipientIn(fact.entityId),
			]),
		).toEqual([[undefined, true, undefined]]);
	});

	it("the wait message is a flow's party mail: a flow listing it answered other than flow is refused where it is defined, naming the form; a signal to it is refused invalid, naming the send to the party; a plain flow at agent:x takes Bob's message only through it", async () => {
		for (const answer of ["role:admin", "anyone", "starter", "signed-in"]) {
			expect(() =>
				flow("Plain.watch", () => Effect.void, {
					version: "1",
					input: Schema.Null,
					waits: {
						message: { answer, payload: Schema.Unknown },
					} as unknown as { readonly message: { readonly answer: "flow" } },
				}),
			).toThrow(
				`flow Plain.watch: the wait message takes the messages sent to the flow's party, admitted by the rule of the service that sends them, and is answered by ${answer}; next: answer it flow, or name the wait otherwise`,
			);
		}
		const store = memoryStore();
		const watch = flow("Plain.watch", () => waitFor<unknown>("message"), {
			version: "1",
			input: Schema.Struct({}),
			waits: { message: { answer: "flow", payload: Schema.Unknown } },
		});
		const at = (by?: string) =>
			run(
				Effect.exit(
					runFlow(watch, {
						store,
						id: "agent:x",
						input: {},
						worker: "t",
						...(by === undefined ? {} : { by: `user:${by}` as const }),
					}),
				),
			);
		await at("admin");
		const signalled = await run(
			Effect.exit(
				signal(store, watch, "agent:x", "message", { text: "bob" }).pipe(
					provideCaller(person("admin", "admin")),
				),
			),
		);
		expect(
			Exit.isFailure(signalled) && Cause.squash(signalled.cause),
		).toMatchObject({
			_tag: "NotAdmitted",
			kind: "invalid",
			reason: expect.stringContaining(
				"takes the messages sent to the flow's party",
			),
			next: "send it as a message to the flow's party, flow:<id> or agent:<id>",
		});
		const telling = service({
			name: "telling",
			description: "Sends agent:x a message.",
			input: Schema.Struct({}),
			run: () =>
				Effect.orDie(stageMessage("agent:x", "message", { text: "bob" })),
		});
		await run(runService(telling, {}, person("bob"), store));
		expect(await at()).toEqual(Exit.succeed({ text: "bob" }));
		expect(
			(await run(store.load("agent:x")))
				.filter((fact) => fact.kind === "wait_ended")
				.map((fact) => fact.payload.from),
		).toEqual(["user:bob"]);
	});

	it("a message from one user to another is one fact on the recipient's inbox, from the sender's party id, written in the commit that stages it or not at all; a key sent again answers the first, another message under it is refused, nothing more written; one to a flow's id is no message and lands nowhere", async () => {
		const store = memoryStore();
		expect(await send(store, "ada", { to: "user:bob", text: "hi" })).toEqual(
			Exit.succeed(undefined),
		);
		const exit = await send(store, "ada", {
			to: "user:bob",
			text: "lost",
			refuse: true,
		});
		expect(Exit.isFailure(exit)).toBe(true);
		expect(
			await send(store, "eve", { to: "user:bob", text: "once", key: "k" }),
		).toEqual(Exit.succeed(undefined));
		expect(
			await send(store, "eve", { to: "user:bob", text: "once", key: "k" }),
		).toEqual(Exit.succeed(2));
		expect(
			Exit.isFailure(
				await send(store, "eve", { to: "user:bob", text: "other", key: "k" }),
			),
		).toBe(true);
		expect(
			(await run(store.load("user:bob/inbox"))).map((fact) => [
				fact.seq,
				fact.payload,
			]),
		).toEqual([
			[
				1,
				{
					type: "message_received",
					name: "note",
					payload: { text: "hi" },
					from: "user:ada",
				},
			],
			[
				2,
				{
					type: "message_received",
					name: "note",
					payload: { text: "once" },
					from: "user:eve",
					key: "k",
				},
			],
		]);
		expect(await run(store.load("user:ada/inbox"))).toEqual([]);
		expect(
			Exit.isFailure(
				await send(store, "ada", { to: "Order.fulfil:o1", text: "x" }),
			),
		).toBe(true);
		expect(await run(store.load("Order.fulfil:o1/inbox"))).toEqual([]);

		const notes = flow(
			"M.notes",
			(input) =>
				Effect.gen(function* () {
					if (input.close) {
						return yield* step("close", continueAs({ close: false }));
					}
					yield* step(
						"send",
						inStep(sending, { to: "user:bob", text: "from a step" }),
					);
					return "sent";
				}),
			{
				version: "1",
				input: Schema.Struct({ close: Schema.Boolean }),
				waits: {},
			},
		);
		for (const [id, close] of [
			["M.notes:a", false],
			["M.notes:b", true],
			["M.notes:b#2", false],
		] as const) {
			await run(
				runFlow(notes, {
					store,
					id,
					input: { close },
					worker: "w",
					by: "user:ada",
				}),
			);
		}
		expect(
			(await run(store.load("user:bob/inbox")))
				.slice(2)
				.map((fact) => fact.payload.from),
		).toEqual(["flow:M.notes:a", "flow:M.notes:b"]);
	});

	it("an inbox is read a page at a time, newest first, by its seq; its unread count is its highest less the last reading, which never goes back and never passes the inbox", async () => {
		const store = memoryStore();
		for (let n = 1; n <= 120; n += 1) {
			await send(store, "ada", { to: "user:bob", text: String(n) });
		}
		const texts = (page: ReadonlyArray<{ payload: Record<string, unknown> }>) =>
			page.map((fact) => (fact.payload.payload as { text: string }).text);
		const first = (await readAs(store, person("bob"))).page;
		expect(first).toHaveLength(50);
		expect(texts(first).slice(0, 2)).toEqual(["120", "119"]);
		const deep = (await readAs(store, person("bob"), 21)).page;
		expect(texts(deep)).toEqual(
			Array.from({ length: 20 }, (_, at) => String(20 - at)),
		);
		expect(Exit.isFailure(await read(store, person("bob"), 2.5))).toBe(true);
		expect((await readAs(store, person("bob"))).unread).toBe(120);
		const mark = (upTo: number) =>
			run(Effect.exit(runService(reading, { upTo }, person("bob"), store)));
		expect(Exit.isSuccess(await mark(100))).toBe(true);
		expect(Exit.isSuccess(await mark(40))).toBe(true);
		expect(Exit.isFailure(await mark(121))).toBe(true);
		expect(await readAs(store, person("bob"))).toMatchObject({
			upTo: 100,
			unread: 20,
		});
		expect(
			(await run(store.load("user:bob/delivery"))).map((fact) => fact.payload),
		).toEqual([{ type: "delivered", upTo: 100 }]);
		expect((await readAs(store, person("eve"))).unread).toBe(0);
		const racing = await run(
			Effect.all(
				[110, 105, 120, 101].map((upTo) =>
					Effect.exit(
						staleRefused(
							Effect.flatMap(Effect.yieldNow, () =>
								runService(reading, { upTo }, person("bob"), store),
							),
							[],
						),
					),
				),
				{ concurrency: "unbounded" },
			),
		);
		expect(racing.every(Exit.isSuccess)).toBe(true);
		expect((await readAs(store, person("bob"))).upTo).toBe(120);
	});

	it("a person's inbox, reading and unread count are the caller's own: no input names another, a caller acting for no person dies, and a fact built by hand on a party's inbox or reading dies, nothing written", async () => {
		const store = memoryStore();
		await send(store, "bob", { to: "user:ada", text: "for ada" });
		await send(store, "ada", { to: "user:bob", text: "for bob" });
		const texts = async (caller: Calling) =>
			(await readAs(store, caller)).page.map(
				(fact) => (fact.payload.payload as { text: string }).text,
			);
		expect(await texts(person("bob"))).toEqual(["for bob"]);
		expect(await texts(person("ada"))).toEqual(["for ada"]);
		const itself: Calling = {
			source: "agent",
			user: undefined,
			agent: { id: "helper", acts: "itself", role: "admin" },
		};
		for (const caller of [person(), itself]) {
			expect(Exit.isFailure(await read(store, caller))).toBe(true);
			expect(
				Exit.isFailure(
					await run(
						Effect.exit(runService(reading, { upTo: 1 }, caller, store)),
					),
				),
			).toBe(true);
		}
		expect(
			Exit.isSuccess(
				await run(
					Effect.exit(runService(reading, { upTo: 1 }, person("bob"), store)),
				),
			),
		).toBe(true);
		expect((await readAs(store, person("bob"))).unread).toBe(0);
		expect((await readAs(store, person("ada"))).unread).toBe(1);
		for (const entity of ["user:ada/inbox", "user:ada/delivery"]) {
			const before = await run(store.load(entity));
			const exit = await run(
				Effect.exit(runService(noting, { entity }, person("bob"), store)),
			);
			expect(Exit.isFailure(exit)).toBe(true);
			expect(
				String(Exit.isFailure(exit) ? Cause.squash(exit.cause) : ""),
			).toContain("a party's inbox or reading, built by hand");
			expect(await run(store.load(entity))).toEqual(before);
		}
		expect(
			Exit.isSuccess(
				await run(
					Effect.exit(
						runService(noting, { entity: "Note:1" }, person("bob"), store),
					),
				),
			),
		).toBe(true);
	});
});
