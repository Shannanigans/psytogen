import {
	answerRequest,
	inboxOf,
	MOST_REQUEST_PEOPLE,
	memoryStore,
	RENEW_WAIT,
	REQUEST_WAIT,
	requestAt,
	runFlow,
	runService,
	type ScriptedModel,
	type Store,
	scriptedModel,
	service,
	signal,
	userParty,
} from "@psytogen/flow";
import {
	AGENT_TYPE_ACCESS as MAPPED_ACCESS,
	MOST_REQUEST_PEOPLE as MAPPED_MOST,
	RENEW_WAIT as MAPPED_RENEW,
	REQUEST_WAIT as MAPPED_WAIT,
} from "@psytogen/mapper";
import { Effect, Schema } from "effect";
import { describe, expect, test } from "vitest";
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
	userId,
} from "../test/fixtures/agent-type.ts";
import {
	AGENT_TYPE_ACCESS,
	type AgentTypeLimits,
	type Approvers,
	agentType,
	type Escalation,
	REQUESTS,
} from "./agent-type.js";

const FLOW_ID = `${NAME}:c-1`;

const CAPS: AgentTypeLimits = {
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
};

const toBob: Approvers = () => Effect.succeed(["user:bob"]);

const configure = (store: Store) =>
	Effect.runPromise(
		store.append([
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
		]),
	);

const conversation = (
	model: ScriptedModel,
	approvers?: Approvers,
	escalation?: Escalation,
) =>
	agentType(NAME, {
		...optionsOf({ [TEST_MODEL]: model }, CAPS),
		...(approvers === undefined ? {} : { approvers }),
		...(escalation === undefined ? {} : { escalation }),
	});

const shared = (model: ScriptedModel, turns: number) => {
	const always = atAgentId("sender");
	return agentType(NAME, {
		...optionsOf({ [TEST_MODEL]: model }, { ...always.limits, TURNS: turns }),
		actsFor: always.actsFor,
		answers: always.answers,
	});
};

const run = (
	store: Store,
	subject: ReturnType<typeof agentType>,
	id = FLOW_ID,
) =>
	Effect.runPromise(
		Effect.result(
			runFlow(subject, {
				store,
				id,
				input:
					id === FLOW_ID
						? { id: "c-1", agent: "support" }
						: { id: "support", agent: "support" },
				worker: "test",
				by: userParty(id === FLOW_ID ? "ada" : "admin"),
			}),
		),
	);

const say = (store: Store, who: string, text: string, to?: string) =>
	Effect.runPromise(
		runService(
			post,
			to === undefined ? { text } : { text, to },
			{ source: "command", user: { id: who } },
			store,
		),
	);

const answer = service({
	name: "answer",
	description: "Answers a request put to the signed-in person.",
	input: Schema.Struct({ request: Schema.String, granted: Schema.Boolean }),
	run: ({ request, granted }) =>
		answerRequest(
			request,
			granted ? { granted: true } : { granted: false, reason: "not now" },
		),
});

const answerAs = (store: Store, who: string, request: string, granted = true) =>
	Effect.runPromise(
		Effect.result(
			runService(
				answer,
				{ request, granted },
				{ source: "command", user: { id: who } },
				store,
			),
		),
	);

const kinds = (store: Store, id: string) =>
	Effect.runPromise(store.load(id)).then((facts) =>
		facts.map((fact) => fact.kind),
	);

const stepsOf = (store: Store, id: string) =>
	Effect.runPromise(store.load(id)).then((facts) =>
		facts
			.filter((fact) => fact.kind === "step_completed")
			.map((fact) => [fact.payload.step, fact.payload.result] as const),
	);

const prompt = (model: ScriptedModel, at: number) =>
	JSON.stringify(model.calls[at]?.messages);

const forge = async (store: Store, at: string, facts: object[]) => {
	const head = await Effect.runPromise(store.highest(at));
	await Effect.runPromise(
		store.append([{ entityId: at, facts: facts as never, after: head }]),
	);
};

