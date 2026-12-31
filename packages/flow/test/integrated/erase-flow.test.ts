import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Deferred, Effect, Fiber, Schema } from "effect";
import { expect, test } from "vitest";
import { conditionsWith } from "../../src/condition.js";
import {
	backfillPeople,
	CallerRead,
	currentSegment,
	eraseStream,
	erasureOf,
	failedVersions,
	flow,
	flowFactOf,
	historyAt,
	inboxOf,
	inStep,
	instanceErasure,
	laid,
	type MarkedFlow,
	migrate,
	migration,
	notBackfilled,
	type PartyId,
	type PostgresStore,
	postgresStore,
	readHistory,
	recordHistory,
	refuse,
	replay,
	rewind,
	runFlow,
	service,
	signal,
	started,
	step,
	toOtlp,
	trace,
	userParty,
	type Whose,
} from "../../src/index.js";
import { person, personal } from "../../src/personal.js";
import type { Fixed } from "../../src/separators.js";
import { withTestDatabase } from "../database.js";

const { Struct, String: Text } = Schema;
const Message = Struct({ text: personal(Text) });
const waits = {
	say: { answer: "anyone", payload: Message },
	stop: { answer: "anyone" },
} as const;

const talking = <const N>(
	last: Fixed<N>,
	whose: Whose | undefined,
	then: Effect.Effect<void> = Effect.void,
) =>
	flow(
		"Chat.talk",
		(input, { waitFor }) =>
			Effect.gen(function* () {
				const { text } = yield* waitFor("say");
				const reply = yield* step(
					"reply",
					Effect.succeed({ result: { said: `on ${text}` }, whose }),
				);
				yield* waitFor("stop");
				yield* step(last, Effect.succeed({ result: { n: 1 } }));
				yield* then;
				return `${input.topic}: ${reply.said}`;
			}),
		{
			version: "1",
			input: Struct({ topic: personal(Text), lang: Text }),
			waits,
		},
	);
const talk = talking("count", "user:ada");
const unsaid = talking("count", undefined);

const ID = "Chat.talk:1";
const INBOX = inboxOf(ID);
const ADA = { source: "command", user: { id: "ada" } } as const;
const erase = { person: "ada", by: "user:admin" } as const;

const opened = <A>(
	url: string,
	flows: ReadonlyArray<MarkedFlow>,
	use: (store: PostgresStore) => Effect.Effect<A, unknown>,
) =>
	Effect.scoped(
		Effect.gen(function* () {
			const store = yield* postgresStore(url, { flows });
			yield* store.setup;
			return yield* use(store);
		}),
	);

const using = (
	flows: ReadonlyArray<MarkedFlow>,
	use: (store: PostgresStore) => Effect.Effect<void, unknown>,
) => withTestDatabase((url) => Effect.runPromise(opened(url, flows, use)));

const holding = (store: PostgresStore) =>
	Effect.map(
		store.sql<{
			readonly line: string;
		}>`SELECT entity_id || ' ' || person AS line FROM person_streams
			WHERE holds ORDER BY entity_id COLLATE "C", person`,
		(rows) => rows.map(({ line }) => line),
	);

const told = (
	store: PostgresStore,
	name: string,
	payload: unknown,
	key?: string,
	inbox = INBOX,
) =>
	store.append([
		{
			entityId: inbox,
			facts: [
				{
					type: "message_received",
					name,
					payload,
					from: "user:ada",
					...(key ? { key } : {}),
				},
			],
		},
	]);

const rowsIn = (store: PostgresStore) =>
	store.sql<{
		readonly kind: string;
		readonly erased_at: Date | null;
	}>`SELECT id, seq, kind, version,
		recorded_at, tx, payload - ARRAY['payload', 'result'] AS rest, erased_at
		FROM facts WHERE entity_id = ${ID}::text ORDER BY seq`;

const run = (
	store: PostgresStore,
	by: PartyId = "user:ada",
	definition = talk,
) =>
	Effect.exit(
		runFlow(definition, {
			store,
			id: ID,
			input: { topic: "ADA-TOPIC", lang: "en" },
			worker: "w",
			by,
		}),
	);

