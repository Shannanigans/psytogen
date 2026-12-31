import {
	inboxOf,
	JournalStore,
	memoryStore,
	runService,
	type Store,
} from "@psytogen/flow";
import {
	ENDED_REFUSED,
	type FollowEvent,
	type Tracked,
	useSignalBytes,
} from "@psytogen/runtime";
import { Effect, Stream } from "effect";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { called, TEST_ADDRESS } from "../../../test/callers.ts";
import { TEST_MODEL } from "../../providers/models/models.ts";
import { useFlowStore, useFlows } from "../../providers/offers/offers.ts";
import { navigate } from "../../providers/pages/navigate.ts";
import { ADMIN } from "../../providers/procedures/roles.ts";
import {
	entityId as agentId,
	versions as agentVersions,
} from "../Agent/facts.ts";
import { moduleRouter as agentRouter } from "../Agent/router.ts";
import { TALK_REFUSED } from "../Agent/rule.ts";
import { moduleRouter as authRouter } from "../Auth/router.ts";
import { watchFlow } from "../Journal/follow.ts";
import { FROM_PAGE } from "../Journal/limits.ts";
import { registration } from "./registration.ts";
import { moduleRouter } from "./router.ts";
import {
	FOLLOW_REFUSED,
	MESSAGE_REFUSED,
	mayFollow,
	RUN_REFUSED,
} from "./rule.ts";
import { {{flow}}Follow } from "./services/{{flow}}Follow.ts";
import { {{flow}}Send } from "./services/{{flow}}Send.ts";

const MODULE = "{{Module}}";
const FLOW = "{{flow}}";

const NAME = `${MODULE}.${FLOW}` as const;

type Session = Exclude<
	Parameters<typeof moduleRouter.createCaller>[0],
	(...args: never[]) => unknown
>["session"];

function signedIn(id = "user"): Session {
	return { user: { id, role: null } };
}

type Procedure = (input: unknown) => Promise<unknown>;

function procedureAs(session: Session, suffix: string): Procedure {
	const caller = moduleRouter.createCaller(
		called(session),
	) as unknown as Record<string, Procedure>;
	const procedure = caller[`${FLOW}${suffix}`];
	if (procedure === undefined) throw new Error(`no procedure ${FLOW}${suffix}`);
	return procedure;
}

const configure = (
	store: Store,
	id: string,
	tools: string[],
	callers = ["signed-in"],
) =>
	Effect.runPromise(
		store.append([
			{
				entityId: agentId(id),
				facts: [
					{
						type: "AgentConfigured",
						id,
						persona: "You help.",
						model: TEST_MODEL,
						tools,
						callers,
						by: "admin",
					},
				],
				versions: agentVersions,
			},
		]),
	);

const first = async (store: Store, id: string) =>
	(await Effect.runPromise(store.load(id)))[0]?.payload;

const startAs = async (session: Session, input: object = {}) =>
	(
		(await procedureAs(session, "Start")({ agent: "support", ...input })) as {
			id: string;
		}
	).id;

beforeEach(() => {
	useFlows(registration.flows);
	useSignalBytes({ maxBytes: 1024 });
});

afterEach(() => {
	useFlowStore(undefined);
	useFlows(undefined);
	useSignalBytes(undefined);
});

