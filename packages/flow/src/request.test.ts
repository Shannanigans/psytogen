import { isRung } from "@psytogen/mapper";
import { Cause, Effect, Exit, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { person } from "../test/fixtures/callers.ts";
import { flowFactOf } from "./condition.js";
import { Caller, type Calling, JournalStore, stage } from "./door.js";
import {
	continueAs,
	DefinitionDiffers,
	endFlow,
	flow,
	runFlow,
	step,
} from "./flow.js";
import {
	isFlowId,
	MOST_REQUEST_ID_BYTES,
	recipientOf,
	requestAt,
	startIdProblem,
	userParty,
} from "./id.js";
import { memoryStore } from "./memory.js";
import {
	answerRequest,
	notifyRequest,
	openRequest,
	UNANSWERABLE,
} from "./messages.js";
import { scriptedModel } from "./model.js";
import {
	isRequestAddress,
	MOST_REQUEST_ADDRESSES,
	MOST_REQUEST_BYTES,
	MOST_REQUEST_PEOPLE,
	REQUEST_MOVES,
	REQUEST_WAIT,
	type RequestAddress,
	requestOf,
} from "./request.js";
import { failureFacts } from "./runner.js";
import {
	agentTool,
	type RoleOf,
	refuse,
	runService,
	service,
} from "./service.js";
import { StatementRefused, type Store, StoreError, visible } from "./store.js";
import { askUntil, type OfferedFlow, offer, runGranted, tool } from "./tool.js";
import { traceOf } from "./trace.js";

const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);

const ran: Array<string | undefined> = [];

const roleOf: RoleOf = (id) =>
	Effect.gen(function* () {
		const store = yield* JournalStore;
		const facts = yield* Effect.orDie(store.load(`Role:${id}`));
		const role = facts.at(-1)?.payload.role;
		return typeof role === "string" ? role : null;
	});

const amend = service({
	name: "amend",
	description: "Amends a note; an editor's.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (caller.user?.role !== "editor") {
				return yield* refuse("only an editor amends a note", "ask an editor");
			}
			ran.push(caller.user.id);
			yield* stage({ entityId: `Note:${id}`, facts: [{ type: "Noted" }] });
			return { id, by: caller.user.id };
		}),
});

const TOOLS = [agentTool(amend, roleOf, { approval: true })];

const answer = service({
	name: "answer",
	description: "Answers a request put to the signed-in person.",
	input: Schema.Struct({
		request: Schema.String,
		granted: Schema.Boolean,
	}),
	run: ({ request, granted }) =>
		answerRequest(
			request,
			granted ? { granted: true } : { granted: false, reason: "no" },
		),
});

const ID = "Note.ask:1";
const REQUEST = requestAt(ID, "access-1");
const CALL = { name: "amend", input: { id: "n" } };

const asking = (
	may: ReadonlyArray<RequestAddress>,
	version = "1",
	anyway = false,
	notify: ReadonlyArray<`user:${string}`> = may.filter(
		(each): each is `user:${string}` => each.startsWith("user:"),
	),
) =>
	offer(
		flow(
			"Note.ask",
			(_, { waitFor }) =>
				Effect.gen(function* () {
					yield* step(
						"access",
						openRequest({
							call: CALL,
							for: userParty("ada"),
							may,
							notify,
							why: "ada asked to amend n",
						}),
						{ key: 1 },
					);
					const woke: { readonly granted?: unknown } =
						yield* waitFor(REQUEST_WAIT);
					if (woke.granted !== true && !anyway) return "declined";
					return yield* runGranted("access", REQUEST, {
						key: 1,
						tools: TOOLS,
					});
				}),
			{
				version,
				input: Schema.Struct({}),
				waits: {
					[REQUEST_WAIT]: {
						answer: "flow",
						payload: Schema.Struct({
							request: Schema.String,
							granted: Schema.Boolean,
						}),
					},
				},
			},
		),
		TOOLS,
	);

const start = <A, E>(store: Store, subject: OfferedFlow<object, A, E>) =>
	run(
		Effect.result(
			runFlow(subject, {
				store,
				id: ID,
				input: {},
				worker: "test",
				by: userParty("ada"),
			}),
		),
	);

const answerAs = (store: Store, caller: Calling, granted: boolean) =>
	run(
		Effect.result(
			runService(answer, { request: REQUEST, granted }, caller, store),
		),
	);