const over = (store: PostgresStore, by?: PartyId, definition = talk) =>
	Effect.gen(function* () {
		yield* run(store, by, definition);
		yield* told(store, "say", { text: "ADA-TOLD" });
		yield* told(store, "stop", null);
		yield* run(store, by, definition);
	});

const textIn = (store: PostgresStore, id: string) =>
	Effect.map(store.load(id), (facts) =>
		facts
			.filter(({ payload }) => JSON.stringify(payload).includes("ADA-"))
			.map(({ kind }) => kind),
	);

test("an open flow keeps what its body reads again, and the same call takes it once the flow is over", () =>
	using([talk], (store) =>
		Effect.gen(function* () {
			yield* run(store);
			yield* told(store, "say", { text: "ADA-TOLD" }, "k1");
			yield* run(store);
			yield* told(store, "say", { text: "ADA-LATER" }, "k2");
			const before = yield* store.load(ID);
			const both = [`${ID} ada`, `${INBOX} ada`];
			expect(yield* holding(store)).toEqual(both);

			expect(yield* eraseStream(store, ID, erase)).toMatchObject({
				emptied: 0,
				left: { facts: 3, why: expect.stringContaining("not over") },
			});
			expect(yield* store.load(ID)).toEqual(before);
			expect(yield* eraseStream(store, INBOX, erase)).toMatchObject({
				emptied: 1,
				left: { facts: 1 },
			});
			expect(yield* holding(store)).toEqual(both);

			const again = yield* signal(
				store,
				talk,
				ID,
				"say",
				{ text: "ADA-TOLD" },
				{ key: "k1" },
			).pipe(Effect.provideService(CallerRead, Effect.succeed(ADA)));
			expect(again.seq).toBe(1);
			expect((yield* store.load(INBOX)).length).toBe(3);

			yield* told(store, "stop", null);
			yield* run(store);
			expect((yield* store.load(ID)).at(-1)?.payload).toMatchObject({
				type: "flow_completed",
				result: "ADA-TOPIC: on ADA-TOLD",
			});

			expect(yield* eraseStream(store, ID, erase)).toEqual({ emptied: 4 });
			expect(yield* eraseStream(store, INBOX, erase)).toEqual({ emptied: 1 });
			expect(yield* holding(store)).toEqual([]);
			const ended = yield* store.load(ID);
			for (const id of [ID, INBOX]) {
				expect(yield* eraseStream(store, id, erase)).toEqual({ emptied: 0 });
				expect(yield* textIn(store, id)).toEqual([]);
			}
			expect(yield* store.load(ID)).toEqual(ended);
			const [row] = yield* store.rows([ID]);
			expect(row).toMatchObject({ state: "completed", head: ended.length });
			expect(JSON.stringify(row)).not.toContain("ADA-");
			expect(yield* trace(store, ID)).toBeDefined();
			expect(yield* recordHistory(store, ID)).toBeDefined();
		}),
	));

test("a replay holds nothing against a value an erasure emptied, and still answers a true divergence", () =>
	using([unsaid], (store) =>
		Effect.gen(function* () {
			yield* over(store, "user:ada", unsaid);
			const answer = (last: "count" | "another" = "count") =>
				replay(talking(last, undefined), { store, id: ID });
			for (const saying of [answer(), replay(talk, { store, id: ID })]) {
				expect(yield* saying).toEqual({ id: ID, divergence: undefined });
			}
			yield* eraseStream(store, ID, erase);
			const facts = yield* store.load(ID);
			const end = facts.find(({ kind }) => kind === "flow_completed");
			expect(yield* answer()).toMatchObject({
				id: ID,
				divergence: undefined,
				erased: end?.seq,
			});
			const other = yield* answer("another");
			expect(other.erased).toBeUndefined();
			expect(other.divergence).toMatch(
				/^step another: the journal holds .*; the body was handed flow_started at 1, erased \S+Z, the text of ada, by user:admin, and may/,
			);
		}),
	));