describe(`${NAME}'s start procedure`, () => {
	test("starts each conversation under an id it makes, never the caller's: its input whole, its starter, and the agent's tools and access as its cut", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await configure(store, "support", ["get"]);
		const one = await startAs(signedIn());
		const two = await startAs(signedIn());
		expect(one).not.toBe(two);
		expect(await first(store, `${NAME}:${one}`)).toEqual({
			type: "flow_started",
			flow: NAME,
			input: { id: one, agent: "support" },
			version: registration.flows.find((each) => each.name === NAME)?.version,
			by: "user:user",
			cut: ["get", "access", "recall", "note"],
		});
		const forged = await startAs(signedIn(), {
			by: "forged",
			cut: ["delegate"],
		});
		expect(await first(store, `${NAME}:${forged}`)).toMatchObject({
			input: { id: forged, agent: "support" },
			by: "user:user",
			cut: ["get", "access", "recall", "note"],
		});
	});

	test("an id a caller names is none of the start's: naming another's conversation begins one of its own, the other's journal unread and unchanged, and its follow and send still refuse the namer, the follow in the words it refuses an id no start made in, at once", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await configure(store, "support", ["get"]);
		const theirs = await startAs(signedIn("ada"));
		const before = await Effect.runPromise(store.load(`${NAME}:${theirs}`));
		const mine = await startAs(signedIn("eve"), { id: theirs });
		expect(mine).not.toBe(theirs);
		expect(await Effect.runPromise(store.load(`${NAME}:${theirs}`))).toEqual(
			before,
		);
		expect(await first(store, `${NAME}:${mine}`)).toMatchObject({
			input: { id: mine, agent: "support" },
			by: "user:eve",
		});
		await expect(
			procedureAs(
				signedIn("eve"),
				"Send",
			)({ id: theirs, payload: { text: "Hi" } }),
		).rejects.toMatchObject({ code: "FORBIDDEN" });
		const calling = {
			source: "trpc" as const,
			address: TEST_ADDRESS,
			user: { id: "eve", role: null },
		};
		const followed = async (id: string) => {
			const answer = await Effect.runPromise(
				Effect.result(runService({{flow}}Follow, { id }, calling, store)),
			);
			return answer._tag === "Failure" ? answer.failure : answer._tag;
		};
		const refused = (id: string) => ({
			reason: FOLLOW_REFUSED.reason(`${NAME}:${id}`),
			next: FOLLOW_REFUSED.next,
		});
		expect(await followed("new")).toStrictEqual(refused("new"));
		if (!mayFollow(calling, { starter: "user:ada" })) {
			expect(await followed(theirs)).toStrictEqual(refused(theirs));
		}
	});

	test("an agent whose callers the caller holds none of, and an unknown one, refuse the start FORBIDDEN in the same words, nothing recorded; the client's from is never the cut, and a list of tools the client puts beside the page is not kept", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await configure(store, "desk", ["get"], ["role:staff", "user:other"]);
		await configure(store, "support", ["get"]);
		for (const agent of ["desk", "absent"]) {
			await expect(startAs(signedIn(), { agent })).rejects.toMatchObject({
				code: "FORBIDDEN",
				message: `${TALK_REFUSED.reason(agent)}; next: ${TALK_REFUSED.next}`,
			});
		}
		expect(
			((await procedureAs(signedIn(), "List")({})) as { items: unknown[] })
				.items,
		).toEqual([]);
		const from = {
			page: "/chat/:id".slice(0, FROM_PAGE),
		};
		const id = await startAs(signedIn(), {
			from: { ...from, tools: ["delegate"] },
		});
		expect(await first(store, `${NAME}:${id}`)).toEqual({
			type: "flow_started",
			flow: NAME,
			input: { id, agent: "support" },
			version: registration.flows.find((each) => each.name === NAME)?.version,
			from,
			by: "user:user",
			cut: ["get", "access", "recall", "note"],
		});
	});

	test("refuses an input with no agent", async () => {
		useFlowStore(memoryStore());
		await expect(
			procedureAs(signedIn(), "Start")({ id: "one" }),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
	});
});

