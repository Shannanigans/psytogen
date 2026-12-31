import {
	type AnyTool,
	answerRequest,
	type Fact,
	type ModelRequest,
	memoryStore,
	replay,
	requestAt,
	runFlow,
	runService,
	type ScriptedModel,
	type Store,
	scriptedModel,
	service,
	tool,
	userParty,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { describe, expect, test, vi } from "vitest";
import {
	AGENT,
	AGENT_VERSIONS,
	agentId,
	atAgentId,
	memoryId,
	memoryOf,
	NAME,
	optionsOf,
	post,
	searches,
	TEST_MODEL,
	TOOLS,
} from "../test/fixtures/agent-type.ts";
import {
	type AgentTypeMemory,
	agentType,
	MEMORY,
	MEMORY_EMBED_WITHIN,
	MEMORY_MOST,
	type MemoryMeaning,
	type MemoryVectors,
	NOTE_CHARACTERS,
	NOTES_A_DAY,
	RECALL,
	SUMMARY,
	unsaidOf,
} from "./agent-type.js";
import { memoriesOf } from "./memory.js";
import { dimsOf } from "./retrieval.js";

const ANSWERED = "TOOL-ANSWER-MARKER";

const peek = tool({
	name: "peek",
	description: "Reads a page of a list.",
	input: Schema.Struct({ page: Schema.String }),
	run: () => Effect.succeed({ items: [ANSWERED], next: "c4" }),
});

const DAY = 86_400_000;
const dayAt = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const NOW = Date.parse("2026-12-21T12:00:00.000Z");
const today = dayAt(NOW);
const yesterday = dayAt(NOW - DAY);
const stored = () => memoryStore({ clock: () => NOW });

const configure = (store: Store, tools: readonly string[] = ["peek"]) =>
	Effect.runPromise(
		store.append([
			{
				entityId: agentId("support"),
				facts: [
					{
						type: "AgentConfigured",
						id: "support",
						persona: "You answer questions about orders.",
						model: TEST_MODEL,
						tools: [...tools],
						callers: ["signed-in"],
						by: "admin",
					},
				],
				versions: AGENT_VERSIONS,
			},
		]),
	);

const remembered = (
	store: Store,
	party: string,
	day: string,
	text: string,
	agent = "support",
	hour = "09",
) =>
	Effect.runPromise(
		store.append([
			{
				entityId: memoryId({ agent, party, day }),
				facts: [
					{
						type: "MemoryKept",
						agent,
						party,
						day,
						flow: "Elsewhere:c-0",
						at: `${day}T${hour}:00:00.000Z`,
						said: [
							{ by: "person", text },
							{ by: "agent", text: `${text}, answered` },
						],
						calls: [],
					},
				],
				versions: { MemoryKept: 1 },
			},
		]),
	);

const grant = service({
	name: "grant",
	description: "Grants a request put to the signed-in person.",
	input: Schema.Struct({ request: Schema.String }),
	run: ({ request }) => answerRequest(request, { granted: true }),
});

const EARLIER = "said earlier today in other conversations";

const earlierToday = (request: ModelRequest | undefined) =>
	request?.messages
		.flatMap((each) => ("text" in each ? [each.text] : []))
		.flatMap((text) => text.split("\n\n"))
		.find((part) => part.includes(EARLIER));

const facts = (store: Store, id: string) => Effect.runPromise(store.load(id));

const shown = (request: ModelRequest | undefined) =>
	JSON.stringify(request?.messages ?? []);

const always = (
	model: ScriptedModel,
	actsFor: "sender" | "itself",
	memory: AgentTypeMemory | undefined,
	tools: readonly AnyTool[] = [peek],
	turns = 6,
) => {
	const at = atAgentId(actsFor);
	return agentType(NAME, {
		...optionsOf({ [TEST_MODEL]: model }, { ...at.limits, TURNS: turns }),
		tools,
		actsFor,
		answers: at.answers,
		memory,
	});
};

const runAt = (
	store: Store,
	subject: ReturnType<typeof agentType>,
	id = AGENT,
) =>
	Effect.runPromise(
		Effect.result(
			runFlow(subject, {
				store,
				id,
				input: { id: "support", agent: "support" },
				worker: "test",
				by: userParty("admin"),
			}),
		),
	);

const message = (store: Store, who: string, text: string) =>
	Effect.runPromise(
		runService(post, { text }, { source: "command", user: { id: who } }, store),
	);

const conversationOf = (who: string) => `${NAME}:c-${who}`;

const converse = async (
	store: Store,
	subject: ReturnType<typeof agentType>,
	who: string,
	text: string,
) => {
	const id = conversationOf(who);
	const run = () =>
		Effect.runPromise(
			Effect.result(
				runFlow(subject, {
					store,
					id,
					input: { id: `c-${who}`, agent: "support" },
					worker: "test",
					by: userParty(who),
				}),
			),
		);
	await run();
	await Effect.runPromise(
		runService(
			post,
			{ text, to: `flow:${id}` },
			{ source: "command", user: { id: who } },
			store,
		),
	);
	return run();
};

const replayed = (store: Store, subject: ReturnType<typeof agentType>) =>
	Effect.runPromise(replay(subject, { store, id: AGENT }));

const memoryFacts = async (store: Store, party: string, days: string[]) =>
	(
		await Promise.all(
			days.flatMap((day) =>
				memoriesOf("support").map((agent) =>
					facts(store, memoryId({ agent, party, day })),
				),
			),
		)
	).flat();

const steps = (journal: readonly Fact[]) =>
	journal
		.filter((fact) => fact.kind === "step_completed")
		.map((fact) => fact.payload.step as string);

describe(`${NAME}, its memory`, () => {
	for (const actsFor of ["sender", "itself"] as const) {
		test(`one agent acting for ${actsFor === "sender" ? "the sender" : "itself"} serving two people: each is shown their own days' summaries and their own trail alone, each day summarised once from one person's words of one day, a tool's answer never kept`, async () => {
			const store = stored();
			await configure(store);
			await remembered(store, "user:ada", yesterday, "ADA-YESTERDAY");
			await remembered(store, "user:bob", yesterday, "BOB-YESTERDAY");
			const model = scriptedModel([
				{ text: "ADA-SUMMARY" },
				{ tool: { name: "peek", input: { page: "c3" } } },
				{ text: "ADA-ANSWER" },
				{ text: "BOB-SUMMARY" },
				{ text: "BOB-ANSWER" },
				{ text: "ADA-AGAIN" },
			]);
			const subject = always(model, actsFor, memoryOf(3, 20));
			await runAt(store, subject);
			await message(store, "ada", "ada-asks");
			await runAt(store, subject);
			await message(store, "bob", "bob-asks");
			await runAt(store, subject);
			await message(store, "ada", "ada-again");
			await runAt(store, subject);
			expect(model.calls).toHaveLength(6);
			const [adaDay, , , bobDay, bobTurn, adaAgain] = model.calls;
			expect(shown(adaDay)).toContain("ADA-YESTERDAY");
			expect(shown(adaDay)).not.toContain("BOB");
			expect(shown(adaDay)).not.toContain("ada-asks");
			expect(adaDay?.messages.at(-1)).toEqual({
				role: "user",
				text: MEMORY.summarise,
			});
			expect(shown(bobDay)).toContain("BOB-YESTERDAY");
			expect(shown(bobDay)).not.toMatch(/ADA|ada-/);
			for (const foreign of [
				"ADA-SUMMARY",
				"ADA-YESTERDAY",
				"peek",
				ANSWERED,
			]) {
				expect(shown(bobTurn)).not.toContain(foreign);
			}
			expect(shown(bobTurn)).toContain("BOB-SUMMARY");
			expect(shown(adaAgain)).toContain("ADA-SUMMARY");
			expect(shown(adaAgain)).toContain('peek {\\"page\\":\\"c3\\"}: ran');
			for (const foreign of ["BOB-SUMMARY", "BOB-YESTERDAY"]) {
				expect(shown(adaAgain)).not.toContain(foreign);
			}
			const journal = await facts(store, AGENT);
			expect(steps(journal)).toEqual(
				expect.arrayContaining([
					"memory-1",
					"day-1-1",
					"summarised-1-1",
					"kept-1",
					"memory-2",
					"day-2-1",
					"kept-2",
					"memory-3",
					"kept-3",
				]),
			);
			expect(steps(journal)).not.toContain("day-3-1");
			const priced = journal.find(
				(fact) =>
					fact.kind === "step_completed" && fact.payload.step === "day-1-1",
			);
			expect(priced?.payload.cost).toBeDefined();
			expect(unsaidOf(subject)("day-1-1")).toBe(true);
			expect(unsaidOf(subject)("turn-1-1")).toBe(false);
			const ada = await memoryFacts(store, "user:ada", [yesterday, today]);
			const bob = await memoryFacts(store, "user:bob", [yesterday, today]);
			expect(JSON.stringify([ada, bob])).not.toContain(ANSWERED);
			expect(JSON.stringify(ada)).not.toMatch(/BOB|bob-/);
			expect(JSON.stringify(bob)).not.toMatch(/ADA|ada-/);
			const kept = ada.filter((fact) => fact.payload.type === "MemoryKept");
			expect(kept.at(-2)?.payload).toMatchObject({
				party: "user:ada",
				day: today,
				said: [
					{ by: "person", text: "ada-asks" },
					{ by: "agent", text: "ADA-ANSWER" },
				],
				calls: [{ tool: "peek", input: { page: "c3" }, outcome: "ran" }],
			});
			expect(
				ada.filter((fact) => fact.payload.type === "DaySummarised"),
			).toHaveLength(1);
		});
	}

	test("what a person says to an agent in a conversation of their own and what they say to it where it is always on are kept apart, and it recalls both: today's words, and a summary each of a day holding both", async () => {
		const store = stored();
		await configure(store);
		await remembered(store, "user:ada", yesterday, "own-yesterday");
		await remembered(store, "user:ada", yesterday, "shared-yesterday", AGENT);
		const script: Array<Parameters<typeof scriptedModel>[0][number]> = [
			{ text: "OWN-SUMMARY" },
			{ text: "SHARED-SUMMARY" },
			{ text: "own-answered" },
			{ text: "shared-answered" },
		];
		const model = scriptedModel(script);
		const subject = always(model, "sender", memoryOf(3, 20));
		await converse(store, subject, "ada", "own-asked");
		await runAt(store, subject);
		await message(store, "ada", "shared-asked");
		await runAt(store, subject);
		const [ownDay, sharedDay, , turn] = model.calls;
		expect(shown(ownDay)).not.toContain("shared-");
		expect(shown(sharedDay)).not.toContain("own-");
		expect(shown(turn)).toContain("OWN-SUMMARY");
		expect(shown(turn)).toContain("SHARED-SUMMARY");
		expect(earlierToday(turn)).toContain("own-asked");
		const days = (agent: string) =>
			Promise.all(
				[yesterday, today].map((day) =>
					facts(store, memoryId({ agent, party: "user:ada", day })),
				),
			).then((held) => JSON.stringify(held));
		expect(await days("support")).not.toMatch(/shared-|SHARED-/);
		expect(await days(AGENT)).not.toMatch(/own-|OWN-/);
		expect(await days(AGENT)).toContain("shared-asked");
	});

	test("each switch keeps and shows its own part alone; both off keep nothing and show nothing, the step recording null", async () => {
		const cases = [
			[false, false, [], []],
			[
				false,
				20,
				[],
				[{ tool: "peek", input: { page: "c3" }, outcome: "ran" }],
			],
			[
				3,
				false,
				[
					{ by: "person", text: "ada-asks" },
					{ by: "agent", text: "done" },
				],
				[],
			],
		] as const;
		for (const [recall, trail, said, calls] of cases) {
			const store = stored();
			await configure(store);
			await remembered(store, "user:ada", yesterday, "ADA-YESTERDAY");
			const model = scriptedModel([
				...(recall === false ? [] : [{ text: "ADA-SUMMARY" }]),
				{ tool: { name: "peek", input: { page: "c3" } } },
				{ text: "done" },
				{ text: "again" },
			]);
			const subject = always(model, "sender", memoryOf(recall, trail));
			await runAt(store, subject);
			await message(store, "ada", "ada-asks");
			await runAt(store, subject);
			await message(store, "ada", "ada-again");
			await runAt(store, subject);
			const last = shown(model.calls.at(-1));
			expect(last.includes("ADA-SUMMARY")).toBe(recall !== false);
			expect(last.includes("peek {")).toBe(trail !== false);
			const kept = await memoryFacts(store, "user:ada", [today]);
			if (recall === false && trail === false) {
				expect(kept).toEqual([]);
				const journal = await facts(store, AGENT);
				expect(
					journal.find(
						(fact) =>
							fact.kind === "step_completed" &&
							fact.payload.step === "memory-1",
					)?.payload.result,
				).toBeNull();
				expect(steps(journal)).not.toContain("kept-1");
				expect(last).not.toContain("ADA-YESTERDAY");
				continue;
			}
			expect(kept[0]?.payload).toMatchObject({ said, calls });
		}
	});

	for (const actsFor of ["sender", "itself"] as const) {
		test(`acting for ${actsFor === "sender" ? "the sender" : "itself"}, a turn is shown today's words from its party's other conversations alone, never another party's nor the conversation in hand's, its earlier segments' among them`, async () => {
			const store = stored();
			await configure(store);
			const model = scriptedModel([
				{ text: "ADA-ONE" },
				{ text: "BOB-ONE" },
				...(actsFor === "itself" ? [{ text: "SEGMENT-SUMMARY" }] : []),
				{ text: "ADA-TWO" },
				{ text: "BOB-TWO" },
				...(actsFor === "itself" ? [{ text: "SEGMENT-SUMMARY" }] : []),
				{ text: "ADA-THREE" },
				{ text: "BOB-THREE" },
			]);
			const subject = always(model, actsFor, memoryOf(3, 20), [peek], 2);
			await runAt(store, subject);
			for (const [who, text, at] of [
				["ada", "ada-one", AGENT],
				["bob", "bob-one", AGENT],
				["ada", "ada-two", `${AGENT}#2`],
				["bob", "bob-two", `${AGENT}#2`],
			] as const) {
				await message(store, who, text);
				await runAt(store, subject, at);
			}
			await converse(store, subject, "ada", "ada-three");
			await converse(store, subject, "bob", "bob-three");
			const turns = model.calls.filter(
				(call) => !shown(call).includes(SUMMARY.ask),
			);
			expect(turns).toHaveLength(6);
			expect(turns.slice(0, 4).map(earlierToday)).toEqual([
				undefined,
				undefined,
				undefined,
				undefined,
			]);
			const [ada, bob] = turns.slice(4).map(earlierToday);
			expect(ada).toContain(
				"They: ada-one\nYou: ADA-ONE\nThey: ada-two\nYou: ADA-TWO",
			);
			expect(bob).toContain(
				"They: bob-one\nYou: BOB-ONE\nThey: bob-two\nYou: BOB-TWO",
			);
			expect(ada).not.toMatch(/bob|BOB/);
			expect(bob).not.toMatch(/ada|ADA/);
		});
	}

	test("today's earlier words are bounded by earlier, the most recent kept and one line saying the rest were left out; recall off, nothing crosses from one conversation to another", async () => {
		for (const recall of [3, false] as const) {
			const store = stored();
			await configure(store);
			const model = scriptedModel([
				{ text: "ADA-ONE" },
				{ text: "ADA-TWO" },
				{ text: "ADA-THREE" },
			]);
			const subject = always(
				model,
				"sender",
				memoryOf(recall, 20, 1),
				[peek],
				2,
			);
			await runAt(store, subject);
			for (const text of ["ada-one", "ada-two"]) {
				await message(store, "ada", text);
				await runAt(store, subject);
			}
			await converse(store, subject, "ada", "ada-three");
			const told = earlierToday(model.calls.at(-1));
			if (recall === false) {
				expect(told).toBeUndefined();
				continue;
			}
			expect(told).toContain("Earlier words of today were left out.");
			expect(told).toContain("You: ADA-TWO");
			expect(told).not.toMatch(/ada-one|ADA-ONE|They: ada-two/);
		}
	});

	test("a call a person grants is kept on the trail of the party it was asked for when it runs, and shown at that party's next message; with the trail off it is not kept", async () => {
		for (const trail of [20, false] as const) {
			const store = stored();
			await configure(store, ["peek", "amend"]);
			const model = scriptedModel([
				{
					tool: {
						name: "access",
						input: { name: "amend", input: { id: "n" }, why: "n is wrong" },
					},
				},
				{ text: "asked" },
				{ text: "done" },
			]);
			const subject = always(model, "sender", memoryOf(3, trail), [
				peek,
				TOOLS[3] as AnyTool,
			]);
			await runAt(store, subject);
			await message(store, "ada", "amend n");
			await runAt(store, subject);
			const asked = requestAt(AGENT, "turn-1-1/access");
			await Effect.runPromise(
				runService(
					grant,
					{ request: asked },
					{ source: "command", user: { id: "ada" } },
					store,
				),
			);
			await runAt(store, subject);
			await message(store, "ada", "is it done?");
			await runAt(store, subject);
			const journal = await facts(store, AGENT);
			const wake = journal.find(
				(fact) =>
					fact.kind === "step_completed" &&
					fact.payload.step === "request-2/run",
			);
			expect(wake?.payload.result).toMatchObject({
				type: "tool_called",
				name: "amend",
			});
			const kept = (await memoryFacts(store, "user:ada", [today])).filter(
				(fact) => fact.payload.type === "MemoryKept",
			);
			const ran = { tool: "amend", input: { id: "n" }, outcome: "ran" };
			if (trail === false) {
				expect(steps(journal)).toContain("kept-2");
				expect(JSON.stringify(kept)).not.toContain('"amend"');
				expect(shown(model.calls.at(-1))).not.toContain("amend {");
				continue;
			}
			expect(kept[1]?.payload).toMatchObject({
				party: "user:ada",
				said: [],
				calls: [ran],
			});
			expect(shown(model.calls.at(-1))).toContain(
				'amend {\\"id\\":\\"n\\"}: ran',
			);
		}
	});

	test("a switch turned under a running agent replays each recorded turn as it was taken, the next turn taking the switches as they stand; memory added or removed is a new version, the agent not run under it, VersionDiffers naming both, its message taken by no turn", async () => {
		for (const [from, to] of [
			[memoryOf(3, 20), memoryOf(false, false)],
			[memoryOf(false, false), memoryOf(3, 20)],
		] as const) {
			const store = stored();
			await configure(store);
			await remembered(store, "user:ada", yesterday, "ADA-YESTERDAY");
			const summary = [{ text: "ADA-SUMMARY" }];
			const model = scriptedModel([
				...(from.recall === false ? [] : summary),
				{ tool: { name: "peek", input: { page: "c3" } } },
				{ text: "one" },
				...(to.recall === false ? [] : summary),
				{ text: "two" },
			]);
			const started = always(model, "sender", from);
			const turned = always(model, "sender", to);
			expect(turned.version).toBe(started.version);
			await runAt(store, started);
			await message(store, "ada", "ada-asks");
			await runAt(store, started);
			expect(await replayed(store, turned)).toEqual({
				id: AGENT,
				divergence: undefined,
			});
			await message(store, "ada", "ada-again");
			await runAt(store, turned);
			for (const subject of [started, turned]) {
				expect(await replayed(store, subject)).toEqual({
					id: AGENT,
					divergence: undefined,
				});
			}
			const journal = steps(await facts(store, AGENT));
			expect(journal.includes("kept-1")).toBe(from.recall !== false);
			expect(journal.includes("kept-2")).toBe(to.recall !== false);
			expect(shown(model.calls.at(-1)).includes("ADA-SUMMARY")).toBe(
				to.recall !== false,
			);
		}
		for (const [from, to] of [
			[memoryOf(3, 20), undefined],
			[undefined, memoryOf(3, 20)],
		] as const) {
			const store = stored();
			await configure(store);
			const model = scriptedModel([{ text: "one" }]);
			const started = always(model, "sender", from);
			const edited = always(model, "sender", to);
			expect([started.version, edited.version].sort()).toEqual([
				"11",
				"11-memory",
			]);
			await runAt(store, started);
			await message(store, "ada", "ada-asks");
			const before = await facts(store, AGENT);
			expect(await runAt(store, edited)).toMatchObject({
				_tag: "Failure",
				failure: { recorded: started.version, running: edited.version },
			});
			expect(await facts(store, AGENT)).toEqual(before);
			expect(model.calls).toHaveLength(0);
			await runAt(store, started);
			expect(model.calls).toHaveLength(1);
			expect(await replayed(store, started)).toEqual({
				id: AGENT,
				divergence: undefined,
			});
		}
		expect(always(scriptedModel([]), "itself", memoryOf(3, 20)).version).toBe(
			"11-itself-memory",
		);
	});

	test("recall off, nothing crosses from one conversation to another: the trail shows the calls of the conversation in hand alone, its earlier segments' among them; recall on, today's calls of every conversation", async () => {
		for (const recall of [3, false] as const) {
			const store = stored();
			await configure(store);
			const model = scriptedModel([
				{ tool: { name: "peek", input: { page: "c3" } } },
				{ text: "ADA-ONE" },
				{ text: "ADA-TWO" },
				{ text: "ADA-THREE" },
				{ text: "ADA-FOUR" },
			]);
			const subject = always(model, "sender", memoryOf(recall, 20), [peek], 2);
			await runAt(store, subject);
			for (const [text, at] of [
				["ada-one", AGENT],
				["ada-two", AGENT],
				["ada-three", `${AGENT}#2`],
			] as const) {
				await message(store, "ada", text);
				await runAt(store, subject, at);
			}
			await converse(store, subject, "ada", "ada-four");
			expect(model.calls).toHaveLength(5);
			const [, , second, segment, elsewhere] = model.calls;
			const trail = 'peek {\\"page\\":\\"c3\\"}: ran';
			expect(shown(second)).toContain(trail);
			expect(shown(segment)).toContain(trail);
			expect(shown(elsewhere).includes(trail)).toBe(recall !== false);
			expect(shown(elsewhere).includes("ada-one")).toBe(recall !== false);
		}
	});

	test("what memory keeps of a call's input and shows of its words is bounded in characters: an input kept at most 500 characters of its JSON, a message shown or summarised at most 1,000, a summary kept at most 2,000", async () => {
		const store = stored();
		await configure(store);
		await remembered(store, "user:ada", yesterday, "z".repeat(3_000));
		const page = "p".repeat(2_000);
		const model = scriptedModel([
			{ text: "S".repeat(3_000) },
			{ tool: { name: "peek", input: { page } } },
			{ text: "ADA-ONE" },
			{ text: "ADA-TWO" },
		]);
		const subject = always(model, "sender", memoryOf(3, 20));
		await runAt(store, subject);
		await message(store, "ada", "y".repeat(5_000));
		await runAt(store, subject);
		await converse(store, subject, "ada", "ada-two");
		const kept = await memoryFacts(store, "user:ada", [yesterday, today]);
		expect(
			kept.find((fact) => fact.payload.type === "DaySummarised")?.payload
				.summary,
		).toBe(`${"S".repeat(2_000)}…`);
		const calls = kept.flatMap((fact) =>
			fact.payload.type === "MemoryKept"
				? (fact.payload.calls as { readonly input: unknown }[])
				: [],
		);
		expect(calls).toEqual([
			{
				tool: "peek",
				input: `${JSON.stringify({ page }).slice(0, 500)}…`,
				outcome: "ran",
			},
		]);
		expect(shown(model.calls[0])).toContain(`${"z".repeat(1_000)}…`);
		expect(shown(model.calls[0])).not.toContain("z".repeat(1_001));
		const last = shown(model.calls.at(-1));
		expect(last).toContain(`They: ${"y".repeat(1_000)}…`);
		expect(last).not.toContain("y".repeat(1_001));
		expect(last).toContain(`${"S".repeat(2_000)}…`);
		expect(last).not.toContain("S".repeat(2_001));
	});

	test("a switch is false or a whole number from 1 to its most, earlier a whole number from 1 to its most", () => {
		for (const [recall, trail, earlier] of [
			[0, 20, 12],
			[3, 1.5, 12],
			[-1, false, 12],
			[MEMORY_MOST.recall + 1, 20, 12],
			[3, MEMORY_MOST.trail + 1, 12],
			[3, 20, 0],
			[3, 20, 2.5],
			[3, 20, MEMORY_MOST.earlier + 1],
			[Number.POSITIVE_INFINITY, 20, 12],
			[Number.NaN, 20, 12],
		] as const) {
			expect(() =>
				always(scriptedModel([]), "sender", memoryOf(recall, trail, earlier)),
			).toThrow(
				/memory's (recall|trail|earlier) is .*; next: give a whole number from 1 to (30|50)/,
			);
		}
		expect(() =>
			always(
				scriptedModel([]),
				"sender",
				memoryOf(MEMORY_MOST.recall, MEMORY_MOST.trail, MEMORY_MOST.earlier),
			),
		).not.toThrow();
	});
});

const daysAgo = (n: number) => dayAt(NOW - n * DAY);

const cursorIn = (request: ModelRequest | undefined) =>
	/cursor\\?":\\?"([A-Za-z0-9_.-]+)/.exec(
		shown(request).split("searched").at(-1) ?? "",
	)?.[1];

const foundIn = (request: ModelRequest | undefined) =>
	[
		...(shown(request).split("searched").at(-1) ?? "").matchAll(
			/text\\?":\\?"([^"\\]+)/g,
		),
	].map((each) => each[1] ?? "");

const listed = (request: ModelRequest | undefined) =>
	(request?.tools ?? []).map((each) => each.name);

describe(`${NAME}, recall and notes`, () => {
	for (const actsFor of ["sender", "itself"] as const) {
		test(`one agent acting for ${actsFor === "sender" ? "the sender" : "itself"} serving two people: recall finds the sender's own words and notes alone, by any query or window, another party's cursor refused; a note kept under its sender and shown to their turns alone`, async () => {
			const store = stored();
			await configure(store);
			await remembered(store, "user:ada", daysAgo(10), "parcel ADA-OLD");
			await remembered(store, "user:bob", daysAgo(10), "parcel BOB-OLD");
			searches.length = 0;
			const script: Array<Parameters<typeof scriptedModel>[0][number]> = [
				{ tool: { name: "recall", input: { query: "parcel", k: 1 } } },
				{ tool: { name: "note", input: { text: "ADA-NOTE parcel" } } },
				{ text: "ADA-ANSWER" },
			];
			const model = scriptedModel(script);
			const subject = always(model, actsFor, memoryOf(3, 20, 12, 5));
			await runAt(store, subject);
			await message(store, "ada", "ada-asks");
			await runAt(store, subject);
			const adaCursor = cursorIn(model.calls[1]);
			expect(adaCursor).toBeDefined();
			expect(shown(model.calls[1])).toContain("ADA-OLD");
			script.push(
				{ tool: { name: "recall", input: { query: "parcel" } } },
				{ tool: { name: "recall", input: { from: daysAgo(30) } } },
				{
					tool: {
						name: "recall",
						input: { query: "parcel", k: 1, cursor: adaCursor },
					},
				},
				{ text: "BOB-ANSWER" },
				{ text: "ADA-AGAIN" },
			);
			await message(store, "bob", "bob-asks");
			await runAt(store, subject);
			await message(store, "ada", "ada-again");
			await runAt(store, subject);
			expect(model.calls).toHaveLength(8);
			const bob = model.calls.slice(3, 7);
			for (const request of bob) {
				for (const foreign of ["ADA-OLD", "ADA-NOTE"]) {
					expect(shown(request)).not.toContain(foreign);
				}
				if (actsFor === "sender") expect(shown(request)).not.toContain("ADA");
			}
			expect(shown(bob[1])).toContain("BOB-OLD");
			expect(shown(bob[2])).toContain("BOB-OLD");
			expect(shown(bob[3])).toContain(MEMORY.refused.cursor.reason);
			expect(shown(model.calls[7])).toContain("ADA-NOTE parcel");
			expect(searches.map((each) => each.party)).toEqual([
				"user:ada",
				"user:bob",
				"user:bob",
			]);
			const notes = (await memoryFacts(store, "user:ada", [today])).filter(
				(fact) => fact.payload.type === "NoteKept",
			);
			expect(notes.map((fact) => fact.payload)).toMatchObject([
				{
					party: "user:ada",
					agent: AGENT,
					day: today,
					text: "ADA-NOTE parcel",
				},
			]);
			expect(
				(await memoryFacts(store, "user:bob", [today])).filter(
					(fact) => fact.payload.type === "NoteKept",
				),
			).toEqual([]);
		});
	}

	test("recall bounds k, the days and the window at its door, and note a note's length, each refused in words with nothing read or kept; notes refused at start above their most and with recall off", async () => {
		const store = stored();
		await configure(store);
		searches.length = 0;
		const asks = [
			{ k: 0 },
			{ k: RECALL.k + 1 },
			{ k: 2.5 },
			{ from: daysAgo(RECALL.days) },
			{ from: today, to: yesterday },
			{ from: "2026-13-01" },
		];
		const model = scriptedModel([
			...asks.map((input) => ({ tool: { name: "recall", input } })),
			{
				tool: {
					name: "note",
					input: { text: "x".repeat(NOTE_CHARACTERS + 1) },
				},
			},
			{ tool: { name: "note", input: { text: "  " } } },
			{ text: "done" },
		]);
		const at = atAgentId("sender");
		const subject = agentType(NAME, {
			...optionsOf({ [TEST_MODEL]: model }, at.limits),
			turns: asks.length + 3,
			tools: [peek],
			actsFor: "sender",
			answers: at.answers,
			memory: memoryOf(3, 20, 12, 5),
		});
		await runAt(store, subject);
		await message(store, "ada", "ada-asks");
		await runAt(store, subject);
		const { refused } = MEMORY;
		const reasons = [
			refused.k(RECALL.k).reason,
			refused.k(RECALL.k).reason,
			refused.k(RECALL.k).reason,
			refused.window(RECALL.days).reason,
			refused.window(RECALL.days).reason,
			refused.day("from").reason,
			refused.long(NOTE_CHARACTERS).reason,
			refused.empty.reason,
		];
		reasons.forEach((reason, at) => {
			expect(shown(model.calls[at + 1])).toContain(reason);
		});
		expect(searches).toEqual([]);
		expect(
			(await memoryFacts(store, "user:ada", [today])).filter(
				(fact) => fact.payload.type === "NoteKept",
			),
		).toEqual([]);
		for (const notes of [0, 1.5, MEMORY_MOST.notes + 1]) {
			expect(() =>
				always(scriptedModel([]), "sender", memoryOf(3, 20, 12, notes)),
			).toThrow(/memory's notes is .*; next: give a whole number from 1 to 20/);
		}
		expect(() =>
			always(scriptedModel([]), "sender", memoryOf(false, 20, 12, 3)),
		).toThrow(
			/notes are 3 with recall false.*next: turn recall on, or notes to false/,
		);
	});

	test("recall pages by its cursor, newest first, each item once, the agent's two memories of a day by when each was said, the last page with no cursor", async () => {
		const store = stored();
		await configure(store);
		for (const n of [12, 11, 10]) {
			await remembered(store, "user:ada", daysAgo(n), `DAY-${n}`);
		}
		await remembered(store, "user:ada", daysAgo(11), "DAY-110", AGENT, "10");
		const script: Array<Parameters<typeof scriptedModel>[0][number]> = [
			{ tool: { name: "recall", input: { k: 3, to: yesterday } } },
			{ text: "one" },
		];
		const model = scriptedModel(script);
		const subject = always(model, "sender", memoryOf(3, 20));
		await runAt(store, subject);
		const pages: string[] = [];
		for (const turn of [1, 2, 3]) {
			await message(store, "ada", `ada-${turn}`);
			await runAt(store, subject);
			const answered = model.calls.at(-1);
			pages.push(shown(answered));
			const cursor = cursorIn(answered);
			if (turn < 3) {
				expect(cursor).toBeDefined();
				script.push(
					{ tool: { name: "recall", input: { k: 3, to: yesterday, cursor } } },
					{ text: `${turn + 1}` },
				);
			} else {
				expect(cursor).toBeUndefined();
			}
		}
		const order = [
			"DAY-10, answered",
			"DAY-10",
			"DAY-110, answered",
			"DAY-110",
			"DAY-11, answered",
			"DAY-11",
			"DAY-12, answered",
			"DAY-12",
		];
		expect(
			pages.flatMap(
				(page) =>
					(page.split("searched").at(-1) ?? "").match(
						/DAY-\d+(?:, answered)?/g,
					) ?? [],
			),
		).toEqual(order);
	});

	test("recall off lists no recall and no note; notes off lists no note and tells no note; notes on tells the last of them, oldest first", async () => {
		for (const [recall, notes, tools, told] of [
			[false, false, [], false],
			[3, false, ["recall"], false],
			[3, 1, ["recall", "note"], true],
		] as const) {
			const store = stored();
			await configure(store);
			await Effect.runPromise(
				store.append([
					{
						entityId: memoryId({
							agent: "support",
							party: "user:ada",
							day: yesterday,
						}),
						facts: [
							{
								type: "NoteKept",
								agent: "support",
								party: "user:ada",
								day: yesterday,
								flow: "Elsewhere:c-0",
								at: `${yesterday}T08:00:00.000Z`,
								text: "FIRST-NOTE",
							},
							{
								type: "NoteKept",
								agent: "support",
								party: "user:ada",
								day: yesterday,
								flow: "Elsewhere:c-0",
								at: `${yesterday}T09:00:00.000Z`,
								text: "LAST-NOTE",
							},
						],
						versions: { NoteKept: 1 },
					},
				]),
			);
			const model = scriptedModel([{ text: "ok" }]);
			const subject = always(model, "sender", memoryOf(recall, 20, 12, notes));
			await runAt(store, subject);
			await message(store, "ada", "ada-asks");
			await runAt(store, subject);
			const request = model.calls[0];
			for (const name of ["recall", "note"]) {
				expect(listed(request).includes(name)).toBe(
					(tools as readonly string[]).includes(name),
				);
			}
			expect(shown(request).includes("LAST-NOTE")).toBe(told);
			expect(shown(request)).not.toContain("FIRST-NOTE");
		}
	});

	test("offering recall and note is no new version: a turn whose model called both replays with no divergence under both switches off, and a turn taken with them off replays with them on", async () => {
		for (const [taken, edited] of [
			[memoryOf(3, 20, 12, 5), memoryOf(false, 20)],
			[memoryOf(false, 20), memoryOf(3, 20, 12, 5)],
		] as const) {
			const store = stored();
			await configure(store);
			const model = scriptedModel(
				taken.recall === false
					? [{ text: "ok" }]
					: [
							{ tool: { name: "recall", input: {} } },
							{ tool: { name: "note", input: { text: "kept" } } },
							{ text: "ok" },
						],
			);
			const started = always(model, "sender", taken);
			await runAt(store, started);
			await message(store, "ada", "ada-asks");
			await runAt(store, started);
			const again = always(scriptedModel([]), "sender", edited);
			expect(again.version).toBe(started.version);
			expect(await replayed(store, again)).toEqual({
				id: AGENT,
				divergence: undefined,
			});
		}
	});
});

const ownTool = (name: string) =>
	tool({
		name,
		description: "The project's own tool.",
		input: Schema.Struct({ page: Schema.String }),
		run: () => Effect.succeed("own"),
	});

const noted = (party: string, day: string, n: number) => ({
	type: "NoteKept",
	agent: "support",
	party,
	day,
	flow: "Elsewhere:c-0",
	at: `${day}T08:00:00.000Z`,
	text: `NOTE-${n}`,
});

describe(`${NAME}, memory's tools guarded`, () => {
	test("a project's tool named as one the agent type offers is refused at start, naming it and the way out; with its switch off the name is the project's", () => {
		const made = (memory: AgentTypeMemory | undefined, name: string) => () =>
			always(scriptedModel([]), "sender", memory, [peek, ownTool(name)]);
		expect(made(memoryOf(3, 20), "recall")).toThrow(
			`agent type ${NAME}: one of its tools is named recall, the tool memory's recall offers; next: give your tool another name, or turn memory's recall off`,
		);
		expect(made(memoryOf(3, 20, 12, 5), "note")).toThrow(
			"one of its tools is named note, the tool memory's notes offers; next: give your tool another name, or turn memory's notes off",
		);
		expect(made(memoryOf(3, 20), "access")).toThrow(
			/one of its tools is named access, the tool every agent type offers; next: give your tool another name$/,
		);
		for (const [memory, name] of [
			[memoryOf(3, 20), "note"],
			[memoryOf(false, 20), "recall"],
			[undefined, "recall"],
		] as const) {
			expect(made(memory, name)).not.toThrow();
		}
	});

	test("recall refuses its own cursor with its place altered, nothing read; access naming recall or note is refused, nothing asked; a day holding its most notes keeps no more", async () => {
		const store = stored();
		await configure(store);
		for (const n of [12, 11, 10]) {
			await remembered(store, "user:ada", daysAgo(n), `DAY-${n}`);
		}
		await Effect.runPromise(
			store.append([
				{
					entityId: memoryId({
						agent: "support",
						party: "user:ada",
						day: today,
					}),
					facts: Array.from({ length: NOTES_A_DAY }, (_, n) =>
						noted("user:ada", today, n),
					),
					versions: { NoteKept: 1 },
				},
			]),
		);
		searches.length = 0;
		const script: Array<Parameters<typeof scriptedModel>[0][number]> = [
			{ tool: { name: "recall", input: { k: 1, to: yesterday } } },
			{ text: "one" },
		];
		const model = scriptedModel(script);
		const subject = always(model, "sender", memoryOf(3, 20, 12, 5));
		await runAt(store, subject);
		await message(store, "ada", "ada-1");
		await runAt(store, subject);
		const cursor = cursorIn(model.calls.at(-1));
		const [tag, rest] = (cursor ?? "").split(".");
		const place = JSON.parse(Buffer.from(rest ?? "", "base64url").toString());
		const forged = `${tag}.${Buffer.from(JSON.stringify({ ...place, n: 1.5 })).toString("base64url")}`;
		script.push(
			{
				tool: {
					name: "recall",
					input: { k: 1, to: yesterday, cursor: forged },
				},
			},
			{
				tool: {
					name: "access",
					input: { name: "recall", input: {}, why: "to read" },
				},
			},
			{
				tool: {
					name: "access",
					input: { name: "note", input: { text: "x" }, why: "to keep" },
				},
			},
			{ text: "two" },
		);
		await message(store, "ada", "ada-2");
		await runAt(store, subject);
		script.push(
			{ tool: { name: "note", input: { text: "ONE-TOO-MANY" } } },
			{ text: "three" },
		);
		await message(store, "ada", "ada-3");
		await runAt(store, subject);
		const { refused } = MEMORY;
		const [, , , forgedAt, recallAsked, noteAsked, , full] = model.calls;
		expect(shown(forgedAt)).toContain(refused.cursor.reason);
		expect(shown(recallAsked)).toContain(refused.asked("recall").reason);
		expect(shown(noteAsked)).toContain(refused.asked("note").reason);
		expect(shown(full)).toContain(refused.full(NOTES_A_DAY).reason);
		expect(searches).toHaveLength(1);
		expect(
			(await memoryFacts(store, "user:ada", [today])).filter(
				(fact) => fact.payload.type === "NoteKept",
			),
		).toHaveLength(NOTES_A_DAY);
		const journal = await facts(store, AGENT);
		expect(journal.filter((fact) => fact.kind === "request_opened")).toEqual(
			[],
		);
	});

	test("in a delegated task recall and note are answered unavailable in words, nothing read or kept", async () => {
		const store = stored();
		await configure(store);
		await remembered(store, "user:ada", yesterday, "ADA-WORDS");
		searches.length = 0;
		const model = scriptedModel([
			{ tool: { name: "recall", input: {} } },
			{ tool: { name: "note", input: { text: "TASK-NOTE" } } },
			{ text: "done" },
		]);
		const subject = always(model, "sender", memoryOf(3, 20, 12, 5));
		const id = `${NAME}:t-1`;
		await Effect.runPromise(
			Effect.result(
				runFlow(subject, {
					store,
					id,
					input: {
						id: "t-1",
						agent: "support",
						task: "Find the order.",
					},
					worker: "test",
					by: userParty("ada"),
				}),
			),
		);
		expect(model.calls).toHaveLength(3);
		expect(shown(model.calls[1])).toContain(MEMORY.refused.task.reason);
		expect(shown(model.calls[2])).toContain(MEMORY.refused.task.reason);
		expect(JSON.stringify(model.calls)).not.toContain("ADA-WORDS");
		expect(searches).toEqual([]);
		expect(
			(await memoryFacts(store, "user:ada", [today])).filter(
				(fact) => fact.payload.type === "NoteKept",
			),
		).toEqual([]);
	});
});

const EMBEDDER = "test-embedder";

const HELD = 2;

const meaningOf = (
	memory: AgentTypeMemory,
	answers: boolean | { mode: "answers" | "fails" | "hangs" | "wide" | "nan" },
) => {
	const given: Array<MemoryVectors | undefined> = [];
	const asked: Array<Parameters<MemoryMeaning["nearest"]>[0]> = [];
	const indexed = new Set<string>();
	let frozen = false;
	const index = (vectors: MemoryVectors | undefined, texts: string[]) => {
		if (!frozen && vectors != null) for (const text of texts) indexed.add(text);
	};
	const modeOf = () =>
		typeof answers === "object" ? answers.mode : answers ? "answers" : "fails";
	const vectorOf = (value: string): number[] =>
		modeOf() === "wide"
			? [value.length, 1, 0]
			: modeOf() === "nan"
				? [Number.NaN, 1]
				: [value.length, 1];
	const meaning: MemoryMeaning = {
		dims: () =>
			modeOf() === "answers" ? dimsOf("meaning_chunk") : Effect.succeed(HELD),
		embed: (values, reason) =>
			modeOf() === "hangs"
				? Effect.never
				: modeOf() !== "fails"
					? Effect.succeed({
							vectors: values.map(vectorOf),
							model: EMBEDDER,
							cost: {
								model: EMBEDDER,
								reason,
								answered: EMBEDDER,
								input: values.length,
								output: 0,
							},
						})
					: Effect.fail("the embedder is down"),
		nearest: (query) => {
			asked.push(query);
			return Effect.map(
				memory.search({ ...query, query: undefined, after: undefined }),
				(found) => found.filter((each) => indexed.has(each.text)),
			);
		},
	};
	return {
		given,
		asked,
		freeze: () => {
			frozen = true;
		},
		memory: {
			...memory,
			keep: (key, kept, vectors) => {
				given.push(vectors);
				index(
					vectors,
					kept.said.map((each) => each.text),
				);
				return memory.keep(key, kept);
			},
			note: (key, note, vectors) => {
				given.push(vectors);
				index(vectors, [note.text]);
				return memory.note(key, note);
			},
			meaning,
		} satisfies AgentTypeMemory,
	};
};

describe(`${NAME}, recall by meaning`, () => {
	test("recall by meaning finds by its words what was kept before the embedder, the sender's alone: every page by its cursor Ada's, her older words among them, each once, never Bob's; what both halves hold first; Bob's cursor refused for her", async () => {
		const store = stored();
		await configure(store);
		await remembered(store, "user:ada", daysAgo(10), "parcel ADA-OLD-ONE");
		await remembered(store, "user:ada", daysAgo(8), "parcel ADA-OLD-TWO");
		await remembered(store, "user:bob", daysAgo(10), "parcel BOB-OLD");
		const script: Array<Parameters<typeof scriptedModel>[0][number]> = [
			{ tool: { name: "recall", input: { query: "parcel", k: 1 } } },
			{ text: "BOB-ANSWER" },
			{ text: "ADA-ANSWER" },
		];
		const model = scriptedModel(script);
		const { asked, freeze, memory } = meaningOf(memoryOf(3, 20, 12, 5), true);
		const subject = always(model, "sender", memory);
		await runAt(store, subject);
		await message(store, "bob", "parcel BOB-NEW");
		await runAt(store, subject);
		const bobs = cursorIn(model.calls[1]);
		expect(bobs).toBeDefined();
		await message(store, "ada", "parcel ADA-NEW");
		await runAt(store, subject);
		freeze();
		asked.length = 0;
		const pages: string[][] = [];
		let cursor: string | undefined;
		do {
			script.push(
				{
					tool: {
						name: "recall",
						input: { query: "parcel", k: 2, ...(cursor ? { cursor } : {}) },
					},
				},
				{ text: `ADA-PAGE-${pages.length}` },
			);
			await message(store, "ada", `ada-asks-${pages.length}`);
			await runAt(store, subject);
			expect(shown(model.calls.at(-1)).split("searched").at(-1)).not.toContain(
				"BOB",
			);
			pages.push(foundIn(model.calls.at(-1)));
			cursor = cursorIn(model.calls.at(-1));
		} while (cursor !== undefined && pages.length < 6);
		expect(cursor).toBeUndefined();
		expect(pages[0]?.[0]).toBe("parcel ADA-NEW");
		const all = pages.flat();
		expect(new Set(all).size).toBe(all.length);
		for (const old of ["parcel ADA-OLD-ONE", "parcel ADA-OLD-TWO"]) {
			expect(all).toContain(old);
		}
		expect(asked.map((each) => each.party)).toEqual(
			pages.map(() => "user:ada"),
		);
		script.push(
			{
				tool: {
					name: "recall",
					input: { query: "parcel", k: 1, cursor: bobs },
				},
			},
			{ text: "ADA-BOBS" },
		);
		await message(store, "ada", "ada-with-bobs");
		await runAt(store, subject);
		expect(shown(model.calls.at(-1))).toContain(MEMORY.refused.cursor.reason);
		expect(shown(model.calls.at(-1))).not.toContain("BOB-OLD");
	});

	test("recall by meaning reaches the 40 best by its words and the 40 nearest: where more match its words, its pages end before the rest, each item once, and every answer says so", async () => {
		const store = stored();
		await configure(store);
		for (let day = 1; day <= 21; day += 1) {
			await remembered(store, "user:ada", daysAgo(day + 3), `parcel D${day}`);
		}
		const script: Array<Parameters<typeof scriptedModel>[0][number]> = [];
		const model = scriptedModel(script);
		const { memory } = meaningOf(memoryOf(3, 20, 12, 5), true);
		const subject = always(model, "sender", memory);
		const pages: string[][] = [];
		let cursor: string | undefined;
		do {
			script.push(
				{
					tool: {
						name: "recall",
						input: { query: "parcel", k: 10, ...(cursor ? { cursor } : {}) },
					},
				},
				{ text: `PAGE-${pages.length}` },
			);
			await message(store, "ada", `asks-${pages.length}`);
			await runAt(store, subject);
			expect(shown(model.calls.at(-1))).toContain(
				MEMORY.recall.searched(
					daysAgo(30),
					today,
					"parcel",
					true,
					undefined,
					true,
				),
			);
			pages.push(foundIn(model.calls.at(-1)));
			cursor = cursorIn(model.calls.at(-1));
		} while (cursor !== undefined && pages.length < 8);
		expect(cursor).toBeUndefined();
		const all = pages.flat().filter((text) => text.startsWith("parcel"));
		expect(all).toHaveLength(40);
		expect(new Set(all).size).toBe(40);
		expect(all).not.toContain("parcel D21");
		expect(all).not.toContain("parcel D21, answered");
	});

	test("a turn's words are embedded once, in the step that keeps them, its cost that step's; recall with a query searches by words and meaning for the sender alone, its cursor continuing by meaning and never read as a search by words", async () => {
		const store = stored();
		await configure(store);
		await remembered(store, "user:ada", daysAgo(10), "parcel ADA-OLD");
		await remembered(store, "user:bob", daysAgo(10), "parcel BOB-OLD");
		const script: Array<Parameters<typeof scriptedModel>[0][number]> = [
			{ tool: { name: "recall", input: { query: "parcel", k: 1 } } },
			{ text: "ADA-ANSWER" },
		];
		const model = scriptedModel(script);
		const { given, asked, memory } = meaningOf(memoryOf(3, 20, 12, 5), true);
		const subject = always(model, "sender", memory);
		await runAt(store, subject);
		await message(store, "ada", "ada-asks");
		await runAt(store, subject);
		expect(asked).toMatchObject([
			{ agents: ["support", AGENT], party: "user:ada", model: EMBEDDER },
		]);
		expect(asked[0]?.vector).toEqual([6, 1]);
		expect(shown(model.calls[1])).toContain(
			MEMORY.recall.searched(daysAgo(30), today, "parcel", true),
		);
		expect(shown(model.calls[1])).not.toContain("BOB-OLD");
		expect(given.at(-1)).toEqual({
			model: EMBEDDER,
			vectors: [
				["ada-asks".length, 1],
				["ADA-ANSWER".length, 1],
			],
		});
		const kept = (await facts(store, AGENT)).filter(
			(fact) =>
				fact.kind === "step_completed" &&
				String(fact.payload.step).startsWith("kept-"),
		);
		expect(kept.map((fact) => fact.payload.cost)).toMatchObject([
			{ model: EMBEDDER, reason: MEMORY.embedded, input: 2 },
		]);
		const cursor = cursorIn(model.calls[1]);
		expect(cursor).toBeDefined();
		script.push(
			{ tool: { name: "recall", input: { query: "parcel", k: 1, cursor } } },
			{ text: "ADA-AGAIN" },
		);
		await message(store, "ada", "ada-again");
		await runAt(store, subject);
		expect(asked).toHaveLength(2);
		const [first] = foundIn(model.calls[1]);
		expect(first).toContain("ADA-OLD");
		expect(foundIn(model.calls[3])).toHaveLength(1);
		expect(foundIn(model.calls[3])).not.toContain(first);
		const words = scriptedModel([
			{ tool: { name: "recall", input: { query: "parcel", k: 1, cursor } } },
			{ text: "BY-WORDS" },
		]);
		const unmeant = always(words, "sender", memoryOf(3, 20, 12, 5));
		await message(store, "ada", "ada-words");
		await runAt(store, unmeant);
		expect(shown(words.calls[1])).toContain(MEMORY.refused.cursor.reason);
	});

	test("an embedder that fails never fails the turn: the words are kept with no vectors, found by their words, and recall says it searched by words alone", async () => {
		const store = stored();
		await configure(store);
		await remembered(store, "user:ada", daysAgo(10), "parcel ADA-OLD");
		const model = scriptedModel([
			{ tool: { name: "recall", input: { query: "parcel" } } },
			{ tool: { name: "note", input: { text: "a note" } } },
			{ text: "ADA-ANSWER" },
		]);
		const { given, asked, memory } = meaningOf(memoryOf(3, 20, 12, 5), false);
		const subject = always(model, "sender", memory);
		await runAt(store, subject);
		await message(store, "ada", "ada-asks");
		await runAt(store, subject);
		expect(model.calls).toHaveLength(3);
		expect(asked).toEqual([]);
		expect(shown(model.calls[1])).toContain(
			MEMORY.recall.searched(daysAgo(30), today, "parcel", false),
		);
		expect(shown(model.calls[1])).toContain("ADA-OLD");
		expect(given).toEqual([null, null]);
		const day = await memoryFacts(store, "user:ada", [today]);
		expect(day.map((fact) => fact.payload.type)).toEqual([
			"NoteKept",
			"MemoryKept",
		]);
	});

	test("an embedder answering vectors memory's tables cannot hold, of another size or holding a NaN, never fails the turn: no vector is kept, the step's words and the note's answer say why, the call's cost is the step's, and recall searches by words saying why", async () => {
		for (const mode of ["wide", "nan"] as const) {
			const store = stored();
			await configure(store);
			await remembered(store, "user:ada", daysAgo(10), "parcel ADA-OLD");
			const model = scriptedModel([
				{ tool: { name: "recall", input: { query: "parcel" } } },
				{ tool: { name: "note", input: { text: "a note" } } },
				{ text: "ADA-ANSWER" },
			]);
			const { given, asked, memory } = meaningOf(memoryOf(3, 20, 12, 5), {
				mode,
			});
			const subject = always(model, "sender", memory);
			await runAt(store, subject);
			await message(store, "ada", "ada-asks");
			await runAt(store, subject);
			const why =
				mode === "wide"
					? MEMORY.unheld.why({ why: "size", answered: HELD + 1, held: HELD })
					: MEMORY.unheld.why({ why: "value" });
			expect(model.calls).toHaveLength(3);
			expect(asked).toEqual([]);
			expect(shown(model.calls[1])).toContain(
				MEMORY.recall.searched(daysAgo(30), today, "parcel", false, why),
			);
			expect(shown(model.calls[1])).toContain("ADA-OLD");
			expect(shown(model.calls[2])).toContain(MEMORY.unheld.kept(why));
			expect(given).toEqual([null, null]);
			const kept = (await facts(store, AGENT)).filter(
				(fact) =>
					fact.kind === "step_completed" &&
					String(fact.payload.step).startsWith("kept-"),
			);
			expect(
				kept.map((fact) => [fact.payload.result, fact.payload.cost]),
			).toMatchObject([
				[
					MEMORY.unheld.kept(why),
					{ model: EMBEDDER, reason: MEMORY.embedded, input: 2 },
				],
			]);
			const day = await memoryFacts(store, "user:ada", [today]);
			expect(day.map((fact) => fact.payload.type)).toEqual([
				"NoteKept",
				"MemoryKept",
			]);
		}
	});

	test("each text is embedded as shown, its first 1,000 characters; an embedder that never answers is cut at MEMORY_EMBED_WITHIN: the turn completes, its words kept with no vectors, and a cursor by meaning is refused, the agent told to search again by words", async () => {
		const store = stored();
		await configure(store);
		await remembered(store, "user:ada", daysAgo(10), "parcel ADA-OLD");
		const script: Array<Parameters<typeof scriptedModel>[0][number]> = [
			{ tool: { name: "recall", input: { query: "parcel", k: 1 } } },
			{ text: "ADA-ANSWER" },
		];
		const model = scriptedModel(script);
		const embedder = { mode: "answers" as "answers" | "hangs" };
		const { given, memory } = meaningOf(memoryOf(3, 20, 12, 5), embedder);
		const subject = always(model, "sender", memory);
		const long = `ada-asks ${"x".repeat(2_000)}`;
		await runAt(store, subject);
		await message(store, "ada", long);
		await runAt(store, subject);
		expect(given.at(-1)).toEqual({
			model: EMBEDDER,
			vectors: [
				[1_001, 1],
				["ADA-ANSWER".length, 1],
			],
		});
		const cursor = cursorIn(model.calls[1]);
		expect(cursor).toBeDefined();
		embedder.mode = "hangs";
		script.push(
			{ tool: { name: "recall", input: { query: "parcel", k: 1, cursor } } },
			{ text: "ADA-AGAIN" },
		);
		await message(store, "ada", "ada-again");
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		try {
			let ran = false;
			const running = runAt(store, subject).finally(() => {
				ran = true;
			});
			for (let tick = 0; tick < 20 && !ran; tick++) {
				await vi.advanceTimersByTimeAsync(MEMORY_EMBED_WITHIN);
			}
			await running;
		} finally {
			vi.useRealTimers();
		}
		expect(shown(model.calls[3])).toContain(MEMORY.refused.unembedded.reason);
		expect(shown(model.calls[3])).toContain(MEMORY.refused.unembedded.next);
		expect(given.at(-1)).toBeNull();
		const day = await memoryFacts(store, "user:ada", [today]);
		expect(
			day.flatMap((fact) =>
				fact.payload.type === "MemoryKept"
					? (fact.payload.said as Array<{ text: string }>).map((s) => s.text)
					: [],
			),
		).toEqual([long, "ADA-ANSWER", "ada-again", "ADA-AGAIN"]);
	});

	test("meaning is no new version: a turn taken with it replays with no divergence without it, and one taken without it replays with it", async () => {
		const plain = memoryOf(3, 20, 12, 5);
		const meant = meaningOf(memoryOf(3, 20, 12, 5), true).memory;
		for (const [taken, edited] of [
			[meant, plain],
			[plain, meant],
		] as const) {
			const store = stored();
			await configure(store);
			const model = scriptedModel([
				{ tool: { name: "recall", input: { query: "parcel" } } },
				{ tool: { name: "note", input: { text: "kept" } } },
				{ text: "ok" },
			]);
			const started = always(model, "sender", taken);
			await runAt(store, started);
			await message(store, "ada", "ada-asks");
			await runAt(store, started);
			const again = always(scriptedModel([]), "sender", edited);
			expect(again.version).toBe(started.version);
			expect(await replayed(store, again)).toEqual({
				id: AGENT,
				divergence: undefined,
			});
		}
	});
});
