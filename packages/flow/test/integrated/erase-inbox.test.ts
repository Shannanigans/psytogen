import { Effect, Schedule, Schema, type Scope } from "effect";
import { expect, test } from "vitest";
import { sameMessage } from "../../src/flow.js";
import {
	backfillPeople,
	type Delivery,
	deliveryFlow,
	eraseStream,
	gateway,
	LastAttempt,
	notBackfilled,
	type PostgresStore,
	personStreams,
	postgresStore,
	type Recipient,
	runFlow,
	runService,
	runWorker,
	service,
	signal,
	stageMessage,
	traceOf,
} from "../../src/index.js";
import { withTestDatabase } from "../database.js";
import { person, sentBy } from "../fixtures/callers.js";

const PARTY = "outside:Mail.send/x@example.com" as Recipient;
const OUT = `${PARTY}/inbox`;
const OWN = "user:ada/inbox";
const SHARED = "agent:help/inbox";

const sending = service({
	name: "sending",
	description: "Sends a note to a party.",
	input: Schema.Struct({ text: Schema.String }),
	run: ({ text }) =>
		Effect.orDie(stageMessage(PARTY, "note", { text, about: "ada" })),
});

const mailing = (calls: Array<string>, then: Effect.Effect<unknown, unknown>) =>
	deliveryFlow(
		"Mail.send",
		gateway(
			({ key, payload }: Delivery) =>
				Effect.suspend(() => {
					const { text } = (payload ?? {}) as { readonly text?: string };
					calls.push(`${key.split("@").at(-1)} ${text}`);
					return text === "ADA-FAILS" ? then : Effect.succeed({ id: key });
				}),
			{ sends: true, reaches: "mail" },
		),
		{ waits: { retry: { answer: "anyone" } } },
	);

const using = (
	flows: ReadonlyArray<ReturnType<typeof mailing>>,
	use: (store: PostgresStore) => Effect.Effect<void, unknown, Scope.Scope>,
) =>
	withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url, { flows });
					yield* store.setup;
					yield* use(store);
				}),
			),
		),
	);

const send = (store: PostgresStore, by: string, text: string) =>
	runService(sending, { text }, person(by), store);

const deliver = (store: PostgresStore, mail: ReturnType<typeof mailing>) =>
	Effect.exit(runFlow(mail, { store, id: PARTY, input: null, worker: "test" }));

const erase = (store: PostgresStore, id: string, of = "ada") =>
	eraseStream(store, id, { person: of, by: "user:admin" });

const texts = (store: PostgresStore, id: string) =>
	Effect.map(store.load(id), (facts) =>
		facts
			.filter(({ kind }) => kind === "message_received")
			.map(({ payload }) => payload.payload),
	);

const holding = (store: PostgresStore, of: string) =>
	Effect.map(personStreams(store, { person: of }), ({ streams }) =>
		streams.filter(({ holds }) => holds).map(({ id }) => id),
	);

const answered = (store: PostgresStore, seq: number) =>
	Effect.map(
		store.load(PARTY),
		(facts) =>
			facts.find(
				({ kind, payload }) =>
					kind === "step_completed" && payload.step === `deliver-${seq}`,
			)?.payload.result,
	);

const NOT_SENT = expect.stringMatching(/^nothing sent: erased \S+Z$/);

test("what a person sent through a delivery is emptied while it is open, and what of it waited is never sent; another's goes on, though it names them", () => {
	const calls: Array<string> = [];
	const mail = mailing(calls, Effect.void);
	return using([mail], (store) =>
		Effect.gen(function* () {
			yield* send(store, "ada", "ADA-1");
			yield* deliver(store, mail);
			yield* send(store, "ada", "ADA-2");
			yield* send(store, "bob", "BOB-3");
			expect(yield* erase(store, OUT)).toEqual({
				emptied: 2,
				undelivered: { facts: 1, why: expect.stringContaining("no call") },
			});
			const bobs = { text: "BOB-3", about: "ada" };
			expect(yield* texts(store, OUT)).toEqual([null, null, bobs]);
			expect(yield* holding(store, "ada")).toEqual([]);
			expect(yield* holding(store, "bob")).toEqual([OUT]);
			yield* deliver(store, mail);
			expect(calls).toEqual(["1 ADA-1", "3 BOB-3"]);
			expect(yield* answered(store, 2)).toEqual(NOT_SENT);
			const { spans = [] } =
				traceOf(PARTY, yield* store.load(PARTY), undefined) ?? {};
			expect(
				spans.flatMap(({ name, attributes }) =>
					"psytogen.erased" in attributes ? [name] : [],
				),
			).toEqual(["step deliver-2"]);
			expect(yield* erase(store, OUT)).toEqual({ emptied: 0 });

			yield* send(store, "ada", "ADA-LATER");
			expect(yield* holding(store, "ada")).toEqual([OUT]);
			yield* deliver(store, mail);
			expect(calls.at(-1)).toBe("5 ADA-LATER");
			expect(yield* erase(store, OUT)).toEqual({ emptied: 1 });
		}),
	);
});