describe(`${NAME}'s send procedure`, () => {
	test("a message is the starter's: another user is refused, in the same words for a conversation not there or ended; one weighing more than the bound, and one to a conversation that has ended, refused as a signal is, nothing recorded; the starter's recorded on the conversation's inbox; the signal takes none", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await configure(store, "support", ["get"]);
		const one = await startAs(signedIn("ada"));
		const send = (user: string, id = one) =>
			procedureAs(signedIn(user), "Send")({ id, payload: { text: "Hi" } });
		for (const [user, id] of [
			["bob", one],
			["ada", "two"],
		] as const) {
			await expect(send(user, id)).rejects.toMatchObject({
				code: "FORBIDDEN",
				message: `${MESSAGE_REFUSED.reason(`${NAME}:${id}`)}; next: ${MESSAGE_REFUSED.next}`,
			});
		}
		await expect(
			procedureAs(
				signedIn("ada"),
				"Signal",
			)({ id: one, name: "message", payload: { text: "Hi" } }),
		).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: `${NAME}'s wait "message" takes the messages sent to the flow's party; next: send it as a message to the flow's party, flow:<id> or agent:<id>`,
		});
		const heavy = { text: "x".repeat(1100) };
		await expect(
			procedureAs(signedIn("ada"), "Send")({ id: one, payload: heavy }),
		).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: `a signal's payload and key weigh ${JSON.stringify(heavy).length} bytes as JSON together, and the most is 1024; next: keep what is larger in a record and send its id`,
		});
		const asTool = await Effect.runPromise(
			Effect.result(
				runService(
					{{flow}}Send,
					{ id: one, payload: { text: "Hi" } },
					{ source: "agent", user: { id: "bob", role: null } },
					store,
				),
			),
		);
		expect(asTool).toMatchObject({
			_tag: "Failure",
			failure: {
				reason: MESSAGE_REFUSED.reason(`${NAME}:${one}`),
				next: MESSAGE_REFUSED.next,
			},
		});
		await send("ada");
		const inbox = await Effect.runPromise(
			store.load(inboxOf(`${NAME}:${one}`)),
		);
		expect(inbox.map((fact) => fact.payload)).toEqual([
			{
				type: "message_received",
				name: "message",
				payload: { text: "Hi" },
				from: "user:ada",
			},
		]);
		const done = await startAs(signedIn("ada"));
		await Effect.runPromise(
			store.append([
				{
					entityId: `${NAME}:${done}`,
					facts: [
						{
							type: "flow_completed",
							result: { agent: "support", ended: "end" },
						},
					],
				},
			]),
		);
		await expect(send("bob", done)).rejects.toMatchObject({
			code: "FORBIDDEN",
			message: `${MESSAGE_REFUSED.reason(`${NAME}:${done}`)}; next: ${MESSAGE_REFUSED.next}`,
		});
		await expect(send("ada", done)).rejects.toMatchObject({
			code: "CONFLICT",
			message: `${ENDED_REFUSED.reason(`${NAME}:${done}`, "completed")}; next: ${ENDED_REFUSED.next}`,
		});
		expect(
			await Effect.runPromise(store.load(inboxOf(`${NAME}:${done}`))),
		).toEqual([]);
	});
});