const wake = (request: string) => ({
	type: "message_received",
	name: "request",
	payload: { request, granted: true },
	from: "user:mallory",
});

const AMEND = { tool: { name: "amend", input: { id: "n" } } };
const WHY = "n needs amending";
const access = (
	id: string,
	notify?: ReadonlyArray<string>,
	escalate?: { readonly why: string },
): { tool: { name: string; input: unknown } } => ({
	tool: {
		name: "access",
		input: {
			name: "amend",
			input: { id },
			why: escalate?.why ?? WHY,
			...(notify === undefined ? {} : { notify }),
			...(escalate === undefined ? {} : { escalate: true }),
		},
	},
});
const ASK = access("n");
const ASKED = requestAt(FLOW_ID, "turn-1-1/access");

describe("a call that needs a person is one request; the conversation never stops for it", () => {
	test("a held call opens its request at once to its approvers and the turn goes on; a message meanwhile runs a turn told what is open; the same call again is refused; the grant runs it once under the granter, never named to the model, a replay running nothing again", async () => {
		const store = memoryStore();
		await configure(store);
		const before = runs.amend;
		const model = scriptedModel([
			AMEND,
			ASK,
			{ text: "I asked." },
			{ text: "Still waiting." },
			ASK,
			{ text: "It is asked already." },
			{ text: "Done." },
		]);
		const subject = conversation(model, toBob);
		await run(store, subject);
		await say(store, "ada", "amend n", `flow:${FLOW_ID}`);
		await run(store, subject);
		const asked = requestAt(FLOW_ID, "turn-1-2/access");
		expect(await stepsOf(store, FLOW_ID)).toContainEqual([
			"turn-1-1/amend",
			expect.objectContaining({
				type: "tool_unavailable",
				reason: REQUESTS.direct("amend").reason,
			}),
		]);
		expect(prompt(model, 1)).toContain(
			JSON.stringify(REQUESTS.direct("amend").next).slice(1, -1),
		);
		expect(await stepsOf(store, FLOW_ID)).toContainEqual([
			"turn-1-2/access",
			expect.objectContaining({
				type: "tool_requested",
				request: asked,
				notified: [],
				forMayAnswer: false,
			}),
		]);
		expect((await Effect.runPromise(store.load(asked)))[0]?.payload).toEqual({
			type: "request_opened",
			opened: {
				call: AMEND.tool,
				for: "user:ada",
				may: ["user:bob"],
				why: WHY,
			},
		});
		expect(await kinds(store, asked)).toEqual(["request_opened"]);
		expect(await kinds(store, "user:bob/inbox")).toEqual([]);
		expect(await kinds(store, "user:ada/inbox")).toEqual([]);
		expect(prompt(model, 2)).toContain("nobody was notified");
		expect(prompt(model, 2)).toContain("it has not run");
		await say(store, "ada", "meanwhile?", `flow:${FLOW_ID}`);
		await run(store, subject);
		expect(prompt(model, 3)).toContain(
			JSON.stringify(REQUESTS.open([AMEND.tool])).slice(1, -1),
		);
		await say(store, "ada", "amend n again", `flow:${FLOW_ID}`);
		await run(store, subject);
		expect(await stepsOf(store, FLOW_ID)).toContainEqual([
			"turn-3-1/access",
			expect.objectContaining({
				type: "tool_unavailable",
				reason: REQUESTS.again.reason,
			}),
		]);
		expect(await kinds(store, requestAt(FLOW_ID, "turn-3-1/access"))).toEqual(
			[],
		);
		expect(await answerAs(store, "ada", asked)).toMatchObject({
			failure: { kind: "not found" },
		});
		expect(await answerAs(store, "bob", asked)).toMatchObject({
			_tag: "Success",
		});
		await run(store, subject);
		await run(store, subject);
		expect(runs.amend - before).toBe(1);
		expect(await kinds(store, "Note:n")).toEqual(["Noted"]);
		expect(await kinds(store, asked)).toEqual([
			"request_opened",
			"request_granted",
			"request_ran",
		]);
		expect(await stepsOf(store, FLOW_ID)).toContainEqual([
			"request-4/run",
			expect.objectContaining({ type: "tool_called", name: "amend" }),
		]);
		await say(store, "ada", "done?", `flow:${FLOW_ID}`);
		await run(store, subject);
		expect(prompt(model, 6)).toContain("You called amend");
		for (const call of model.calls) {
			expect(JSON.stringify(call.messages)).not.toMatch(/bob/);
		}
	});

	test("a forged wake and a late wake of a withdrawn request run nothing; a decline is noted with its reason; end withdraws what is open and a later answer is conflict", async () => {
		const store = memoryStore();
		await configure(store);
		const before = runs.amend;
		const model = scriptedModel([
			ASK,
			{ text: "Asked." },
			access("m"),
			{ text: "Asked again." },
			{ text: "Noted." },
		]);
		const subject = conversation(model, toBob);
		await run(store, subject);
		await say(store, "ada", "amend n", `flow:${FLOW_ID}`);
		await run(store, subject);
		await forge(store, inboxOf(FLOW_ID), [wake(ASKED)]);
		await run(store, subject);
		expect(await stepsOf(store, FLOW_ID)).toContainEqual([
			"request-2",
			expect.objectContaining({ state: "open" }),
		]);
		await forge(store, ASKED, [
			{ type: "request_withdrawn", by: "user:ada", reason: "no longer" },
		]);
		await forge(store, inboxOf(FLOW_ID), [wake(ASKED)]);
		await run(store, subject);
		expect(await stepsOf(store, FLOW_ID)).toContainEqual([
			"request-3",
			expect.objectContaining({ state: "withdrawn" }),
		]);
		expect(runs.amend - before).toBe(0);
		expect(await kinds(store, "Note:n")).toEqual([]);
		await say(store, "ada", "amend m", `flow:${FLOW_ID}`);
		await run(store, subject);
		const other = requestAt(FLOW_ID, "turn-4-1/access");
		expect(await answerAs(store, "bob", other, false)).toMatchObject({
			_tag: "Success",
		});
		await run(store, subject);
		await say(store, "ada", "well?", `flow:${FLOW_ID}`);
		await run(store, subject);
		expect(prompt(model, 4)).toContain(
			"The request to call amend was declined: not now.",
		);
		expect(runs.amend - before).toBe(0);
		const open = memoryStore();
		await configure(open);
		const again = scriptedModel([ASK, { text: "Asked." }]);
		const ending = conversation(again, toBob);
		await run(open, ending);
		await say(open, "ada", "amend n", `flow:${FLOW_ID}`);
		await run(open, ending);
		await Effect.runPromise(
			signal(open, ending, FLOW_ID, "end", {}).pipe(sentBy("ada")),
		);
		expect(await run(open, ending)).toMatchObject({
			success: { ended: "end" },
		});
		expect(await kinds(open, ASKED)).toEqual([
			"request_opened",
			"request_withdrawn",
		]);
		expect(await answerAs(open, "bob", ASKED)).toMatchObject({
			failure: { kind: "conflict" },
		});
	});

	test("a crash between the grant and its run lands the call once: the run's write and request_ran commit together or not at all", async () => {
		const store = memoryStore();
		await configure(store);
		const model = scriptedModel([ASK, { text: "Asked." }]);
		const subject = conversation(model, toBob);
		await run(store, subject);
		await say(store, "ada", "amend n", `flow:${FLOW_ID}`);
		await run(store, subject);
		await answerAs(store, "bob", ASKED);
		let crashed = false;
		const crashing: Store = {
			...store,
			append: (writes, ...rest) => {
				if (
					!crashed &&
					writes.some((write) =>
						write.facts.some((fact) => fact.type === "request_ran"),
					)
				) {
					crashed = true;
					return Effect.die(new Error("the worker stopped"));
				}
				return store.append(writes, ...rest);
			},
		};
		await run(crashing, subject).catch(() => undefined);
		expect(crashed).toBe(true);
		expect(await kinds(store, "Note:n")).toEqual([]);
		expect(await kinds(store, ASKED)).toEqual([
			"request_opened",
			"request_granted",
		]);
		await run(store, subject);
		await run(store, subject);
		expect(await kinds(store, "Note:n")).toEqual(["Noted"]);
		expect(await kinds(store, ASKED)).toEqual([
			"request_opened",
			"request_granted",
			"request_ran",
		]);
	});
});