const setRole = (store: Store, id: string, role: string | null) =>
	run(
		Effect.gen(function* () {
			const head = yield* store.highest(`Role:${id}`);
			yield* store.append([
				{
					entityId: `Role:${id}`,
					facts: [{ type: "RoleSet", role }],
					after: head,
				},
			]);
		}),
	);

const kinds = (store: Store, id: string) =>
	run(store.load(id)).then((facts) => facts.map((fact) => fact.kind));

describe("a request: one call put to people, its states named once", () => {
	it("moves only as REQUEST_MOVES names: opened once, answered once, run once from granted, withdrawn while open or granted", () => {
		const at = (...kinds: string[]) =>
			kinds.map((type, k) => ({
				seq: k + 1,
				payload: {
					type,
					opened: { call: CALL, for: "user:ada", may: ["user:bob"], why: "" },
					to: ["user:cy"],
					by: "user:bob",
				},
			}));
		expect(requestOf([])).toBeUndefined();
		expect(requestOf(at("request_opened"))?.state).toBe("open");
		expect(
			requestOf(at("request_opened", "request_granted", "request_ran"))?.state,
		).toBe("ran");
		expect(requestOf(at("request_opened", "request_declined"))?.state).toBe(
			"declined",
		);
		expect(
			requestOf(at("request_opened", "request_granted", "request_withdrawn"))
				?.state,
		).toBe("withdrawn");
		expect(
			requestOf(
				at(
					"request_opened",
					"request_notified",
					"request_notified",
					"request_granted",
				),
			),
		).toMatchObject({ state: "granted", notified: ["user:cy"], head: 4 });
		for (const wrong of [
			["request_granted"],
			["request_opened", "request_ran"],
			["request_opened", "request_opened"],
			["request_opened", "request_declined", "request_granted"],
			["request_opened", "request_granted", "request_ran", "request_withdrawn"],
			["request_opened", "Noted"],
			["request_notified"],
			["request_opened", "request_granted", "request_notified"],
		]) {
			expect(() => requestOf(at(...wrong))).toThrow();
		}
		expect(Object.keys(REQUEST_MOVES)).toHaveLength(6);
	});

	it("is answered by a person it was put to, once; an agent's tool, a stranger and a second answer are refused, nothing written; the grant wakes the flow, which runs the call once under the granter, the role read when it runs", async () => {
		ran.length = 0;
		const store = memoryStore();
		await setRole(store, "bob", "editor");
		const subject = asking([userParty("bob")]);
		expect(await start(store, subject)).toMatchObject({
			failure: { _tag: "Waiting", name: REQUEST_WAIT },
		});
		expect(await kinds(store, REQUEST)).toEqual([
			"request_opened",
			"request_notified",
		]);
		const told = await run(store.load("user:bob/inbox"));
		expect(told.map((fact) => fact.payload)).toMatchObject([
			{ name: REQUEST_WAIT, payload: { request: REQUEST } },
		]);
		expect(told[0]?.payload.payload).toEqual({ request: REQUEST });
		const asAgent: Calling = {
			source: "agent",
			user: { id: "bob" },
			agent: { id: "support", acts: "sender" },
		};
		expect(await answerAs(store, asAgent, true)).toMatchObject({
			failure: { kind: "forbidden" },
		});
		expect(
			await answerAs(store, person("carol", "editor"), true),
		).toMatchObject({ failure: UNANSWERABLE });
		expect(await answerAs(store, person("ada"), true)).toMatchObject({
			failure: UNANSWERABLE,
		});
		expect(await kinds(store, REQUEST)).toEqual([
			"request_opened",
			"request_notified",
		]);
		expect(await answerAs(store, person("bob"), true)).toMatchObject({
			_tag: "Success",
		});
		expect(await answerAs(store, person("bob"), true)).toMatchObject({
			_tag: "Success",
		});
		expect(await answerAs(store, person("bob"), false)).toMatchObject({
			failure: { kind: "conflict" },
		});
		expect(await kinds(store, REQUEST)).toEqual([
			"request_opened",
			"request_notified",
			"request_granted",
		]);
		expect(await start(store, subject)).toMatchObject({
			_tag: "Success",
			success: {
				type: "tool_called",
				name: "amend",
				output: { id: "n", by: "bob" },
			},
		});
		expect(ran).toEqual(["bob"]);
		expect(await kinds(store, "Note:n")).toEqual(["Noted"]);
		expect(await kinds(store, REQUEST)).toEqual([
			"request_opened",
			"request_notified",
			"request_granted",
			"request_ran",
		]);
		expect((await run(store.load(REQUEST))).at(-1)?.payload).toEqual({
			type: "request_ran",
			role: "editor",
		});
		await start(store, subject);
		expect(ran).toEqual(["bob"]);
	});

	it("a grant whose granter's role is taken away before the call runs is the rule's refusal, nothing written, the request run", async () => {
		ran.length = 0;
		const store = memoryStore();
		await setRole(store, "bob", "editor");
		const subject = asking([userParty("bob")]);
		await start(store, subject);
		await answerAs(store, person("bob"), true);
		await setRole(store, "bob", null);
		expect(await start(store, subject)).toMatchObject({
			success: {
				type: "tool_unavailable",
				reason: "only an editor amends a note",
			},
		});
		expect(ran).toEqual([]);
		expect(await kinds(store, "Note:n")).toEqual([]);
		expect(await kinds(store, REQUEST)).toEqual([
			"request_opened",
			"request_notified",
			"request_granted",
			"request_ran",
		]);
		expect((await run(store.load(REQUEST))).at(-1)?.payload).toEqual({
			type: "request_ran",
			role: null,
		});
	});

	it("declined, or withdrawn first, nothing runs, and runGranted given it anyway dies naming its state; a rule naming nobody, or more than MOST_REQUEST_ADDRESSES, is refused at its step; a request's fact built by hand dies", async () => {
		ran.length = 0;
		const store = memoryStore();
		await setRole(store, "bob", "editor");
		const subject = asking([userParty("bob")]);
		await start(store, subject);
		await answerAs(store, person("bob"), false);
		expect(await start(store, subject)).toMatchObject({ success: "declined" });
		expect(await kinds(store, REQUEST)).toEqual([
			"request_opened",
			"request_notified",
			"request_declined",
		]);
		expect(ran).toEqual([]);
		const declined = memoryStore();
		await setRole(declined, "bob", "editor");
		const anyway = asking([userParty("bob")], "1", true);
		await start(declined, anyway);
		await answerAs(declined, person("bob"), false);
		const died = await run(
			Effect.exit(
				runFlow(anyway, {
					store: declined,
					id: ID,
					input: {},
					worker: "test",
					by: userParty("ada"),
				}),
			),
		);
		expect(
			Exit.isFailure(died) && (Cause.squash(died.cause) as Error).message,
		).toBe(
			`runGranted access-1/run: ${REQUEST} has been declined; next: run a request this flow opened once its answer grants it`,
		);
		expect(ran).toEqual([]);
		expect(await kinds(declined, REQUEST)).toEqual([
			"request_opened",
			"request_notified",
			"request_declined",
		]);
		const nobody = memoryStore();
		expect(await start(nobody, asking([]))).toMatchObject({
			failure: { reason: "nobody may be asked for amend" },
		});
		const crowd = memoryStore();
		expect(
			await start(
				crowd,
				asking(
					Array.from({ length: MOST_REQUEST_ADDRESSES + 1 }, (_, at) =>
						userParty(`p${at}`),
					),
				),
			),
		).toMatchObject({
			failure: {
				kind: "invalid",
				reason: `the rule of who may answer amend names 51 people and roles, and a request names at most ${MOST_REQUEST_ADDRESSES}`,
			},
		});
		expect(await kinds(crowd, REQUEST)).toEqual([]);
		expect(await kinds(crowd, "user:p0/inbox")).toEqual([]);
		const forger = service({
			name: "forge",
			description: "Grants a request by hand.",
			input: Schema.Struct({}),
			run: () =>
				stage({
					entityId: REQUEST,
					facts: [{ type: "request_granted", by: "user:bob" }],
					after: 1,
				}),
		});
		const forged = await run(
			Effect.exit(runService(forger, {}, person("bob"), store)),
		);
		expect(
			forged._tag === "Failure" ? Cause.pretty(forged.cause) : "",
		).toContain("a request, built by hand");
	});

	it("an ask offered a tool marked approval: true and given no request dies before its model is called, DefinitionDiffers with reason no request, nothing written but the flow's start, and a worker holds it at once, reason definition", async () => {
		const store = memoryStore();
		const model = scriptedModel([
			{ tool: { name: "amend", input: { id: "n" } } },
		]);
		const unasked = offer(
			flow(
				"Note.unasked",
				() =>
					askUntil("act", model, { prompt: "amend n", tools: TOOLS, turns: 1 }),
				{ version: "1", input: Schema.Struct({}), waits: {} },
			),
			TOOLS,
		);
		const ended = await run(
			Effect.exit(
				runFlow(unasked, {
					store,
					id: "Note.unasked:1",
					input: {},
					worker: "test",
					by: userParty("ada"),
				}),
			),
		);
		const died = Exit.isFailure(ended) ? Cause.squash(ended.cause) : undefined;
		expect(died).toBeInstanceOf(DefinitionDiffers);
		expect(died).toMatchObject({
			step: "act-1",
			tool: "amend",
			reason: "no request",
		});
		expect((died as Error).message).toBe(
			"ask act-1 is given no request, and a call of amend is marked approval: true, by its tool or its recorded choice; next: give the ask request, answering whom such a call is put to, then signal retry",
		);
		expect(model.calls).toHaveLength(0);
		expect(await kinds(store, "Note.unasked:1")).toEqual(["flow_started"]);
		expect(await kinds(store, "Note:n")).toEqual([]);
		const shown = visible(await run(store.load("Note.unasked:1")));
		expect(failureFacts(shown, died, "w0", 0).at(-1)).toMatchObject({
			type: "flow_held",
			reason: "definition",
			failures: 1,
		});
	});

	it("is put to each person once, holds a call and why of at most MOST_REQUEST_BYTES, and the person it is for answers it where it is put to them, the call run under their own role", async () => {
		ran.length = 0;
		const store = memoryStore();
		await setRole(store, "ada", "editor");
		await start(store, asking([userParty("ada"), userParty("ada")]));
		const opened = await run(store.load(REQUEST));
		expect(opened[0]?.payload.opened).toEqual({
			call: CALL,
			for: "user:ada",
			may: ["user:ada"],
			why: "ada asked to amend n",
		});
		expect(opened[1]?.payload).toEqual({
			type: "request_notified",
			to: ["user:ada"],
		});
		expect(await kinds(store, "user:ada/inbox")).toEqual(["message_received"]);
		expect(await answerAs(store, person("ada"), true)).toMatchObject({
			_tag: "Success",
		});
		expect(await start(store, asking([userParty("ada")]))).toMatchObject({
			success: { type: "tool_called", output: { by: "ada" } },
		});
		expect(await answerAs(store, person("ada"), false)).toMatchObject({
			failure: {
				kind: "conflict",
				reason: "the request has been granted and run",
			},
		});
		const large = memoryStore();
		const big = offer(
			flow(
				"Note.ask",
				() =>
					step(
						"access",
						openRequest({
							call: {
								name: "amend",
								input: { id: "n".repeat(MOST_REQUEST_BYTES) },
							},
							for: userParty("ada"),
							may: [userParty("bob")],
							notify: [userParty("bob")],
							why: "",
						}),
						{ key: 1 },
					),
				{ version: "1", input: Schema.Struct({}), waits: {} },
			),
			TOOLS,
		);
		expect(await start(large, big)).toMatchObject({
			failure: { kind: "invalid" },
		});
		expect(await kinds(large, REQUEST)).toEqual([]);
		expect(await kinds(large, "user:bob/inbox")).toEqual([]);
	});

	it("is the engine's alone: an id beginning request: is no flow's and no party's, a fact written on one by hand dies, and a module's id holding /request/ is the module's", async () => {
		expect(REQUEST).toBe("request:Note.ask:1/access-1");
		expect(isFlowId(REQUEST)).toBe(false);
		expect(startIdProblem(REQUEST)).toBe("it begins request:, a request's id");
		expect(recipientOf(REQUEST)).toHaveProperty("problem");
		expect(isFlowId("Doc.review:Doc:a/request/b")).toBe(true);
		const store = memoryStore();
		const module = service({
			name: "note",
			description: "Writes a note whose id holds /request/.",
			input: Schema.Struct({}),
			run: () =>
				stage({ entityId: "Doc:a/request/b", facts: [{ type: "Noted" }] }),
		});
		expect(
			await run(Effect.result(runService(module, {}, person("bob"), store))),
		).toMatchObject({ _tag: "Success" });
		expect(await kinds(store, "Doc:a/request/b")).toEqual(["Noted"]);
	});
});