describe(`${NAME} at an agent's party id`, () => {
	test("an admin runs it once at agent:<id>, its starter recorded and the agent's tools and access its cut; another person is refused, a second run is refused, nothing recorded; the agents' send takes a message from a caller the agent lists to the agent's party, refusing one it does not list, one heavier than the bound, and one where nothing runs there or the flow has ended; the stop is its end, an admin's: another person refused, its starter and a second admin taken, the second after a close of its segment reaching the one open; one where nothing runs there refused NOT_FOUND, a conversation at the same id never reached", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await configure(store, "support", ["get"], ["user:ada", "user:bob"]);
		const admin = { user: { id: "root", role: ADMIN } } as Session;
		const say = (user: string, text = "Hi") => {
			const agents = agentRouter.createCaller(
				called(signedIn(user)),
			) as unknown as Record<string, Procedure>;
			return (agents.send as Procedure)({ id: "support", payload: { text } });
		};
		await expect(say("ada")).rejects.toMatchObject({ code: "CONFLICT" });
		const conversation = await startAs(signedIn("ada"));
		await expect(
			procedureAs(admin, "Stop")({ agent: "support" }),
		).rejects.toMatchObject({ code: "NOT_FOUND" });
		expect(
			await Effect.runPromise(store.load(inboxOf(`${NAME}:${conversation}`))),
		).toEqual([]);
		await expect(
			procedureAs(signedIn("ada"), "Run")({ agent: "support" }),
		).rejects.toMatchObject({
			code: "FORBIDDEN",
			message: `${RUN_REFUSED.reason("support")}; next: ${RUN_REFUSED.next}`,
		});
		await expect(
			procedureAs(admin, "Run")({ agent: "support" }),
		).resolves.toEqual({ id: "agent:support" });
		await expect(
			procedureAs(admin, "Run")({ agent: "support" }),
		).rejects.toMatchObject({ code: "CONFLICT" });
		expect(await first(store, "agent:support")).toEqual({
			type: "flow_started",
			flow: NAME,
			input: { id: "support", agent: "support" },
			version: registration.flows.find((each) => each.name === NAME)?.version,
			by: "user:root",
			cut: ["get", "access", "recall", "note"],
		});
		await expect(say("carol")).rejects.toMatchObject({
			code: "FORBIDDEN",
			message: `${TALK_REFUSED.reason("support")}; next: ${TALK_REFUSED.next}`,
		});
		await expect(say("ada", "x".repeat(2000))).rejects.toMatchObject({
			code: "BAD_REQUEST",
		});
		await say("ada");
		await say("bob", "Hello");
		const inbox = await Effect.runPromise(store.load(inboxOf("agent:support")));
		expect(inbox.map((fact) => fact.payload)).toEqual([
			{
				type: "message_received",
				name: "message",
				payload: { text: "Hi" },
				from: "user:ada",
			},
			{
				type: "message_received",
				name: "message",
				payload: { text: "Hello" },
				from: "user:bob",
			},
		]);
		for (const agent of ["support", "nobody"]) {
			await expect(
				procedureAs(signedIn("ada"), "Stop")({ agent }),
			).rejects.toMatchObject({
				code: "FORBIDDEN",
				message: `${NAME}'s wait "end" is sent by a service whose rule does not admit this caller; next: ask a caller the service's rule admits`,
			});
		}
		await expect(
			procedureAs(admin, "Stop")({ agent: "nobody" }),
		).rejects.toMatchObject({ code: "NOT_FOUND" });
		await expect(
			procedureAs(admin, "Stop")({ agent: "support" }),
		).resolves.toEqual({ id: "agent:support" });
		const next = "agent:support#2";
		await Effect.runPromise(
			store.append([
				{
					entityId: "agent:support",
					after: 1,
					facts: [{ type: "flow_closed", to: next, worker: "w" }],
				},
				{
					entityId: next,
					after: 0,
					facts: [
						{ ...(await first(store, "agent:support")), type: "flow_started" },
					],
				},
			]),
		);
		const eve = { user: { id: "eve", role: ADMIN } } as Session;
		await expect(
			procedureAs(eve, "Stop")({ agent: "support" }),
		).resolves.toEqual({ id: next });
		const ends = await Effect.runPromise(store.load(inboxOf("agent:support")));
		expect(
			ends
				.filter((fact) => fact.payload.name === "end")
				.map((fact) => fact.payload.from),
		).toEqual(["user:root", "user:eve"]);
		await Effect.runPromise(
			store.append([
				{
					entityId: next,
					facts: [
						{
							type: "flow_completed",
							result: { agent: "support", ended: "end" },
						},
					],
				},
			]),
		);
		await expect(say("ada")).rejects.toMatchObject({
			code: "CONFLICT",
			message:
				"agent:support has ended, and an agent's id runs once; next: ask an admin to run an agent under another id",
		});
		await expect(
			procedureAs(admin, "Run")({ agent: "support" }),
		).rejects.toMatchObject({
			code: "CONFLICT",
			message:
				"agent:support has ended, and a flow is started at an agent's id once; next: configure an agent under another id and run that",
		});
	});

	test("the resume is an admin's retry: another person refused in the engine's words, held or not; an admin refused where nothing runs and where the agent runs unheld; held, root's taken, the retry on the agent's inbox", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await configure(store, "support", ["get"], ["user:ada"]);
		const admin = { user: { id: "root", role: ADMIN } } as Session;
		await procedureAs(admin, "Run")({ agent: "support" });
		const refused = {
			code: "FORBIDDEN",
			message: `${NAME}'s wait "retry" is sent by a service whose rule does not admit this caller; next: ask a caller the service's rule admits`,
		};
		await expect(
			procedureAs(signedIn("ada"), "Resume")({ agent: "support" }),
		).rejects.toMatchObject(refused);
		await expect(
			procedureAs(admin, "Resume")({ agent: "nobody" }),
		).rejects.toMatchObject({ code: "NOT_FOUND" });
		await expect(
			procedureAs(admin, "Resume")({ agent: "support" }),
		).rejects.toMatchObject({ code: "CONFLICT" });
		await Effect.runPromise(
			store.append([
				{
					entityId: "agent:support",
					facts: [
						{ type: "run_failed", worker: "w", error: "Spent" },
						{
							type: "flow_held",
							reason: "budget",
							step: "turn-1-1",
							failures: 1,
							error: "Spent",
							inbox: 0,
							worker: "w",
						},
					],
				},
			]),
		);
		await expect(
			procedureAs(signedIn("ada"), "Resume")({ agent: "support" }),
		).rejects.toMatchObject(refused);
		await expect(
			procedureAs(admin, "Resume")({ agent: "support" }),
		).resolves.toEqual({ id: "agent:support" });
		const inbox = await Effect.runPromise(store.load(inboxOf("agent:support")));
		expect(
			inbox
				.filter((fact) => fact.payload.name === "retry")
				.map((fact) => fact.payload.from),
		).toEqual(["user:root"]);
	});

	test("Auth's inbox answers its caller's own messages, newest last, who sent each, the number read up to and how many are unread; the mark moves to a message the inbox holds, never past its newest; another person's inbox holds none of them", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const reply = {
			type: "message_received",
			name: "message",
			payload: { text: "Hello, Ada" },
			from: "agent:support",
		};
		await Effect.runPromise(
			store.append([{ entityId: inboxOf("user:ada"), facts: [reply] }]),
		);
		const auth = (user: string) =>
			authRouter.createCaller(called(signedIn(user))) as unknown as Record<
				string,
				Procedure
			>;
		const inbox = (user: string) => (auth(user).inbox as Procedure)({});
		const mark = (user: string, upTo: number) =>
			(auth(user).markRead as Procedure)({ upTo });
		await expect(inbox("ada")).resolves.toEqual({
			messages: [
				{
					seq: 1,
					name: "message",
					from: "agent:support",
					payload: { text: "Hello, Ada" },
				},
			],
			readUpTo: 0,
			unread: 1,
		});
		await expect(inbox("bob")).resolves.toEqual({
			messages: [],
			readUpTo: 0,
			unread: 0,
		});
		await expect(mark("ada", 2)).rejects.toMatchObject({
			code: "BAD_REQUEST",
		});
		await mark("ada", 1);
		await expect(inbox("ada")).resolves.toMatchObject({
			readUpTo: 1,
			unread: 0,
		});
		await expect(inbox("bob")).resolves.toMatchObject({ unread: 0 });
	});

	test("Auth's inbox says a message an erasure emptied is erased, and counts the record of the erasure neither as a message nor as unread", async () => {
		const store = memoryStore();
		const load: typeof store.load = (id, range) =>
			Effect.map(store.load(id, range), (facts) =>
				facts.map((fact) =>
					fact.seq === 1 ? { ...fact, erased: new Date(0) } : fact,
				),
			);
		useFlowStore({ ...store, load });
		const message = {
			type: "message_received",
			name: "message",
			payload: null,
			from: "user:bob",
		};
		const record = { type: "person_erased", person: "bob", by: "user:admin" };
		await Effect.runPromise(
			store.append([
				{ entityId: inboxOf("user:ada"), facts: [message, record] },
			]),
		);
		const auth = authRouter.createCaller(
			called(signedIn("ada")),
		) as unknown as Record<string, Procedure>;
		await expect((auth.inbox as Procedure)({})).resolves.toEqual({
			messages: [
				{
					seq: 1,
					name: "message",
					from: "user:bob",
					payload: null,
					erased: "erased 1970-01-01T00:00:00.000Z",
				},
			],
			readUpTo: 0,
			unread: 1,
		});
	});
});