test("a message erased while its gateway is called, or its delivery held at it, is not sent again, and the next goes", () =>
	Effect.runPromise(
		Effect.forEach([false, true], (holds) =>
			Effect.promise(() => {
				const calls: Array<string> = [];
				let during: Effect.Effect<unknown, unknown> = Effect.void;
				const mail = mailing(
					calls,
					Effect.suspend(() => during),
				);
				return using([mail], (store) =>
					Effect.gen(function* () {
						const answers: Array<unknown> = [];
						const erased = Effect.map(erase(store, OUT), (answer) =>
							answers.push(answer),
						);
						during = holds
							? Effect.fail(new LastAttempt({ error: "550" }))
							: Effect.andThen(erased, Effect.fail("503"));
						yield* send(store, "ada", "ADA-FAILS");
						yield* send(store, "bob", "BOB-2");
						yield* Effect.forkScoped(
							runWorker({
								store,
								worker: "test",
								flows: [mail],
								interval: "50 millis",
							}),
						);
						const until = (done: Effect.Effect<boolean, unknown>) =>
							Effect.repeat(done, {
								until: (is) => is,
								schedule: Schedule.spaced("20 millis"),
							});
						if (holds) {
							const row = Effect.map(store.rows([PARTY]), ([first]) => first);
							yield* until(Effect.map(row, (r) => r?.state === "held"));
							yield* erased;
							yield* signal(store, mail, PARTY, "retry", null).pipe(
								sentBy("ops"),
							);
						}
						yield* until(Effect.sync(() => calls.length > 1));
						expect(answers).toMatchObject([
							{ emptied: 1, undelivered: { facts: 1 } },
						]);
						expect(calls).toEqual(["1 ADA-FAILS", "2 BOB-2"]);
						expect(yield* answered(store, 1)).toEqual(NOT_SENT);
					}),
				);
			}),
		),
	));

const told = (
	store: PostgresStore,
	inbox: string,
	from?: string,
	key?: string,
) =>
	store.append([
		{
			entityId: inbox,
			facts: [
				{
					type: "message_received",
					name: "text",
					payload: { text: `from ${from}` },
					...(from ? { from } : {}),
					...(key ? { key } : {}),
				},
			],
		},
	]);

test("a person's own inbox is emptied of them whoever wrote there, and an agent's of its senders alone", () =>
	using([mailing([], Effect.void)], (store) =>
		Effect.gen(function* () {
			const HOOK = "outside:Mail.hook/stripe";
			for (const inbox of [OWN, SHARED]) {
				for (const from of ["agent:help", HOOK, undefined, "user:bob"]) {
					yield* told(store, inbox, from, from === HOOK ? "k" : undefined);
				}
			}
			expect(yield* holding(store, "ada")).toEqual([OWN]);
			expect(yield* erase(store, OWN, "bob")).toEqual({ emptied: 1 });
			expect(yield* erase(store, OWN)).toEqual({ emptied: 3 });
			expect(yield* texts(store, OWN)).toEqual([null, null, null, null]);
			expect(yield* holding(store, "ada")).toEqual([]);
			expect(yield* erase(store, OWN)).toEqual({ emptied: 0 });
			const hook = yield* store.keyed(OWN, "k");
			expect(hook && sameMessage(hook, "text", { text: "x" }, HOOK)).toBe(true);

			expect(yield* erase(store, SHARED)).toEqual({ emptied: 0 });
			expect(yield* erase(store, SHARED, "bob")).toEqual({ emptied: 1 });
			expect((yield* texts(store, SHARED)).slice(0, 3)).not.toContain(null);
		}),
	));

test("messages recorded before are due one backfill, which names whom an append would", () => {
	const mail = mailing([], Effect.void);
	return using([mail], (store) =>
		Effect.gen(function* () {
			const marks = { facts: [], flows: [mail] };
			const due = notBackfilled(store, marks);
			yield* told(store, OWN, "agent:help");
			yield* told(store, OWN);
			expect(yield* due).toEqual([]);
			yield* send(store, "ada", "ADA-1");
			const kept = store.sql`SELECT * FROM person_streams ORDER BY entity_id, person`;
			const byAppend = yield* kept;
			expect(byAppend).toMatchObject([
				{ entity_id: OUT, person: "ada" },
				{ entity_id: OWN, person: "ada" },
			]);
			yield* store.sql`DELETE FROM person_streams`;
			yield* store.sql`DELETE FROM person_marks WHERE kind = 'message_received'`;
			expect(yield* due).toEqual(["message_received"]);
			expect((yield* Effect.flip(erase(store, OWN))).message).toContain(
				"psytogen backfill",
			);
			yield* backfillPeople(store, marks);
			expect(yield* due).toEqual([]);
			expect(yield* kept).toEqual(byAppend);
		}),
	);
});