const leaving = (version = "1") =>
	offer(
		flow(
			"Note.ask",
			(input, { waitFor }) =>
				Effect.gen(function* () {
					if (input.phase === "two") return "done";
					yield* step(
						"access",
						openRequest({
							call: CALL,
							for: userParty("ada"),
							may: [userParty("bob")],
							notify: [userParty("bob")],
							why: "ada asked",
						}),
						{ key: 1 },
					);
					if (input.phase === "wait") {
						yield* waitFor(REQUEST_WAIT);
						return "woken";
					}
					if (input.phase === "close") {
						return yield* step("close", continueAs({ phase: "two" }));
					}
					return "left";
				}),
			{
				version,
				input: Schema.Struct({ phase: Schema.optional(Schema.String) }),
				waits: {
					[REQUEST_WAIT]: {
						answer: "flow",
						payload: Schema.Struct({
							request: Schema.String,
							granted: Schema.Boolean,
						}),
					},
				},
			},
		),
		TOOLS,
	);

const runAt = (
	store: Store,
	subject: ReturnType<typeof leaving>,
	id: string,
	phase: string,
) =>
	run(
		Effect.exit(
			runFlow(subject, {
				store,
				id,
				input: { phase },
				worker: "w0",
				by: userParty("ada"),
			}),
		),
	);

