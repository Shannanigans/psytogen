import {
	answerRequest,
	endPersonStreams,
	eraseStream,
	flowParty,
	postgresStore,
	replay,
	requestAt,
	runFlow,
	runService,
	scriptedModel,
	service,
	signal,
	trace,
	userParty,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { expect, test } from "vitest";
import { withTestDatabase } from "../../../flow/test/database.ts";
import { agentType, NOTES } from "../../src/agent-type.ts";
import {
	AGENT,
	AGENT_VERSIONS,
	agentId,
	atAgentId,
	NAME,
	optionsOf,
	post,
	runs,
	sentBy,
	TEST_MODEL,
} from "../fixtures/agent-type.ts";

const ID = `${NAME}:c-1`;
const REQUEST = requestAt(ID, "turn-1-2/access");

const conversing = (
	model: ReturnType<typeof scriptedModel>,
	always: Partial<
		Pick<ReturnType<typeof atAgentId>, "actsFor" | "answers">
	> = {},
) =>
	agentType(NAME, {
		...optionsOf(
			{ [TEST_MODEL]: model },
			{
				BUDGET: undefined,
				SUMMARY_BUDGET: undefined,
				SEGMENTS: undefined,
				TURNS: 8,
				RECENT: 20,
				MESSAGE_WITHIN: "1 day",
				REPLY_WITHIN: "10 minutes",
				DELEGATIONS: undefined,
				OUTPUT_TOKENS: undefined,
				MAX_ASK_FILE_BYTES: undefined,
			},
		),
		approvers: () => Effect.succeed(["user:bob"]),
		...always,
	});

const CONFIGURED = [
	{
		entityId: agentId("support"),
		facts: [
			{
				type: "AgentConfigured",
				id: "support",
				persona: "You keep notes.",
				model: TEST_MODEL,
				tools: ["lookup", "amend"],
				callers: ["signed-in"],
				by: "admin",
			},
		],
		versions: AGENT_VERSIONS,
	},
];

const decline = service({
	name: "decline",
	description: "Declines a request put to the signed-in person.",
	input: Schema.Struct({ request: Schema.String }),
	run: ({ request }) =>
		answerRequest(request, { granted: false, reason: "BOB-NO" }),
});

test("a conversation goes on past a declined request already emptied, and once over holds no word its person typed or was answered with", () =>
	withTestDatabase((url) => {
		const model = scriptedModel([
			{ tool: { name: "lookup", input: { id: "ADA-LOOKED" } } },
			{
				tool: {
					name: "access",
					input: { name: "amend", input: { id: "ADA-NOTE" }, why: "ADA-WHY" },
				},
			},
			{ text: "ADA-ASKED" },
			{ text: "ADA-TOLD" },
		]);
		const subject = conversing(model);
		return Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url, { flows: [subject] });
					yield* store.setup;
					yield* store.append(CONFIGURED);
					const run = Effect.exit(
						runFlow(subject, {
							store,
							id: ID,
							input: { id: "c-1", agent: "support" },
							worker: "test",
							by: userParty("ada"),
						}),
					);
					const say = (text: string) =>
						runService(
							post,
							{ text, to: flowParty(ID) },
							{ source: "command", user: { id: "ada" } },
							store,
						);
					const erase = (id: string, person: string) =>
						eraseStream(store, id, { person, by: "user:admin" });

					yield* run;
					yield* say("ADA-TYPED");
					yield* run;
					yield* runService(
						decline,
						{ request: REQUEST },
						{ source: "command", user: { id: "bob" } },
						store,
					);
					expect(yield* erase(REQUEST, "ada")).toEqual({ emptied: 2 });
					yield* run;
					yield* say("ADA-MORE");
					yield* run;
					expect(JSON.stringify(model.calls[3]?.messages)).toContain(
						NOTES.declined("amend", ""),
					);
					yield* signal(store, subject, ID, "end", {}).pipe(sentBy("ada"));
					yield* run;

					const streams = yield* store.sql<{
						readonly entity_id: string;
						readonly person: string;
					}>`SELECT entity_id, person FROM person_streams WHERE holds`;
					for (const { entity_id, person } of streams) {
						expect(yield* erase(entity_id, person)).not.toHaveProperty("left");
					}
					const facts = yield* store.sql<{
						readonly payload: Readonly<Record<string, unknown>>;
					}>`SELECT payload FROM facts`;
					expect(
						facts
							.map(({ payload }) => JSON.stringify(payload))
							.filter((text) => /ADA-|BOB-/.test(text)),
					).toEqual([]);
					expect(facts.map(({ payload }) => payload.result)).toContainEqual({
						type: "tool_unavailable",
						name: "lookup",
						reason: "",
						next: "",
						id: expect.any(String),
					});
					expect(yield* trace(store, ID)).toBeDefined();
					expect(yield* replay(subject, { store, id: ID })).toMatchObject({
						divergence: undefined,
					});
				}),
			),
		);
	}));

test("an always-on agent whose request for a person is withdrawn as their streams are ended is told it was not granted, runs nothing and goes on without them", () =>
	withTestDatabase((url) => {
		const model = scriptedModel([
			{
				tool: {
					name: "access",
					input: { name: "amend", input: { id: "ADA-NOTE" }, why: "ADA-WHY" },
				},
			},
			{ text: "Asked." },
			{ text: "Going on." },
		]);
		const subject = conversing(model, {
			actsFor: "sender",
			answers: atAgentId("sender").answers,
		});
		const asked = requestAt(AGENT, "turn-1-1/access");
		return Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url, { flows: [subject] });
					yield* store.setup;
					yield* store.append(CONFIGURED);
					const run = Effect.exit(
						runFlow(subject, {
							store,
							id: AGENT,
							input: { id: "support", agent: "support" },
							worker: "test",
							by: userParty("admin"),
						}),
					);
					const say = (text: string) =>
						runService(
							post,
							{ text, to: AGENT },
							{ source: "command", user: { id: "ada" } },
							store,
						);
					const before = runs.amend;

					yield* run;
					yield* say("amend it");
					yield* run;
					expect(
						yield* endPersonStreams(store, {
							person: "ada",
							by: "user:admin",
							reason: "ADA-LEFT",
						}),
					).toMatchObject({
						ended: [],
						withdrawn: [asked],
						left: [{ id: AGENT }],
					});
					expect(
						yield* eraseStream(store, asked, {
							person: "ada",
							by: "user:admin",
						}),
					).toEqual({ emptied: 2 });
					yield* run;
					yield* say("well?");
					yield* Effect.exit(
						runFlow(subject, {
							store,
							id: `${AGENT}#2`,
							input: { id: "support", agent: "support" },
							worker: "test",
						}),
					);

					const steps = (yield* store.load(AGENT)).flatMap(
						({ kind, payload }) =>
							kind === "step_completed" ? [[payload.step, payload.result]] : [],
					);
					expect(steps).toContainEqual([
						"request-2",
						{
							state: "withdrawn",
							request: asked,
							call: { name: "amend", input: null },
							for: "user:ada",
							reason: "",
						},
					]);
					expect(steps.map(([step]) => step)).not.toContain("request-2/run");
					expect(runs.amend).toBe(before);
					expect(model.calls).toHaveLength(3);
					expect(model.calls[2]?.messages).toEqual([
						{ role: "user", text: "well?" },
					]);
				}),
			),
		);
	}));
