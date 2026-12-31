import {
	backfillPeople,
	endPersonStreams,
	eraseStream,
	type Fact,
	migrate,
	migration,
	personStreams,
	postgresStore,
	runFlow,
	runService,
	type Store,
	scriptedModel,
	userParty,
} from "@psytogen/flow";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { withTestDatabase } from "../../../flow/test/database.ts";
import { agentType } from "../../src/agent-type.ts";
import {
	AGENT,
	AGENT_VERSIONS,
	agentId,
	atAgentId,
	NAME,
	optionsOf,
	post,
	TEST_MODEL,
} from "../fixtures/agent-type.ts";

const alwaysOf = (
	model: ReturnType<typeof scriptedModel>,
	actsFor: "sender" | "itself",
	migrations?: Parameters<typeof agentType>[1]["migrations"],
) => {
	const always = atAgentId(actsFor);
	return agentType(NAME, {
		...optionsOf({ [TEST_MODEL]: model }, always.limits),
		...always,
		...(migrations === undefined ? {} : { migrations }),
	});
};

type Subject = ReturnType<typeof alwaysOf>;

const LOOKED = {
	tool: { name: "lookup", input: { id: "ADA-LOOKED" } },
} as const;

const ofAda = { person: "ada", by: "user:admin" } as const;

const opened = (url: string, subject: Subject) =>
	Effect.gen(function* () {
		const store = yield* postgresStore(url, { flows: [subject] });
		yield* store.setup;
		yield* store.append([
			{
				entityId: agentId("support"),
				facts: [
					{
						type: "AgentConfigured",
						id: "support",
						persona: "You keep notes.",
						model: TEST_MODEL,
						tools: ["lookup"],
						callers: ["signed-in"],
						by: "admin",
					},
				],
				versions: AGENT_VERSIONS,
			},
		]);
		return store;
	});

const run = (store: Store, subject: Subject, by = "admin") =>
	Effect.gen(function* () {
		for (let id: string | undefined; ; ) {
			const at = (yield* store.current(AGENT)) ?? AGENT;
			if (at === id) return at;
			id = at;
			yield* Effect.exit(
				runFlow(subject, {
					store,
					id,
					input: { id: "support", agent: "support" },
					worker: "test",
					by: userParty(by),
				}),
			);
		}
	});

const say = (store: Store, id: string, text: string) =>
	runService(post, { text }, { source: "command", user: { id } }, store);

const end = (store: Store, person = "ada") =>
	endPersonStreams(store, { ...ofAda, person, reason: "asked" });

const eraseAll = (store: Store) =>
	Effect.gen(function* () {
		const { streams } = yield* personStreams(store, { person: "ada" });
		const answers = [];
		for (const { id, holds } of streams) {
			if (holds) answers.push(yield* eraseStream(store, id, ofAda));
		}
		return answers;
	});

const holding = (
	store: Effect.Success<ReturnType<typeof opened>>,
	words: string,
) =>
	Effect.map(
		store.sql<{
			readonly at: string;
		}>`SELECT entity_id || ' ' || kind AS at FROM facts
			WHERE payload::text LIKE ${`%${words}%`} AND entity_id LIKE 'agent:%' ORDER BY entity_id, seq`,
		(rows) => rows.map(({ at }) => at),
	);

const startOf = (facts: ReadonlyArray<Fact>) =>
	facts[0]?.payload.input as Readonly<Record<string, unknown>>;