describe("a request open when its thread ends is withdrawn in the end's own append, found through the thread's journal", () => {
	it("the body's end withdraws a request still open, and one granted and not run; an answer after it is refused", async () => {
		const store = memoryStore();
		await runAt(store, leaving(), ID, "leave");
		expect(await kinds(store, ID)).toContain("flow_completed");
		const moves = await run(store.load(REQUEST));
		expect(moves.map((fact) => fact.kind)).toEqual([
			"request_opened",
			"request_notified",
			"request_withdrawn",
		]);
		expect(moves[2]?.payload).toMatchObject({ by: `flow:${ID}` });
		expect(await answerAs(store, person("bob"), true)).toMatchObject({
			failure: { kind: "conflict", reason: "the request has been withdrawn" },
		});
		const granted = memoryStore();
		await runAt(granted, leaving(), ID, "wait");
		await answerAs(granted, person("bob"), true);
		await runAt(granted, leaving(), ID, "wait");
		expect(await kinds(granted, REQUEST)).toEqual([
			"request_opened",
			"request_notified",
			"request_granted",
			"request_withdrawn",
		]);
	});

	it.each(["held", "waiting"])(
		"an end from outside of a %s flow withdraws it, by whoever ended the flow",
		async (state) => {
			const store = memoryStore();
			await runAt(store, leaving("1"), ID, "wait");
			if (state === "held") {
				const shown = visible(await run(store.load(ID)));
				const differs = new DefinitionDiffers({
					step: "ask",
					tool: "t",
					reason: "not offered",
				});
				const facts = failureFacts(shown, differs, "w0", 0);
				await run(store.append([{ entityId: ID, facts }]));
			}
			expect((await run(store.instance(ID)))?.state).toBe(state);
			await run(endFlow(store, ID, { by: "user:ops", reason: "stuck" }));
			const moves = await run(store.load(REQUEST));
			expect(moves.map((fact) => fact.kind)).toEqual([
				"request_opened",
				"request_notified",
				"request_withdrawn",
			]);
			expect(moves[2]?.payload).toMatchObject({ by: "user:ops" });
			expect(await answerAs(store, person("bob"), true)).toMatchObject({
				failure: { kind: "conflict" },
			});
		},
	);

	it("a close is no end: its next segment's first fact keeps the request, and that segment's end withdraws it", async () => {
		const store = memoryStore();
		const closed = await runAt(store, leaving(), ID, "close");
		expect(closed).toMatchObject({ value: `${ID}#2` });
		expect(await kinds(store, REQUEST)).toEqual([
			"request_opened",
			"request_notified",
		]);
		const next = (await run(store.load(`${ID}#2`)))[0]?.payload;
		expect(next).toMatchObject({ requests: [REQUEST] });
		await runAt(store, leaving(), `${ID}#2`, "two");
		expect(await kinds(store, REQUEST)).toEqual([
			"request_opened",
			"request_notified",
			"request_withdrawn",
		]);
	});
});