test("another person's flow loses the sender's text and what a step says is theirs, and keeps its own result", () =>
	using([talk], (store) =>
		Effect.gen(function* () {
			yield* told(store, "say", { text: "ADA-EARLY" });
			expect(yield* holding(store)).toEqual([`${INBOX} ada`]);
			yield* over(store, "user:bob");
			const before = yield* rowsIn(store);
			expect(yield* eraseStream(store, ID, erase)).toEqual({ emptied: 2 });
			const after = yield* rowsIn(store);
			const recorded = after.slice(before.length);
			expect(recorded).toMatchObject([{ kind: "person_erased" }]);
			const kept = after.slice(0, before.length);
			expect(kept.map((row) => ({ ...row, erased_at: null }))).toEqual(before);
			expect(
				kept.flatMap(({ kind, erased_at }) => (erased_at === null ? [] : kind)),
			).toEqual(["wait_ended", "step_completed"]);
			expect(yield* textIn(store, ID)).toEqual([
				"flow_started",
				"flow_completed",
			]);
			expect(yield* holding(store)).toEqual([`${ID} bob`, `${INBOX} ada`]);
			const reply = (yield* store.load(ID)).find(
				({ payload }) => payload.step === "reply" && "result" in payload,
			);
			expect(yield* replay(talk, { store, id: ID })).toMatchObject({
				id: ID,
				divergence: undefined,
				erased: reply?.seq,
			});
			const faulty = talking("count", "user:ada", Effect.die(new Error("own")));
			const fault = yield* replay(faulty, { store, id: ID });
			expect(fault.erased).toBeUndefined();
			expect(fault.divergence).toMatch(/^the body failed: own; the body was/);
		}),
	));

test("an inbox no flow has started on is taken whole at once, a person's own too, and nothing is left", () =>
	using([talk], (store) =>
		Effect.gen(function* () {
			for (const inbox of [INBOX, "user:ada/inbox"]) {
				yield* told(store, "say", { text: "ADA-EARLY" }, "k", inbox);
				expect(yield* eraseStream(store, inbox, erase)).toEqual({ emptied: 1 });
				expect(yield* textIn(store, inbox)).toEqual([]);
				expect((yield* store.load(inbox))[0]?.payload.key).toBe("k");
			}
			expect(yield* holding(store)).toEqual([]);
		}),
	));

test("a child's emptied result is what a replay of its parent stops at, and an erased flow is never rewound", () => {
	const CHILD = "Chat.child:1";
	const child = flow("Chat.child", () => Effect.succeed({ said: "ADA-SAID" }), {
		version: "1",
		input: Schema.Null,
	});
	const parent = flow(
		"Chat.talk",
		(_input, { waitFor }) =>
			Effect.gen(function* () {
				yield* step(
					"start",
					Effect.as(started(child, CHILD, null), { result: 1 }),
				);
				const told = yield* waitFor("say", { from: CHILD });
				return "ended" in told && told.ended === "completed"
					? (told.result as { readonly said: string }).said
					: "";
			}),
		{ version: "1", input: Schema.Null, waits },
	);
	return using([child, parent], (store) =>
		Effect.gen(function* () {
			const pass = Effect.exit(
				runFlow(parent, {
					store,
					id: ID,
					input: null,
					worker: "w",
					by: "user:ada",
				}),
			);
			yield* pass;
			yield* runFlow(child, { store, id: CHILD, input: null, worker: "w" });
			yield* pass;
			expect(yield* textIn(store, ID)).toEqual([
				"wait_ended",
				"flow_completed",
			]);
			expect(yield* eraseStream(store, ID, erase)).toEqual({ emptied: 2 });
			const facts = yield* store.load(ID);
			expect(yield* replay(parent, { store, id: ID })).toMatchObject({
				id: ID,
				divergence: undefined,
				erased: facts.find(({ kind }) => kind === "wait_ended")?.seq,
			});
			const rewound = yield* Effect.exit(rewind(store, ID, 1));
			expect(String(rewound)).toMatch(
				/is erased \S+Z, the text of ada, by user:admin: a rewind/,
			);
			expect(yield* store.load(ID)).toEqual(facts);
		}),
	);
});