test("an always-on agent with a memory a sender goes on without a person: told once, it closes after what they had sent, the next segment hands on the others alone, and every word of theirs is emptied, a refusal's of their turn and what a segment carried of them among them", () =>
	withTestDatabase((url) => {
		const model = scriptedModel([
			LOOKED,
			{ text: "ADA-ANSWERED" },
			{ text: "BOB-ANSWERED" },
			{ text: "ADA-LAST" },
			{ text: "BOB-AGAIN" },
			{ text: "Hello." },
			{ text: "Hello, agent." },
		]);
		const subject = alwaysOf(model, "sender");
		return Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* opened(url, subject);
					yield* run(store, subject);
					yield* say(store, "ada", "ADA-TYPED");
					yield* say(store, "bob", "BOB-TYPED");
					expect(yield* run(store, subject)).toBe(`${AGENT}#2`);
					expect(yield* holding(store, "ADA-TYPED")).toContain(
						`${AGENT}#2 flow_started`,
					);
					yield* say(store, "ada", "ADA-UNREAD");

					const told = yield* end(store);
					expect(told.left).toMatchObject([
						{ id: `${AGENT}#2`, why: expect.stringMatching(/without them/) },
					]);
					const inbox = yield* store.highest(`${AGENT}/inbox`);
					expect((yield* end(store)).left).toEqual(told.left);
					expect(yield* store.highest(`${AGENT}/inbox`)).toBe(inbox);

					expect(yield* run(store, subject)).toBe(`${AGENT}#3`);
					expect((yield* end(store)).left).toEqual([]);
					expect(yield* store.highest(`${AGENT}/inbox`)).toBe(inbox);
					expect(startOf(yield* store.load(`${AGENT}#3`)).heard).toEqual([
						[
							"user:bob",
							[
								{ role: "user", text: "BOB-TYPED" },
								{
									role: "model",
									parts: [{ type: "text", text: "BOB-ANSWERED" }],
								},
							],
						],
					]);

					yield* eraseStream(store, AGENT, ofAda);
					const done = yield* eraseAll(store);
					expect(done.length).toBeGreaterThan(0);
					expect(done.filter(({ left }) => left !== undefined)).toEqual([]);
					expect(yield* holding(store, "ADA-")).toEqual([]);
					expect(yield* holding(store, "BOB-TYPED")).toEqual([
						`${AGENT} wait_ended`,
						`${AGENT}#3 flow_started`,
						`${AGENT}/inbox message_received`,
					]);
					expect(yield* eraseAll(store)).toEqual([]);

					yield* say(store, "bob", "and now?");
					yield* say(store, "ada", "hi");
					yield* run(store, subject);
					expect(JSON.stringify(model.calls[4]?.messages)).toMatch(
						/BOB-TYPED.*BOB-ANSWERED.*and now/,
					);
					expect(model.calls[5]?.messages).toEqual([
						{ role: "user", text: "hi" },
					]);

					yield* store.append([
						{
							entityId: `${AGENT}/inbox`,
							facts: [
								{
									type: "message_received",
									name: "message",
									payload: { text: "from an agent" },
									from: "agent:other",
								},
							],
						},
					]);
					for (const person of ["bob", "ada"]) {
						yield* end(store, person);
						yield* run(store, subject);
						expect(yield* end(store, person)).toMatchObject({
							left: [],
							kept: [],
						});
					}
					const at = (yield* store.current(AGENT)) ?? AGENT;
					expect(startOf(yield* store.load(at)).heard).toMatchObject([
						["agent:other", expect.anything()],
					]);
				}),
			),
		);
	}));

const KEPT =
	/one memory of everybody.*may remain there for as long as its summary keeps it, and may be forgotten/;

test("an always-on agent with one memory of everybody keeps it whole through the erasure of the person who started it: their own messages are emptied, no model is asked, both answers say what is kept, and it sums up when it would have", () =>
	withTestDatabase((url) => {
		const model = scriptedModel([
			{ text: "Yes, Ada." },
			{ text: "Yes, Bob." },
			{ text: "SUMMED: ADA-TYPED" },
			{ text: "Again, Ada." },
			{ text: "Still here, Bob." },
			{ text: "SUMMED-AGAIN" },
		]);
		const subject = alwaysOf(model, "itself");
		return Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* opened(url, subject);
					yield* run(store, subject, "ada");
					yield* say(store, "ada", "ADA-TYPED");
					yield* say(store, "bob", "BOB-TYPED");
					expect(yield* run(store, subject)).toBe(`${AGENT}#2`);
					yield* say(store, "ada", "ADA-LATER");
					yield* run(store, subject);
					const before = startOf(yield* store.load(`${AGENT}#2`));

					expect((yield* end(store)).ended).toEqual([]);
					expect(yield* run(store, subject)).toBe(`${AGENT}#3`);
					expect(model.calls).toHaveLength(4);
					const [start] = yield* store.load(`${AGENT}#3`);
					expect(start?.payload.whose).toEqual([]);
					expect(start?.payload.input).toMatchObject({
						summary: "SUMMED: ADA-TYPED",
						recent: [
							...(before.recent as ReadonlyArray<unknown>),
							{ role: "user", text: '{"from":"user:ada","text":"ADA-LATER"}' },
							{ role: "model", parts: [{ type: "text", text: "Again, Ada." }] },
						],
					});

					const inbox = yield* store.highest(`${AGENT}/inbox`);
					const kept = [{ id: `${AGENT}#3`, why: expect.stringMatching(KEPT) }];
					expect(yield* end(store)).toMatchObject({ left: [], kept });
					const done = yield* eraseAll(store);
					expect(done.map(({ left, kept }) => [left, kept?.id])).toEqual([
						[undefined, `${AGENT}#3`],
						[undefined, `${AGENT}#3`],
						[undefined, `${AGENT}#3`],
						[undefined, undefined],
					]);
					expect(yield* eraseAll(store)).toEqual([]);
					expect(yield* eraseStream(store, AGENT, ofAda)).toEqual({
						emptied: 0,
						kept: kept[0],
					});
					expect(yield* end(store)).toMatchObject({ left: [], kept });
					expect(
						(yield* store.load(`${AGENT}/inbox`)).filter(
							({ seq, kind }) => seq > inbox && kind !== "person_erased",
						),
					).toEqual([]);
					for (const words of ["ADA-TYPED", "ADA-LATER"]) {
						expect(
							(yield* holding(store, words)).filter(
								(at) => !/ (flow_started|step_completed)$/.test(at),
							),
						).toEqual([]);
					}
					expect(yield* holding(store, "BOB-TYPED")).toContain(
						`${AGENT} wait_ended`,
					);
					expect(yield* holding(store, "SUMMED: ")).toEqual([
						`${AGENT} step_completed`,
						`${AGENT}#2 flow_started`,
						`${AGENT}#2 step_completed`,
						`${AGENT}#3 flow_started`,
					]);

					yield* say(store, "bob", "and now?");
					expect(yield* run(store, subject)).toBe(`${AGENT}#4`);
					expect(JSON.stringify(model.calls[4])).toMatch(/SUMMED: ADA-TYPED/);
					expect(JSON.stringify(model.calls[4]?.messages)).toMatch(
						/BOB-TYPED.*ADA-LATER.*and now/,
					);
					const [next] = yield* store.load(`${AGENT}#4`);
					expect(next?.payload.whose).toEqual([]);
					expect(next?.payload.input).toMatchObject({
						summary: "SUMMED-AGAIN",
					});
				}),
			),
		);
	}));