describe("an agent at its party id asks like any conversation", () => {
	test("one shared agent serving two people: a request, its answer and its open list reach only the person it is for", async () => {
		const store = memoryStore();
		await configure(store);
		const model = scriptedModel([
			ASK,
			{ text: "A1" },
			{ text: "B1" },
			{ text: "B2" },
			{ text: "A2" },
		]);
		const subject = shared(model, 8);
		await run(store, subject, AGENT);
		await say(store, "ada", "a-one");
		await run(store, subject, AGENT);
		const asked = requestAt(AGENT, "turn-1-1/access");
		expect(
			(await Effect.runPromise(store.load(asked)))[0]?.payload,
		).toMatchObject({ opened: { for: "user:ada", may: ["user:ada"] } });
		await say(store, "bob", "b-one");
		await run(store, subject, AGENT);
		expect(await kinds(store, "user:bob/inbox")).toEqual(["message_received"]);
		expect(await answerAs(store, "bob", asked)).toMatchObject({
			failure: { kind: "not found" },
		});
		expect(await answerAs(store, "ada", asked)).toMatchObject({
			_tag: "Success",
		});
		await run(store, subject, AGENT);
		await say(store, "bob", "b-two");
		await say(store, "ada", "a-two");
		await run(store, subject, AGENT);
		expect(await kinds(store, asked)).toEqual([
			"request_opened",
			"request_granted",
			"request_ran",
		]);
		for (const at of [2, 3]) {
			expect(prompt(model, at)).not.toMatch(/a-one|A1|amend|Requests/);
		}
		expect(prompt(model, 4)).toContain("You called amend");
	});

	test("each step made from a person's message says whose it is, a refused call and a step holding no words of theirs nobody's", async () => {
		const store = memoryStore();
		await configure(store);
		const model = scriptedModel([
			AMEND,
			ASK,
			{ text: "Asked, ada." },
			{ text: "Hello, bob." },
		]);
		const subject = shared(model, 9);
		await run(store, subject, AGENT);
		await say(store, "ada", "amend n");
		await run(store, subject, AGENT);
		await answerAs(store, "ada", requestAt(AGENT, "turn-1-2/access"));
		await run(store, subject, AGENT);
		await say(store, "bob", "hello");
		await run(store, subject, AGENT);
		const steps = (await Effect.runPromise(store.load(AGENT)))
			.filter(({ kind }) => kind === "step_completed")
			.map(({ payload }) => [payload.step, payload.whose]);
		expect(Object.fromEntries(steps)).toEqual({
			configure: undefined,
			"turn-1-1": "user:ada",
			"turn-1-1/amend": undefined,
			"turn-1-2": "user:ada",
			"turn-1-2/access": "user:ada",
			"turn-1-3": "user:ada",
			"reply-1": undefined,
			"request-2": "user:ada",
			"request-2/run": "user:ada",
			"requests-3": "user:bob",
			"turn-3-1": "user:bob",
			"reply-3": undefined,
		});
	});

	test("a request open when its segment closes is carried to the next, whose loop runs its grant", async () => {
		const store = memoryStore();
		await configure(store);
		const before = runs.amend;
		const model = scriptedModel([ASK, { text: "Asked." }]);
		const subject = shared(model, 1);
		await run(store, subject, AGENT);
		await say(store, "ada", "amend n");
		await run(store, subject, AGENT);
		const asked = requestAt(AGENT, "turn-1-1/access");
		expect(
			(await Effect.runPromise(store.load(`${AGENT}#2`)))[0]?.payload,
		).toMatchObject({ requests: [asked] });
		await answerAs(store, "ada", asked);
		await run(store, subject, `${AGENT}#2`);
		expect(runs.amend - before).toBe(1);
		expect(await kinds(store, asked)).toEqual([
			"request_opened",
			"request_granted",
			"request_ran",
		]);
	});
});