test("a flow recorded before the marks is due until a backfill names whose its streams are, as an append would have", () =>
	withTestDatabase((url) =>
		Effect.runPromise(
			Effect.gen(function* () {
				const marks = { facts: [], flows: [unsaid] };
				yield* opened(url, [], (store) =>
					Effect.gen(function* () {
						yield* over(store, "user:bob", unsaid);
						yield* store.sql`DELETE FROM person_streams`;
					}),
				);
				yield* opened(url, [unsaid], (store) =>
					Effect.gen(function* () {
						expect(yield* notBackfilled(store, marks)).toEqual(["Chat.talk"]);
						const due = yield* Effect.flip(eraseStream(store, ID, erase));
						expect(due.message).toContain("psytogen backfill");
						expect(yield* backfillPeople(store, marks, { page: 2 })).toEqual([
							{ kind: "message_received", read: 2 },
							{ kind: "request_declined", read: 0 },
							{ kind: "request_opened", read: 0 },
							{ kind: "request_withdrawn", read: 0 },
							{ kind: "service_ran", read: 0 },
							{ kind: "flow_started", read: 1 },
							{ kind: "wait_ended", read: 2 },
						]);
						expect(yield* notBackfilled(store, marks)).toEqual([]);
						expect(yield* holding(store)).toEqual([
							`${ID} ada`,
							`${ID} bob`,
							`${INBOX} ada`,
						]);
						yield* told(store, "say", { text: "x" }, "k", "Chat.talk:2/inbox");
						expect(yield* notBackfilled(store, marks)).toEqual([]);
					}),
				);
				yield* opened(url, [], (store) => told(store, "say", { text: "x" }));
				yield* opened(url, [unsaid], (store) =>
					Effect.gen(function* () {
						expect(yield* notBackfilled(store, marks)).toEqual(["Chat.talk"]);
					}),
				);
			}),
		),
	));

test("a message landing beside an erasure of its inbox is waited for, left and still said to be held", () =>
	using([talk], (store) =>
		Effect.gen(function* () {
			yield* run(store);
			yield* told(store, "say", { text: "ADA-TOLD" });
			yield* run(store);
			const inside = yield* Deferred.make<void>();
			const go = yield* Deferred.make<void>();
			const first = yield* Effect.forkChild(
				store.append(
					[
						{
							entityId: INBOX,
							facts: [
								{
									type: "message_received",
									name: "say",
									payload: { text: "ADA-LATER" },
									from: "user:ada",
								},
							],
						},
					],
					{
						inline: [
							() =>
								Effect.andThen(
									Deferred.succeed(inside, undefined),
									Deferred.await(go),
								),
						],
					},
				),
			);
			yield* Deferred.await(inside);
			const erasing = yield* Effect.forkChild(eraseStream(store, INBOX, erase));
			yield* Effect.sleep(100);
			yield* Deferred.succeed(go, undefined);
			yield* Fiber.join(first);
			expect(yield* Fiber.join(erasing)).toMatchObject({
				emptied: 1,
				left: { facts: 1 },
			});
			expect(yield* holding(store)).toContain(`${INBOX} ada`);
		}),
	));

test("an erasure beside a running step waits for no effect, and the step runs once", () => {
	let ran = 0;
	return withTestDatabase((url) =>
		Effect.runPromise(
			Effect.gen(function* () {
				const inStep = yield* Deferred.make<void>();
				const go = yield* Deferred.make<void>();
				const slow = flow(
					"Chat.talk",
					(_input, { waitFor }) =>
						Effect.gen(function* () {
							const { text } = yield* waitFor("say");
							return yield* step(
								"slow",
								Effect.gen(function* () {
									ran += 1;
									yield* Deferred.succeed(inStep, undefined);
									yield* Deferred.await(go);
									return { result: text };
								}),
							);
						}),
					{ version: "1", input: Schema.Null, waits },
				);
				yield* opened(url, [slow], (store) =>
					Effect.gen(function* () {
						yield* told(store, "say", { text: "ADA-TOLD" });
						const running = yield* Effect.forkChild(
							runFlow(slow, { store, id: ID, input: null, worker: "w" }),
						);
						yield* Deferred.await(inStep);
						expect(yield* eraseStream(store, INBOX, erase)).toEqual({
							emptied: 1,
						});
						expect(yield* eraseStream(store, ID, erase)).toMatchObject({
							emptied: 0,
							left: { facts: 1 },
						});
						yield* Deferred.succeed(go, undefined);
						expect(yield* Fiber.join(running)).toBe("ADA-TOLD");
						expect(ran).toBe(1);
					}),
				);
			}),
		),
	);
});