test("what a migration carried of a person's turn into an always-on agent's segment is emptied once the agent has gone on without them, its one memory of everybody kept", () =>
	withTestDatabase((url) => {
		const model = scriptedModel([LOOKED, { text: "ADA-ANSWERED" }]);
		const old = alwaysOf(model, "sender");
		const subject = alwaysOf(model, "itself", { [old.version]: migration() });
		return Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const before = yield* opened(url, old);
					yield* run(before, old);
					yield* say(before, "ada", "ADA-TYPED");
					yield* run(before, old);
					const store = yield* postgresStore(url, { flows: [subject] });
					yield* migrate(store, subject, AGENT, { apply: true });
					expect(yield* holding(store, "ADA-LOOKED")).toContain(
						`${AGENT}#2 flow_started`,
					);

					yield* end(store);
					expect(yield* run(store, subject)).toBe(`${AGENT}#3`);
					expect(yield* end(store)).toMatchObject({
						left: [],
						kept: [{ id: `${AGENT}#3`, why: expect.stringMatching(KEPT) }],
					});
					yield* eraseAll(store);
					expect(yield* holding(store, "ADA-")).toEqual([
						`${AGENT}#3 flow_started`,
					]);
				}),
			),
		);
	}));

test("a segment begun by code that did not say whose words it carried is renewed with its memory whole, then emptied for anyone who wrote to the agent, once a backfill has read it", () =>
	withTestDatabase((url) => {
		const model = scriptedModel([
			{ text: "ADA-ANSWERED" },
			{ text: "Yes, Bob." },
			{ text: "ADA-SUMMED" },
		]);
		const subject = alwaysOf(model, "itself");
		return Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* opened(url, subject);
					yield* run(store, subject);
					yield* say(store, "ada", "ADA-TYPED");
					yield* say(store, "bob", "BOB-TYPED");
					expect(yield* run(store, subject)).toBe(`${AGENT}#2`);
					yield* store.sql`UPDATE facts SET payload = payload - 'whose'
						WHERE kind = 'flow_started' OR payload->>'step' = 'summary'`;
					yield* store.sql`DELETE FROM person_streams`;
					yield* store.sql`DELETE FROM person_marks`;
					yield* backfillPeople(store, { facts: [], flows: [subject] });

					expect((yield* end(store)).left).toMatchObject([
						{ id: `${AGENT}#2` },
					]);
					expect(yield* run(store, subject)).toBe(`${AGENT}#3`);
					expect(yield* end(store)).toMatchObject({
						left: [],
						kept: [{ id: `${AGENT}#3`, why: expect.stringMatching(KEPT) }],
					});
					yield* eraseAll(store);
					expect(yield* holding(store, "ADA-")).toEqual([
						`${AGENT}#3 flow_started`,
					]);
				}),
			),
		);
	}));