describe(`${NAME}'s signal procedure`, () => {
	test("an end is the starter's: another user and an admin are refused, the starter's recorded on the conversation's inbox", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await configure(store, "support", ["get"]);
		const one = await startAs(signedIn("ada"));
		const signals = [{ id: one, name: "end", payload: {} }];
		const admin = { user: { id: "root", role: ADMIN } } as Session;
		for (const signal of signals) {
			for (const session of [signedIn("bob"), admin]) {
				await expect(
					procedureAs(session, "Signal")(signal),
				).rejects.toMatchObject({ code: "FORBIDDEN" });
			}
			await expect(
				procedureAs(signedIn("ada"), "Signal")(signal),
			).resolves.toEqual({ id: `${NAME}:${one}` });
		}
		const inbox = await Effect.runPromise(
			store.load(inboxOf(`${NAME}:${one}`)),
		);
		expect(inbox.map((fact) => fact.payload)).toEqual(
			signals.map(({ name, payload }) => ({
				type: "message_received",
				name,
				payload,
				from: "user:ada",
			})),
		);
	});

	test("a reply, a delegate's report, and a request's answer, which the engine sends, are refused to every caller", async () => {
		useFlowStore(memoryStore());
		for (const name of ["reply", "request"]) {
			await expect(
				procedureAs(
					signedIn(),
					"Signal",
				)({ id: "one", name, payload: undefined }),
			).rejects.toMatchObject({
				code: "BAD_REQUEST",
				message: `${NAME}'s wait "${name}" is answered by flow, a step's report; next: leave it to the step that reports; a signal never answers it`,
			});
		}
	});
});