const find = service({
	name: "find",
	description: "Finds what a question asks.",
	input: Struct({ query: Text }),
	run: ({ query }) =>
		query === "ADA-NONE"
			? refuse("nothing is found for ADA-NONE", "ask another way", "invalid")
			: Effect.succeed({ query }),
});

test("a step running a service says whose its result is, one that says nothing is nobody's, and one that fails or is refused stays so", () => {
	let closed = false;
	const asked = flow(
		"Chat.asked",
		(input) =>
			Effect.gen(function* () {
				const query = { query: input.question };
				const theirs = { whose: "starter" } as const;
				const found = yield* step(
					"find",
					inStep(find, query, undefined, theirs),
				);
				yield* step("unsaid", inStep(find, query));
				yield* step(
					"named",
					inStep(find, query, undefined, { whose: userParty(input.of) }),
				);
				const failed = yield* Effect.flip(
					step(
						"fails",
						inStep(find, { query: "ADA-NONE" }, undefined, theirs),
						{ attempts: 1, final: true },
					),
				);
				closed = true;
				const refused = yield* Effect.flip(
					step("refused", inStep(find, query, undefined, theirs)),
				);
				return [String(failed), String(refused), found.query.length];
			}),
		{
			version: "1",
			input: Struct({ question: personal(Text), of: Text }),
			may: () =>
				Effect.suspend(() =>
					closed
						? Effect.fail({ reason: "ADA-CLOSED", next: "", kind: "conflict" })
						: Effect.void,
				),
		},
	);
	return using([asked], (store) =>
		Effect.gen(function* () {
			yield* runFlow(asked, {
				store,
				id: ID,
				input: { question: "ADA-ASKED", of: "bob" },
				worker: "w",
				by: "user:ada",
			});
			const steps = Effect.map(store.load(ID), (facts) =>
				facts
					.filter(({ kind }) => /^step_(completed|failed)$/.test(kind))
					.map(({ payload: { step, whose, result, refused, error } }) => ({
						step,
						...(whose === undefined ? {} : { whose }),
						...(refused === undefined ? {} : { refused }),
						...(error === undefined ? { result } : { error }),
					})),
			);
			expect(yield* steps).toMatchObject([
				{ step: "find", whose: "user:ada", result: { query: "ADA-ASKED" } },
				{ step: "unsaid", result: { query: "ADA-ASKED" } },
				{ step: "named", whose: "user:bob", result: { query: "ADA-ASKED" } },
				{ step: "fails", error: expect.stringContaining("ADA-NONE") },
				{ step: "refused", refused: { reason: "ADA-CLOSED" } },
			]);
			yield* eraseStream(store, ID, erase);
			expect(yield* steps).toEqual([
				{ step: "find", whose: "user:ada", result: null },
				{ step: "unsaid", result: { query: "ADA-ASKED" } },
				{ step: "named", whose: "user:bob", result: { query: "ADA-ASKED" } },
				{ step: "fails", error: "" },
				{ step: "refused", refused: { reason: "", next: "" }, result: null },
			]);
			const first = (yield* store.load(ID)).find(
				({ kind }) => kind === "step_completed",
			);
			expect(yield* replay(asked, { store, id: ID })).toMatchObject({
				id: ID,
				divergence: undefined,
				erased: first?.seq,
			});
		}),
	);
});

