import {
	type AnyFlow,
	anyOf,
	anyone,
	type Calling,
	type Fact,
	flow,
	flowFactOf,
	flowOn,
	hasRole,
	holderOf,
	ipOf,
	isStarter,
	memoryStore,
	type NewFact,
	offer,
	rule,
	runFlow,
	runService,
	type Store,
	scriptedModel,
	startFlow,
	step,
	threadOf,
	tool,
	type Write,
	wait,
	waitFor,
} from "@psytogen/flow";
import { Effect, Fiber, Schema, Stream } from "effect";
import { describe, expect, test } from "vitest";
import {
	AGENT_VERSIONS,
	agentId,
	optionsOf,
	post,
	TEST_MODEL,
} from "../test/fixtures/agent-type.ts";
import { agentType } from "./agent-type.js";
import { conversationOf } from "./conversation.js";
import {
	eventsOf,
	FollowEvent,
	type Following,
	followSegments,
	followStateOf,
	lastSaidIn,
	register,
	segmentAt,
	type Tracked,
} from "./follow.js";

const NAME = "Sample.sample";

const sample = flow(
	NAME,
	(input) =>
		Effect.gen(function* () {
			yield* step("create", Effect.succeed({ result: 1 }));
			yield* wait("pause", "1 millis");
			return { id: input.id };
		}),
	{
		version: "1",
		input: Schema.Struct({ id: Schema.String }),
		waits: { retry: { answer: "anyone" } },
	},
);

const navigate = tool({
	name: "navigate",
	description: "Takes the person to one page.",
	input: Schema.Struct({ page: Schema.String }),
	run: (input) => Effect.succeed({ page: input.page }),
});

const navigationOf = (fact: Fact): string | undefined => {
	const read = flowFactOf(fact);
	const call = read?.kind === "step_completed" ? read.call : undefined;
	if (call?.ran !== true || call.name !== navigate.name) return undefined;
	const { path } = (call.output ?? {}) as { readonly path?: unknown };
	return typeof path === "string" ? path : undefined;
};

type Asked = Following & {
	readonly mayFollow: (
		caller: Calling,
		record: { readonly starter: string | undefined },
	) => boolean;
};

const followEvents = (
	store: Store,
	name: string,
	id: string,
	{ mayFollow, ...reads }: Asked,
	caller: Calling,
	after?: string,
) =>
	Effect.gen(function* () {
		const at = segmentAt(after ?? "");
		const row = at === undefined ? undefined : yield* store.instance(at);
		const admitted = mayFollow(caller, { starter: row?.by });
		return followSegments(store, name, id, reads, admitted ? after : undefined);
	}).pipe(
		Effect.orDie,
		Stream.unwrap,
		Stream.flatMap(({ starter, events }) =>
			mayFollow(caller, { starter })
				? events(caller)
				: Stream.drain(events(caller)),
		),
	);

const following = (definition: AnyFlow): Asked => ({
	holdingIn: (_store, flow, id) =>
		Effect.succeed({ id: `${flow}:${id}`, definition }),
	definitionOf: () => definition,
	navigate,
	navigationOf,
	mayFollow: anyone,
});

const FOLLOWER: Calling = {
	source: "trpc",
	user: undefined,
	address: ipOf({ ip: "192.0.2.1" }),
};

const events = Stream.map((sent: Tracked<FollowEvent>) => sent.data);

const followed = (store: Store, id: string, definition: AnyFlow = sample) =>
	followEvents(store, NAME, id, following(definition), FOLLOWER).pipe(events);

async function begun(store: Store, id: string): Promise<void> {
	await Effect.runPromise(
		startFlow(store, {
			flow: sample,
			id: `${NAME}:${id}`,
			input: { id },
		}),
	);
}

async function drain(
	events: AsyncIterable<FollowEvent>,
	seen: FollowEvent[],
): Promise<void> {
	for await (const event of events) seen.push(event);
}

async function followedIn(id: string): Promise<void> {
	while (!register.flows().includes(id)) {
		await new Promise((resolve) => setTimeout(resolve, 1));
	}
}

const declared = (event: unknown): boolean =>
	Schema.decodeUnknownResult(FollowEvent, { onExcessProperty: "error" })(
		JSON.parse(JSON.stringify(event)),
	)._tag === "Success";

const SECRET = "recorded-0451";