describe(`${NAME}'s list procedure`, () => {
	test("lists the caller's own conversations, newest first, a page at a time, each once by the id its start took, one that continued at its current segment with the last words its follow sent, the segment before's when the current holds none, never its summary; another user, naming the first as the starter or a row of theirs as before, sees none of them", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await configure(store, "support", ["get"]);
		const one = await startAs(signedIn("ada"));
		const two = await startAs(signedIn("ada"));
		const three = await startAs(signedIn("bob"));
		type Page = {
			items: { id: string; state: string; last?: unknown }[];
			next?: string;
		};
		const list = (user: string, input: object) =>
			procedureAs(signedIn(user), "List")(input) as Promise<Page>;
		const ids = async (user: string, input: object = {}) =>
			(await list(user, input)).items.map((item) => item.id);
		const lister = {
			source: "trpc" as const,
			address: TEST_ADDRESS,
			user: { id: "ada", role: null },
		};
		if (!mayFollow(lister, { starter: "user:ada" })) {
			expect(await ids("ada")).toEqual([]);
			return;
		}
		expect(await list("ada", {})).toMatchObject({
			items: [
				{ id: two, state: "open" },
				{ id: one, state: "open" },
			],
		});
		const newest = await list("ada", { limit: 1 });
		expect(newest.items.map((item) => item.id)).toEqual([two]);
		expect(await ids("ada", { limit: 1, before: newest.next })).toEqual([one]);
		expect(await ids("bob", { by: "ada" })).toEqual([three]);
		expect(await ids("bob", { before: newest.next })).toEqual([]);
		const opened = `${NAME}:${one}`;
		const next = `${opened}#2`;
		await Effect.runPromise(
			store.append([
				{
					entityId: opened,
					after: 1,
					facts: [
						{ type: "wait_started", name: "message", kind: "signal" },
						{
							type: "wait_ended",
							name: "message",
							signal: 1,
							payload: { text: "Where is it?" },
						},
						{
							type: "step_completed",
							step: "turn-1-1",
							result: { type: "model_answered", text: "It ships today." },
						},
						{
							type: "step_completed",
							step: "summary",
							result: { type: "model_answered", text: "They asked." },
						},
						{ type: "flow_closed", to: next, worker: "w" },
					],
				},
				{
					entityId: next,
					after: 0,
					facts: [{ ...(await first(store, opened)), type: "flow_started" }],
				},
			]),
		);
		expect((await ids("ada")).sort()).toEqual([one, two].sort());
		const listed = (await list("ada", {})).items;
		expect(listed.find((item) => item.id === one)?.last).toEqual({
			from: "agent",
			text: "It ships today.",
		});
		expect(listed.find((item) => item.id === two)).not.toHaveProperty("last");
	});

	test("an agent its caller ran at its party id is no item of their list, whatever it said to whom: a follow of its id sends nothing", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await configure(store, "support", ["get"], ["user:ada", "user:root"]);
		const admin = { user: { id: "root", role: ADMIN } } as Session;
		await procedureAs(admin, "Run")({ agent: "support" });
		const own = await startAs(admin);
		await Effect.runPromise(
			store.append([
				{
					entityId: "agent:support",
					after: 1,
					facts: [
						{ type: "wait_started", name: "message", kind: "signal" },
						{
							type: "wait_ended",
							name: "message",
							signal: 1,
							payload: { text: "ada's own words" },
						},
						{
							type: "step_completed",
							step: "turn-1-1",
							result: { type: "model_answered", text: "To ada alone." },
						},
					],
				},
			]),
		);
		const listed = (await procedureAs(admin, "List")({})) as {
			items: { id: string }[];
		};
		const root = {
			source: "trpc" as const,
			address: TEST_ADDRESS,
			user: { id: "root", role: ADMIN },
		};
		expect(listed.items.map((item) => item.id)).toEqual(
			mayFollow(root, { starter: "user:root" }) ? [own] : [],
		);
		expect(JSON.stringify(listed)).not.toContain("To ada alone.");
	});
});