test("a flow an agent started is erased of each person who wrote to it, and an erasure of the agent is refused in words", () => {
	const shared = talking("count", "starter");
	return using([shared], (store) =>
		Effect.gen(function* () {
			yield* over(store, "agent:support", shared);
			for (const person of ["agent:support", "outside:shop"]) {
				const refused = yield* Effect.flip(
					eraseStream(store, ID, { ...erase, person }),
				);
				expect(refused.message).toContain(`${person} names no person`);
			}
			const facts = yield* store.load(ID);
			expect(facts.some(({ payload }) => "whose" in payload)).toBe(false);
			expect(yield* holding(store)).toEqual([
				`${ID} `,
				`${ID} ada`,
				`${INBOX} ada`,
			]);
			expect(yield* eraseStream(store, ID, erase)).toEqual({ emptied: 1 });
		}),
	);
});

const crossing = (version: string, fails: boolean) =>
	flow(
		"Chat.cross",
		(_input, { waitFor }) =>
			Effect.gen(function* () {
				const { text } = yield* waitFor("say");
				const { note } = yield* waitFor("note");
				if (fails) {
					yield* step(
						"break",
						Effect.fail(new Error(`cannot take ${text}${note}`)),
						{ attempts: 1, final: true },
					);
				}
				return "done";
			}),
		{
			version,
			input: Struct({ topic: personal(Text) }),
			waits: {
				say: { answer: "anyone", payload: Message },
				note: {
					answer: "anyone",
					payload: Struct({ note: personal(Text) }),
				},
			},
			migrations: fails ? {} : { 1: migration() },
		},
	);

test("a migrated segment's snapshot is emptied as the journal it was, and an erased instance does not migrate", async () => {
	const later = crossing("2", false);
	await using([later], (store) =>
		Effect.gen(function* () {
			const run = (
				definition: typeof later,
				id: string,
				by: PartyId = "user:ada",
			) =>
				Effect.exit(
					runFlow(definition, {
						store,
						id,
						worker: "w",
						input: { topic: "maps" },
						by,
					}),
				);
			for (const id of ["Chat.cross:1", "Chat.cross:2"]) {
				yield* told(store, "say", { text: "a secret" }, undefined, inboxOf(id));
				yield* told(store, "note", { note: "" }, undefined, inboxOf(id));
				yield* run(crossing("1", true), id);
			}
			yield* migrate(store, later, "Chat.cross:1", { apply: true });
			const next = yield* currentSegment(store, "Chat.cross:1");
			expect(yield* eraseStream(store, next, erase)).toMatchObject({
				emptied: 0,
				left: { facts: 1 },
			});
			yield* run(later, next);
			expect(yield* eraseStream(store, next, erase)).toEqual({ emptied: 2 });

			const facts = yield* store.load(next);
			expect(JSON.stringify(facts)).not.toContain("a secret");
			const carried = laid(facts).filter(({ kind }) => kind === "wait_ended");
			expect(carried.map((fact) => erasureOf(fact, facts)?.words)).toEqual([
				expect.stringMatching(/^erased \S+Z, the text of ada, by user:admin$/),
				undefined,
			]);
			expect((yield* replay(later, { store, id: next })).divergence).toBe(
				undefined,
			);

			yield* eraseStream(store, inboxOf("Chat.cross:2"), erase);
			expect(yield* instanceErasure(store, "Chat.cross:2")).toBe(undefined);
			yield* eraseStream(store, "Chat.cross:2", erase);
			const before = yield* store.load("Chat.cross:2");
			for (const apply of [false, true]) {
				const { message } = yield* Effect.flip(
					migrate(store, later, "Chat.cross:2", { apply }),
				);
				expect(message).toContain("the text of ada, by user:admin");
			}
			expect(yield* store.load("Chat.cross:2")).toEqual(before);

			const inbox = inboxOf("Chat.cross:3");
			yield* told(store, "say", { text: "" }, undefined, inbox);
			yield* told(store, "note", { note: "" }, undefined, inbox);
			yield* run(crossing("1", true), "Chat.cross:3", "user:bob");
			yield* told(store, "say", { text: "not read yet" }, undefined, inbox);
			yield* eraseStream(store, inbox, erase);
			expect(
				(yield* Effect.flip(
					migrate(store, later, "Chat.cross:3", { apply: true }),
				)).message,
			).toContain("the text of ada, by user:admin");
			expect(
				yield* failedVersions(store, { flow: "Chat.cross", version: "2" }),
			).toEqual([
				{
					version: "1",
					count: 2,
					newest: ["Chat.cross:3", "Chat.cross:2"],
					erased: true,
				},
			]);
		}),
	);
});