describe("whom a request notifies is whom access names, among those who may make the call", () => {
	test("naming nobody notifies nobody and tells the agent the person it acts for may answer; a second access for the open call notifies more on the same request; a person the rule does not admit, or more than the bound, is refused in words naming what to do", async () => {
		const store = memoryStore();
		await configure(store);
		const model = scriptedModel([
			ASK,
			{ text: "Asked." },
			access("n", ["user:ada"]),
			{ text: "Told you." },
			access("n", ["user:carol"]),
			{ text: "Cannot." },
			access(
				"n",
				Array.from(
					{ length: MOST_REQUEST_PEOPLE + 1 },
					(_, at) => `user:p${at}`,
				),
			),
			{ text: "Too many." },
			access("n", ["user:ada"]),
			{ text: "Already." },
		]);
		const subject = conversation(model);
		await run(store, subject);
		await say(store, "ada", "amend n", `flow:${FLOW_ID}`);
		await run(store, subject);
		expect(await stepsOf(store, FLOW_ID)).toContainEqual([
			"turn-1-1/access",
			expect.objectContaining({
				type: "tool_requested",
				request: ASKED,
				notified: [],
				forMayAnswer: true,
				for: "user:ada",
			}),
		]);
		expect(prompt(model, 1)).toContain(
			"the person you act for, user:ada, among them",
		);
		expect(prompt(model, 1)).toContain(
			JSON.stringify('with notify ["user:ada"]').slice(1, -1),
		);
		expect(await kinds(store, "user:ada/inbox")).toEqual([]);
		await say(store, "ada", "tell me", `flow:${FLOW_ID}`);
		await run(store, subject);
		expect(await stepsOf(store, FLOW_ID)).toContainEqual([
			"turn-2-1/access",
			expect.objectContaining({
				type: "tool_requested",
				request: ASKED,
				notified: ["user:ada"],
			}),
		]);
		expect(await kinds(store, requestAt(FLOW_ID, "turn-2-1/access"))).toEqual(
			[],
		);
		expect(await kinds(store, ASKED)).toEqual([
			"request_opened",
			"request_notified",
		]);
		const told = await Effect.runPromise(store.load("user:ada/inbox"));
		expect(told.map((fact) => fact.payload.payload)).toEqual([
			{ request: ASKED },
		]);
		for (const [message, at, refusal] of [
			["tell carol", 3, REQUESTS.unnotifiable("user:carol", ["user:ada"])],
			["tell everyone", 4, REQUESTS.crowded(MOST_REQUEST_PEOPLE)],
			["tell me again", 5, REQUESTS.again],
		] as const) {
			await say(store, "ada", message, `flow:${FLOW_ID}`);
			await run(store, subject);
			expect(await stepsOf(store, FLOW_ID)).toContainEqual([
				`turn-${at}-1/access`,
				expect.objectContaining({
					type: "tool_unavailable",
					reason: refusal.reason,
					next: refusal.next,
				}),
			]);
		}
		expect(await kinds(store, ASKED)).toEqual([
			"request_opened",
			"request_notified",
		]);
		expect(await kinds(store, "user:carol/inbox")).toEqual([]);
		expect(await answerAs(store, "ada", ASKED)).toMatchObject({
			_tag: "Success",
		});
	});

	test("the first access naming a person who may make the call notifies them as it opens the request", async () => {
		const store = memoryStore();
		await configure(store);
		const model = scriptedModel([
			access("n", ["user:bob"]),
			{ text: "Asked." },
		]);
		const subject = conversation(model, toBob);
		await run(store, subject);
		await say(store, "ada", "amend n", `flow:${FLOW_ID}`);
		await run(store, subject);
		expect(await stepsOf(store, FLOW_ID)).toContainEqual([
			"turn-1-1/access",
			expect.objectContaining({
				type: "tool_requested",
				request: ASKED,
				notified: ["user:bob"],
			}),
		]);
		expect(await kinds(store, ASKED)).toEqual([
			"request_opened",
			"request_notified",
		]);
		const told = await Effect.runPromise(store.load("user:bob/inbox"));
		expect(told.map((fact) => fact.payload.payload)).toEqual([
			{ request: ASKED },
		]);
	});
});