describe(`${NAME}'s follow procedure`, () => {
	test("the follow sends the conversation as events: the person's message, the agent's words, each tool by its name and whether it ran, and after a completed call of navigate a navigation to the path the tool answered, its fact's seq beside it; never the agent's configuration, instructions, model, a cost, a worker, a person's id, a tool's input or output; the agent type's follow procedure sends the same to its starter where the module's rule admits them", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await configure(store, "support", ["navigate"]);
		const session = signedIn("ada");
		const one = await startAs(session);
		const PERSONA = "You are the desk. Never say the threshold.";
		const MODEL = "scripted-model-x";
		const cost = { model: MODEL, reason: PERSONA, answered: MODEL, credits: 1 };
		const called = (name: string, path: string) => ({
			type: "step_completed",
			step: `turn-1-1/${name}`,
			worker: "server-1",
			result: {
				type: "tool_called",
				name,
				input: { secret: PERSONA },
				output: { path, secret: PERSONA },
			},
		});
		await Effect.runPromise(
			store.append([
				{
					entityId: `${NAME}:${one}`,
					facts: [
						{
							type: "step_completed",
							step: "configure",
							worker: "server-1",
							result: { persona: PERSONA, model: MODEL, tools: ["navigate"] },
						},
						{ type: "wait_started", name: "message", kind: "signal" },
						{
							type: "wait_ended",
							name: "message",
							signal: 1,
							payload: { text: "Take me there.", from: { entity: "ada" } },
						},
						{
							type: "step_completed",
							step: "turn-1-1",
							cost,
							instructions: PERSONA,
							result: { type: "tool_chosen", name: "get", input: {} },
						},
						called("get", "/orders/o-0"),
						called(navigate.name, "/orders/o-1"),
						{
							type: "step_completed",
							step: "turn-1-2",
							cost,
							result: { type: "model_answered", text: "There." },
						},
						{
							type: "flow_completed",
							result: { agent: "support", ended: "end" },
						},
					],
				},
			]),
		);
		const read = async (events: AsyncIterable<Tracked<FollowEvent>>) => {
			const held: FollowEvent[] = [];
			for await (const { data } of events) held.push(data);
			return held;
		};
		const watched = async () =>
			read(
				Stream.toAsyncIterable(
					Stream.flatMap(
						await Effect.runPromise(
							watchFlow(NAME, one).pipe(
								Effect.provideService(JournalStore, store),
							),
						),
						({ events }) =>
							events({
								source: "trpc",
								address: TEST_ADDRESS,
								user: undefined,
							}),
					),
				),
			);
		const flow = `${NAME}:${one}`;
		const expected: FollowEvent[] = [
			{ type: "started", flow, seq: 1 },
			{ type: "step", flow, seq: 2, step: "configure", state: "completed" },
			{ type: "message", flow, seq: 4, text: "Take me there." },
			{ type: "step", flow, seq: 5, step: "turn-1-1", state: "completed" },
			{ type: "tool", flow, seq: 6, name: "get", done: true },
			{ type: "tool", flow, seq: 7, name: navigate.name, done: true },
			{ type: "navigation", flow, seq: 7, path: "/orders/o-1" },
			{ type: "said", flow, seq: 8, step: "turn-1-2", text: "There." },
		];
		const shape = (events: FollowEvent[]) => [
			events.filter((event) => event.type !== "state"),
			events.findLast((event) => event.type === "state"),
		];
		const watching = await watched();
		expect(shape(watching)).toEqual([
			expected,
			{
				type: "state",
				flow,
				seq: 9,
				state: "completed",
				word: "end",
				end: "completed",
			},
		]);
		const sent = JSON.stringify(watching).replaceAll(one, "");
		for (const recorded of [PERSONA, MODEL, "server-1", "ada", "secret"]) {
			expect(sent).not.toContain(recorded);
		}
		const procedure = async () => {
			const sent = await procedureAs(session, "Follow")({ id: one });
			return read(sent as AsyncIterable<Tracked<FollowEvent>>);
		};
		const calling = {
			source: "trpc" as const,
			address: TEST_ADDRESS,
			user: { id: "ada", role: null },
		};
		if (mayFollow(calling, { starter: "user:ada" })) {
			expect(shape(await procedure())).toEqual(shape(watching));
		} else {
			await expect(procedure()).rejects.toMatchObject({ code: "FORBIDDEN" });
		}
	});
});
