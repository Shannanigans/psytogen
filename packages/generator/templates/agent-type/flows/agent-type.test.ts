import {
	type Calling,
	inboxOf,
	memoryStore,
	requestAt,
	runFlow,
	runService,
	type ScriptedModel,
	type Store,
	scriptedModel,
	UNANSWERABLE,
	userParty,
} from "@psytogen/flow";
import { NOTES, useSignalBytes } from "@psytogen/runtime";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { TEST_ADDRESS } from "../../../../test/callers.ts";
import { memoryUsers } from "../../../../test/users.ts";
import { TEST_MODEL, withTestModel } from "../../../providers/models/models.ts";
import { useFlowStore, useFlows } from "../../../providers/offers/offers.ts";
import { ADMIN } from "../../../providers/procedures/roles.ts";
import {
	entityId as agentId,
	versions as agentVersions,
} from "../../Agent/facts.ts";
import { send as sendAgent } from "../../Agent/services/send.ts";
import { answer } from "../../Auth/services/answer.ts";
import { inbox } from "../../Auth/services/inbox.ts";
import { waiting } from "../../Auth/services/waiting.ts";
import { WAITING_PAGE } from "../../Journal/inbox.ts";
import { FLOWS, MAX_ASK_FILE_BYTES, NONE } from "../../Journal/limits.ts";
import { testDeps } from "../deps.ts";
import { entityId, versions } from "../facts.ts";
import { mayRead, REFUSED } from "../rule.ts";
import { sampleFacts } from "../samples.ts";
import { {{flow}}Send } from "../services/{{flow}}Send.ts";
import { {{flow}}Start } from "../services/{{flow}}Start.ts";
import { definition, NAME } from "./{{flow}}.ts";
import { RULES, TOOLS } from "./{{flow}}.tools.ts";

type Limits = NonNullable<Parameters<typeof definition>[1]>;

const CAPS: Limits = {
	BUDGET: 1,
	SUMMARY_BUDGET: 1,
	SEGMENTS: 4,
	TURNS: 4,
	RECENT: 6,
	MESSAGE_WITHIN: "1 day",
	REPLY_WITHIN: "10 minutes",
	DELEGATIONS: NONE,
	OUTPUT_TOKENS: NONE,
	MAX_ASK_FILE_BYTES: NONE,
};

const MODULE = "{{Module}}";
const ENTITY = `${MODULE}-1`;
const FLOW_ID = `${NAME}:c-1`;
const STARTER = "ada";

const configure = (store: Store, id: string, fields: object = {}) =>
	Effect.runPromise(
		store.append([
			{
				entityId: agentId(id),
				facts: [
					{
						type: "AgentConfigured",
						id,
						persona: "You answer questions about orders.",
						model: TEST_MODEL,
						tools: ["delegate"],
						callers: ["signed-in"],
						by: "admin",
						...fields,
					},
				],
				versions: agentVersions,
			},
		]),
	);

const agentTypeOf = (model: ScriptedModel) =>
	definition(
		testDeps({ models: withTestModel(model), pages: new Map() }),
		CAPS,
	);

type AgentType = ReturnType<typeof agentTypeOf>;

const run = (
	store: Store,
	subject: AgentType,
	options: {
		id?: string;
		input?: { id: string; agent: string; delegations?: number };
	} = {},
) =>
	Effect.runPromise(
		Effect.result(
			runFlow(subject, {
				store,
				id: options.id ?? FLOW_ID,
				input: options.input ?? { id: "c-1", agent: "support" },
				worker: "test",
				by: userParty(STARTER),
			}).pipe(memoryUsers({})),
		),
	);

const say = async (store: Store, subject: AgentType, text: string) => {
	await Effect.runPromise(
		runService(
			{{flow}}Send,
			{ id: "c-1", payload: { text } },
			{ source: "trpc", address: TEST_ADDRESS, user: { id: STARTER } },
			store,
		),
	);
	return run(store, subject);
};

const facts = (store: Store, id: string) => Effect.runPromise(store.load(id));

const person = (id: string, role?: string | null): Calling => ({
	source: "trpc",
	address: TEST_ADDRESS,
	user: role === undefined ? { id } : { id, role },
});

const answerAs = (
	store: Store,
	who: string,
	given: { request: string; granted: boolean; reason?: string },
) =>
	Effect.runPromise(
		Effect.result(runService(answer, given, person(who), store)),
	);

const waitingAs = (
	store: Store,
	who: string,
	role?: string | null,
	before?: string,
) =>
	Effect.runPromise(
		runService(
			waiting,
			before === undefined ? {} : { before },
			person(who, role),
			store,
		),
	);

const kindsOf = async (store: Store, id: string) =>
	(await facts(store, id)).map((fact) => fact.kind);

const ASKED = requestAt(FLOW_ID, "turn-1-1/access");

const created = (store: Store, id: string, by?: string) =>
	Effect.runPromise(
		store.append([
			{
				entityId: entityId(id),
				facts: sampleFacts(id, by).slice(0, 1),
				versions,
			},
		]),
	);