const RECORDED: ReadonlyArray<readonly [string, Record<string, unknown>]> = [
	[
		"flow_started",
		{
			flow: NAME,
			input: { id: "one", note: SECRET },
			by: SECRET,
			cut: [SECRET],
			from: { page: SECRET, entity: SECRET },
			version: "1",
		},
	],
	["step_started", { step: "configure", worker: SECRET }],
	[
		"step_completed",
		{
			step: "configure",
			worker: SECRET,
			reads: [SECRET],
			result: { persona: SECRET, model: SECRET, tools: [SECRET] },
		},
	],
	[
		"step_completed",
		{
			step: "turn-1-1",
			instructions: SECRET,
			cost: { model: SECRET, reason: SECRET, answered: SECRET, credits: 1 },
			result: {
				type: "tool_chosen",
				name: "lookup",
				input: SECRET,
				id: SECRET,
				provider: SECRET,
				approval: true,
			},
		},
	],
	[
		"step_completed",
		{
			step: "turn-1-1/lookup",
			result: {
				type: "tool_called",
				name: "lookup",
				input: { id: SECRET },
				output: { state: SECRET },
				id: "c",
			},
		},
	],
	[
		"step_completed",
		{
			step: "turn-1-2/lookup",
			result: {
				type: "tool_unavailable",
				name: "lookup",
				reason: SECRET,
				next: SECRET,
				id: SECRET,
			},
		},
	],
	[
		"step_completed",
		{
			step: "turn-1-3",
			cost: { model: SECRET, reason: SECRET, answered: SECRET, credits: 1 },
			result: {
				type: "tools_chosen",
				calls: [{ name: SECRET, input: SECRET }],
				said: { text: "Let me look.", provider: SECRET },
			},
		},
	],
	[
		"step_completed",
		{
			step: "turn-1-4",
			instructions: SECRET,
			result: { type: "model_answered", text: "It ships.", provider: SECRET },
		},
	],
	[
		"step_completed",
		{
			step: "turn-1-5",
			result: {
				type: "tool_refused",
				name: "refund",
				reason: SECRET,
				next: SECRET,
				said: { text: "Let me try.", provider: SECRET },
			},
		},
	],
	["step_completed", { step: "page-1", result: SECRET }],
	["step_attempted", { step: "ship", attempt: 1, error: SECRET }],
	["step_failed", { step: "ship", attempts: 1, error: SECRET }],
	["step_conflicted", { step: "ship", worker: SECRET }],
	[
		"answer_misfit",
		{
			step: "turn-1-6",
			cost: { model: SECRET, reason: SECRET, answered: SECRET, credits: 1 },
		},
	],
	["run_failed", { worker: SECRET, error: SECRET }],
	[
		"wait_started",
		{ name: "message", kind: "signal", until: 1, worker: SECRET, or: [] },
	],
	[
		"wait_ended",
		{
			name: "message",
			signal: 1,
			by: SECRET,
			payload: { text: "Where is it?", from: { entity: SECRET } },
		},
	],
	["wait_started", { name: "approve", kind: "guard", reason: "Approve?" }],
	["guard_refused", { name: "approve", reason: SECRET }],
	["wait_ended", { name: "reply", signal: 2, payload: { text: SECRET } }],
	["wait_started", { name: "pause", until: 1, worker: SECRET }],
	["run_failed", { worker: SECRET, error: SECRET }],
	["message_received", { name: "message", payload: SECRET, from: SECRET }],
	["flow_held", { reason: "step", step: "ship", error: SECRET }],
	["flow_resumed", { signal: 3, by: SECRET }],
	["thread_held", { flow: SECRET }],
	["flow_completed", { result: { ended: "end", agent: SECRET } }],
	["flow_failed", { error: SECRET }],
	["flow_closed", { to: SECRET, worker: SECRET }],
];

const STATES = [
	"open|||||",
	"running|||||",
	"failing|||||",
	"waiting|message||||",
	"waiting|approve|Approve?|||",
	"waiting|pause||||",
	"failing|pause||||",
	"held|||retry||",
	"completed||||end|completed",
];