const lookup = tool({
	name: "lookup",
	description: "Looks a note up.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) => Effect.succeed({ id, text: "a note" }),
});

const BOTH = [...TOOLS, lookup];

const ASKED = "Note.asked:1";

describe("a call recorded approval: true is one request, opened in its own run step", () => {
	it("an ask given request opens it at the run step's name and answers tool_requested beside the calls that ran; the loop goes on, the model told it has not run; the trace and the condition read it as requested, never run", async () => {
		ran.length = 0;
		const store = memoryStore();
		await setRole(store, "bob", "editor");
		const model = scriptedModel([
			{
				tools: [
					{ name: "amend", input: { id: "n" }, id: "c1" },
					{ name: "lookup", input: { id: "n" }, id: "c2" },
				],
				said: { text: "n needs amending" },
			},
			{ text: "I asked bob to amend n." },
		]);
		const subject = offer(
			flow(
				"Note.asked",
				() =>
					askUntil("act", model, {
						prompt: "amend n",
						tools: BOTH,
						turns: 3,
						request: (call) =>
							Effect.succeed({
								for: userParty("ada"),
								may: [userParty("bob")],
								notify: [userParty("bob")],
								why: call.said ?? "",
							}),
					}),
				{ version: "1", input: Schema.Struct({}), waits: {} },
			),
			BOTH,
		);
		const ended = await run(
			Effect.result(
				runFlow(subject, {
					store,
					id: ASKED,
					input: {},
					worker: "test",
					by: userParty("ada"),
				}),
			),
		);
		const request = requestAt(ASKED, "act-1/amend#1");
		expect(ended).toMatchObject({
			success: {
				ended: "until",
				answers: [
					{
						type: "tools_called",
						calls: [
							{ type: "tool_requested", name: "amend", id: "c1", request },
							{ type: "tool_called", name: "lookup", id: "c2" },
						],
					},
					{ type: "model_answered" },
				],
			},
		});
		expect(ran).toEqual([]);
		expect(await kinds(store, "Note:n")).toEqual([]);
		expect((await run(store.load(request)))[0]?.payload).toMatchObject({
			type: "request_opened",
			opened: {
				call: { name: "amend", input: { id: "n" } },
				for: "user:ada",
				may: ["user:bob"],
				why: "n needs amending",
			},
		});
		expect(
			(await run(store.load("user:bob/inbox"))).map((fact) => fact.payload),
		).toMatchObject([{ name: REQUEST_WAIT, payload: { request } }]);
		const told = model.calls[1]?.messages.at(-1);
		expect(JSON.stringify(told)).toContain("it has not run");
		const facts = await run(store.load(ASKED));
		const step = facts.find(
			(fact) =>
				fact.kind === "step_completed" && fact.payload.step === "act-1/amend#1",
		);
		expect(step?.payload.entities).toContain(request);
		expect(step === undefined ? undefined : flowFactOf(step)).toMatchObject({
			call: { name: "amend", ran: false, request },
		});
		const spans = traceOf(ASKED, facts, undefined)?.spans ?? [];
		expect(
			spans.find((span) => span.name === "step act-1/amend#1")?.attributes,
		).toMatchObject({ "psytogen.answer": "tool_requested" });
	});

	it("dies at a step name taking the request's id past the facts' index, and a request opened in a closing step is carried to the next segment", async () => {
		const store = memoryStore();
		const key = "s".repeat(MOST_REQUEST_ID_BYTES);
		const long = offer(
			flow(
				"Note.ask",
				() =>
					step(
						"ask",
						openRequest({
							call: CALL,
							for: userParty("ada"),
							may: [userParty("bob")],
							notify: [userParty("bob")],
							why: "",
						}),
						{ key },
					),
				{ version: "1", input: Schema.Struct({}), waits: {} },
			),
			TOOLS,
		);
		const died = await run(
			Effect.exit(
				runFlow(long, {
					store,
					id: ID,
					input: {},
					worker: "test",
					by: userParty("ada"),
				}),
			),
		);
		expect(Exit.isFailure(died) ? Cause.pretty(died.cause) : "").toContain(
			"give the step a shorter name",
		);
		const closing = offer(
			flow(
				"Note.ask",
				(input) =>
					input.phase === "two"
						? Effect.succeed("done")
						: step(
								"close",
								Effect.gen(function* () {
									yield* openRequest({
										call: CALL,
										for: userParty("ada"),
										may: [userParty("bob")],
										notify: [userParty("bob")],
										why: "",
									});
									return yield* continueAs({ phase: "two" });
								}),
							),
				{
					version: "1",
					input: Schema.Struct({ phase: Schema.optional(Schema.String) }),
					waits: {},
				},
			),
			TOOLS,
		);
		const carried = memoryStore();
		await run(
			Effect.exit(
				runFlow(closing, {
					store: carried,
					id: ID,
					input: {},
					worker: "test",
					by: userParty("ada"),
				}),
			),
		);
		const request = requestAt(ID, "close");
		expect((await run(carried.load(`${ID}#2`)))[0]?.payload).toMatchObject({
			requests: [request],
		});
		await runAt(carried, leaving(), `${ID}#2`, "two");
		expect(await kinds(carried, request)).toEqual([
			"request_opened",
			"request_notified",
			"request_withdrawn",
		]);
	});

	it("a granted call whose commit a projection refuses spends the grant: the refusal is its answer, nothing of the run written but the request run", async () => {
		ran.length = 0;
		const base = memoryStore();
		await setRole(base, "bob", "editor");
		const store: Store = {
			...base,
			append: (writes, options) =>
				writes.some((write) => write.entityId === "Note:n")
					? Effect.fail(
							new StoreError({
								cause: new StatementRefused({
									refusal: { reason: "held", next: "try another" },
								}),
							}),
						)
					: base.append(writes, options),
		};
		const subject = asking([userParty("bob")]);
		await start(store, subject);
		await answerAs(store, person("bob"), true);
		expect(await start(store, subject)).toMatchObject({
			success: { type: "tool_unavailable", reason: "held" },
		});
		expect(await kinds(store, "Note:n")).toEqual([]);
		expect(await kinds(store, REQUEST)).toEqual([
			"request_opened",
			"request_notified",
			"request_granted",
			"request_ran",
		]);
	});
});