const delegated = (task: string, notify?: readonly string[]) => ({
	tool: {
		name: "access",
		input: {
			name: "delegate",
			input: { agent: "billing", task },
			why: "Billing knows.",
			...(notify === undefined ? {} : { notify }),
		},
	},
});

beforeEach(() => {
	useSignalBytes({ maxBytes: 1024 });
});

afterEach(() => {
	useFlowStore(undefined);
	useFlows(undefined);
	useSignalBytes(undefined);
});

describe(NAME, () => {
	test("a start about a record asks the module's read rule of it: a caller it refuses is refused in the same words whether or not the record is there, nothing started; one it admits starts one about it", async () => {
		const store = memoryStore();
		useFlows([agentTypeOf(scriptedModel([]))]);
		await configure(store, "billing");
		const calling = (id: string): Calling => ({
			source: "trpc",
			address: TEST_ADDRESS,
			user: { id, role: null },
		});
		const started = (by: string) =>
			Effect.runPromise(
				Effect.result(
					runService(
						{{flow}}Start,
						{ agent: "billing", from: { page: "/chat/:id", entity: ENTITY } },
						calling(by),
						store,
					),
				),
			);
		const before = await started("eve");
		await created(store, ENTITY, STARTER);
		const after = await started("eve");
		if (
			!mayRead(calling("eve"), { owner: undefined }) &&
			!mayRead(calling("eve"), { owner: STARTER })
		) {
			expect(before).toStrictEqual(after);
			expect(after._tag === "Failure" && after.failure).toStrictEqual({
				reason: REFUSED.reason(ENTITY),
				next: REFUSED.next,
			});
			expect(
				await Effect.runPromise(
					store.instances({ flow: NAME, by: "user:eve", limit: 10 }),
				),
			).toEqual([]);
		}
		if (mayRead(calling(STARTER), { owner: STARTER })) {
			const mine = await started(STARTER);
			expect(mine._tag).toBe("Success");
			const id = mine._tag === "Success" ? mine.success.id : "";
			expect(
				(await Effect.runPromise(store.load(`${NAME}:${id}`)))[0]?.payload,
			).toMatchObject({ from: { entity: ENTITY }, by: `user:${STARTER}` });
		}
	});

	test("an agent type given no caps runs under the project's: as one given the journal's entry for it runs, whatever the entry holds", async () => {
		const ran = async (subject: (model: ScriptedModel) => AgentType) => {
			const store = memoryStore({ clock: () => 1_000_000 });
			await configure(store, "support", { delegates: ["billing"] });
			await configure(store, "billing", { tools: ["navigate"] });
			const scripted = scriptedModel([delegated("Refund it.")]);
			const agentType = subject(scripted);
			const input = {
				id: "c-1",
				agent: "support",
				delegations: FLOWS[NAME].DELEGATIONS ?? 9,
			};
			await run(store, agentType, { input });
			const said = await say(store, agentType, "one").then(
				() => "taken",
				(error: unknown) => String(error),
			);
			return {
				said,
				journal: (await facts(store, FLOW_ID)).map(({ payload }) => ({
					...payload,
					cost: { ...Object(payload.cost), at: undefined },
				})),
				given: scripted.calls.map((call) => call.maxOutputTokens),
				budget: "budget" in agentType ? agentType.budget : undefined,
			};
		};
		const deps = (model: ScriptedModel) =>
			testDeps({ models: withTestModel(model) });
		expect(await ran((model) => definition(deps(model)))).toEqual(
			await ran((model) =>
				definition(deps(model), { ...FLOWS[NAME], MAX_ASK_FILE_BYTES }),
			),
		);
	});

	test("a request is answered by those its rule names alone: another is refused in the words a request that is not there is, and nothing is written", async () => {
		const store = memoryStore();
		await configure(store, "support", { delegates: ["billing"] });
		const subject = agentTypeOf(
			scriptedModel([delegated("Look."), { text: "Asked." }]),
		);
		useFlows([subject]);
		await run(store, subject);
		await say(store, subject, "Look it up.");
		const before = {
			request: await kindsOf(store, ASKED),
			inbox: await kindsOf(store, inboxOf(FLOW_ID)),
		};
		const refused = await answerAs(store, "eve", {
			request: ASKED,
			granted: true,
		});
		expect(refused).toStrictEqual(
			await answerAs(store, "eve", {
				request: requestAt(FLOW_ID, "turn-9-1/access"),
				granted: true,
			}),
		);
		expect(refused._tag === "Failure" && refused.failure).toStrictEqual(
			UNANSWERABLE,
		);
		expect({
			request: await kindsOf(store, ASKED),
			inbox: await kindsOf(store, inboxOf(FLOW_ID)),
		}).toEqual(before);
	});

	test("a decline reaches the model as declined, with its reason, and runs nothing", async () => {
		const store = memoryStore();
		await configure(store, "support", { delegates: ["billing"] });
		const model = scriptedModel([
			delegated("Look."),
			{ text: "Asked." },
			{ text: "Understood." },
		]);
		const subject = agentTypeOf(model);
		useFlows([subject]);
		await run(store, subject);
		await say(store, subject, "Look it up.");
		await answerAs(store, STARTER, {
			request: ASKED,
			granted: false,
			reason: "Not today.",
		});
		await run(store, subject);
		await say(store, subject, "And now?");
		expect(JSON.stringify(model.calls.at(-1)?.messages)).toContain(
			NOTES.declined("delegate", "Not today."),
		);
		expect(await kindsOf(store, ASKED)).toEqual([
			"request_opened",
			"request_declined",
		]);
	});

	test("what waits is read a page at a time by the cursor the page before answers, newest first, each request once, with how many wait; the same person holding no role the requests name sees none, and none is read through an agent's tool; a cursor naming a request whose rule names them not answers no page", async () => {
		const store = memoryStore();
		const opened = (request: string, may: readonly string[]) =>
			Effect.runPromise(
				store.append([
					{
						entityId: request,
						facts: [
							{
								type: "request_opened",
								opened: {
									call: {
										name: "delegate",
										input: { agent: "billing", task: "Look." },
									},
									for: userParty(STARTER),
									may,
									why: "To read it.",
								},
							},
						],
						after: 0,
					},
				]),
			);
		const asked = Array.from({ length: WAITING_PAGE + 1 }, (_, turn) =>
			requestAt(FLOW_ID, `turn-${turn + 1}-1/access`),
		);
		for (const request of asked) await opened(request, [`role:${ADMIN}`]);
		const first = await waitingAs(store, "bob", ADMIN);
		expect(first.requests.map((each) => each.request)).toEqual(
			[...asked].reverse().slice(0, WAITING_PAGE),
		);
		expect(first.count).toEqual({ count: WAITING_PAGE + 1, more: false });
		expect(first.next).toBe(first.requests.at(-1)?.request);
		const second = await waitingAs(store, "bob", ADMIN, first.next ?? "");
		expect(second.requests.map((each) => each.request)).toEqual([asked[0]]);
		expect(second.next).toBeNull();
		expect(await waitingAs(store, "bob", null)).toEqual({
			requests: [],
			next: null,
			count: { count: 0, more: false },
		});
		expect(
			await Effect.runPromise(
				Effect.result(
					runService(
						waiting,
						{},
						{
							source: "agent",
							user: { id: "bob", role: ADMIN },
							agent: { id: "support", acts: "sender" },
						},
						store,
					),
				),
			),
		).toMatchObject({
			_tag: "Failure",
			failure: { reason: expect.stringContaining("never by an agent's tool") },
		});
		const zeds = requestAt(FLOW_ID, "turn-0-1/access");
		await opened(zeds, ["user:zed"]);
		expect((await waitingAs(store, "zed", null)).requests).toMatchObject([
			{ request: zeds },
		]);
		expect(await waitingAs(store, "bob", ADMIN, zeds)).toEqual({
			requests: [],
			next: null,
			count: { count: WAITING_PAGE + 1, more: false },
		});
	});

	test("one agent serving two people: each lists as waiting the request access names its person for, with the agent's words and the flow that asked, and its notification in their inbox; neither sees the other's nor can answer it", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await configure(store, "support", { delegates: ["billing"] });
		const subject = agentTypeOf(
			scriptedModel([
				delegated("Look.", [userParty(STARTER)]),
				{ text: "Asked." },
				delegated("Look.", [userParty("bob")]),
				{ text: "Asked." },
			]),
		);
		useFlows([subject]);
		const AT = "agent:support";
		const always = () =>
			run(store, subject, {
				id: AT,
				input: { id: "support", agent: "support" },
			});
		await always();
		for (const who of [STARTER, "bob"]) {
			await Effect.runPromise(
				runService(
					sendAgent,
					{ id: "support", payload: { text: "Look it up." } },
					person(who),
					store,
				),
			);
			await always();
		}
		const theirs = {
			[STARTER]: requestAt(AT, "turn-1-1/access"),
			bob: requestAt(AT, "turn-2-1/access"),
		};
		for (const [who, other] of [
			[STARTER, "bob"],
			["bob", STARTER],
		] as const) {
			const listed = await waitingAs(store, who);
			expect(listed.requests).toMatchObject([
				{
					request: theirs[who],
					why: "Billing knows.",
					flow: AT,
					for: userParty(who),
					notified: true,
				},
			]);
			const held = await Effect.runPromise(
				runService(inbox, {}, person(who), store),
			);
			expect(
				held.messages.filter((each) => each.name === "request"),
			).toMatchObject([{ payload: { request: theirs[who] } }]);
			expect(JSON.stringify([listed, held])).not.toContain(theirs[other]);
			const refused = await answerAs(store, who, {
				request: theirs[other],
				granted: true,
			});
			expect(refused._tag === "Failure" && refused.failure).toStrictEqual(
				UNANSWERABLE,
			);
		}
	});

	test("RULES names the rule of none but a tool the agent type offers", () => {
		expect(
			Object.keys(RULES).filter(
				(name) => !TOOLS.some((offered) => offered.name === name),
			),
		).toEqual([]);
	});
});