describe(`${NAME}'s follow`, () => {
	test("every event the follow sends of any fact a flow records is one FollowEvent declares, with no field more, and holds nothing a step recorded but what its event names: no configuration, instructions, cost, worker, person's id, tool input or output, reason or error", () => {
		const id = `${NAME}:one`;
		const facts = RECORDED.map(([kind, payload], index) => ({
			entityId: id,
			seq: index + 1,
			kind,
			payload: { type: kind, ...payload },
			recordedAt: new Date(0),
			version: 1,
		}));
		const events = facts.flatMap((fact) =>
			eventsOf(id, fact, ["message", "approve", "pause", "retry"]),
		);
		const states = facts.map((_, at) =>
			followStateOf(id, facts.slice(0, at + 1), sample, FOLLOWER),
		);
		expect([...events, ...states].every(declared)).toBe(true);
		expect(JSON.stringify([...events, ...states])).not.toContain(SECRET);
		expect([
			...new Set(
				states.map((state) =>
					[
						state.state,
						state.wait?.name,
						state.wait?.reason,
						state.resume?.name,
						state.word,
						state.end,
					].join("|"),
				),
			),
		]).toEqual(STATES);
		expect(
			events.map((event) =>
				[
					event.type,
					"step" in event ? event.step : "",
					"name" in event ? event.name : "",
					"state" in event ? event.state : "",
					"text" in event ? event.text : "",
					"done" in event ? event.done : "",
				].join("|"),
			),
		).toEqual([
			"started|||||",
			"step|configure||running||",
			"step|configure||completed||",
			"step|turn-1-1||completed||",
			"tool||lookup|||true",
			"tool||lookup|||false",
			"said|turn-1-3|||Let me look.|",
			"said|turn-1-4|||It ships.|",
			"said|turn-1-5|||Let me try.|",
			"tool||refund|||false",
			"step|page-1||completed||",
			"step|ship||failed||",
			"message||||Where is it?|",
		]);
	});

	test("a step its flow's may refused, and an ask its budget refused, are sent refused, and nothing of why", () => {
		const landed = (payload: Record<string, unknown>) =>
			eventsOf(
				"f",
				{
					seq: 2,
					kind: "step_completed",
					payload: { type: "step_completed", step: "a", ...payload },
				} as unknown as Fact,
				[],
			);
		const sent = (state: string) => [
			{ type: "step", flow: "f", seq: 2, step: "a", state },
		];
		expect(landed({ refused: { reason: SECRET, next: SECRET } })).toEqual(
			sent("refused"),
		);
		expect(landed({ result: { type: "ask_refused", next: SECRET } })).toEqual(
			sent("refused"),
		);
		expect(landed({ result: 1 })).toEqual(sent("completed"));
	});

	test("a flow that ended is sent the row's word for its end, completed, failed, ended from outside or closed, as its state and its end", () => {
		const id = `${NAME}:one`;
		const ended = (
			[
				["flow_completed"],
				["flow_failed"],
				["flow_failed", { reason: "x" }],
				["flow_closed"],
			] as const
		).map(([kind, more]) => {
			const facts = RECORDED.filter(
				([recorded]) => recorded === "flow_started" || recorded === kind,
			).map(([recorded, payload], index) => ({
				entityId: id,
				seq: index + 1,
				kind: recorded,
				payload: {
					type: recorded,
					...payload,
					...(recorded === kind ? more : {}),
				},
				recordedAt: new Date(0),
				version: 1,
			}));
			const state = followStateOf(id, facts, sample, FOLLOWER);
			return [state.state, state.end];
		});
		expect(ended).toEqual([
			["completed", "completed"],
			["failed", "failed"],
			["ended", "ended"],
			["closed", "closed"],
		]);
	});

	test("yields the flow's events and its progress, each one FollowEvent declares, and ends after flow_completed", async () => {
		const store = memoryStore();
		const id = `${NAME}:one`;
		await begun(store, "one");
		const seen: FollowEvent[] = [];
		const done = drain(Stream.toAsyncIterable(followed(store, "one")), seen);
		await followedIn(id);
		await Effect.runPromise(
			register.publish({ flow: id, step: "create", text: "piece" }),
		);
		await Effect.runPromise(
			runFlow(sample, {
				store,
				id,
				input: { id: "one" },
				worker: "test",
				followers: register,
			}),
		);
		await done;
		expect(seen.every(declared)).toBe(true);
		expect(
			seen.flatMap((event) =>
				event.type === "progress" || event.type === "state"
					? []
					: [`${event.seq} ${event.type}`],
			),
		).toEqual(["1 started", "2 step", "3 step"]);
		expect(seen.findLast((event) => event.type === "state")).toEqual({
			type: "state",
			flow: id,
			seq: 6,
			state: "completed",
			end: "completed",
		});
		expect(seen.filter((event) => event.type === "progress")).toEqual([
			{ type: "progress", step: "create", text: "piece", flow: id },
		]);
		expect(register.flows()).toEqual([]);
	});

	test("stops when the caller leaves, holding nothing", async () => {
		const store = memoryStore();
		const id = `${NAME}:two`;
		await begun(store, "two");
		const fiber = Effect.runFork(Stream.runDrain(followed(store, "two")));
		await followedIn(id);
		await Effect.runPromise(Fiber.interrupt(fiber));
		expect(register.flows()).toEqual([]);
	});

	test("a held flow names its retry to a follower the engine's rule lets send it, and to no other: the role it names, its starter, never an agent's tool", () => {
		const id = `${NAME}:one`;
		const facts = (
			[
				["flow_started", { flow: NAME, input: { id: "one" }, by: "user:ada" }],
				["flow_held", { reason: "step", step: "create" }],
			] as const
		).map(([kind, payload], index) => ({
			entityId: id,
			seq: index + 1,
			kind,
			payload: { type: kind, version: "1", ...payload },
			recordedAt: new Date(0),
			version: 1,
		}));
		const heldBy = (answer: "role:admin" | "starter") =>
			flow(NAME, () => Effect.void, {
				version: "1",
				input: Schema.Null,
				waits: { retry: { answer } },
			});
		const admin = { id: "root", role: "admin" };
		for (const [answer, user, source, resumes] of [
			["role:admin", admin, "trpc", true],
			["role:admin", { id: "ada", role: "member" }, "trpc", false],
			["role:admin", undefined, "trpc", false],
			["role:admin", admin, "agent", false],
			["starter", { id: "ada" }, "trpc", true],
			["starter", { id: "bob" }, "trpc", false],
			["starter", { id: "ada" }, "agent", false],
		] as const) {
			const state = followStateOf(
				id,
				facts,
				heldBy(answer),
				source === "agent"
					? { source, user }
					: { source, user, address: FOLLOWER.address },
			);
			expect(state.state).toBe("held");
			expect(state.resume, `${answer} ${user?.id} ${source}`).toEqual(
				resumes ? { name: "retry" } : undefined,
			);
		}
	});

	test("a person's message is the text of an answer to the wait message, a flow's party mail, or to a wait the flow's registered waits name answered by other than flow: a flow's report sends nothing", async () => {
		const store = memoryStore();
		const definition = flow(NAME, () => waitFor("message"), {
			version: "1",
			input: Schema.Null,
			waits: {
				message: { answer: "flow", payload: Schema.Unknown },
				note: { answer: "anyone", payload: Schema.Unknown },
				reply: { answer: "flow", payload: Schema.Unknown },
				retry: { answer: "anyone" },
			},
		});
		const id = `${NAME}:one`;
		await Effect.runPromise(
			store.append([
				{
					entityId: id,
					facts: [
						{
							type: "flow_started",
							flow: NAME,
							input: { id: "one" },
							version: "1",
						},
						{
							type: "wait_ended",
							name: "message",
							signal: 1,
							payload: { text: "Where is it?" },
						},
						{
							type: "wait_ended",
							name: "reply",
							signal: 2,
							payload: { text: "a delegate's report" },
						},
						{
							type: "wait_ended",
							name: "note",
							signal: 3,
							payload: { text: "Any news?" },
						},
						{ type: "flow_completed", result: null },
					],
				},
			]),
		);
		const seen = await Effect.runPromise(
			Stream.runCollect(followed(store, "one", definition)),
		);
		expect([...seen].filter((event) => event.type !== "state")).toEqual([
			{ type: "started", flow: id, seq: 1 },
			{ type: "message", flow: id, seq: 2, text: "Where is it?" },
			{ type: "message", flow: id, seq: 4, text: "Any news?" },
		]);
	});

	test("a person's message carries the files it names, each by its hash, kind and size alone; a step that sent files erased names them", async () => {
		const store = memoryStore();
		const definition = flow(NAME, () => waitFor("message"), {
			version: "1",
			input: Schema.Null,
			waits: { message: { answer: "flow", payload: Schema.Unknown } },
		});
		const id = `${NAME}:one`;
		const file = { sha256: "a".repeat(64), mediaType: "image/png", size: 4 };
		await Effect.runPromise(
			store.append([
				{
					entityId: id,
					facts: [
						{
							type: "flow_started",
							flow: NAME,
							input: { id: "one" },
							version: "1",
						},
						{
							type: "wait_ended",
							name: "message",
							signal: 1,
							payload: {
								text: "See?",
								files: [{ ...file, name: "cat.png" }, { size: "x" }],
							},
						},
						{
							type: "step_completed",
							step: "turn-1",
							result: { type: "model_answered", text: "A cat." },
							erased: [file.sha256],
						},
						{ type: "flow_completed", result: null },
					],
				},
			]),
		);
		const seen = await Effect.runPromise(
			Stream.runCollect(followed(store, "one", definition)),
		);
		expect([...seen].filter((event) => event.type !== "state")).toEqual([
			{ type: "started", flow: id, seq: 1 },
			{ type: "message", flow: id, seq: 2, text: "See?", files: [file] },
			{ type: "erased", flow: id, seq: 3, files: [file.sha256] },
			{ type: "said", flow: id, seq: 3, step: "turn-1", text: "A cat." },
		]);
	});

	test("a message an erasure emptied is sent erased, taken whole or in part, and an emptied answer on its step, naming nobody; one a person typed empty is sent as they wrote it", () => {
		const id = `${NAME}:one`;
		const file = { sha256: "a".repeat(64), mediaType: "image/png", size: 4 };
		const when = "erased 1970-01-01T00:00:00.000Z";
		const sent = (kind: string, payload: object, erased?: Date) =>
			eventsOf(
				id,
				{
					entityId: id,
					seq: 2,
					kind,
					payload: { type: kind, ...payload },
					recordedAt: new Date(0),
					version: 1,
					...(erased === undefined ? {} : { erased }),
				},
				["say"],
			);
		const answer = (payload: unknown) => ({ name: "say", signal: 1, payload });
		const message = { type: "message", flow: id, seq: 2, text: "" };
		expect(sent("wait_ended", answer({ text: "" }))).toEqual([message]);
		expect(sent("wait_ended", answer({ text: "" }), new Date(0))).toEqual([
			{ ...message, erased: when },
		]);
		expect(sent("wait_ended", answer(null), new Date(0))).toEqual([
			{ ...message, erased: when },
		]);
		expect(
			sent("wait_ended", answer({ text: "", files: [file] }), new Date(0)),
		).toEqual([{ ...message, erased: when, files: [file] }]);
		expect(
			sent("step_completed", { step: "turn-1", result: null }, new Date(0)),
		).toEqual([
			{
				type: "step",
				flow: id,
				seq: 2,
				step: "turn-1",
				state: "completed",
				erased: when,
			},
		]);
	});

	test("a navigation is sent after a completed call of navigate by a flow whose definition offers navigate, and by no other: a flow recording the same result without the tool sends none", async () => {
		const id = `${NAME}:one`;
		const recorded = flow(NAME, () => Effect.void, {
			version: "1",
			input: Schema.Null,
		});
		const shown = async (definition: AnyFlow) => {
			const store = memoryStore();
			await Effect.runPromise(
				store.append([
					{
						entityId: id,
						facts: [
							{
								type: "flow_started",
								flow: NAME,
								input: { id: "one" },
								version: "1",
							},
							{
								type: "step_completed",
								step: "go",
								result: {
									type: "tool_called",
									name: "navigate",
									input: { page: "about" },
									output: { page: "about", path: "/about" },
								},
							},
							{ type: "flow_completed", result: {} },
						],
					},
				]),
			);
			const all = Stream.runCollect(followed(store, "one", definition));
			return [...(await Effect.runPromise(all))].filter(
				(event) => event.type !== "state",
			);
		};
		const sent = (...navigation: FollowEvent[]): FollowEvent[] => [
			{ type: "started", flow: id, seq: 1 },
			{ type: "tool", flow: id, seq: 2, name: "navigate", done: true },
			...navigation,
		];
		expect(await shown(offer(recorded, [navigate]))).toEqual(
			sent({ type: "navigation", flow: id, seq: 2, path: "/about" }),
		);
		expect(await shown(recorded)).toEqual(sent());
	});

	test("an agent type's summary, written for its next segment, is no word to its follower: its step is sent completed alone and its pieces not at all, where another flow's step of that name is said", async () => {
		const id = `${NAME}:one`;
		const shown = async (definition: AnyFlow) => {
			const store = memoryStore();
			await Effect.runPromise(
				store.append([
					{
						entityId: id,
						facts: [
							{
								type: "flow_started",
								flow: NAME,
								input: { id: "one" },
								version: "1",
							},
							{ type: "step_started", step: "summary", worker: "w" },
						],
					},
				]),
			);
			const seen: FollowEvent[] = [];
			const done = drain(
				Stream.toAsyncIterable(followed(store, "one", definition)),
				seen,
			);
			await followedIn(id);
			await Effect.runPromise(
				register.publish({ flow: id, step: "summary", text: "They asked" }),
			);
			await Effect.runPromise(
				store.append([
					{
						entityId: id,
						after: 2,
						facts: [
							{
								type: "step_completed",
								step: "summary",
								result: { type: "model_answered", text: "They asked." },
							},
							{ type: "flow_completed", result: null },
						],
					},
				]),
			);
			await done;
			return {
				events: seen.filter(
					(event) => event.type !== "state" && event.type !== "progress",
				),
				pieces: seen.filter((event) => event.type === "progress"),
			};
		};
		const opened: FollowEvent[] = [
			{ type: "started", flow: id, seq: 1 },
			{ type: "step", flow: id, seq: 2, step: "summary", state: "running" },
		];
		const conversation = agentType(
			"Order.triage",
			optionsOf(
				{ [TEST_MODEL]: scriptedModel([]) },
				{
					BUDGET: undefined,
					SUMMARY_BUDGET: undefined,
					SEGMENTS: undefined,
					TURNS: undefined,
					RECENT: undefined,
					MESSAGE_WITHIN: undefined,
					REPLY_WITHIN: undefined,
					DELEGATIONS: undefined,
					OUTPUT_TOKENS: undefined,
					MAX_ASK_FILE_BYTES: undefined,
				},
			),
		);
		expect(await shown(conversation)).toEqual({
			events: [
				...opened,
				{ type: "step", flow: id, seq: 3, step: "summary", state: "completed" },
			],
			pieces: [],
		});
		expect(await shown(sample)).toEqual({
			events: [
				...opened,
				{
					type: "said",
					flow: id,
					seq: 3,
					step: "summary",
					text: "They asked.",
				},
			],
			pieces: [
				{ type: "progress", flow: id, step: "summary", text: "They asked" },
			],
		});
	});
});