const telling = (first: ReadonlyArray<`user:${string}`>, more: number) =>
	offer(
		flow(
			"Note.ask",
			(_, { waitFor }) =>
				Effect.gen(function* () {
					yield* step(
						"access",
						openRequest({
							call: CALL,
							for: userParty("ada"),
							may: ["role:editor"],
							notify: first,
							why: "ada asked",
						}),
						{ key: 1 },
					);
					yield* step(
						"tell",
						notifyRequest(
							REQUEST,
							Array.from({ length: more }, (_, at) => userParty(`p${at}`)),
						),
					);
					yield* waitFor(REQUEST_WAIT);
					return "woken";
				}),
			{
				version: "1",
				input: Schema.Struct({}),
				waits: {
					[REQUEST_WAIT]: {
						answer: "flow",
						payload: Schema.Struct({
							request: Schema.String,
							granted: Schema.Boolean,
						}),
					},
				},
			},
		),
		TOOLS,
	);

describe("who may answer is the request's rule; who is notified is whom its step names", () => {
	it("a person whose role the rule names answers though nobody was notified, the grant and the run recording the role, the request listed as waiting for her until then and for nobody the rule does not name; one it does not name is refused as a request that is not there is; a notified person who lost the role is refused; a request opened holding to and no may, before who may answer was kept, is refused alike, nothing written, and waits for nobody", async () => {
		ran.length = 0;
		const store = memoryStore();
		await setRole(store, "carol", "editor");
		const subject = asking(["role:editor"]);
		await start(store, subject);
		expect(await kinds(store, REQUEST)).toEqual(["request_opened"]);
		expect(await kinds(store, "user:carol/inbox")).toEqual([]);
		const waiting = (on: Store, id: string, role?: string) =>
			run(on.waitingFor({ person: { id, role }, limit: 10 })).then((page) =>
				page.map((each) => [each.request, each.flow, each.notified]),
			);
		expect(await waiting(store, "carol", "editor")).toEqual([
			[REQUEST, ID, false],
		]);
		expect(await waiting(store, "dave", "viewer")).toEqual([]);
		const stranger = await answerAs(store, person("dave", "viewer"), true);
		const nothing = await run(
			Effect.result(
				runService(
					answer,
					{ request: requestAt(ID, "access-9"), granted: true },
					person("dave", "viewer"),
					store,
				),
			),
		);
		expect(stranger).toMatchObject({ failure: UNANSWERABLE });
		expect(nothing).toEqual(stranger);
		expect(
			await answerAs(store, person("carol", "editor"), true),
		).toMatchObject({ _tag: "Success" });
		expect((await run(store.load(REQUEST))).at(-1)?.payload).toEqual({
			type: "request_granted",
			by: "user:carol",
			role: "editor",
		});
		expect(await waiting(store, "carol", "editor")).toEqual([]);
		expect(await start(store, subject)).toMatchObject({
			success: { type: "tool_called", output: { by: "carol" } },
		});
		expect((await run(store.load(REQUEST))).at(-1)?.payload).toEqual({
			type: "request_ran",
			role: "editor",
		});
		const lost = memoryStore();
		await start(lost, asking(["role:editor"], "1", false, [userParty("bob")]));
		expect(await kinds(lost, "user:bob/inbox")).toEqual(["message_received"]);
		expect(await answerAs(lost, person("bob"), true)).toMatchObject({
			failure: UNANSWERABLE,
		});
		expect(await kinds(lost, REQUEST)).toEqual([
			"request_opened",
			"request_notified",
		]);
		const earlier = memoryStore({
			facts: [
				{
					entityId: REQUEST,
					seq: 1,
					kind: "request_opened",
					payload: {
						type: "request_opened",
						opened: { call: CALL, for: "user:ada", to: ["user:bob"], why: "" },
						flow: ID,
					},
					recordedAt: new Date(0),
					version: 1,
				},
			],
		});
		expect(
			await answerAs(earlier, person("bob", "editor"), true),
		).toMatchObject({
			_tag: "Failure",
			failure: UNANSWERABLE,
		});
		expect(await kinds(earlier, REQUEST)).toEqual(["request_opened"]);
		expect(await waiting(earlier, "bob", "editor")).toEqual([]);
	});

	it("notifies at most MOST_REQUEST_PEOPLE over a request's life: a later notify writes the new people alone, each once, and one past the bound is refused, nothing written", async () => {
		const store = memoryStore();
		expect(
			await start(store, telling([userParty("p0"), userParty("p1")], 3)),
		).toMatchObject({ failure: { _tag: "Waiting" } });
		const moves = await run(store.load(REQUEST));
		expect(moves.map((fact) => fact.payload)).toMatchObject([
			{ type: "request_opened" },
			{ type: "request_notified", to: ["user:p0", "user:p1"] },
			{ type: "request_notified", to: ["user:p2"] },
		]);
		expect(await kinds(store, "user:p0/inbox")).toEqual(["message_received"]);
		expect(await kinds(store, "user:p2/inbox")).toEqual(["message_received"]);
		const full = memoryStore();
		expect(
			await start(
				full,
				telling(
					Array.from({ length: 30 }, (_, at) => userParty(`p${at}`)),
					MOST_REQUEST_PEOPLE + 1,
				),
			),
		).toMatchObject({
			failure: {
				kind: "invalid",
				reason: `51 people would be notified of amend, and a request notifies at most ${MOST_REQUEST_PEOPLE}`,
			},
		});
		expect(await kinds(full, REQUEST)).toEqual([
			"request_opened",
			"request_notified",
		]);
		expect(await kinds(full, "user:p30/inbox")).toEqual([]);
		const crowd = memoryStore();
		expect(
			await start(
				crowd,
				asking(
					["role:editor"],
					"1",
					false,
					Array.from({ length: MOST_REQUEST_PEOPLE + 1 }, (_, at) =>
						userParty(`p${at}`),
					),
				),
			),
		).toMatchObject({ failure: { kind: "invalid" } });
		expect(await kinds(crowd, REQUEST)).toEqual([]);
	});
});

describe("a rung of an escalation path is a request's address", () => {
	it("the mapper's isRung takes exactly the addresses isRequestAddress takes", () => {
		const samples = [
			"user:bob",
			"role:admin",
			"user:\n",
			"role:\u0000",
			"user:\ud800",
			"role: ",
			"user:",
			"role:",
			"user",
			"role",
			"all",
			"reviewer",
			"User:bob",
			"Role:admin",
			" user:bob",
			"agent:support",
			"flow:x",
			"",
		];
		expect(samples.map(isRung)).toEqual(samples.map(isRequestAddress));
		expect(samples.filter(isRung)).toEqual([
			"user:bob",
			"role:admin",
			"user:\n",
			"role:\u0000",
			"user:\ud800",
			"role: ",
		]);
	});
});