const HIDDEN = "zq-ada";
const holdsHidden = (value: unknown) => JSON.stringify(value).includes(HIDDEN);

test("after an erasure each fact of the person's is emptied or counted as left, whatever the flow's version still states", async () => {
	const older = flow(
		"Chat.old",
		(_input, { waitFor }) =>
			Effect.gen(function* () {
				const { text } = yield* waitFor("say");
				yield* waitFor("gone");
				yield* waitFor("about");
				yield* step(
					"echo",
					Effect.succeed({ result: text, whose: "user:ada" }),
				);
				yield* step("break", Effect.fail(new Error(`cannot take ${text}`)), {
					attempts: 1,
					final: true,
				});
			}),
		{
			version: "1",
			input: Struct({ topic: personal(Text), was: personal(Text) }),
			waits: {
				say: {
					answer: "anyone",
					payload: Struct({ text: personal(Text), aside: personal(Text) }),
				},
				gone: { answer: "anyone", payload: Struct({ text: personal(Text) }) },
				about: {
					answer: "anyone",
					payload: Struct({ of: person(Text), name: personal(Text) }),
				},
			},
		},
	);
	const newer = flow(
		"Chat.old",
		(_input, { waitFor }) => Effect.asVoid(waitFor("stop")),
		{
			version: "2",
			input: Struct({ topic: personal(Text) }),
			waits: { say: waits.say, stop: waits.stop },
			migrations: {
				1: migration({
					transform: (old) => ({ ...old, input: { topic: `on ${HIDDEN}` } }),
				}),
			},
		},
	);
	const messages = (id: string) =>
		(
			[
				["say", { text: HIDDEN, aside: HIDDEN }, "user:ada"],
				["gone", { text: HIDDEN }, "user:ada"],
				["about", { of: "ada", name: HIDDEN }, "user:bob"],
				["never read", { of: "user:ada", name: HIDDEN }, "user:bob"],
			] as const
		).map(([name, payload, from]) => ({
			entityId: inboxOf(id),
			facts: [{ type: "message_received", name, payload, from }],
		}));
	await withTestDatabase(async (url) => {
		await Effect.runPromise(
			opened(url, [older], (store) =>
				Effect.gen(function* () {
					for (const id of ["Chat.old:1", "Chat.old:2"]) {
						yield* Effect.forEach(messages(id), (write) =>
							store.append([write]),
						);
						yield* Effect.exit(
							runFlow(older, {
								store,
								id,
								worker: "w",
								input: { topic: HIDDEN, was: HIDDEN },
								by: "user:ada",
							}),
						);
					}
				}),
			),
		);
		await Effect.runPromise(
			opened(url, [newer], (store) =>
				Effect.gen(function* () {
					yield* backfillPeople(store, { facts: [], flows: [newer] });
					yield* migrate(store, newer, "Chat.old:1", { apply: true });
					const next = yield* currentSegment(store, "Chat.old:1");
					const everything = store.sql<{ readonly id: string }>`
						SELECT DISTINCT entity_id AS id FROM facts ORDER BY 1`;
					const sweep = Effect.gen(function* () {
						let left = 0;
						for (const { id } of yield* everything) {
							const before = yield* store.load(id);
							const held = before.filter(holdsHidden).map(({ seq }) => seq);
							const answer = yield* eraseStream(store, id, erase);
							const after = yield* store.load(id);
							const still = after.filter(holdsHidden).map(({ seq }) => seq);
							expect([id, still.length]).toEqual([id, answer.left?.facts ?? 0]);
							expect([id, answer.emptied]).toEqual([
								id,
								held.length - still.length,
							]);
							expect(
								after
									.filter((fact) => erasureOf(fact, after) !== undefined)
									.map(({ seq }) => seq),
							).toEqual(
								expect.arrayContaining(
									held.filter((seq) => !still.includes(seq)),
								),
							);
							expect((yield* holding(store)).includes(`${id} ada`)).toBe(
								still.length > 0,
							);
							left += still.length;
						}
						return left;
					});
					expect(yield* sweep).toBeGreaterThan(0);
					yield* store.append([
						{
							entityId: inboxOf(next),
							facts: [{ type: "message_received", name: "stop" }],
						},
					]);
					yield* runFlow(newer, {
						store,
						id: next,
						worker: "w",
						input: { topic: "" },
					});
					expect(yield* sweep).toBe(0);
				}),
			),
		);
	});
});