describe("a request narrows: with no path the agent names people, roles or all its rule admits; with one, it notifies the path's first rung and moves it up one rung at a time", () => {
	const MAY = [
		"user:ada",
		"role:support",
		"role:manager",
		"role:admin",
	] as const;
	const toRoles: Approvers = () => Effect.succeed(MAY);
	const PATH: Escalation = {
		amend: ["role:support", "role:manager", "role:admin"],
	};
	const holds = (store: Store, id: string, role: string) =>
		Effect.runPromise(
			store.append([
				{ entityId: userId(id), facts: [{ type: "RoleSet", role }] },
			]),
		);
	const staffed = async (store: Store) => {
		await configure(store);
		await holds(store, "bob", "support");
		await holds(store, "carol", "support");
		await holds(store, "dan", "admin");
		await holds(store, "erin", "auditor");
	};
	const told = (store: Store, who: string) => kinds(store, `user:${who}/inbox`);
	const refusedAt = async (
		store: Store,
		at: number,
		refusal: { readonly reason: string; readonly next: string },
	) =>
		expect(await stepsOf(store, FLOW_ID)).toContainEqual([
			`turn-${at}-1/access`,
			expect.objectContaining({
				type: "tool_unavailable",
				reason: refusal.reason,
				next: refusal.next,
			}),
		]);

	test("with no path a role notifies its holders the rule admits, all notifies everyone it admits, and a name it does not admit, or escalate, is refused in words naming whom it may name", async () => {
		const store = memoryStore();
		await staffed(store);
		const model = scriptedModel([
			access("n", ["role:support"]),
			{ text: "Asked support." },
			access("n", ["all"]),
			{ text: "Asked everyone." },
			access("n", ["role:auditor"]),
			{ text: "Cannot." },
			access("n", undefined, { why: "it is urgent" }),
			{ text: "No path." },
		]);
		const subject = conversation(model, toRoles);
		await run(store, subject);
		await say(store, "ada", "amend n", `flow:${FLOW_ID}`);
		await run(store, subject);
		expect(await stepsOf(store, FLOW_ID)).toContainEqual([
			"turn-1-1/access",
			expect.objectContaining({
				type: "tool_requested",
				request: ASKED,
				notified: ["user:bob", "user:carol"],
			}),
		]);
		await say(store, "ada", "tell everyone", `flow:${FLOW_ID}`);
		await run(store, subject);
		expect(await stepsOf(store, FLOW_ID)).toContainEqual([
			"turn-2-1/access",
			expect.objectContaining({
				type: "tool_requested",
				request: ASKED,
				notified: ["user:ada", "user:dan"],
			}),
		]);
		for (const [message, at, refusal] of [
			["tell the auditors", 3, REQUESTS.unnotifiable("role:auditor", MAY)],
			["it is urgent", 4, REQUESTS.pathless("amend")],
		] as const) {
			await say(store, "ada", message, `flow:${FLOW_ID}`);
			await run(store, subject);
			await refusedAt(store, at, refusal);
		}
		for (const at of [1, 3]) {
			expect(prompt(model, at)).toContain("2 people were notified");
		}
		expect(JSON.stringify(model.calls)).not.toMatch(
			/user:(bob|carol|dan|erin)/,
		);
		expect(REQUESTS.unnotifiable("role:auditor", MAY).next).toContain(
			"user:ada, role:support, role:manager, role:admin, all of them as all",
		);
		expect(await told(store, "erin")).toEqual([]);
		for (const who of ["ada", "bob", "carol", "dan"]) {
			expect(await told(store, who)).toEqual(["message_received"]);
		}
	});

	test("with a path the request notifies its first rung alone; notify and asking again are refused; escalate notifies the first rung holding someone the rule admits not yet notified, saying why, passing over one of no one, read from the people its request_notified facts name, so someone who later joins a rung passed over is told at the next move; past the end is refused", async () => {
		const store = memoryStore();
		await staffed(store);
		const model = scriptedModel([
			ASK,
			{ text: "Asked support." },
			access("n", ["user:dan"]),
			{ text: "Not him." },
			ASK,
			{ text: "Still asked." },
			access("n", undefined, { why: "the customer is waiting" }),
			{ text: "Moved up." },
			access("n", undefined, { why: "still waiting" }),
			{ text: "Told the manager." },
			access("n", undefined, { why: "waiting an hour" }),
			{ text: "At the top." },
		]);
		const subject = conversation(model, toRoles, PATH);
		await run(store, subject);
		await say(store, "ada", "amend n", `flow:${FLOW_ID}`);
		await run(store, subject);
		expect(await stepsOf(store, FLOW_ID)).toContainEqual([
			"turn-1-1/access",
			expect.objectContaining({
				type: "tool_requested",
				request: ASKED,
				notified: ["user:bob", "user:carol"],
			}),
		]);
		expect(await kinds(store, ASKED)).toEqual([
			"request_opened",
			"request_notified",
		]);
		for (const [message, at] of [
			["tell dan", 2],
			["ask again", 3],
		] as const) {
			await say(store, "ada", message, `flow:${FLOW_ID}`);
			await run(store, subject);
			await refusedAt(store, at, REQUESTS.pathed("amend", PATH.amend ?? []));
		}
		await say(store, "ada", "it is urgent", `flow:${FLOW_ID}`);
		await run(store, subject);
		expect(await stepsOf(store, FLOW_ID)).toContainEqual([
			"turn-4-1/access",
			expect.objectContaining({
				type: "tool_requested",
				request: ASKED,
				notified: ["user:dan"],
			}),
		]);
		expect(prompt(model, 7)).toContain("the customer is waiting");
		expect(await kinds(store, ASKED)).toEqual([
			"request_opened",
			"request_notified",
			"request_notified",
		]);
		await holds(store, "erin", "manager");
		await say(store, "ada", "still urgent", `flow:${FLOW_ID}`);
		await run(store, subject);
		expect(await stepsOf(store, FLOW_ID)).toContainEqual([
			"turn-5-1/access",
			expect.objectContaining({
				type: "tool_requested",
				request: ASKED,
				notified: ["user:erin"],
			}),
		]);
		await say(store, "ada", "an hour now", `flow:${FLOW_ID}`);
		await run(store, subject);
		await refusedAt(store, 6, REQUESTS.top("amend", PATH.amend ?? []));
		expect(prompt(model, 1)).toContain("2 people were notified");
		expect(prompt(model, 7)).toContain("1 person was notified");
		expect(JSON.stringify(model.calls)).not.toMatch(/user:(bob|carol|erin)/);
		expect(await told(store, "ada")).toEqual([]);
		for (const who of ["bob", "carol", "dan", "erin"]) {
			expect(await told(store, who)).toEqual(["message_received"]);
		}
		expect(await kinds(store, ASKED)).toEqual([
			"request_opened",
			"request_notified",
			"request_notified",
			"request_notified",
		]);
		expect(await answerAs(store, "ada", ASKED)).toMatchObject({
			_tag: "Success",
		});
	});

	test("a request moves one rung a reply: a second escalate for the same call in one reply is refused in words, and a later reply moves it again", async () => {
		const store = memoryStore();
		await staffed(store);
		const escalated = (why: string) => access("n", undefined, { why }).tool;
		const model = scriptedModel([
			ASK,
			{ text: "Asked support." },
			{ tools: [escalated("urgent"), escalated("very urgent")] },
			{ text: "Moved up." },
			{ tool: escalated("still urgent") },
			{ text: "Moved again." },
		]);
		const subject = conversation(model, toRoles, PATH);
		await run(store, subject);
		await say(store, "ada", "amend n", `flow:${FLOW_ID}`);
		await run(store, subject);
		await say(store, "ada", "it is urgent", `flow:${FLOW_ID}`);
		await run(store, subject);
		const once = REQUESTS.once("amend");
		expect(await stepsOf(store, FLOW_ID)).toContainEqual([
			"turn-2-1/access#1",
			expect.objectContaining({
				type: "tool_requested",
				request: ASKED,
				notified: ["user:dan"],
			}),
		]);
		expect(await stepsOf(store, FLOW_ID)).toContainEqual([
			"turn-2-1/access#2",
			expect.objectContaining({
				type: "tool_unavailable",
				reason: once.reason,
				next: once.next,
			}),
		]);
		expect(await kinds(store, ASKED)).toEqual([
			"request_opened",
			"request_notified",
			"request_notified",
		]);
		await holds(store, "erin", "manager");
		await say(store, "ada", "still urgent", `flow:${FLOW_ID}`);
		await run(store, subject);
		expect(await stepsOf(store, FLOW_ID)).toContainEqual([
			"turn-3-1/access",
			expect.objectContaining({
				type: "tool_requested",
				request: ASKED,
				notified: ["user:erin"],
			}),
		]);
	});

	test("a path naming a rung that is neither a person nor a role its rule admits is refused in words, nothing opened or notified", async () => {
		const store = memoryStore();
		await staffed(store);
		const misstated = { amend: ["role:support", "role:auditor"] } as const;
		const model = scriptedModel([ASK, { text: "Cannot." }]);
		const subject = conversation(model, toRoles, misstated);
		await run(store, subject);
		await say(store, "ada", "amend n", `flow:${FLOW_ID}`);
		await run(store, subject);
		await refusedAt(
			store,
			1,
			REQUESTS.misstated("amend", misstated.amend, "role:auditor"),
		);
		expect(await kinds(store, ASKED)).toEqual([]);
		for (const who of ["bob", "carol", "erin"]) {
			expect(await told(store, who)).toEqual([]);
		}
	});

	test("a path is stated by one of the agent type's tools and names a rung", () => {
		const model = scriptedModel([]);
		expect(() =>
			conversation(model, toRoles, { refund: ["role:admin"] }),
		).toThrow("its escalation names refund, none of its tools");
		expect(() => conversation(model, toRoles, { amend: [] })).toThrow(
			"the escalation path of amend has no rung",
		);
	});
});

test("the names the mapper reads an agent type's request by, and the most people it draws a request notifying, are the engine's and the agent type's", () => {
	expect(MAPPED_WAIT).toBe(REQUEST_WAIT);
	expect(MAPPED_RENEW).toBe(RENEW_WAIT);
	expect(MAPPED_ACCESS).toBe(AGENT_TYPE_ACCESS);
	expect(MAPPED_MOST).toBe(MOST_REQUEST_PEOPLE);
});