describe("a conversation read whole", () => {
	const TALK = "Order.triage";
	const FIRST = `${TALK}:c-1`;
	const ADA: Calling = { ...FOLLOWER, user: { id: "ada" } };
	const ADMIN: Calling = { ...FOLLOWER, user: { id: "root", role: "admin" } };
	const mayFollow = rule(anyOf(hasRole("admin"), isStarter));
	const talking = (answers: ReadonlyArray<{ text: string }>) =>
		agentType(
			TALK,
			optionsOf(
				{ [TEST_MODEL]: scriptedModel(answers) },
				{
					BUDGET: 1,
					SUMMARY_BUDGET: 1,
					SEGMENTS: 4,
					TURNS: 1,
					RECENT: 2,
					MESSAGE_WITHIN: "1 day",
					REPLY_WITHIN: "10 minutes",
					DELEGATIONS: undefined,
					OUTPUT_TOKENS: undefined,
					MAX_ASK_FILE_BYTES: undefined,
				},
			),
		);
	const threaded = (definition: AnyFlow): Asked => ({
		holdingIn: (store, flow, id) =>
			Effect.map(holderOf(store, flowOn(flow, id)), (holder) => ({
				id: holder,
				definition,
			})),
		definitionOf: () => definition,
		navigate,
		navigationOf,
		mayFollow,
	});
	const counted = (store: Store, loads: string[]): Store => ({
		...store,
		load: (id, options) => {
			if (!id.endsWith("/thread")) loads.push(id);
			return store.load(id, options);
		},
	});
	const unlike = (event: FollowEvent) => event.type !== "state";

	test("a follow begun after two closes is sent segments 1, 2 and 3 in order, each event once and as a follower there from the start was sent it, the states but the last of each segment aside; each closed segment read once", async () => {
		const store = memoryStore();
		await Effect.runPromise(
			store.append([
				{
					entityId: agentId("support"),
					facts: [
						{
							type: "AgentConfigured",
							id: "support",
							persona: "You answer.",
							model: TEST_MODEL,
							tools: [],
							callers: ["signed-in"],
							by: "admin",
						},
					],
					versions: AGENT_VERSIONS,
				},
			]),
		);
		const conversation = talking([
			{ text: "a1" },
			{ text: "the first" },
			{ text: "a2" },
			{ text: "the second" },
		]);
		const run = (id: string) =>
			Effect.runPromise(
				Effect.result(
					runFlow(conversation, {
						store,
						id,
						input: { id: "c-1", agent: "support" },
						worker: "test",
						by: "user:ada",
					}),
				),
			);
		const followedOn = (reads: Store) =>
			followEvents(reads, TALK, "c-1", threaded(conversation), ADA).pipe(
				events,
				Stream.takeUntil(
					(event) =>
						event.type === "state" &&
						event.state === "waiting" &&
						event.flow === `${FIRST}#3`,
				),
				Stream.runCollect,
			);
		await run(FIRST);
		const there = Effect.runFork(followedOn(store));
		await followedIn(FIRST);
		for (const [at, text] of [
			[FIRST, "m1"],
			[`${FIRST}#2`, "m2"],
		] as const) {
			await Effect.runPromise(
				runService(
					post,
					{ text, to: `flow:${FIRST}` },
					{ source: "command", user: { id: "ada" } },
					store,
				),
			);
			const closed = await run(at);
			expect(closed).toMatchObject({ _tag: "Success" });
			if (closed._tag === "Success") await run(String(closed.success));
		}
		const live = [...(await Effect.runPromise(Fiber.join(there)))];
		const loads: string[] = [];
		const reloaded = [
			...(await Effect.runPromise(followedOn(counted(store, loads)))),
		];
		expect(reloaded.filter(unlike)).toEqual(live.filter(unlike));
		for (const event of reloaded.filter((each) => each.flow !== `${FIRST}#3`)) {
			expect(live).toContainEqual(event);
		}
		expect([...new Set(reloaded.map((event) => event.flow))]).toEqual([
			FIRST,
			`${FIRST}#2`,
			`${FIRST}#3`,
		]);
		const view = conversationOf(reloaded);
		expect(view.lines.map(({ from, text }) => `${from}: ${text}`)).toEqual([
			"person: m1",
			"agent: a1",
			"person: m2",
			"agent: a2",
		]);
		expect(new Set(view.lines.map((line) => line.key)).size).toBe(4);
		expect(view.wait?.name).toBe("message");
		expect(JSON.stringify(reloaded)).not.toContain("the first");
		expect(loads.sort()).toEqual([FIRST, `${FIRST}#2`]);
	});

	const segment = (
		id: string,
		by: string,
		words: ReadonlyArray<NewFact>,
		end: NewFact | undefined,
	): Write => ({
		entityId: id,
		facts: [
			{
				type: "flow_started",
				flow: NAME,
				input: { id: "x" },
				version: "1",
				by: `user:${by}`,
			},
			...words,
			...(end === undefined ? [] : [end]),
		],
	});
	const said = (step: string, text: string): NewFact => ({
		type: "step_completed",
		step,
		result: { type: "model_answered", text },
	});
	const X = `${NAME}:x`;

	test("each segment, replayed or followed live, is sent where the module's rule admits the follower to the starter that segment records: an earlier one recording another is sent nothing, though the rule admits the follower to the current; a follow begun at a segment's own id is sent nothing before it", async () => {
		const store = memoryStore();
		await Effect.runPromise(
			store.append([
				segment(X, "ada", [said("say", "one")], {
					type: "flow_closed",
					to: `${X}#2`,
					worker: "w",
				}),
				segment(`${X}#2`, "eve", [said("say", SECRET)], {
					type: "flow_closed",
					to: `${X}#3`,
					worker: "w",
				}),
				segment(`${X}#3`, "ada", [said("say", "three")], {
					type: "flow_completed",
					result: null,
				}),
			]),
		);
		const holding = (id: string): Asked => ({
			...following(sample),
			holdingIn: () => Effect.succeed({ id, definition: sample }),
			mayFollow,
		});
		const sent = async (id: string, holder: string, caller: Calling) =>
			[
				...(await Effect.runPromise(
					Stream.runCollect(
						followEvents(store, NAME, id, holding(holder), caller).pipe(events),
					),
				)),
			].flatMap((event) => (event.type === "said" ? [event.text] : []));
		expect(await sent("x", `${X}#3`, ADA)).toEqual(["one", "three"]);
		expect(await sent("x", `${X}#3`, ADMIN)).toEqual(["one", SECRET, "three"]);
		expect(await sent("x", `${X}#2`, ADA)).toEqual(["one"]);
		expect(await sent("x#3", `${X}#3`, ADA)).toEqual(["three"]);
	});

	test("a follow taken up from any event it sent is sent every event after it and none before; a place in another's thread, in one no flow holds, past its journal's end or of no form begins it again", async () => {
		const store = memoryStore();
		const close = (to: string): NewFact => ({
			type: "flow_closed",
			to,
			worker: "w",
		});
		const spoken: NewFact[] = [
			{ type: "step_started", step: "say", worker: "w" },
			{
				type: "step_completed",
				step: "say",
				result: {
					type: "tool_called",
					name: "navigate",
					input: { page: "about" },
					output: { page: "about", path: "/about" },
				},
				erased: ["a"],
			},
			{ type: "wait_started", name: "pause", until: 1, worker: "w" },
		];
		await Effect.runPromise(
			store.append([
				segment(X, "ada", spoken, close(`${X}#2`)),
				segment(`${X}#2`, "ada", spoken, close(`${X}#3`)),
				segment(`${X}#3`, "ada", spoken, { type: "flow_completed" }),
				segment(`${NAME}:other`, "ada", spoken, { type: "flow_completed" }),
			]),
		);
		const read = async (id: string, after?: string) => [
			...(await Effect.runPromise(
				Stream.runCollect(
					followEvents(
						store,
						NAME,
						id,
						threaded(offer(sample, [navigate])),
						ADA,
						after,
					),
				),
			)),
		];
		const whole = await read("x");
		expect(
			whole.filter(({ data }) => data.flow === X).map(({ data }) => data.type),
		).toEqual(["started", "step", "erased", "tool", "navigation", "state"]);
		for (const [at, { id }] of whole.entries())
			expect(await read("x", id), id).toEqual(whole.slice(at + 1));
		const other = (await read("other")).at(-1)?.id as string;
		const past = `999.1.0.${encodeURIComponent(X)}`;
		for (const id of [
			other,
			other.replace("other", "x%23999999999"),
			past,
			"1.1.0.%00",
			"3",
			"",
		])
			expect(await read("x", id), id).toEqual(whole);
	});

	test("a thread handed on is sent whole, each segment of each flow that held it in order, read as its own flow's, where the rule admits the follower; taken up from any event, what came after it, once, the flow that handed it on open still; from an event of a segment the rule does not admit them to, the whole again, as from none", async () => {
		const store = memoryStore();
		const HAND = "Sample.hand";
		const Y = `${HAND}:y`;
		const Z = `${HAND}:z`;
		const handed = (write: Write, parent: string): Write => ({
			...write,
			facts: write.facts.map((fact) =>
				fact.type === "flow_started" ? { ...fact, flow: HAND, parent } : fact,
			),
		});
		const close = (to: string): NewFact => ({
			type: "flow_closed",
			to,
			worker: "w",
		});
		const answer = (words: string): NewFact => ({
			type: "wait_ended",
			name: "word",
			signal: 1,
			payload: { text: words },
		});
		const over: NewFact = { type: "flow_completed", result: null };
		await Effect.runPromise(
			store.append([
				segment(X, "ada", [answer("unheard")], close(`${X}#2`)),
				segment(`${X}#2`, "ada", [said("say", "x2")], undefined),
				handed(segment(Y, "ada", [answer("y1")], close(`${Y}#2`)), `${X}#2`),
				handed(segment(`${Y}#2`, "eve", [said("say", SECRET)], over), `${X}#2`),
				handed(segment(Z, "ada", [answer("z1")], close(`${Z}#2`)), `${Y}#2`),
				handed(segment(`${Z}#2`, "ada", [said("say", "z2")], over), `${Y}#2`),
				{
					entityId: threadOf(X),
					facts: [
						{ type: "thread_held", flow: Y },
						{ type: "thread_held", flow: Z },
					],
				},
			]),
		);
		const hand = flow(HAND, () => waitFor("word"), {
			version: "1",
			input: Schema.Unknown,
			waits: { word: { answer: "anyone", payload: Schema.Unknown } },
		});
		const read = async (caller: Calling, after?: string) => [
			...(await Effect.runPromise(
				Stream.runCollect(
					followEvents(
						store,
						NAME,
						"x",
						{
							...threaded(sample),
							definitionOf: (name) => (name === HAND ? hand : sample),
						},
						caller,
						after,
					),
				),
			)),
		];
		const words = (sent: ReadonlyArray<Tracked<FollowEvent>>) =>
			sent.flatMap(({ data }) => ("text" in data ? [data.text] : []));
		const whole = await read(ADA);
		expect(words(whole)).toEqual(["x2", "y1", "z1", "z2"]);
		expect([...new Set(whole.map(({ data }) => data.flow))]).toEqual([
			X,
			`${X}#2`,
			Y,
			Z,
			`${Z}#2`,
		]);
		for (const [at, { id }] of whole.entries())
			expect(await read(ADA, id), id).toEqual(whole.slice(at + 1));
		const all = await read(ADMIN);
		expect(words(all)).toEqual(["x2", "y1", SECRET, "z1", "z2"]);
		for (const [at, { id, data }] of all.entries()) {
			expect(await read(ADMIN, id), id).toEqual(all.slice(at + 1));
			if (data.flow === `${Y}#2`)
				expect(await read(ADA, id), id).toEqual(whole);
		}
	});

	test("a follow taken up while a step runs is sent no more of that step's words as they are written, and those of a step begun after", async () => {
		const store = memoryStore();
		const start = (step: string): NewFact => ({
			type: "step_started",
			step,
			worker: "w",
		});
		await Effect.runPromise(
			store.append([segment(X, "ada", [start("one")], undefined)]),
		);
		const seen: FollowEvent[] = [];
		const after = `2.1.2.${encodeURIComponent(X)}`;
		const done = drain(
			Stream.toAsyncIterable(
				followEvents(store, NAME, "x", threaded(sample), ADA, after).pipe(
					events,
				),
			),
			seen,
		);
		const until = async (type: string, count: number) => {
			while (seen.filter((event) => event.type === type).length < count)
				await new Promise((resolve) => setTimeout(resolve, 1));
		};
		const write = (step: string) =>
			Effect.runPromise(
				register.publish({ flow: X, step, text: `${step} piece` }),
			);
		await followedIn(X);
		await write("one");
		await Effect.runPromise(
			store.append([
				{
					entityId: X,
					after: 2,
					facts: [said("one", "one whole"), start("two")],
				},
			]),
		);
		await until("step", 1);
		await write("two");
		await until("progress", 1);
		await Effect.runPromise(
			store.append([
				{ entityId: X, after: 4, facts: [{ type: "flow_completed" }] },
			]),
		);
		await done;
		expect(
			seen.flatMap((event) => ("text" in event ? [event.text] : [])),
		).toEqual(["one whole", "two piece"]);
	});

	test("a list's last words are the last the follow sends of the current segment, else of the one before when it names the same starter: never a summary or a tool, at most two journals read however long the chain", async () => {
		const conversation = talking([]);
		const turn: NewFact[] = [
			{ type: "wait_started", name: "message", kind: "signal" },
			{
				type: "wait_ended",
				name: "message",
				signal: 1,
				payload: { text: "m4" },
			},
			{
				type: "step_completed",
				step: "turn-1-1",
				result: {
					type: "tool_called",
					name: "lookup",
					input: { id: SECRET },
					output: { state: SECRET },
					id: "c",
				},
			},
			said("summary", SECRET),
		];
		const chain = async (fourth: string) => {
			const store = memoryStore();
			const ids = [X, `${X}#2`, `${X}#3`, `${X}#4`, `${X}#5`];
			await Effect.runPromise(
				store.append(
					ids.map((id, at) =>
						segment(
							id,
							at === 3 ? fourth : "ada",
							at === 3 ? turn : at === 4 ? [] : [said("say", `old ${at}`)],
							at === 4
								? undefined
								: { type: "flow_closed", to: ids[at + 1], worker: "w" },
						),
					),
				),
			);
			return store;
		};
		const loads: string[] = [];
		const store = await chain("ada");
		const last = (definition: AnyFlow, reads: Store = store) =>
			Effect.runPromise(lastSaidIn(reads, `${X}#5`, definition));
		expect(await last(conversation, counted(store, loads))).toEqual({
			from: "person",
			text: "m4",
		});
		expect(loads).toEqual([`${X}#5`, `${X}#4`]);
		expect(await last(sample)).toEqual({ from: "agent", text: SECRET });
		expect(await last(conversation, await chain("eve"))).toBeUndefined();
		expect(
			await Effect.runPromise(lastSaidIn(store, `${X}#3`, conversation)),
		).toEqual({ from: "agent", text: "old 2" });
	});
});