test("every reader says erased of what an erasure emptied, and of nothing a person typed empty", async () => {
	const later = crossing("2", false);
	const dir = mkdtempSync(join(tmpdir(), "erased-"));
	const taken = /^erased \S+Z, the text of ada, by user:admin$/;
	await withTestDatabase(async (url) => {
		const ids = ["Chat.cross:done", "Chat.cross:bad", "Chat.cross:typed"];
		const [done, bad, typed] = ids as [string, string, string];
		await Effect.runPromise(
			opened(url, [later], (store) =>
				Effect.gen(function* () {
					for (const id of ids) {
						const text = id === typed ? "" : "a secret";
						yield* told(store, "say", { text }, undefined, inboxOf(id));
						yield* told(store, "note", { note: "" }, undefined, inboxOf(id));
						yield* Effect.exit(
							runFlow(id === bad ? crossing("1", true) : later, {
								store,
								id,
								worker: "w",
								input: { topic: "" },
								...(id === typed ? {} : { by: "user:ada" }),
							}),
						);
						yield* eraseStream(store, id, erase);
					}
					const says = (value: unknown) =>
						[...JSON.stringify(value).matchAll(/"(erased \S+Z[^"]*)"/g)].map(
							([, words]) => words,
						);
					for (const id of [done, bad]) {
						const drawn = yield* trace(store, id);
						for (const each of [drawn, drawn && toOtlp(drawn)]) {
							expect(says(each).length).toBeGreaterThan(0);
							for (const words of says(each)) expect(words).toMatch(taken);
						}
						const facts = yield* store.load(id);
						const said = facts.find(({ kind }) => kind === "wait_ended");
						expect(said && flowFactOf(said)?.erased).toMatch(/^erased /);
					}
					expect((yield* trace(store, bad))?.spans[0]?.status?.error).toMatch(
						taken,
					);
					const cells = (yield* conditionsWith(store, ids)).flows;
					expect(cells.map(({ erased }) => erased)).toEqual([
						expect.stringMatching(taken),
						expect.stringMatching(taken),
						undefined,
					]);
					expect(cells[1]?.error).toMatch(taken);
					expect(says(yield* trace(store, typed))).toEqual([]);
					expect(
						(yield* store.load(typed)).flatMap(
							(f) => flowFactOf(f)?.erased ?? [],
						),
					).toEqual([]);
					expect(
						yield* failedVersions(store, { flow: "Chat.cross", version: "2" }),
					).toEqual([{ version: "1", count: 1, newest: [bad], erased: true }]);
				}),
			),
		);
		for (const id of [done, typed]) {
			const path = join(dir, "case.history.json");
			const written = String(
				await readHistory(url, id, { limit: 100, whole: true }),
			);
			writeFileSync(path, written);
			const read = await Effect.runPromise(
				Effect.exit(historyAt(path, () => Effect.die("it is there"))),
			);
			expect(read._tag).toBe(id === typed ? "Success" : "Failure");
			if (id === done) {
				expect(written).toContain('"erased": "');
				expect(String(read)).toMatch(
					/case\.history\.json holds wait_ended at \d+ of Chat\.cross:done, erased \S+Z, the text of ada, by user:admin: no eval runs/,
				);
			}
		}
	});
	rmSync(dir, { recursive: true });
});
