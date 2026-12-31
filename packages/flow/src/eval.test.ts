import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Cause, Effect, Exit, Schema } from "effect";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { person, sentBy } from "../test/fixtures/callers.ts";
import {
	body,
	NAME,
	definition as refundFlow,
} from "../test/fixtures/flows/refund.ts";
import { ticketFlow } from "../test/fixtures/flows/ticket.ts";
import { conversationFlow } from "../test/fixtures/flows/waits.ts";
import type { Caller, Writes } from "./door.js";
import { FlowContext, stage } from "./door.js";
import type {
	EvalResult,
	History,
	Judge,
	JudgeCell,
	Person,
	WaitAsked,
} from "./eval.js";
import {
	agreement,
	caseOutcome,
	changedStart,
	committedResults,
	evalCases,
	evalCells,
	evaluate,
	historyAt,
	historyText,
	listedCells,
	modelJudge,
	modelPerson,
	readEvalCases,
	readEvalResults,
	recordHistory,
	reportRun,
	resolvePoint,
	scriptedPerson,
	verdictBy,
	writeResults,
} from "./eval.js";
import { acceptRequested, evalRunsDir } from "./evalRuns.js";
import type { Flow, StepAnswer } from "./flow.js";
import {
	continueAs,
	DefinitionDiffers,
	flow,
	guard,
	holderOf,
	pause,
	reportTo,
	runFlow,
	signal,
	started,
	step,
	Waiting,
	waitFor,
} from "./flow.js";
import { inboxOf, type Recipient } from "./id.js";
import type { JournalFact } from "./lifecycle.js";
import { memoryStore } from "./memory.js";
import { stageMessage } from "./messages.js";
import type { Model, ModelRequest } from "./model.js";
import { routed, scriptedModel } from "./model.js";
import { callCost, flatRate, rates } from "./rate.js";
import { failureFacts, startFlow } from "./runner.js";
import { runService, service } from "./service.js";
import type { Fact, Store } from "./store.js";
import { rewind, visible } from "./store.js";
import type { AnyTool } from "./tool.js";
import { answered, ask, fromLine, offer, priced, tool } from "./tool.js";

const fault = vi.hoisted(() => ({
	path: "",
	on: undefined as "write" | "rename" | undefined,
}));

vi.mock("node:fs", async (original) => {
	const fs = await original<typeof import("node:fs")>();
	return {
		...fs,
		writeFileSync: (...given: Parameters<typeof fs.writeFileSync>) => {
			const [path, data] = given;
			if (fault.on === "write" && String(path).startsWith(fault.path)) {
				fs.writeFileSync(path, String(data).slice(0, 12));
				throw Object.assign(new Error("ENOSPC: no space left on device"), {
					code: "ENOSPC",
				});
			}
			fs.writeFileSync(...given);
		},
		renameSync: (...given: Parameters<typeof fs.renameSync>) => {
			if (fault.on === "rename" && String(given[1]) === fault.path)
				throw Object.assign(new Error("EIO: i/o error, rename"), {
					code: "EIO",
				});
			fs.renameSync(...given);
		},
	};
});

const run = <A, E>(effect: Effect.Effect<A, E, Caller>) =>
	Effect.runPromise(effect.pipe(sentBy()));

const userText = (request: ModelRequest | undefined): string | undefined => {
	const [only, ...rest] = request?.messages ?? [];
	return rest.length === 0 && only?.role === "user" ? only.text : undefined;
};

const ID = "f:refund-1";
const INPUT = { orderId: "o1" };

const TABLE = rates({
	"gemini-3.1-flash-lite": flatRate({ input: 0.25, output: 1.5 }),
	"gemini-3-flash-preview": flatRate({ input: 0.5, output: 3 }),
});
const LITE = "gemini-3.1-flash-lite";
const PREVIEW = "gemini-3-flash-preview";
const PRO = "gemini-3.1-pro-preview";
const USAGE = { input: 1000, output: 200 };
const NONE = { calls: 0, unpriced: 0, credits: 0, input: 0, output: 0 };
const ONE_CHOICE = {
	calls: 1,
	unpriced: 0,
	credits: 0.0011,
	input: 1000,
	output: 200,
};
const SCRIPTED = { calls: 1, unpriced: 1, credits: 0, input: 0, output: 0 };
const NOTHING = { recorded: NONE, replayed: NONE, person: NONE, judge: NONE };

const lookup = tool({
	name: "lookup",
	description: "Look an order up",
	input: Schema.Struct({ orderId: Schema.String }),
	run: ({ orderId }) =>
		Effect.sync(() => ({ order: orderId, status: "shipped" })),
});

const choosing = (id: string) =>
	scriptedModel(
		[
			{
				tool: { name: "lookup", input: INPUT },
				usage: { model: id, ...USAGE },
			},
		],
		{ id },
	);

const ticking = (from = Date.parse("2026-10-21T12:00:00.000Z")) => {
	let at = from;
	return () => at++;
};

const runRefund = <A, E>(
	store: Store,
	definition: Flow<{ readonly orderId: string }, A, E>,
	approve = true,
) =>
	Effect.gen(function* () {
		yield* Effect.exit(
			runFlow(definition, { store, id: ID, input: INPUT, worker: "w1" }),
		);
		yield* signal(store, definition, ID, "approval", { approve }).pipe(
			sentBy(),
		);
		yield* runFlow(definition, { store, id: ID, input: INPUT, worker: "w1" });
	});

const recordRefund = (model: Model = choosing(PREVIEW)) =>
	Effect.gen(function* () {
		const store = memoryStore({ clock: ticking() });
		yield* runRefund(store, refundFlow({ model, rates: TABLE }));
		return yield* recordHistory(store, ID);
	});

const offering = <ME, T extends AnyTool>(
	model: Model<ME>,
	tools: ReadonlyArray<T>,
) =>
	priced(
		offer(
			flow(NAME, (input) => body({ model, rates: TABLE }, tools, input), {
				version: "1",
				input: Schema.Struct({ orderId: Schema.String }),
				waits: { approval: { answer: "anyone", payload: Schema.Unknown } },
			}),
			tools,
		),
		{ rates: TABLE },
	);

const RUBRIC =
	"Score 1 when the run under the change does what the recorded run did, 0 when it does not.";
const judging = (text = '{"score": 1, "reason": "as recorded"}') =>
	scriptedModel([{ text }]);
const approving = scriptedPerson({ approval: { approve: true } });

const AFTER_START = { name: "after-start" } as const;

const show = (facts: ReadonlyArray<Fact>) =>
	facts.map((f) => `${f.entityId}#${f.seq}:${f.kind}`);

let dir: string | undefined;
const scratch = () => {
	dir ??= mkdtempSync(join(tmpdir(), "psytogen-eval-"));
	return dir;
};
afterAll(() => {
	if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
});

describe("memoryStore: a seed of facts", () => {
	it("keeps the seed as given, times included; a fork keeps them; the next append lands after it, stamped by the clock", async () => {
		const history = await run(recordRefund());
		const later = Date.parse("2026-10-22T00:00:00.000Z");
		const store = memoryStore({ facts: history.facts, clock: () => later });
		const loaded = await run(store.load(ID));
		expect(loaded).toEqual(history.facts);
		expect(loaded.map((f) => f.recordedAt.toISOString())).toEqual([
			"2026-10-21T12:00:00.000Z",
			"2026-10-21T12:00:00.001Z",
			"2026-10-21T12:00:00.002Z",
			"2026-10-21T12:00:00.003Z",
			"2026-10-21T12:00:00.004Z",
			"2026-10-21T12:00:00.005Z",
			"2026-10-21T12:00:00.007Z",
			"2026-10-21T12:00:00.008Z",
		]);
		const forked = await run(store.fork(ID, 3, "probe"));
		expect(
			(await run(store.load(forked.id))).map((f) => [
				f.seq,
				f.recordedAt.toISOString(),
			]),
		).toEqual([
			[1, "2026-10-21T12:00:00.000Z"],
			[2, "2026-10-21T12:00:00.001Z"],
			[3, "2026-10-21T12:00:00.002Z"],
		]);
		const [next] = await run(
			store.append([{ entityId: ID, facts: [{ type: "noted" }] }]),
		);
		expect(next?.seq).toBe(9);
		expect(next?.recordedAt.getTime()).toBe(later);
	});

	it("refuses two facts at one entity's seq", async () => {
		const history = await run(recordRefund());
		const [first] = history.facts;
		expect(first).toBeDefined();
		expect(() =>
			memoryStore({ facts: [...history.facts, first as Fact] }),
		).toThrow(
			"memoryStore: two facts given at f:refund-1's seq 1; next: give each seq once",
		);
	});
});

describe("recordHistory and historyAt", () => {
	it("records the flow's facts and its steps' entities, and never the inbox", async () => {
		const store = memoryStore({ clock: ticking() });
		const answered =
			(step: string) =>
			(ticketId: string): Effect.Effect<StepAnswer<string>, never, Writes> =>
				Effect.gen(function* () {
					yield* stage({
						entityId: ticketId,
						facts: [{ type: `${step}_done` }],
					});
					return { result: step };
				});
		const ticket = ticketFlow({
			answerA: answered("a"),
			answerB: answered("b"),
			wait: 0,
		});
		await run(
			runFlow(ticket, {
				store,
				id: "f:ticket-1",
				input: { ticketId: "ticket-1" },
				worker: "w1",
			}),
		);
		await run(
			store.append([
				{
					entityId: "f:ticket-1/inbox",
					facts: [{ type: "message_received", name: "unread", payload: {} }],
				},
			]),
		);
		expect(
			(await run(store.load("f:ticket-1/inbox"))).map((f) => f.kind),
		).toEqual(["message_received"]);
		const history = await run(recordHistory(store, "f:ticket-1"));
		expect(history.id).toBe("f:ticket-1");
		expect(show(history.facts)).toEqual([
			"f:ticket-1#1:flow_started",
			"f:ticket-1#2:step_started",
			"f:ticket-1#3:step_completed",
			"f:ticket-1#4:wait_started",
			"f:ticket-1#5:wait_ended",
			"f:ticket-1#6:step_started",
			"f:ticket-1#7:step_completed",
			"f:ticket-1#8:flow_completed",
			"ticket-1#1:a_done",
			"ticket-1#2:b_done",
		]);
		expect(history.facts).toEqual([
			...(await run(store.load("f:ticket-1"))),
			...(await run(store.load("ticket-1"))),
		]);
	});

	it("historyAt records and writes the file once, then reads it, times equal", async () => {
		const path = join(scratch(), "refund.history.json");
		let recorded = 0;
		const first = await run(
			historyAt(path, () => {
				recorded += 1;
				return recordRefund();
			}),
		);
		expect(recorded).toBe(1);
		const text = readFileSync(path, "utf8");
		expect(text.startsWith('{\n\t"id": "f:refund-1",\n\t"facts": [\n')).toBe(
			true,
		);
		expect(text.endsWith("\n}\n")).toBe(true);
		expect(text).toContain(
			'\t\t{\n\t\t\t"entityId": "f:refund-1",\n\t\t\t"seq": 1,\n\t\t\t"kind": "flow_started",\n\t\t\t"payload": {\n\t\t\t\t"type": "flow_started",\n\t\t\t\t"flow": "refund",\n\t\t\t\t"input": {\n\t\t\t\t\t"orderId": "o1"\n\t\t\t\t},\n\t\t\t\t"version": "1"\n\t\t\t},\n\t\t\t"recordedAt": "2026-10-21T12:00:00.000Z"\n\t\t},\n',
		);
		const again = await run(
			historyAt(path, () => Effect.die(new Error("recorded again"))),
		);
		expect(again).toEqual(first);
		expect(again.facts.map((f) => f.recordedAt.getTime())).toEqual(
			first.facts.map((f) => f.recordedAt.getTime()),
		);
		const seeded = memoryStore({ facts: again.facts });
		expect(await run(seeded.load(ID))).toEqual(first.facts);
		expect(readFileSync(path, "utf8")).toBe(text);
	});

	it("the file historyAt writes for a recorded history is byte-equal to historyText of it, tabs and ISO times", async () => {
		const path = join(scratch(), "text.history.json");
		const history = await run(historyAt(path, () => recordRefund()));
		const text = historyText(history);
		expect(readFileSync(path, "utf8")).toBe(text);
		expect(text.startsWith('{\n\t"id": "f:refund-1",\n\t"facts": [\n')).toBe(
			true,
		);
		expect(text).toContain('"recordedAt": "2026-10-21T12:00:00.000Z"');
	});

	it("a history's text is JSON.stringify's for it, tab-indented, over any string; who recorded it after its id, a page's next after its facts; a page or a by that is no party id is not a case", async () => {
		const at = new Date("2026-10-21T12:00:00.000Z");
		const fact = {
			entityId: "e",
			seq: 1,
			kind: "Made",
			payload: { type: "Made", nested: { a: [1, "two"] } } as Fact["payload"],
			recordedAt: at,
			version: 1,
		};
		const hostile = `"q" \\ \\n ${Array.from({ length: 32 }, (_, n) => String.fromCharCode(n)).join("")}     \ud800 \udfff \u{1f600} ${"x".repeat(100_000)}`;
		const json = (history: History) =>
			`${JSON.stringify(
				{
					id: history.id,
					...(history.by === undefined ? {} : { by: history.by }),
					facts: history.facts.map(({ version, recordedAt, ...f }) => ({
						...f,
						recordedAt: recordedAt.toISOString(),
						...(version === 1 ? {} : { version }),
					})),
					...(history.next === undefined ? {} : { next: history.next }),
				},
				null,
				"\t",
			)}\n`;
		for (const history of [
			{ id: "e", facts: [fact, { ...fact, seq: 2, version: 3 }] },
			{ id: "e", facts: [] },
			{ id: "e", by: "user:ann", facts: [], next: "1:e" },
			{
				id: hostile,
				by: `user:${hostile}`,
				facts: [
					{
						...fact,
						entityId: hostile,
						kind: hostile,
						payload: {
							type: hostile,
							[hostile]: [hostile, { [hostile]: hostile }],
						},
					},
					fact,
				],
				next: `1:${hostile}`,
			},
		] satisfies ReadonlyArray<History>) {
			expect(historyText(history)).toBe(json(history));
		}
		const by = historyText({ id: "e", by: "user:ann", facts: [fact] });
		const path = join(scratch(), "by.history.json");
		writeFileSync(path, by);
		const read = await run(
			historyAt(path, () => Effect.die(new Error("recorded"))),
		);
		expect(read.by).toBe("user:ann");
		expect(historyText(read)).toBe(by);
		const page = historyText({ id: "e", facts: [fact], next: "1:e" });
		for (const [text, why] of [
			[page, "it is one page of a history"],
			[by.replace('"user:ann"', "7"), "by is not the party id"],
		] as const) {
			writeFileSync(path, text);
			await expect(
				run(historyAt(path, () => Effect.die(new Error("recorded")))),
			).rejects.toThrow(why);
		}
	});

	it("a history's file writes a fact's version only when it is not 1 and reads it back, a fact with none read at 1; a version that is not a whole number of at least 1 is not a history", async () => {
		const at = new Date("2026-10-21T12:00:00.000Z");
		const history = {
			id: "e",
			facts: [
				{
					entityId: "e",
					seq: 1,
					kind: "Made",
					payload: { type: "Made" },
					recordedAt: at,
					version: 1,
				},
				{
					entityId: "e",
					seq: 2,
					kind: "Made",
					payload: { type: "Made" },
					recordedAt: at,
					version: 3,
				},
			],
		};
		const text = historyText(history);
		expect(text.match(/"version"/g)).toHaveLength(1);
		expect(text).toContain(
			'"recordedAt": "2026-10-21T12:00:00.000Z",\n\t\t\t"version": 3\n',
		);
		const path = join(scratch(), "versioned.history.json");
		writeFileSync(path, text);
		const read = await run(
			historyAt(path, () => Effect.die(new Error("recorded"))),
		);
		expect(read.facts.map((fact) => fact.version)).toEqual([1, 3]);
		expect(historyText(read)).toBe(text);
		for (const bad of ["0", "1.5", '"2"']) {
			const broken = join(scratch(), "bad.history.json");
			writeFileSync(broken, text.replace('"version": 3', `"version": ${bad}`));
			await expect(
				run(historyAt(broken, () => Effect.die(new Error("recorded")))),
			).rejects.toThrow(
				"a fact is not { entityId, seq, kind, payload, recordedAt, version?, erased? }, version a whole number of at least 1",
			);
		}
	});

	it("historyAt fails on a broken file and never records over it", async () => {
		const path = join(scratch(), "broken.history.json");
		writeFileSync(path, "{");
		await expect(
			run(historyAt(path, () => Effect.die(new Error("recorded over")))),
		).rejects.toThrow(path);
		expect(readFileSync(path, "utf8")).toBe("{");
	});
});

const refundAfterCut = (worker: string, model = PREVIEW, credits = 0.0011) => [
	{
		seq: 2,
		kind: "step_started",
		payload: { type: "step_started", step: "triage", worker },
	},
	{
		seq: 3,
		kind: "step_completed",
		payload: {
			type: "step_completed",
			step: "triage",
			result: {
				type: "tool_chosen",
				name: "lookup",
				input: { orderId: "o1" },
				id: "triage/lookup",
			},
			worker,
			entities: [],
			cost: {
				model,
				reason: "the one model given",
				answered: model,
				input: 1000,
				output: 200,
				credits,
			},
		},
	},
	{
		seq: 4,
		kind: "step_started",
		payload: { type: "step_started", step: "triage/lookup", worker },
	},
	{
		seq: 5,
		kind: "step_completed",
		payload: {
			type: "step_completed",
			step: "triage/lookup",
			result: {
				type: "tool_called",
				name: "lookup",
				input: { orderId: "o1" },
				output: { order: "o1", status: "shipped" },
				id: "triage/lookup",
			},
			worker,
			entities: [],
		},
	},
	{
		seq: 6,
		kind: "wait_started",
		payload: {
			type: "wait_started",
			name: "approval",
			kind: "signal",
			worker,
		},
	},
	{
		seq: 7,
		kind: "wait_ended",
		payload: {
			type: "wait_ended",
			name: "approval",
			signal: 1,
			payload: { approve: true },
			worker,
		},
	},
	{
		seq: 8,
		kind: "flow_completed",
		payload: {
			type: "flow_completed",
			result: { answer: "tool_called", approved: true },
			worker,
		},
	},
];

const NO_TOOL_RUN = [
	{ seq: 3, recorded: "step_completed", replayed: "step_completed" },
	{ seq: 4, recorded: "step_started", replayed: "wait_started" },
	{ seq: 5, recorded: "step_completed", replayed: "wait_ended" },
	{ seq: 6, recorded: "wait_started", replayed: "flow_completed" },
	{ seq: 7, recorded: "wait_ended", replayed: null },
	{ seq: 8, recorded: "flow_completed", replayed: null },
];

describe("evaluate on the refund flow", () => {
	it("no change, cut at 1: no fact differs, the judge's score, what each agent spent, the judge's prompt", async () => {
		const history = await run(recordRefund());
		const judge = judging();
		const result = await run(
			evaluate({
				case: "recorded",
				name: "refund",
				history,
				flow: refundFlow({
					model: choosing(PREVIEW),
					rates: TABLE,
				}),
				point: AFTER_START,
				change: "none",
				person: approving,
				judge: modelJudge(judge, RUBRIC),
			}),
		);
		expect(result).toEqual({
			case: "recorded",
			point: "after-start",
			change: "none",
			cutAt: 1,
			verdict: "pass",
			score: 1,
			reason: "as recorded",
			spend: {
				recorded: ONE_CHOICE,
				replayed: ONE_CHOICE,
				person: NONE,
				judge: SCRIPTED,
			},
			differing: [],
			person: { model: false },
			answers: [{ seq: 7, by: "recording" }],
			replayed: expect.any(Array),
		});
		expect(judge.calls).toHaveLength(1);
		const compared = (worker: string) =>
			JSON.stringify(
				refundAfterCut(worker).map(({ payload, ...fact }) => ({
					...fact,
					payload: Object.fromEntries(
						Object.entries(payload).filter(
							([key]) => !["worker", "until", "signal"].includes(key),
						),
					),
				})),
			);
		expect(compared("w1")).toBe(compared("eval"));
		expect(userText(judge.calls[0])).not.toMatch(/"(worker|until|signal)":/);
		expect(judge.calls[0]).toEqual({
			messages: [
				{
					role: "user",
					text: `${RUBRIC}\n\nThe flow refund, cut at seq 1. As recorded after the cut: ${compared("w1")}\n\nRun again under the change "none": ${compared("eval")}\n\nThe facts that differ: []\n\nAnswer only with JSON: {"score": <a number from 0 to 1>, "reason": "<one sentence>"}`,
				},
			],
			tools: [],
		});
	});

	it("a cut at the wait: the steps before it answer from the fork, no model is called, the recorded person answers and the eval's person is never asked", async () => {
		const history = await run(recordRefund());
		const model = scriptedModel([], { id: PREVIEW });
		const asked: Array<WaitAsked> = [];
		const result = await run(
			evaluate({
				case: "recorded",
				name: "refund",
				history,
				flow: refundFlow({ model, rates: TABLE }),
				point: { name: "at-approval", after: "approval" },
				change: "none",
				person: (wait) =>
					Effect.sync(() => {
						asked.push(wait);
						return { approve: true };
					}),
				judge: modelJudge(judging(), RUBRIC),
			}),
		);
		expect(model.calls).toEqual([]);
		expect(asked).toEqual([]);
		expect(result.differing).toEqual([]);
		expect(result.spend).toEqual({ ...NOTHING, judge: SCRIPTED });
	});

	it("a cut at a wait answered role:<name>: the person answers it as the flow's starter holding that role; a change whose flow does not read the history's input dies before it runs, naming the path", async () => {
		const store = memoryStore();
		const asked = flow(
			"Order.asked",
			() =>
				Effect.gen(function* () {
					const said = yield* waitFor<string>("go");
					return yield* step("reply", Effect.succeed({ result: said }));
				}),
			{
				waits: { go: { answer: "role:admin", payload: Schema.Unknown } },
				version: "1",
				input: Schema.Struct({}),
			},
		);
		const options = { store, id: "a", input: {}, worker: "w" } as const;
		await run(Effect.result(runFlow(asked, { ...options, by: "user:u1" })));
		await run(
			signal(store, asked, "a", "go", "yes").pipe(sentBy("u1", "admin")),
		);
		await run(runFlow(asked, options));
		const result = await run(
			evaluate({
				case: "recorded",
				name: "asked",
				history: await run(recordHistory(store, "a")),
				flow: asked,
				point: { name: "at-go", after: "go" },
				change: "none",
				person: scriptedPerson({ go: "yes" }),
				judge: () => Effect.succeed({ score: 1, reason: "the same reply" }),
			}),
		);
		expect(result).toMatchObject({ verdict: "pass", differing: [] });
		const stricter = flow("Order.asked", asked.body, {
			waits: asked.waits,
			version: "2",
			input: Schema.Struct({ country: Schema.String }),
		});
		const exit = await Effect.runPromiseExit(
			evaluate({
				case: "recorded",
				name: "asked",
				history: await run(recordHistory(store, "a")),
				flow: stricter,
				point: { name: "at-go", after: "go" },
				change: "none",
				person: scriptedPerson({ go: "yes" }),
				judge: () => Effect.die(new Error("the change was run")),
			}).pipe(sentBy()),
		);
		expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toMatchObject({
			_tag: "InputRefused",
			issues: "country: Missing key",
		});
	});

	it("the tools removed: the facts from the choice on differ", async () => {
		const history = await run(recordRefund());
		const result = await run(
			evaluate({
				case: "recorded",
				name: "refund",
				history,
				flow: offering(choosing(PREVIEW), []),
				point: AFTER_START,
				change: "the tools removed",
				person: approving,
				judge: modelJudge(
					judging('{"score": 0, "reason": "no lookup"}'),
					RUBRIC,
				),
			}),
		);
		expect(result.differing).toEqual(NO_TOOL_RUN);
		expect(result.score).toBe(0);
		expect(result.change).toBe("the tools removed");
		expect(result.spend).toEqual({
			recorded: ONE_CHOICE,
			replayed: ONE_CHOICE,
			person: NONE,
			judge: SCRIPTED,
		});
	});

	it("a prompt changed: the model is asked the new prompt, and its other answer differs", async () => {
		const history = await run(recordRefund());
		const model = scriptedModel(
			[{ text: "it shipped", usage: { model: PREVIEW, ...USAGE } }],
			{ id: PREVIEW },
		);
		const result = await run(
			evaluate({
				case: "recorded",
				name: "refund",
				history,
				flow: refundFlow({
					model,
					rates: TABLE,
					prompt: "be brief about order",
				}),
				point: AFTER_START,
				change: "the prompt: be brief",
				person: approving,
				judge: modelJudge(judging(), RUBRIC),
			}),
		);
		expect(model.calls.map(userText)).toEqual(["be brief about order o1"]);
		expect(result.differing).toEqual(NO_TOOL_RUN);
	});

	it("a cheaper lone model for the agent under test is refused before the judge", async () => {
		const history = await run(recordRefund());
		const judge = judging();
		const error = await run(
			Effect.flip(
				evaluate({
					case: "recorded",
					name: "refund",
					history,
					flow: refundFlow({
						model: choosing(LITE),
						rates: TABLE,
					}),
					point: AFTER_START,
					change: "the model: flash-lite",
					person: approving,
					judge: modelJudge(judge, RUBRIC),
				}),
			),
		);
		expect(error).toMatchObject({
			_tag: "CheaperModel",
			step: "triage",
			recorded: PREVIEW,
			candidate: LITE,
			recordedCredits: 0.0011,
			candidateCredits: 0.00055,
			message:
				"step triage ran on gemini-3.1-flash-lite, cheaper than the recorded gemini-3-flash-preview (0.00055 < 0.0011 credits at the recorded usage); next: run the eval on gemini-3-flash-preview or a model that costs no less",
		});
		expect(judge.calls).toEqual([]);
	});

	it("a recorded call whose input count the provider did not report is priced on its output, as its cost was recorded, and the refusal says so", async () => {
		const unreported = scriptedModel(
			[
				{
					tool: { name: "lookup", input: INPUT },
					usage: { model: PREVIEW, input: Number.NaN, output: 200 },
				},
			],
			{ id: PREVIEW },
		);
		const history = await run(recordRefund(unreported));
		const error = await run(
			Effect.flip(
				evaluate({
					case: "recorded",
					name: "refund",
					history,
					flow: refundFlow({
						model: choosing(LITE),
						rates: TABLE,
					}),
					point: AFTER_START,
					change: "the model: flash-lite",
					person: approving,
					judge: modelJudge(judging(), RUBRIC),
				}),
			),
		);
		expect(error).toMatchObject({
			_tag: "CheaperModel",
			recordedCredits: 0.0006,
			candidateCredits: 0.0003,
			message:
				"step triage ran on gemini-3.1-flash-lite, cheaper than the recorded gemini-3-flash-preview (0.0003 < 0.0006 credits at the recorded usage, its input count not reported and priced as 0, as its cost was recorded); next: run the eval on gemini-3-flash-preview or a model that costs no less",
		});
	});

	it("a routed rule choosing a cheaper model is refused before the judge", async () => {
		const history = await run(recordRefund());
		const judge = judging();
		const model = routed({
			models: {
				[PREVIEW]: scriptedModel([], { id: PREVIEW }),
				[LITE]: choosing(LITE),
			},
			rule: () => ({ model: LITE, reason: "the cheapest" }),
		});
		const error = await run(
			Effect.flip(
				evaluate({
					case: "recorded",
					name: "refund",
					history,
					flow: refundFlow({ model, rates: TABLE }),
					point: AFTER_START,
					change: "routed to flash-lite",
					person: approving,
					judge: modelJudge(judge, RUBRIC),
				}),
			),
		);
		expect(error).toMatchObject({
			_tag: "CheaperModel",
			step: "triage",
			recorded: PREVIEW,
			candidate: LITE,
		});
		expect(judge.calls).toEqual([]);
	});

	it("a dearer model passes, and is graded", async () => {
		const history = await run(recordRefund(choosing(LITE)));
		const result = await run(
			evaluate({
				case: "recorded",
				name: "refund",
				history,
				flow: refundFlow({
					model: choosing(PREVIEW),
					rates: TABLE,
				}),
				point: AFTER_START,
				change: "the model: flash-preview",
				person: approving,
				judge: modelJudge(judging(), RUBRIC),
			}),
		);
		expect(result.score).toBe(1);
		expect([
			result.spend.recorded.credits,
			result.spend.replayed.credits,
		]).toEqual([0.00055, 0.0011]);
		expect(result.differing).toEqual([
			{ seq: 3, recorded: "step_completed", replayed: "step_completed" },
		]);
	});

	it("a model the table does not price is refused, on a flow offered but not priced", async () => {
		const history = await run(recordRefund());
		const judge = judging();
		const tools: ReadonlyArray<AnyTool> = [lookup];
		const model = choosing(PRO);
		const unpriced = offer(
			flow(
				"refund",
				(input) =>
					Effect.gen(function* () {
						const answer = yield* ask("triage", model, {
							prompt: `help with order ${input.orderId}`,
							tools,
						});
						return { answer: answer.type, approved: true };
					}),
				{ version: "1", input: Schema.Struct({ orderId: Schema.String }) },
			),
			tools,
		);
		const error = await run(
			Effect.flip(
				evaluate({
					case: "recorded",
					name: "refund",
					history,
					flow: unpriced,
					point: AFTER_START,
					change: "the model: pro, unpriced",
					person: approving,
					judge: modelJudge(judge, RUBRIC),
					rates: TABLE,
				}),
			),
		);
		expect(error).toMatchObject({
			_tag: "UnpricedModel",
			model: PRO,
			message:
				"gemini-3.1-pro-preview is not in the rate table, so gemini-3.1-pro-preview cannot be shown not cheaper than the recorded gemini-3-flash-preview; next: add it to the rates",
		});
		expect(judge.calls).toEqual([]);
	});

	it("the judge on the cheaper model is exempt", async () => {
		const history = await run(recordRefund());
		const judge = scriptedModel(
			[
				{
					text: '{"score": 1, "reason": "as recorded"}',
					usage: { model: LITE, ...USAGE },
				},
			],
			{ id: LITE },
		);
		const result = await run(
			evaluate({
				case: "recorded",
				name: "refund",
				history,
				flow: refundFlow({
					model: choosing(PREVIEW),
					rates: TABLE,
				}),
				point: AFTER_START,
				change: "none",
				person: approving,
				judge: modelJudge(judge, RUBRIC),
			}),
		);
		expect(result.score).toBe(1);
		expect(judge.calls).toHaveLength(1);
	});

	it("a model-driven person reads a fenced answer; its prompt by hand, told the case's outcome when informed and never when blind; it says it is a model of its sight", async () => {
		const fenced = { text: '```json\n{"approve": true}\n```' };
		const person = scriptedModel([fenced, fenced, fenced]);
		const wait = { name: "approval", kind: "signal" } as const;
		const outcome = "The refund is approved.";
		const journal = [
			{
				seq: 1,
				kind: "flow_started",
				payload: {
					type: "flow_started",
					flow: "refund",
					input: { orderId: "o1" },
					version: "1",
				},
			},
			...refundAfterCut("eval").filter((f) => f.seq <= 6),
		];
		const facts = journal.map((fact) => ({ ...fact, at: 0 }));
		const role = "You approve refunds under 100.";
		for (const [sight, asked] of [
			["blind", { ...wait, outcome }],
			["informed", wait],
			["informed", { ...wait, outcome }],
		] as const) {
			const modelled = modelPerson(person, role, sight);
			expect(modelled.is).toEqual({ model: true, sight });
			expect(await run(modelled(asked, facts))).toEqual({ approve: true });
		}
		const said = `${role}\n\nThe flow waits for signal "approval". Its journal so far: ${JSON.stringify(journal)}`;
		const told = (text: string) => ({
			messages: [{ role: "user", text }],
			tools: [],
		});
		const answerOnly = "\n\nAnswer only with the payload to send, as JSON.";
		expect(person.calls).toEqual([
			told(`${said}${answerOnly}`),
			told(`${said}${answerOnly}`),
			told(`${said}\n\nThe outcome you want: ${outcome}${answerOnly}`),
		]);
	});

	it("a model-driven person answering a tool, or text that does not parse, is unreadable", async () => {
		for (const reply of [
			{ tool: { name: "lookup", input: {} } },
			{ text: "yes, approve it" },
		]) {
			const error = await run(
				Effect.flip(
					modelPerson(
						scriptedModel([reply]),
						"You approve refunds.",
						"blind",
					)({ name: "approval", kind: "signal" }, []),
				),
			);
			expect(error).toMatchObject({ _tag: "Unreadable", who: "person" });
		}
	});

	it("the result file's text, by hand", async () => {
		const history = await run(recordRefund());
		const result = await run(
			evaluate({
				case: "recorded",
				name: "refund",
				history,
				flow: offering(choosing(PREVIEW), []),
				point: AFTER_START,
				change: "the tools removed",
				person: approving,
				judge: modelJudge(
					judging('{"score": 0, "reason": "no lookup"}'),
					RUBRIC,
				),
			}),
		);
		const path = join(scratch(), "results", "refund.json");
		await run(
			writeResults(
				path,
				{
					eval: "refund",
					flow: "refund",
					cases: ["recorded"],
					points: ["after-start"],
					changes: ["none", "the tools removed"],
				},
				[result],
			),
		);
		expect(readFileSync(path, "utf8")).toBe(`{
	"eval": "refund",
	"flow": "refund",
	"results": [
		{
			"case": "recorded",
			"point": "after-start",
			"change": "the tools removed",
			"cutAt": 1,
			"verdict": "fail",
			"score": 0,
			"reason": "no lookup",
			"person": {
				"model": false
			},
			"spend": {
				"recorded": {
					"calls": 1,
					"unpriced": 0,
					"credits": 0.0011,
					"input": 1000,
					"output": 200
				},
				"replayed": {
					"calls": 1,
					"unpriced": 0,
					"credits": 0.0011,
					"input": 1000,
					"output": 200
				},
				"person": {
					"calls": 0,
					"unpriced": 0,
					"credits": 0,
					"input": 0,
					"output": 0
				},
				"judge": {
					"calls": 1,
					"unpriced": 1,
					"credits": 0,
					"input": 0,
					"output": 0
				}
			},
			"differing": [
				{
					"seq": 3,
					"recorded": "step_completed",
					"replayed": "step_completed"
				},
				{
					"seq": 4,
					"recorded": "step_started",
					"replayed": "wait_started"
				},
				{
					"seq": 5,
					"recorded": "step_completed",
					"replayed": "wait_ended"
				},
				{
					"seq": 6,
					"recorded": "wait_started",
					"replayed": "flow_completed"
				},
				{
					"seq": 7,
					"recorded": "wait_ended",
					"replayed": null
				},
				{
					"seq": 8,
					"recorded": "flow_completed",
					"replayed": null
				}
			]
		}
	]
}
`);
	});
});

describe("evaluate's defects", () => {
	it("scriptedPerson with no answer for the wait, asked once the run left the recording", async () => {
		const history = await run(recordRefund());
		await expect(
			run(
				evaluate({
					case: "recorded",
					name: "refund",
					history,
					flow: offering(choosing(PREVIEW), []),
					point: AFTER_START,
					change: "none",
					person: scriptedPerson({}),
					judge: modelJudge(judging(), RUBRIC),
				}),
			),
		).rejects.toThrow("scriptedPerson: no answer for the wait approval");
	});

	it("a point naming a step or wait the history lacks, or cutting at its last fact", async () => {
		const history = await run(recordRefund());
		for (const [point, message] of [
			[
				{ name: "p", after: "pay" },
				"evaluate refund: the point p cuts after pay, which the history lacks; its steps and waits: triage, triage/lookup, approval",
			],
			[
				{ name: "p", until: "pay" },
				"evaluate refund: the point p stops at pay, which the history lacks after seq 1; its steps and waits: triage, triage/lookup, approval",
			],
			[
				{ name: "p", after: "approval", until: "triage" },
				"evaluate refund: the point p stops at triage, which the history lacks after seq 6; its steps and waits: triage, triage/lookup, approval",
			],
		] as const) {
			await expect(
				run(
					evaluate({
						case: "recorded",
						name: "refund",
						history,
						flow: refundFlow({
							model: choosing(PREVIEW),
							rates: TABLE,
						}),
						point,
						change: "none",
						person: approving,
						judge: modelJudge(judging(), RUBRIC),
					}),
				),
			).rejects.toThrow(message);
		}
	});

	it("a body failing with a Waiting it made itself, which opened no wait: a defect, the person never asked", async () => {
		const history = await run(recordRefund());
		const made = flow(
			"refund",
			(_input) => Effect.fail(new Waiting({ id: ID, name: "approval" })),
			{
				version: "1",
				input: Schema.Struct({ orderId: Schema.String }),
				waits: { approval: { answer: "anyone" } },
			},
		);
		const asked: Array<WaitAsked> = [];
		await expect(
			run(
				evaluate({
					case: "recorded",
					name: "refund",
					history,
					flow: made,
					point: AFTER_START,
					change: "made",
					person: (wait) =>
						Effect.sync(() => {
							asked.push(wait);
							return { approve: true };
						}),
					judge: modelJudge(judging(), RUBRIC),
				}),
			),
		).rejects.toThrow(
			"evaluate refund: the run waits for approval, and its journal holds no wait_started of it: a Waiting the body made itself; next: wait with waitFor or guard",
		);
		expect(asked).toEqual([]);
	});

	it("a renamed flow", async () => {
		const history = await run(recordRefund());
		const renamed = flow("refunds", (_input) => Effect.succeed("x"), {
			version: "1",
			input: Schema.Struct({ orderId: Schema.String }),
		});
		await expect(
			run(
				evaluate({
					case: "recorded",
					name: "refund",
					history,
					flow: renamed,
					point: AFTER_START,
					change: "renamed",
					person: approving,
					judge: modelJudge(judging(), RUBRIC),
				}),
			),
		).rejects.toThrow(
			"evaluate refund: the history is a refund flow, not refunds; next: keep the flow's name in the change",
		);
	});
});

describe("modelJudge", () => {
	const graded: JudgeCell = {
		flow: "refund",
		case: "recorded",
		change: "none",
		cutAt: 1,
		recorded: [],
		replayed: [],
		differing: [],
	};
	it("reads a score from 0 to 1 and a reason, in text around the JSON", async () => {
		const verdict = await run(
			modelJudge(
				judging('Here: {"score": 0.5, "reason": "half of it"} done.'),
				RUBRIC,
			)(graded),
		);
		expect(verdict).toEqual({ score: 0.5, reason: "half of it" });
	});

	it("refuses a score of 7, a missing reason, and text with no JSON", async () => {
		for (const text of [
			'{"score": 7, "reason": "very good"}',
			'{"score": 1}',
			'{"score": 1, "reason": ""}',
			"it does what it did",
		]) {
			const error = await run(
				Effect.flip(modelJudge(judging(text), RUBRIC)(graded)),
			);
			expect(error).toMatchObject({ _tag: "Unreadable", who: "judge", text });
		}
	});
});

describe("evaluate on a guard", () => {
	const guarded = flow(
		"guarded",
		(_input) =>
			Effect.gen(function* () {
				yield* guard("limit", Effect.succeed(pause("over the limit")));
				return "paid";
			}),
		{
			version: "1",
			input: Schema.Struct({ amount: Schema.Number }),
			waits: { limit: { answer: "anyone", payload: Schema.Unknown } },
		},
	);
	const reworded = flow(
		"guarded",
		(_input) =>
			Effect.gen(function* () {
				yield* guard("limit", Effect.succeed(pause("over the new limit")));
				return "paid";
			}),
		{
			version: "1",
			input: Schema.Struct({ amount: Schema.Number }),
			waits: { limit: { answer: "anyone", payload: Schema.Unknown } },
		},
	);
	const recordGuarded = Effect.gen(function* () {
		const store = memoryStore({ clock: ticking() });
		const options = {
			store,
			id: "f:guarded-1",
			input: { amount: 500 },
			worker: "w1",
		};
		yield* Effect.exit(runFlow(guarded, options));
		yield* signal(store, guarded, "f:guarded-1", "limit", { pass: true });
		yield* runFlow(guarded, options);
		return yield* recordHistory(store, "f:guarded-1");
	});

	it("the person is asked the guard's wait with its kind and reason once the guard's reason left the recording", async () => {
		const history: History = await run(recordGuarded);
		const asked: Array<WaitAsked> = [];
		const result = await run(
			evaluate({
				case: "recorded",
				name: "guarded",
				history,
				flow: reworded,
				point: AFTER_START,
				change: "none",
				person: (wait) =>
					Effect.sync(() => {
						asked.push(wait);
						return { pass: true };
					}),
				judge: modelJudge(judging(), RUBRIC),
			}),
		);
		expect(asked).toEqual([
			{ name: "limit", kind: "guard", reason: "over the new limit" },
		]);
		expect(result.differing).toEqual([
			{ seq: 3, recorded: "step_completed", replayed: "step_completed" },
			{ seq: 4, recorded: "wait_started", replayed: "wait_started" },
		]);
	});

	it("a run forward ending in FlowFailed is an outcome, compared", async () => {
		const history: History = await run(recordGuarded);
		const result = await run(
			evaluate({
				case: "recorded",
				name: "guarded",
				history,
				flow: reworded,
				point: AFTER_START,
				change: "the person refuses",
				person: scriptedPerson({ limit: { pass: false, reason: "no" } }),
				judge: modelJudge(judging('{"score": 0, "reason": "refused"}'), RUBRIC),
			}),
		);
		expect(result.differing).toEqual([
			{ seq: 3, recorded: "step_completed", replayed: "step_completed" },
			{ seq: 4, recorded: "wait_started", replayed: "wait_started" },
			{ seq: 5, recorded: "wait_ended", replayed: "wait_ended" },
			{ seq: 6, recorded: "flow_completed", replayed: "guard_refused" },
			{ seq: 7, recorded: null, replayed: "flow_failed" },
		]);
		expect(result.score).toBe(0);
	});
});

describe("evaluate on a wait that takes only what came after it", () => {
	const waits = {
		note: { answer: "anyone" as const, payload: Schema.Unknown },
		go: { answer: "anyone" as const, payload: Schema.Unknown },
		approve: { answer: "anyone" as const, payload: Schema.Unknown },
	};

	it("a history whose fresh wait opened above a go no wait took, cut at that wait: the person's go lands above it and is taken, and the run forward ends with nothing differing", async () => {
		const id = "f:fresh-1";
		const fresh = flow(
			"fresh",
			() =>
				Effect.gen(function* () {
					yield* waitFor("note");
					return yield* waitFor("go", { fresh: true });
				}),
			{ version: "1", input: Schema.Null, waits },
		);
		const history: History = await run(
			Effect.gen(function* () {
				const store = memoryStore({ clock: ticking() });
				yield* startFlow(store, {
					flow: fresh,
					id,
					input: null,
				});
				yield* signal(store, fresh, id, "note", "hi");
				yield* signal(store, fresh, id, "go", "early");
				yield* Effect.exit(
					runFlow(fresh, { store, id, input: null, worker: "w1" }),
				);
				yield* signal(store, fresh, id, "go", "now");
				yield* runFlow(fresh, { store, id, input: null, worker: "w1" });
				return yield* recordHistory(store, id);
			}),
		);
		expect(
			history.facts.find(
				(fact) => fact.kind === "wait_started" && fact.payload.name === "go",
			)?.payload,
		).toMatchObject({ above: 2 });
		const result = await run(
			evaluate({
				case: "recorded",
				name: "fresh",
				history,
				flow: fresh,
				point: { name: "at-wait", after: "go" },
				change: "none",
				person: scriptedPerson({ go: "now" }),
				judge: modelJudge(judging(), RUBRIC),
			}),
		);
		expect(result.differing).toEqual([]);
	});

	it("a history recorded before a pause recorded above, its guard's above removed, run forward from its start with no change: nothing differs, the comparison leaving above out", async () => {
		const id = "f:paused-1";
		const paused = flow(
			"paused",
			() =>
				Effect.gen(function* () {
					yield* waitFor("note");
					yield* guard("approve", Effect.succeed(pause("ship it?")));
					return "shipped";
				}),
			{ version: "1", input: Schema.Null, waits },
		);
		const recorded: History = await run(
			Effect.gen(function* () {
				const store = memoryStore({ clock: ticking() });
				yield* startFlow(store, {
					flow: paused,
					id,
					input: null,
				});
				yield* signal(store, paused, id, "note", "hi");
				yield* Effect.exit(
					runFlow(paused, { store, id, input: null, worker: "w1" }),
				);
				yield* signal(store, paused, id, "approve", { pass: true });
				yield* runFlow(paused, { store, id, input: null, worker: "w1" });
				return yield* recordHistory(store, id);
			}),
		);
		expect(
			recorded.facts.find(
				(fact) =>
					fact.kind === "wait_started" && fact.payload.name === "approve",
			)?.payload,
		).toMatchObject({ above: 1 });
		const history: History = {
			...recorded,
			facts: recorded.facts.map((fact) => {
				const { above: _above, ...payload } = fact.payload;
				return { ...fact, payload };
			}),
		};
		const result = await run(
			evaluate({
				case: "recorded",
				name: "paused",
				history,
				flow: paused,
				point: AFTER_START,
				change: "none",
				person: scriptedPerson({ note: "hi", approve: { pass: true } }),
				judge: modelJudge(judging(), RUBRIC),
			}),
		);
		expect(result.differing).toEqual([]);
	});
});

describe("evaluate's seed", () => {
	const reading = (seen: Array<number>) =>
		flow(
			"reading",
			() =>
				step(
					"read",
					Effect.gen(function* () {
						const { store } = yield* FlowContext;
						const held = visible(yield* Effect.orDie(store.load("item-1")));
						seen.push(held.length);
						yield* stage({ entityId: "item-1", facts: [{ type: "noted" }] });
						return { result: held.length };
					}),
				),
			{ version: "1", input: Schema.Struct({}) },
		);

	it("a fact of another entity recorded after the cut is not seeded: the run forward does not see it", async () => {
		const recordedSeen: Array<number> = [];
		const history = await run(
			Effect.gen(function* () {
				const store = memoryStore({ clock: ticking() });
				yield* runFlow(reading(recordedSeen), {
					store,
					id: "f:reading-1",
					input: {},
					worker: "w1",
				});
				return yield* recordHistory(store, "f:reading-1");
			}),
		);
		expect(recordedSeen).toEqual([0]);
		expect(show(history.facts)).toEqual([
			"f:reading-1#1:flow_started",
			"f:reading-1#2:step_started",
			"f:reading-1#3:step_completed",
			"f:reading-1#4:flow_completed",
			"item-1#1:noted",
		]);
		const seen: Array<number> = [];
		const result = await run(
			evaluate({
				case: "recorded",
				name: "reading",
				history,
				flow: reading(seen),
				point: AFTER_START,
				change: "none",
				person: scriptedPerson({}),
				judge: modelJudge(judging(), RUBRIC),
			}),
		);
		expect(seen).toEqual([0]);
		expect(result.differing).toEqual([]);
	});

	const recorded = () =>
		run(
			Effect.gen(function* () {
				const store = memoryStore({ clock: ticking() });
				yield* runFlow(reading([]), {
					store,
					id: "f:reading-1",
					input: {},
					worker: "w1",
				});
				return yield* recordHistory(store, "f:reading-1");
			}),
		);
	const replayed = async (history: History) => {
		const seen: Array<number> = [];
		const result = await run(
			evaluate({
				case: "recorded",
				name: "reading",
				history,
				flow: reading(seen),
				point: AFTER_START,
				change: "none",
				person: scriptedPerson({}),
				judge: modelJudge(judging(), RUBRIC),
			}),
		);
		return { seen, differing: result.differing };
	};

	it("an entity fact a later step wrote, sharing the cut's instant, is not seeded: the cut is by the step's from, not by time", async () => {
		const history = await recorded();
		const cut = history.facts.find(
			(f) => f.entityId === history.id && f.seq === 1,
		)?.recordedAt;
		if (cut === undefined) throw new Error("no flow_started");
		const tied: History = {
			...history,
			facts: history.facts.map((f) =>
				f.entityId === "item-1" ? { ...f, recordedAt: cut } : f,
			),
		};
		expect(await replayed(tied)).toEqual({ seen: [0], differing: [] });
	});

	it("a history recorded before from (every from stripped) still cuts by time and replays with no difference", async () => {
		const history = await recorded();
		const before: History = {
			...history,
			facts: history.facts.map((f) => {
				const { from: _, ...payload } = f.payload;
				return { ...f, payload };
			}),
		};
		expect(before.facts.some((f) => Object.hasOwn(f.payload, "from"))).toBe(
			false,
		);
		expect(await replayed(before)).toEqual({ seen: [0], differing: [] });
	});
});

describe("credits read exact", () => {
	it("two steps after the cut costing 0.0001 and 0.00006925 give spend.recorded.credits 0.00016925", async () => {
		const twice = () =>
			scriptedModel(
				[
					{ text: "one", usage: { model: LITE, input: 400, output: 0 } },
					{ text: "two", usage: { model: LITE, input: 277, output: 0 } },
				],
				{ id: LITE },
			);
		const twoAsks = (model: Model) =>
			priced(
				offer(
					flow(
						"refund",
						() =>
							Effect.gen(function* () {
								yield* ask("first", model, { prompt: "p", tools: [] });
								return yield* ask("second", model, { prompt: "q", tools: [] });
							}),
						{ version: "1", input: Schema.Undefined },
					),
					[],
				),
				{ rates: TABLE },
			);
		const store = memoryStore({ clock: ticking() });
		await run(
			runFlow(twoAsks(twice()), {
				store,
				id: ID,
				input: undefined,
				worker: "w1",
			}),
		);
		const history = await run(recordHistory(store, ID));
		const result = await run(
			evaluate({
				case: "recorded",
				name: "tidy",
				history,
				flow: twoAsks(twice()),
				point: AFTER_START,
				change: "none",
				person: approving,
				judge: modelJudge(judging(), RUBRIC),
			}),
		);
		expect(0.0001 + 0.00006925).not.toBe(0.00016925);
		expect([
			result.spend.recorded.credits,
			result.spend.replayed.credits,
		]).toEqual([0.00016925, 0.00016925]);
	});
});

describe("evaluate on a flow started from a page", () => {
	it("a history recorded with from runs forward with the same cut", async () => {
		const PAGE = "f:page-1";
		const from = {
			page: "/orders/:id",
			entity: "o1",
			tools: ["refund", "nothere"],
		};
		const refund = tool({
			name: "refund",
			description: "Refund an order",
			input: Schema.Struct({ orderId: Schema.String }),
			run: () => Effect.succeed({ refunded: true }),
		});
		const pageFlow = (model: Model) =>
			offer(
				flow(
					"page",
					() =>
						Effect.gen(function* () {
							const { from } = yield* FlowContext;
							const prompt =
								from === undefined ? "help" : `${fromLine(from)}\n\nhelp`;
							const held = [lookup, refund];
							const one = yield* ask("one", model, { prompt, tools: held });
							const two = yield* ask("two", model, { prompt, tools: held });
							return { one, two };
						}),
					{ version: "1", input: Schema.Struct({}) },
				),
				[lookup, refund],
			);
		const store = memoryStore();
		await run(
			startFlow(store, {
				flow: pageFlow(scriptedModel([{ text: "a" }, { text: "b" }])),
				id: PAGE,
				input: {},
				from,
			}),
		);
		await run(
			runFlow(pageFlow(scriptedModel([{ text: "a" }, { text: "b" }])), {
				store,
				id: PAGE,
				input: {} as never,
				worker: "w1",
			}),
		);
		const history = await run(recordHistory(store, PAGE));
		const forward = scriptedModel([{ text: "b" }]);
		const result = await run(
			evaluate({
				case: "recorded",
				name: "page",
				history,
				flow: pageFlow(forward),
				point: { name: "after-one", after: "one" },
				change: "none",
				person: approving,
				judge: modelJudge(judging(), RUBRIC),
			}),
		);
		expect(forward.calls.map((call) => call.tools)).toEqual([
			[
				{ name: "refund", description: "Refund an order" },
				{
					name: "describe",
					description:
						"Gives one offered tool's full description and input schema, by its name.",
				},
			],
		]);
		expect(userText(forward.calls[0])).toBe(
			"The person is looking at /orders/:id, entity o1.\n\nhelp",
		);
		expect(result.differing).toEqual([]);
	});
});

describe("points, changes and verdicts", () => {
	const counted = () => {
		const runs: Array<string> = [];
		const counting = tool({
			name: "lookup",
			description: "Look an order up",
			input: Schema.Struct({ orderId: Schema.String }),
			run: ({ orderId }) =>
				Effect.sync(() => {
					runs.push(orderId);
					return { order: orderId, status: "shipped" };
				}),
		});
		return { runs, counting };
	};

	it("a point until a wait stops the run forward as the wait opens: the person is never asked, and both sides are compared to the stop", async () => {
		const history = await run(recordRefund());
		const asked: Array<WaitAsked> = [];
		const forward = choosing(PREVIEW);
		const result = await run(
			evaluate({
				case: "recorded",
				name: "refund",
				history,
				flow: refundFlow({ model: forward, rates: TABLE }),
				point: { name: "until-approval", until: "approval" },
				change: "none",
				person: (wait) =>
					Effect.sync(() => {
						asked.push(wait);
						return { approve: true };
					}),
				judge: modelJudge(judging(), RUBRIC),
			}),
		);
		expect(asked).toEqual([]);
		expect(forward.calls).toHaveLength(1);
		expect(result).toMatchObject({
			point: "until-approval",
			cutAt: 1,
			until: 6,
			verdict: "pass",
			differing: [],
		});
	});

	it("a point until a step stops the run forward once it completes: no step after it starts, no tool after it runs", async () => {
		const history = await run(recordRefund());
		const { runs, counting } = counted();
		const judge = judging();
		const result = await run(
			evaluate({
				case: "recorded",
				name: "refund",
				history,
				flow: offering(choosing(PREVIEW), [counting]),
				point: { name: "the-choice", until: "triage" },
				change: "none",
				person: approving,
				judge: modelJudge(judge, RUBRIC),
			}),
		);
		expect(runs).toEqual([]);
		expect(result).toMatchObject({ cutAt: 1, until: 3, differing: [] });
		expect(userText(judge.calls[0])).toContain('"kind":"step_completed"');
		expect(userText(judge.calls[0])).not.toContain('"step":"triage/lookup"');
	});

	it("a point resolves by name: a history recorded again with one more fact before the cut moves the cut's seq with it", () => {
		const fact = (
			seq: number,
			kind: string,
			payload: Record<string, unknown>,
		) => ({
			seq,
			kind,
			payload: { type: kind, ...payload },
			at: 0,
		});
		const once = [
			fact(1, "flow_started", { flow: "f" }),
			fact(2, "step_completed", { step: "triage" }),
			fact(3, "wait_started", { name: "approval", kind: "signal" }),
			fact(4, "flow_completed", {}),
		];
		const again = [
			fact(1, "flow_started", { flow: "f" }),
			fact(2, "step_completed", { step: "greet" }),
			fact(3, "step_completed", { step: "triage" }),
			fact(4, "wait_started", { name: "approval", kind: "signal" }),
			fact(5, "flow_completed", {}),
		];
		const point = { name: "p", after: "triage", until: "approval" };
		expect(resolvePoint("f", once, point)).toEqual({ cutAt: 2, until: 3 });
		expect(resolvePoint("f", again, point)).toEqual({ cutAt: 3, until: 4 });
		expect(resolvePoint("f", again, { name: "start" })).toEqual({ cutAt: 1 });
	});

	it("the verdict is the declared rule's: { differing: 0 } by default; a score floor; a rule of neither dies", async () => {
		expect(verdictBy({ differing: 0 }, 1, 0)).toBe("pass");
		expect(verdictBy({ differing: 0 }, 1, 1)).toBe("fail");
		expect(verdictBy({ score: 0.5 }, 0.4, 0)).toBe("fail");
		expect(verdictBy({ score: 0.5, differing: 6 }, 0.5, 6)).toBe("pass");
		const history = await run(recordRefund());
		const removed = (pass?: { score?: number; differing?: number }) =>
			run(
				evaluate({
					case: "recorded",
					name: "refund",
					history,
					flow: offering(choosing(PREVIEW), []),
					point: AFTER_START,
					change: "the tools removed",
					pass,
					person: approving,
					judge: modelJudge(judging(), RUBRIC),
				}),
			);
		expect((await removed()).verdict).toBe("fail");
		expect((await removed({ differing: 6 })).verdict).toBe("pass");
		await expect(removed({})).rejects.toThrow(
			"evaluate refund: the rule {} passes every run; next: give score, differing or both",
		);
	});

	it("evalCases: every cases/<case>.history.json by name and recorded, recorded once when absent and never again; a name not a case's or a file not a history dies naming it", async () => {
		const history = await run(recordRefund());
		const at = mkdtempSync(join(tmpdir(), "psytogen-cases-"));
		try {
			let recorded = 0;
			const record = () =>
				Effect.sync(() => {
					recorded += 1;
					return history;
				});
			const names = async () =>
				(await run(evalCases(at, record))).map((each) => each.name);
			expect(await names()).toEqual(["recorded"]);
			expect(
				readFileSync(join(at, "cases", "recorded.history.json"), "utf8"),
			).toBe(historyText(history));
			const late = join(at, "cases", "late-ship.history.json");
			writeFileSync(late, historyText(history));
			writeFileSync(join(at, "cases", "notes.md"), "not a case");
			expect(await names()).toEqual(["late-ship", "recorded"]);
			const odd = join(at, "cases", "Late_Ship.history.json");
			writeFileSync(odd, historyText(history));
			await expect(names()).rejects.toThrow(`eval: ${odd} is no case`);
			rmSync(odd);
			writeFileSync(late, "{}");
			await expect(names()).rejects.toThrow(
				`historyAt: ${late} is not a history (no id or no facts)`,
			);
			expect(readFileSync(late, "utf8")).toBe("{}");
			const started = history.facts.find(
				(fact) => fact.entityId === history.id && fact.kind === "flow_started",
			);
			writeFileSync(
				late,
				historyText({
					...history,
					facts: history.facts.map((fact) =>
						fact === started
							? { ...fact, payload: { ...fact.payload, flow: "other" } }
							: fact,
					),
				}),
			);
			await expect(names()).rejects.toThrow(
				`eval: ${late} is a history of the flow other, not ${String(started?.payload.flow)}, the eval's`,
			);
			expect(recorded).toBe(1);
		} finally {
			rmSync(at, { recursive: true, force: true });
		}
	});

	it("readEvalCases: recorded and every case's file, never a link, a directory or a cases that is no directory, the first such refused in one line naming it, the others still listed", () => {
		const at = mkdtempSync(join(tmpdir(), "psytogen-cases-"));
		try {
			const cases = join(at, "cases");
			expect(readEvalCases(at)).toEqual({ cases: ["recorded"], outcomes: [] });
			writeFileSync(cases, "");
			expect(readEvalCases(at)).toEqual({
				cases: ["recorded"],
				outcomes: [],
				refused: `eval: ${cases} is no directory of its own, as an eval's cases is; next: make it a directory holding each <case>.history.json`,
			});
			rmSync(cases);
			mkdirSync(cases);
			writeFileSync(join(cases, "late-ship.history.json"), "");
			writeFileSync(join(cases, "notes.md"), "");
			writeFileSync(join(cases, "late-ship.outcome.md"), "Shipped.\n");
			expect(readEvalCases(at)).toEqual({
				cases: ["late-ship", "recorded"],
				outcomes: ["late-ship"],
			});
			writeFileSync(join(cases, "lost.outcome.md"), "Found.\n");
			expect(readEvalCases(at)).toEqual({
				cases: ["late-ship", "recorded"],
				outcomes: ["late-ship"],
				refused: `eval: ${join(cases, "lost.outcome.md")} is the outcome of no case: no lost.history.json beside it; next: write the case's history there, or rename the outcome`,
			});
			rmSync(join(cases, "lost.outcome.md"));
			writeFileSync(join(cases, "late-ship.outcome.md"), " \n");
			expect(readEvalCases(at)).toEqual({
				cases: ["late-ship", "recorded"],
				outcomes: [],
				refused: `eval: ${join(cases, "late-ship.outcome.md")} is empty: an outcome says in plain words what the case's run must come to; next: write it, or remove the file`,
			});
			expect(readEvalCases(at, "m/evals/e").refused).toBe(
				"eval: m/evals/e/cases/late-ship.outcome.md is empty: an outcome says in plain words what the case's run must come to; next: write it, or remove the file",
			);
			writeFileSync(
				join(cases, "late-ship.outcome.md"),
				`${" ".repeat(10_000)}Shipped.\n`,
			);
			expect(readEvalCases(at).outcomes).toEqual(["late-ship"]);
			writeFileSync(join(cases, "late-ship.outcome.md"), "Shipped.\n");
			for (const odd of ["link.history.json", "dir.history.json"]) {
				if (odd.startsWith("link"))
					symlinkSync(join(cases, "late-ship.history.json"), join(cases, odd));
				else mkdirSync(join(cases, odd));
				expect(readEvalCases(at).cases).toEqual(["late-ship", "recorded"]);
				expect(readEvalCases(at).refused).toBe(
					`eval: ${join(cases, odd)} is no case: a case is a file of its own named <case>.history.json, <case> as ^[a-z][a-z0-9-]{0,63}$; next: rename it or move it out of cases/`,
				);
				rmSync(join(cases, odd), { recursive: true });
			}
		} finally {
			rmSync(at, { recursive: true, force: true });
		}
	});

	it("evalCells: each case at each point its history reaches under each change, in order, or the case, point and change the environment names; a point a case never reaches left out, a case with no history yet at every point; an unknown name or no none is one line", async () => {
		const history = await run(recordRefund());
		const short = {
			id: history.id,
			facts: history.facts.filter(
				(fact) => fact.entityId !== history.id || fact.seq === 1,
			),
		};
		const cases = [
			{ name: "early", history: short },
			{ name: "recorded", history },
		];
		const points = { a: {}, b: { until: "approval" } };
		const changes = { none: () => 0, other: () => 1 };
		const names = (planned: ReturnType<typeof evalCells>) =>
			planned.cells.map(
				(cell) => `${cell.case}/${cell.point.name}/${cell.change}`,
			);
		const all = evalCells("e", cases, points, changes, {});
		expect(names(all)).toEqual([
			"recorded/a/none",
			"recorded/a/other",
			"recorded/b/none",
			"recorded/b/other",
		]);
		expect(all.left).toEqual([
			{ case: "early", point: "a" },
			{ case: "early", point: "b" },
		]);
		const typo = { ...points, typo: { after: "aproval" } };
		const unrecorded = evalCells(
			"e",
			[{ name: "early", history: short }, { name: "recorded" }],
			typo,
			{ none: () => 0 },
			{},
		);
		expect(names(unrecorded)).toEqual([
			"recorded/a/none",
			"recorded/b/none",
			"recorded/typo/none",
		]);
		expect(unrecorded.left).toEqual([
			{ case: "early", point: "a" },
			{ case: "early", point: "b" },
			{ case: "early", point: "typo" },
		]);
		const one = evalCells("e", cases, points, changes, {
			PSYTOGEN_EVAL_CASE: "recorded",
			PSYTOGEN_EVAL_POINT: "b",
			PSYTOGEN_EVAL_CHANGE: "none",
		});
		expect(names(one)).toEqual(["recorded/b/none"]);
		expect(one.cells[0]?.point).toEqual({ name: "b", until: "approval" });
		expect(one.left).toEqual([]);
		expect(() =>
			evalCells("e", cases, points, changes, { PSYTOGEN_EVAL_CASE: "early" }),
		).toThrow(
			"eval e: nothing to run, the case early never reaching the point a, the case early never reaching the point b; next: name a case and a point it reaches",
		);
		expect(() =>
			evalCells(
				"e",
				cases,
				{ ...points, typo: { after: "aproval" } },
				changes,
				{},
			),
		).toThrow(
			"evaluate e: the point typo cuts after aproval, which the history lacks; its steps and waits: triage, triage/lookup, approval",
		);
		expect(
			names(
				evalCells(
					"e",
					cases,
					{ ...points, typo: { after: "aproval" } },
					changes,
					{ PSYTOGEN_EVAL_POINT: "b", PSYTOGEN_EVAL_CHANGE: "none" },
				),
			),
		).toEqual(["recorded/b/none"]);
		expect(() =>
			evalCells("e", cases, points, changes, { PSYTOGEN_EVAL_CASE: "late" }),
		).toThrow(
			"eval e has no case late: no cases/late.history.json; its cases: early, recorded",
		);
		expect(() =>
			evalCells("e", cases, points, changes, { PSYTOGEN_EVAL_POINT: "c" }),
		).toThrow("eval e has no point c; its points: a, b");
		expect(() =>
			evalCells("e", cases, points, changes, { PSYTOGEN_EVAL_CHANGE: "x" }),
		).toThrow("eval e has no change x; its changes: none, other");
		expect(() => evalCells("e", cases, points, { other: () => 1 }, {})).toThrow(
			"eval e: its changes lack none, the flow as recorded; next: add none",
		);
	});

	it("listedCells: the cells evalCells lists of the cases' files, recorded's history absent until its first run; a refused listing or what evalCells throws is one line", async () => {
		const history = await run(recordRefund());
		const at = mkdtempSync(join(tmpdir(), "psytogen-listed-"));
		try {
			const cases = join(at, "cases");
			mkdirSync(cases);
			writeFileSync(
				join(cases, "early.history.json"),
				historyText({
					id: history.id,
					facts: history.facts.filter(
						(fact) => fact.entityId !== history.id || fact.seq === 1,
					),
				}),
			);
			const points = { a: {}, b: { until: "approval" } };
			const names = (listed: ReturnType<typeof listedCells>) =>
				"cells" in listed
					? listed.cells.map((c) => `${c.case}/${c.point}/${c.change}`)
					: listed.refused;
			expect(names(listedCells(at, "e", points, ["none"]))).toEqual([
				"recorded/a/none",
				"recorded/b/none",
			]);
			writeFileSync(join(cases, "recorded.history.json"), historyText(history));
			const start = history.facts.find(
				(fact) => fact.entityId === history.id && fact.seq === 1,
			);
			writeFileSync(
				join(cases, "failed.history.json"),
				historyText({
					id: history.id,
					facts: [
						...(start === undefined
							? []
							: [
									{
										...start,
										payload: {
											...start.payload,
											snapshot: {
												passed: [
													{
														kind: "step_completed",
														at: 1,
														payload: { type: "step_completed", step: "z" },
													},
												],
											},
										},
									},
									{
										...start,
										seq: 2,
										kind: "flow_failed",
										payload: { type: "flow_failed", error: "declined" },
									},
								]),
					],
				}),
			);
			writeFileSync(join(cases, "failed.outcome.md"), "Refunded once.\n");
			const listed = listedCells(at, "e", points, ["none", "other"]);
			expect(listed).toMatchObject({
				cells: [
					{ case: "failed", point: "a", change: "none" },
					{ case: "failed", point: "a", change: "other" },
					{ case: "recorded", point: "a", change: "none" },
					{ case: "recorded", point: "a", change: "other" },
					{ case: "recorded", point: "b", until: "approval", change: "none" },
					{ case: "recorded", point: "b", until: "approval", change: "other" },
				],
				left: [
					{ case: "early", point: "a" },
					{ case: "early", point: "b" },
					{ case: "failed", point: "b" },
				],
				cuts: [
					{ case: "failed", point: "a", cutAt: 1 },
					{ case: "recorded", point: "a", cutAt: 1 },
					{ case: "recorded", point: "b", cutAt: 1 },
				],
			});
			const heads = "cases" in listed ? listed.cases : [];
			expect(heads.map((k) => [k.name, k.outcome, k.history?.state])).toEqual([
				["early", false, "open"],
				["failed", true, "failed"],
				["recorded", false, "completed"],
			]);
			expect(heads[1]?.history).toMatchObject({
				id: history.id,
				count: 2,
				last: { seq: 2, kind: "flow_failed" },
			});
			expect(heads[1]?.history?.bytes).toBe(
				statSync(join(cases, "failed.history.json")).size,
			);
			writeFileSync(
				join(cases, "parked.history.json"),
				historyText({
					id: history.id,
					facts:
						start === undefined
							? []
							: [
									start,
									{
										...start,
										seq: 2,
										kind: "wait_started",
										payload: { type: "wait_started", name: "approval" },
									},
									{
										...start,
										seq: 3,
										kind: "step_started",
										payload: { type: "step_started", step: "refund" },
									},
								],
				}),
			);
			const parked = listedCells(at, "e", points, ["none"]);
			expect(
				"cases" in parked
					? parked.cases.find((k) => k.name === "parked")?.history?.state
					: parked.refused,
			).toBe("waiting");
			rmSync(join(cases, "parked.history.json"));
			expect(caseOutcome(at, "failed")).toBe("Refunded once.");
			rmSync(join(cases, "failed.history.json"));
			rmSync(join(cases, "failed.outcome.md"));
			expect(names(listedCells(at, "e", points, ["other"]))).toBe(
				"eval e: its changes lack none, the flow as recorded; next: add none",
			);
			writeFileSync(join(cases, "lost.outcome.md"), "Found.\n");
			expect(names(listedCells(at, "e", points, ["none"]))).toBe(
				readEvalCases(at).refused,
			);
		} finally {
			rmSync(at, { recursive: true, force: true });
		}
	});

	it("writeResults keeps declared order, rewrites only the entries run, drops undeclared names, and writes the same bytes twice", async () => {
		const path = join(scratch(), "merge", "e.json");
		const entry = (point: string, change: string, score: number) => ({
			case: "c",
			point,
			change,
			cutAt: 1,
			verdict: "pass" as const,
			score,
			reason: "r",
			spend: NOTHING,
			differing: [],
			replayed: [
				{ seq: 2, kind: "step_started", payload: { worker: "w" }, at: 1 },
			],
		});
		const names = {
			eval: "e",
			flow: "f",
			cases: ["c"],
			points: ["a", "b"],
			changes: ["none", "other"],
		};
		await run(
			writeResults(path, names, [
				entry("b", "other", 1),
				entry("a", "none", 1),
				entry("z", "none", 1),
			]),
		);
		const first = readFileSync(path, "utf8");
		expect(
			(
				JSON.parse(first) as {
					results: Array<{ point: string; change: string }>;
				}
			).results.map((r) => `${r.point}/${r.change}`),
		).toEqual(["a/none", "b/other"]);
		await run(writeResults(path, names, [entry("a", "none", 1)]));
		expect(readFileSync(path, "utf8")).toBe(first);
		await run(writeResults(path, names, [entry("a", "other", 0)]));
		const third = JSON.parse(readFileSync(path, "utf8")) as {
			results: Array<{ point: string; change: string; score: number }>;
		};
		expect(
			third.results.map((r) => `${r.point}/${r.change}/${r.score}`),
		).toEqual(["a/none/1", "a/other/0", "b/other/1"]);
		expect(readFileSync(path, "utf8")).not.toMatch(/recordedAt|"at"|worker/);
	});
	it("writeResults writes a temporary file beside the result and renames it over it: a failure writing it, or between the write and the rename, leaves the old result whole and no other file; a link left at its temporary name is never written through", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-whole-"));
		try {
			const path = join(dir, "e.json");
			const names = {
				eval: "e",
				flow: "f",
				cases: ["c"],
				points: ["a"],
				changes: ["none"],
			};
			const entry = (score: number) => ({
				case: "c",
				point: "a",
				change: "none",
				cutAt: 1,
				verdict: "pass" as const,
				score,
				reason: "r",
				spend: NOTHING,
				differing: [],
			});
			await run(writeResults(path, names, [entry(1)]));
			const old = readFileSync(path, "utf8");
			for (const on of ["write", "rename"] as const) {
				fault.path = path;
				fault.on = on;
				try {
					const exit = await Effect.runPromise(
						Effect.exit(writeResults(path, names, [entry(0)])),
					);
					expect(Exit.isFailure(exit)).toBe(true);
				} finally {
					fault.on = undefined;
				}
				expect(readFileSync(path, "utf8")).toBe(old);
				expect(readdirSync(dir)).toEqual(["e.json"]);
			}
			await run(writeResults(path, names, [entry(0)]));
			expect(readFileSync(path, "utf8")).toBe(
				old.replace('"score": 1', '"score": 0'),
			);
			expect(readdirSync(dir)).toEqual(["e.json"]);
			const outside = join(dir, "outside.txt");
			writeFileSync(outside, "outside");
			symlinkSync(outside, `${path}.${process.pid}.tmp`);
			await run(writeResults(path, names, [entry(1)]));
			expect(readFileSync(outside, "utf8")).toBe("outside");
			expect(readFileSync(path, "utf8")).toBe(old);
			expect(readdirSync(dir).sort()).toEqual(["e.json", "outside.txt"]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("a cell against the committed result", () => {
	const result = (
		point: string,
		change: string,
		verdict: "pass" | "fail",
	): EvalResult => ({
		case: "recorded",
		point,
		change,
		cutAt: 1,
		verdict,
		score: 1,
		reason: "r",
		spend: NOTHING,
		differing:
			verdict === "pass"
				? []
				: [{ seq: 4, recorded: "wait_started", replayed: "flow_completed" }],
	});

	it("agreement: the committed entry's verdict agrees, pass with none committed agrees, anything else one line naming the difference and the accept; an entry for a point no longer declared compares with nothing", () => {
		const committed = [
			result("a", "none", "fail"),
			result("gone", "none", "pass"),
		];
		expect(
			agreement("Order.ship", result("a", "none", "fail"), committed),
		).toBe(undefined);
		expect(
			agreement("Order.ship", result("b", "none", "pass"), committed),
		).toBe(undefined);
		expect(
			agreement("Order.ship", result("a", "none", "pass"), committed),
		).toBe(
			"Order.ship/recorded:a under none: pass, committed fail; differing none; accept it with psytogen eval Order.ship/recorded:a --change none --accept",
		);
		expect(agreement("Order.ship", result("b", "x", "fail"), committed)).toBe(
			"Order.ship/recorded:b under x: fail, nothing committed; differing 1: seq 4 wait_started → flow_completed; accept it with psytogen eval Order.ship/recorded:b --change x --accept",
		);
	});

	it("readEvalResults reads the mapper's evals fixture: each result as writeResults writes it, a failing one's differing with a missing side null; no file null; one that does not parse unreadable", () => {
		const root = fileURLToPath(
			new URL("../../mapper/fixtures/evals/", import.meta.url),
		);
		const dir = "backend/src/modules/Order/evals";
		const fulfil = readEvalResults(root, `${dir}/fulfil/fulfil.json`);
		if (typeof fulfil !== "object" || fulfil === null)
			throw new Error("no result");
		expect(fulfil.file).toBe(`${dir}/fulfil/fulfil.json`);
		expect(fulfil.flow).toBe("Order.fulfil");
		expect(
			fulfil.results.map((r) => [r.point, r.change, r.verdict, r.until]),
		).toEqual([
			["after-start", "none", "pass", undefined],
			["after-start", "pause-2ms", "pass", undefined],
			["until-pause", "none", "pass", 4],
			["until-pause", "pause-2ms", "pass", 4],
		]);
		const ship = readEvalResults(root, `${dir}/ship/ship.json`);
		if (typeof ship !== "object" || ship === null) throw new Error("no result");
		expect(ship.results[1]?.verdict).toBe("fail");
		expect(ship.results[1]?.differing.at(-1)).toEqual({
			seq: 6,
			recorded: "step_completed",
			replayed: null,
		});
		expect(readEvalResults(root, `${dir}/never/never.json`)).toBeNull();
		expect(readEvalResults(root, `${dir}/broken/broken.json`)).toBe(
			"unreadable",
		);
	});

	it("committedResults: the file's entries for this eval; none when the file is absent; one line naming it when it is not JSON", () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-committed-"));
		try {
			const path = join(dir, "ship.json");
			expect(committedResults(path, "ship")).toEqual([]);
			writeFileSync(path, "{");
			expect(() => committedResults(path, "ship")).toThrow(
				`${path} is not a committed result of the eval ship, each entry naming its case, point and change and holding its spend; next: restore it from version control, or remove it, run the eval and accept again`,
			);
			const entries = [result("a", "none", "pass")];
			writeFileSync(
				path,
				JSON.stringify({ eval: "ship", flow: "Order.ship", results: entries }),
			);
			expect(committedResults(path, "ship")).toEqual(entries);
			const { case: _, ...older } = result("a", "none", "pass");
			const { spend: __, ...counted } = result("a", "none", "pass");
			for (const entry of [
				older,
				{ ...counted, credits: { recorded: 0, replayed: 0 } },
			]) {
				writeFileSync(
					path,
					JSON.stringify({
						eval: "ship",
						flow: "Order.ship",
						results: [entry],
					}),
				);
				expect(() => committedResults(path, "ship")).toThrow(
					`${path} is not a committed result of the eval ship, each entry naming its case, point and change and holding its spend; next: restore it from version control, or remove it, run the eval and accept again`,
				);
			}
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it("a committed entry keeps its cell's person where it was accepted with one: read and written after its reason; an entry without one read as before; one that is no person unreadable", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-committed-"));
		try {
			const path = join(dir, "ship.json");
			const names = {
				eval: "ship",
				flow: "Order.ship",
				cases: ["recorded"],
				points: ["a", "b"],
				changes: ["none"],
			};
			const blind = { model: true, sight: "blind" } as const;
			await Effect.runPromise(
				writeResults(path, names, [
					{ ...result("a", "none", "pass"), person: blind },
					result("b", "none", "pass"),
				]),
			);
			const text = readFileSync(path, "utf8");
			expect(text).toContain(
				'"reason": "r",\n\t\t\t"person": {\n\t\t\t\t"model": true,\n\t\t\t\t"sight": "blind"\n\t\t\t},\n\t\t\t"spend"',
			);
			const read = readEvalResults(dir, "ship.json");
			if (read === null || read === "unreadable") throw new Error("unread");
			expect(read.results.map((r) => r.person)).toEqual([blind, undefined]);
			expect(Object.keys(read.results[1] ?? {})).not.toContain("person");
			writeFileSync(path, text.replace('"sight": "blind"', '"sight": "half"'));
			expect(readEvalResults(dir, "ship.json")).toBe("unreadable");
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it("committedResults reads a result by the rule the map reads it by: a result with a key outside the form, a file not of the form, or another eval's, refused in one line naming it, and writeResults writes nothing over it", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-committed-"));
		try {
			const path = join(dir, "ship.json");
			const lax = `${JSON.stringify({ eval: "ship", flow: "Order.ship", results: [{ point: "a", change: "none", verdict: "fail" }] })}\n`;
			writeFileSync(
				path,
				JSON.stringify({
					eval: "ship",
					flow: "Order.ship",
					results: [{ ...result("a", "none", "pass"), replayed: [] }],
				}),
			);
			expect(readEvalResults(dir, "ship.json")).toBe("unreadable");
			writeFileSync(path, lax);
			expect(readEvalResults(dir, "ship.json")).toBe("unreadable");
			expect(() => committedResults(path, "ship")).toThrow(path);
			const names = {
				eval: "ship",
				flow: "Order.ship",
				cases: ["recorded"],
				points: ["a"],
				changes: ["none"],
			};
			const exit = await Effect.runPromise(
				Effect.exit(writeResults(path, names, [result("a", "none", "pass")])),
			);
			expect(Exit.isFailure(exit)).toBe(true);
			expect(readFileSync(path, "utf8")).toBe(lax);
			writeFileSync(
				path,
				JSON.stringify({
					eval: "ship",
					flow: "Order.ship",
					results: [result("a", "none", "pass")],
				}),
			);
			expect(() => committedResults(path, "pack")).toThrow(path);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it("reportRun writes the cells planned, each case's point left out, whether the run was accepted and whether each cell agrees, every cell agreeing once accepted", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-report-"));
		try {
			const path = join(dir, "report.json");
			const committed = [result("a", "none", "fail")];
			const ran = [result("a", "none", "pass"), result("b", "none", "pass")];
			const planned = {
				cells: ran.map((r) => ({
					case: r.case,
					history: { id: "f", facts: [] },
					point: { name: r.point },
					change: r.change,
				})),
				left: [{ case: "early", point: "a" }],
				cuts: [],
			};
			await Effect.runPromise(
				reportRun(path, planned, ran, { committed, accepted: false }),
			);
			expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({
				cells: 2,
				left: [{ case: "early", point: "a" }],
				accepted: false,
				results: [
					{
						case: "recorded",
						point: "a",
						change: "none",
						verdict: "pass",
						agrees: false,
					},
					{
						case: "recorded",
						point: "b",
						change: "none",
						verdict: "pass",
						agrees: true,
					},
				],
			});
			await Effect.runPromise(
				reportRun(path, planned, ran, { committed, accepted: true }),
			);
			const accepted = JSON.parse(readFileSync(path, "utf8"));
			expect(accepted.accepted).toBe(true);
			expect(
				accepted.results.map((r: { agrees: boolean }) => r.agrees),
			).toEqual([true, true]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	describe("handed no record or path", () => {
		afterEach(() => {
			vi.unstubAllEnvs();
		});

		it("the eval functions read the protocol from the environment at each call", async () => {
			const dir = mkdtempSync(join(tmpdir(), "psytogen-protocol-"));
			try {
				const points = { a: {}, b: {} };
				const changes = { none: () => 0, other: () => 1 };
				const fact = (seq: number, kind: string) => ({
					entityId: "f",
					seq,
					kind,
					payload: { type: kind },
					recordedAt: new Date(0),
					version: 1,
				});
				const cases = [
					{
						name: "recorded",
						history: {
							id: "f",
							facts: [fact(1, "flow_started"), fact(2, "flow_completed")],
						},
					},
				];
				const path = join(dir, "report.json");
				for (const name of ["CASE", "POINT", "CHANGE", "ACCEPT"]) {
					vi.stubEnv(`PSYTOGEN_EVAL_${name}`, "");
				}
				expect(evalCells("e", cases, points, changes).cells).toHaveLength(4);
				expect(acceptRequested()).toBe(false);
				vi.stubEnv("PSYTOGEN_EVAL_POINT", "b");
				vi.stubEnv("PSYTOGEN_EVAL_CHANGE", "other");
				vi.stubEnv("PSYTOGEN_EVAL_ACCEPT", "1");
				vi.stubEnv("PSYTOGEN_EVAL_RUNS", "runs");
				vi.stubEnv("PSYTOGEN_EVAL_REPORT", path);
				const planned = evalCells("e", cases, points, changes);
				expect(
					planned.cells.map(({ case: name, point, change }) => ({
						case: name,
						point,
						change,
					})),
				).toEqual([
					{ case: "recorded", point: { name: "b" }, change: "other" },
				]);
				expect(acceptRequested()).toBe(true);
				expect(evalRunsDir()).toBe(join(process.cwd(), "runs"));
				await Effect.runPromise(
					reportRun(planned, [result("b", "other", "pass")], {
						committed: [],
						accepted: true,
					}),
				);
				expect(JSON.parse(readFileSync(path, "utf8")).cells).toBe(1);
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		});
	});
});

describe("evaluate on a conversation", () => {
	const MESSAGES = ["one", "two", "three"];
	const talk = () =>
		conversationFlow({
			reply: (turn, message) =>
				Effect.succeed({ result: `${turn}:${String(message)}` }),
		});

	it("a flow waiting for one name three times, cut after its start and after each of its first two replies, runs forward to a pass, the recorded person answering each wait with its recorded message and the eval's person never asked", async () => {
		const id = "f:talk";
		const history = await run(
			Effect.gen(function* () {
				const store = memoryStore();
				yield* startFlow(store, {
					flow: talk(),
					id,
					input: null,
				});
				for (const message of MESSAGES) {
					yield* signal(store, talk(), id, "note", message);
				}
				yield* runFlow(talk(), { store, id, input: null, worker: "rec" });
				return yield* recordHistory(store, id);
			}),
		);
		const asked: Array<string> = [];
		for (const point of [
			{ name: "after-start" },
			{ name: "after-reply-1", after: "reply-1" },
			{ name: "after-reply-2", after: "reply-2" },
		]) {
			const result = await run(
				evaluate({
					case: "recorded",
					name: "talk",
					history,
					flow: talk(),
					point,
					change: "none",
					person: (wait, journal) => {
						const taken = journal.filter(
							(fact) =>
								fact.kind === "wait_ended" && fact.payload.name === wait.name,
						).length;
						asked.push(`${point.name} ${taken}`);
						return Effect.succeed(MESSAGES[taken]);
					},
					judge: () => Effect.succeed({ score: 1, reason: "the same replies" }),
				}),
			);
			expect(result, point.name).toMatchObject({
				verdict: "pass",
				differing: [],
			});
		}
		expect(asked).toEqual([]);
	});
});

describe("evaluate across a crash", () => {
	const K_ID = "Ev.k:k";
	const K_INPUT = { id: "k" };
	const DIED = new Error("the process died inside b");
	const MISFIT_COST = {
		model: "m",
		reason: "the one model given",
		answered: "m",
		input: 1,
		output: 1,
	};

	const kFlow = ({
		b = Effect.succeed({ result: 2 }),
		attempts,
		cPlus = 0,
	}: {
		readonly b?: Effect.Effect<StepAnswer<number>, Error>;
		readonly attempts?: number;
		readonly cPlus?: number;
	} = {}) =>
		flow(
			"Ev.k",
			(input) =>
				Effect.gen(function* () {
					const a = yield* step("a", Effect.succeed({ result: 1 }));
					const made =
						attempts === undefined
							? yield* step("b", b)
							: yield* step("b", b, { attempts });
					const answer = yield* waitFor<{ readonly n: number }>("answer");
					const c = yield* step(
						"c",
						Effect.succeed({ result: answer.n + cPlus }),
					);
					return { a, b: made, c, id: input.id };
				}),
			{
				version: "1",
				input: Schema.Struct({ id: Schema.String }),
				waits: {
					answer: { answer: "anyone", payload: Schema.Unknown },
					retry: { answer: "anyone" },
				},
			},
		);

	const byCount = (
		count: { n: number },
		ways: ReadonlyArray<"fail" | "die">,
	): Effect.Effect<StepAnswer<number>, Error> =>
		Effect.suspend(() => {
			count.n += 1;
			const way = ways[count.n - 1];
			if (way === "fail") return Effect.fail(new Error("flaky"));
			if (way === "die") return Effect.die(DIED);
			return Effect.succeed({ result: 2 });
		});

	const runK = (
		store: Store,
		definition: ReturnType<typeof kFlow>,
		worker: string,
		interval?: number,
	) =>
		Effect.exit(
			runFlow(definition, {
				store,
				id: K_ID,
				input: K_INPUT,
				worker,
				interval,
			}),
		);

	const finish = (
		store: Store,
		definition: ReturnType<typeof kFlow>,
		interval?: number,
	) =>
		Effect.gen(function* () {
			yield* runK(store, definition, "w1", interval);
			yield* signal(store, definition, K_ID, "answer", { n: 3 });
			yield* runFlow(definition, {
				store,
				id: K_ID,
				input: K_INPUT,
				worker: "w1",
				interval,
			});
			return yield* recordHistory(store, K_ID);
		});

	const lines = (history: History) =>
		history.facts
			.filter((fact) => fact.entityId === history.id)
			.map((fact) =>
				[
					fact.seq,
					fact.kind,
					fact.payload.step ?? fact.payload.name,
					fact.payload.worker,
				]
					.filter((part) => part !== undefined)
					.join(" "),
			);

	const differingOf = async (
		history: History,
		definition: Flow<{ readonly id: string }, unknown, unknown>,
		change = "none",
	) =>
		(
			await run(
				evaluate({
					case: "recorded",
					name: "k",
					history,
					flow: definition,
					point: AFTER_START,
					change,
					person: scriptedPerson({ answer: { n: 3 } }),
					judge: () =>
						Effect.succeed({ score: 1, reason: "by the differing facts" }),
				}),
			)
		).differing;

	const recordK1 = () =>
		run(
			Effect.gen(function* () {
				const store = memoryStore();
				yield* startFlow(store, {
					flow: kFlow(),
					id: K_ID,
					input: K_INPUT,
				});
				yield* runK(store, kFlow({ b: Effect.die(DIED) }), "w0");
				return yield* finish(store, kFlow());
			}),
		);

	const recordFailed = (runs: 1 | 5, misfit = false) =>
		run(
			Effect.gen(function* () {
				const store = memoryStore();
				const count = { n: 0 };
				const failing = kFlow({
					b: byCount(
						count,
						Array.from({ length: runs }, () => "fail" as const),
					),
				});
				yield* startFlow(store, {
					flow: kFlow(),
					id: K_ID,
					input: K_INPUT,
				});
				for (let ran = 1; ran <= runs; ran++) {
					yield* runK(store, failing, "w0");
					const error = "flaky";
					const inbox = yield* store.load(inboxOf(K_ID));
					yield* store.append([
						{
							entityId: K_ID,
							facts: [
								...(misfit
									? [{ type: "answer_misfit", step: "b", cost: MISFIT_COST }]
									: []),
								{ type: "run_failed", worker: "w0", error },
								...(ran === 5
									? [
											{
												type: "flow_held",
												reason: "failures",
												failures: 5,
												error,
												inbox: inbox.reduce(
													(max, fact) => Math.max(max, fact.seq),
													0,
												),
												worker: "w0",
											},
										]
									: []),
							],
						},
					]);
				}
				if (runs === 5) yield* signal(store, kFlow(), K_ID, "retry", {});
				return yield* finish(store, kFlow());
			}),
		);

	const AFTER_B = (at: number) => [
		`${at} step_completed b w1`,
		`${at + 1} wait_started answer w1`,
		`${at + 2} wait_ended answer w1`,
		`${at + 3} step_started c w1`,
		`${at + 4} step_completed c w1`,
		`${at + 5} flow_completed w1`,
	];

	it("a run killed inside a step and resumed: nothing differs under none", async () => {
		const history = await recordK1();
		expect(lines(history)).toEqual([
			"1 flow_started",
			"2 step_started a w0",
			"3 step_completed a w0",
			"4 step_started b w0",
			"5 step_started b w1",
			...AFTER_B(6),
		]);
		expect(await differingOf(history, kFlow())).toEqual([]);
	});

	it("a failed run (its run_failed): nothing differs under none", async () => {
		const history = await recordFailed(1);
		expect(lines(history)).toEqual([
			"1 flow_started",
			"2 step_started a w0",
			"3 step_completed a w0",
			"4 step_started b w0",
			"5 run_failed w0",
			"6 step_started b w1",
			...AFTER_B(7),
		]);
		expect(await differingOf(history, kFlow())).toEqual([]);
	});

	it("a failed run that left an answer_misfit, as an ask's misfit leaves it: nothing differs under none", async () => {
		const history = await recordFailed(1, true);
		expect(lines(history).slice(3, 7)).toEqual([
			"4 step_started b w0",
			"5 answer_misfit b",
			"6 run_failed w0",
			"7 step_started b w1",
		]);
		expect(await differingOf(history, kFlow())).toEqual([]);
	});

	it("a failure its run ended of after all, recorded by the step beside it: nothing differs under none", async () => {
		const two = (failing: boolean) => {
			let ran = failing ? 0 : 1;
			return flow(
				"Ev.k",
				() =>
					Effect.gen(function* () {
						const [b] = yield* Effect.all(
							[
								Effect.result(
									step(
										"b",
										Effect.suspend(() =>
											++ran === 1
												? Effect.andThen(Effect.sleep(1), Effect.fail("busy"))
												: Effect.as(Effect.sleep(20), { result: 2 }),
										),
									),
								),
								step("beside", Effect.as(Effect.sleep(5), { result: 1 })),
							],
							{ concurrency: 2 },
						);
						return b._tag === "Failure"
							? yield* Effect.fail(b.failure)
							: b.success;
					}),
				{ version: "1", input: Schema.Struct({ id: Schema.String }) },
			);
		};
		const store = memoryStore();
		const recording = two(true);
		const once = runFlow(recording, {
			store,
			id: K_ID,
			input: K_INPUT,
			worker: "w0",
		});
		await run(Effect.exit(once));
		await run(once);
		const history = await run(recordHistory(store, K_ID));
		expect(lines(history)).toEqual([
			"1 flow_started",
			"2 step_started b w0",
			"3 step_started beside w0",
			"4 step_failed b",
			"5 step_completed beside w0",
			"6 run_failed b w0",
			"7 step_started b w0",
			"8 step_completed b w0",
			"9 flow_completed w0",
		]);
		expect(await differingOf(history, two(false))).toEqual([]);
	});

	it("five failed runs, flow_held, retry, flow_resumed: nothing differs under none", async () => {
		const history = await recordFailed(5);
		expect(lines(history)).toEqual([
			"1 flow_started",
			"2 step_started a w0",
			"3 step_completed a w0",
			"4 step_started b w0",
			"5 run_failed w0",
			"6 step_started b w0",
			"7 run_failed w0",
			"8 step_started b w0",
			"9 run_failed w0",
			"10 step_started b w0",
			"11 run_failed w0",
			"12 step_started b w0",
			"13 run_failed w0",
			"14 flow_held w0",
			"15 flow_resumed w1",
			"16 step_started b w1",
			...AFTER_B(17),
		]);
		expect(await differingOf(history, kFlow())).toEqual([]);
	});

	it("the history of a run killed inside a step, under a change to a later step's result: exactly that step's step_completed and flow_completed, at their recorded seqs", async () => {
		const history = await recordK1();
		expect(await differingOf(history, kFlow({ cPlus: 1 }), "c-plus")).toEqual([
			{ seq: 10, recorded: "step_completed", replayed: "step_completed" },
			{ seq: 11, recorded: "flow_completed", replayed: "flow_completed" },
		]);
	});

	it("a history that ends inside a step (killed, never resumed) keeps its last step_started compared", async () => {
		const history = await run(
			Effect.gen(function* () {
				const store = memoryStore();
				yield* startFlow(store, {
					flow: kFlow(),
					id: K_ID,
					input: K_INPUT,
				});
				yield* runK(store, kFlow({ b: Effect.die(DIED) }), "w0");
				return yield* recordHistory(store, K_ID);
			}),
		);
		expect(lines(history)).toEqual([
			"1 flow_started",
			"2 step_started a w0",
			"3 step_completed a w0",
			"4 step_started b w0",
		]);
		expect(await differingOf(history, kFlow())).toEqual([
			{ seq: 5, recorded: null, replayed: "step_completed" },
			{ seq: 6, recorded: null, replayed: "wait_started" },
			{ seq: 7, recorded: null, replayed: "wait_ended" },
			{ seq: 8, recorded: null, replayed: "step_started" },
			{ seq: 9, recorded: null, replayed: "step_completed" },
			{ seq: 10, recorded: null, replayed: "flow_completed" },
		]);
	});

	it("a step's step_attempted (a failed attempt, no crash) is still compared", async () => {
		const attFlow = ({ okAtOnce = false } = {}) => {
			let tries = 0;
			return flow(
				"Ev.att",
				(input) =>
					Effect.gen(function* () {
						const got = yield* step(
							"fetch",
							Effect.suspend(() => {
								tries += 1;
								return !okAtOnce && tries === 1
									? Effect.fail(new Error("flaky"))
									: Effect.succeed({ result: tries });
							}),
							{ attempts: 3 },
						);
						const done = yield* step("done", Effect.succeed({ result: got }));
						return { done, id: input.id };
					}),
				{ version: "1", input: Schema.Struct({ id: Schema.String }) },
			);
		};
		const id = "Ev.att:c3";
		const history = await run(
			Effect.gen(function* () {
				const store = memoryStore();
				const input = { id: "c3" };
				yield* startFlow(store, { flow: attFlow(), id, input });
				yield* runFlow(attFlow(), { store, id, input, worker: "w1" });
				return yield* recordHistory(store, id);
			}),
		);
		expect(lines(history)).toEqual([
			"1 flow_started",
			"2 step_started fetch w1",
			"3 step_attempted fetch",
			"4 step_completed fetch w1",
			"5 step_started done w1",
			"6 step_completed done w1",
			"7 flow_completed w1",
		]);
		expect(await differingOf(history, attFlow())).toEqual([]);
		expect(
			await differingOf(history, attFlow({ okAtOnce: true }), "ok-at-once"),
		).toEqual([
			{ seq: 3, recorded: "step_attempted", replayed: "step_completed" },
			{ seq: 4, recorded: "step_completed", replayed: "step_started" },
			{ seq: 5, recorded: "step_started", replayed: "step_completed" },
			{ seq: 6, recorded: "step_completed", replayed: "flow_completed" },
			{ seq: 7, recorded: "flow_completed", replayed: null },
		]);
	});

	const ATTEMPTED = (first: string) => [
		"1 flow_started",
		`2 step_started a ${first}`,
		`3 step_completed a ${first}`,
		`4 step_started b ${first}`,
		"5 step_attempted b",
		"6 step_started b w1",
		...AFTER_B(7),
	];

	it("a step killed after an attempt it had failed, resumed by another run: nothing differs under none", async () => {
		const history = await run(
			Effect.gen(function* () {
				const store = memoryStore();
				const count = { n: 0 };
				const counted = () =>
					kFlow({ b: byCount(count, ["fail", "die"]), attempts: 3 });
				yield* startFlow(store, {
					flow: counted(),
					id: K_ID,
					input: K_INPUT,
				});
				yield* runK(store, counted(), "w0");
				return yield* finish(store, counted());
			}),
		);
		expect(lines(history)).toEqual(ATTEMPTED("w0"));
		const forward = kFlow({ b: byCount({ n: 0 }, ["fail"]), attempts: 3 });
		expect(await differingOf(history, forward)).toEqual([]);
	});

	it("a step's failed attempt, then its next in another run with no crash between, under a worker whose step's retry delay outlasts its run: nothing differs under none", async () => {
		const recorded = await run(
			Effect.gen(function* () {
				let now = Date.parse("2026-10-29T12:00:00.000Z");
				const store = memoryStore({ clock: () => now });
				const count = { n: 0 };
				const counted = () =>
					kFlow({ b: byCount(count, ["fail"]), attempts: 3 });
				yield* startFlow(store, {
					flow: counted(),
					id: K_ID,
					input: K_INPUT,
				});
				const first = yield* Effect.flip(
					runFlow(counted(), {
						store,
						id: K_ID,
						input: K_INPUT,
						worker: "w1",
						interval: 10,
					}),
				);
				now += 5000;
				return { first, history: yield* finish(store, counted(), 10) };
			}),
		);
		expect(recorded.first).toMatchObject({ _tag: "Waiting", name: "b" });
		expect(lines(recorded.history)).toEqual(ATTEMPTED("w1"));
		const forward = kFlow({ b: byCount({ n: 0 }, ["fail"]), attempts: 3 });
		expect(await differingOf(recorded.history, forward)).toEqual([]);
	});

	it("a history holding a rewound is compared over its visible facts, in order", async () => {
		const history = await run(
			Effect.gen(function* () {
				const store = memoryStore();
				yield* startFlow(store, {
					flow: kFlow(),
					id: K_ID,
					input: K_INPUT,
				});
				yield* runK(store, kFlow(), "w1");
				yield* signal(store, kFlow(), K_ID, "answer", { n: 3 });
				yield* runFlow(kFlow(), {
					store,
					id: K_ID,
					input: K_INPUT,
					worker: "w1",
				});
				yield* rewind(store, K_ID, 3);
				yield* runFlow(kFlow(), {
					store,
					id: K_ID,
					input: K_INPUT,
					worker: "w1",
				});
				return yield* recordHistory(store, K_ID);
			}),
		);
		expect(lines(history)).toEqual([
			"1 flow_started",
			"2 step_started a w1",
			"3 step_completed a w1",
			"4 step_started b w1",
			...AFTER_B(5),
			"11 rewound",
			"12 step_started b w1",
			...AFTER_B(13),
		]);
		expect(
			visible(history.facts.filter((fact) => fact.entityId === K_ID)).map(
				(fact) => fact.seq,
			),
		).toEqual([1, 2, 3, 12, 13, 14, 15, 16, 17, 18]);
		expect(await differingOf(history, kFlow())).toEqual([]);
		expect(await differingOf(history, kFlow({ cPlus: 1 }), "c-plus")).toEqual([
			{ seq: 17, recorded: "step_completed", replayed: "step_completed" },
			{ seq: 18, recorded: "flow_completed", replayed: "flow_completed" },
		]);
	});

	it("a history recorded across a conflict, b's fresh write stale on its first run and its step_conflicted appended as the runner's failure path answers it, compares as one recorded without: nothing differs under none", async () => {
		const ENTITY = "Ev.c:e";
		const cFlow = (raced: { n: number }) =>
			flow(
				"Ev.c",
				(input) =>
					Effect.gen(function* () {
						const a = yield* step("a", Effect.succeed({ result: 1 }));
						const made = yield* step(
							"b",
							Effect.gen(function* () {
								const { store } = yield* FlowContext;
								const read = yield* store.highest(ENTITY);
								if (raced.n > 0) {
									raced.n -= 1;
									yield* store.append([
										{ entityId: ENTITY, facts: [{ type: "Raced" }] },
									]);
								}
								yield* stage({
									entityId: ENTITY,
									facts: [{ type: "Made" }],
									after: read,
								});
								return { result: 2 };
							}),
						);
						const answer = yield* waitFor<{ readonly n: number }>("answer");
						const c = yield* step("c", Effect.succeed({ result: answer.n }));
						return { a, b: made, c, id: input.id };
					}),
				{
					version: "1",
					input: Schema.Struct({ id: Schema.String }),
					waits: { answer: { answer: "anyone", payload: Schema.Unknown } },
				},
			);
		const C_ID = "Ev.c:c";
		const options = (store: Store, worker: string) => ({
			store,
			id: C_ID,
			input: K_INPUT,
			worker,
		});
		const history = await run(
			Effect.gen(function* () {
				const store = memoryStore();
				const definition = cFlow({ n: 1 });
				yield* startFlow(store, {
					flow: definition,
					id: C_ID,
					input: K_INPUT,
				});
				const stale = yield* Effect.exit(
					runFlow(definition, options(store, "w0")),
				);
				const error = Exit.isFailure(stale)
					? Cause.squash(stale.cause)
					: undefined;
				expect(error).toMatchObject({
					_tag: "StaleWrite",
					entityId: ENTITY,
					step: "b",
				});
				const answer = failureFacts(
					visible(yield* store.load(C_ID)),
					error,
					"w0",
					yield* store.highest(inboxOf(C_ID)),
				);
				yield* store.append([{ entityId: C_ID, facts: answer }]);
				yield* Effect.exit(runFlow(definition, options(store, "w1")));
				yield* signal(store, definition, C_ID, "answer", { n: 3 });
				yield* runFlow(definition, options(store, "w1"));
				return yield* recordHistory(store, C_ID);
			}),
		);
		expect(lines(history)).toEqual([
			"1 flow_started",
			"2 step_started a w0",
			"3 step_completed a w0",
			"4 step_started b w0",
			"5 step_conflicted b w0",
			"6 step_started b w1",
			...AFTER_B(7),
		]);
		expect(
			history.facts
				.filter((fact) => fact.entityId === ENTITY)
				.map((fact) => `${fact.seq}:${fact.kind}`),
		).toEqual(["1:Raced", "2:Made"]);
		expect(await differingOf(history, cFlow({ n: 0 }))).toEqual([]);
	});
});

describe("evaluate a wait another cause ended", () => {
	it("a history whose waitFor(msg, { or: [cancel] }) took a cancel and ran its cleanup, cut after the cleanup, runs forward under none to a pass with nothing differing: the fork's inbox holds the cancel under its own name, so the next waitFor(msg) takes the recorded person's msg; cut after its start, the cancel is sent again and nothing differs, and under a cancel schema that refuses the recorded one the person answers each wait", async () => {
		const id = "Ev.cause:c1";
		const message = { text: "hi" };
		const causes = (strict = false) =>
			flow(
				"Ev.cause",
				() =>
					Effect.gen(function* () {
						const ended = yield* waitFor("msg", { or: ["cancel"] });
						if ("took" in ended && ended.took === "cancel") {
							yield* step("cleanup", Effect.succeed({ result: 1 }));
						}
						const next = yield* waitFor("msg");
						yield* step("done", Effect.succeed({ result: next }));
						return next;
					}),
				{
					version: "1",
					input: Schema.Null,
					waits: {
						msg: { answer: "anyone", payload: Schema.Unknown },
						cancel: {
							answer: "anyone",
							payload: strict
								? Schema.Struct({ why: Schema.Number })
								: Schema.Unknown,
						},
						retry: { answer: "anyone" },
					},
				},
			);
		const history = await run(
			Effect.gen(function* () {
				const store = memoryStore();
				const runs = () =>
					runFlow(causes(), { store, id, input: null, worker: "rec" });
				yield* startFlow(store, {
					flow: causes(),
					id,
					input: null,
				});
				yield* Effect.result(runs());
				yield* signal(store, causes(), id, "cancel", { why: "stop" });
				yield* Effect.result(runs());
				yield* signal(store, causes(), id, "msg", message);
				yield* runs();
				return yield* recordHistory(store, id);
			}),
		);
		expect(
			history.facts.map((fact) =>
				[
					fact.seq,
					fact.kind,
					fact.payload.step ?? fact.payload.name,
					fact.payload.took,
				]
					.filter((part) => part !== undefined)
					.join(" "),
			),
		).toEqual([
			"1 flow_started",
			"2 wait_started msg",
			"3 wait_ended msg cancel",
			"4 step_started cleanup",
			"5 step_completed cleanup",
			"6 wait_started msg",
			"7 wait_ended msg",
			"8 step_started done",
			"9 step_completed done",
			"10 flow_completed",
		]);
		const asked: Array<string> = [];
		const result = await run(
			evaluate({
				case: "recorded",
				name: "cause",
				history,
				flow: causes(),
				point: { name: "after-cleanup", after: "cleanup" },
				change: "none",
				person: (wait, journal) => {
					asked.push(wait.name);
					return scriptedPerson({ msg: message })(wait, journal);
				},
				judge: () => Effect.succeed({ score: 1, reason: "as recorded" }),
			}),
		);
		expect(result).toMatchObject({
			cutAt: 5,
			verdict: "pass",
			differing: [],
		});
		expect(asked).toEqual([]);
		for (const strict of [false, true]) {
			const after = await run(
				evaluate({
					case: "recorded",
					name: "cause",
					history,
					flow: causes(strict),
					point: { name: "after-start" },
					change: strict ? "a stricter cancel" : "none",
					person: (wait, journal) => {
						asked.push(wait.name);
						return scriptedPerson({ msg: message })(wait, journal);
					},
					judge: () => Effect.succeed({ score: 1, reason: "as recorded" }),
				}),
			);
			expect(after.verdict, String(strict)).toBe(strict ? "fail" : "pass");
		}
		expect(asked).toEqual(["msg", "msg"]);
	});
});

describe("a step records what it read", () => {
	const AGENT = "Agents.agent";
	const ONCE = `${AGENT}:a-1:1`;
	const PER_TURN = `${AGENT}:a-1:4`;
	const V1 = { persona: "You are Ada, a terse billing clerk.", model: "fast" };
	const V2 = { persona: "You are Bo, a friendly returns lead.", model: "fast" };
	type Config =
		| {
				readonly persona: string;
				readonly model: "fast" | "deep";
				readonly seq: number;
		  }
		| { readonly missing: string };
	const configOf = (agent: string, key?: number) =>
		step(
			"config",
			Effect.gen(function* () {
				const { store } = yield* FlowContext;
				const entity = `Agent:${agent}`;
				const last = visible(yield* Effect.orDie(store.load(entity))).findLast(
					(fact) => fact.kind === "agent_configured",
				);
				const result: Config =
					last === undefined
						? { missing: agent }
						: {
								persona: String(last.payload.persona),
								model: last.payload.model === "deep" ? "deep" : "fast",
								seq: last.seq,
							};
				return { result, reads: [entity] };
			}),
			{ key },
		);
	const models = () => ({
		fast: scriptedModel(
			Array.from({ length: 10 }, (_, i) => ({ text: `fast reply ${i + 1}` })),
			{ id: "fast" },
		),
		deep: scriptedModel(
			Array.from({ length: 10 }, (_, i) => ({ text: `deep reply ${i + 1}` })),
			{ id: "deep" },
		),
	});
	const agent = (asked: ReturnType<typeof models>, perTurn = false) =>
		offer(
			flow(
				AGENT,
				(input) =>
					Effect.gen(function* () {
						let config = yield* configOf(input.agent);
						const turns: Array<{ i: number; model: string; seq: number }> = [];
						for (let i = 1; ; i += 1) {
							const message = yield* waitFor<{ text: string }>("message");
							if (message.text === "bye") return { agent: input.agent, turns };
							if (perTurn && i > 1) {
								config = yield* configOf(input.agent, i);
							}
							if ("missing" in config) {
								return { agent: input.agent, missing: config.missing };
							}
							yield* ask("turn", asked[config.model], {
								key: i,
								prompt: `${config.persona}\n\nPerson: ${message.text}`,
								tools: [lookup],
							});
							turns.push({ i, model: config.model, seq: config.seq });
						}
					}),
				{
					version: "1",
					input: Schema.Struct({ agent: Schema.String }),
					waits: { message: { answer: "flow", payload: Schema.Unknown } },
				},
			),
			[lookup],
		);
	const telling = service({
		name: "telling",
		description: "Sends a flow's party a message.",
		input: Schema.Struct({ to: Schema.String, text: Schema.String }),
		run: ({ to, text }) =>
			Effect.orDie(stageMessage(to as Recipient, "message", { text })),
	});
	const configure = (store: Store, config: typeof V1) =>
		Effect.gen(function* () {
			const facts = yield* store.load("Agent:a-1");
			yield* store.append([
				{
					entityId: "Agent:a-1",
					facts: [{ type: "agent_configured", ...config, by: "admin-1" }],
					after: facts.at(-1)?.seq ?? 0,
				},
			]);
		});
	const converse = (
		store: Store,
		definition: ReturnType<typeof agent>,
		id: string,
		turns: ReadonlyArray<string | (() => Effect.Effect<void, unknown>)>,
	) =>
		Effect.gen(function* () {
			const resume = () =>
				Effect.exit(
					runFlow(definition, {
						store,
						id,
						input: { agent: "a-1" },
						worker: "w1",
					}),
				);
			yield* resume();
			for (const turn of turns) {
				if (typeof turn !== "string") {
					yield* turn();
					continue;
				}
				yield* runService(
					telling,
					{ to: `flow:${id}`, text: turn },
					person("ada"),
					store,
				);
				yield* resume();
			}
		});
	const saying =
		(messages: ReadonlyArray<string>): Person =>
		(_wait, journal) =>
			Effect.succeed({
				text:
					messages[
						journal.filter(
							(fact) =>
								fact.kind === "wait_ended" && fact.payload.name === "message",
						).length
					] ?? "bye",
			});
	const counting: Judge = (graded) =>
		Effect.succeed({
			score: graded.differing.length === 0 ? 1 : 0,
			reason: `${graded.differing.length} facts differ`,
		});
	const recordOnce = () =>
		run(
			Effect.gen(function* () {
				const store = memoryStore({ clock: ticking() });
				yield* configure(store, V1);
				yield* converse(store, agent(models()), ONCE, ["where is o-1", "bye"]);
				return {
					store,
					history: yield* recordHistory(store, ONCE),
				};
			}),
		);

	it("recordHistory holds each entity a step named in reads, after those its steps wrote, each once, the inbox never: the agent's history holds Agent:a-1's configuration", async () => {
		const { store, history } = await recordOnce();
		expect(show(history.facts)).toEqual([
			`${ONCE}#1:flow_started`,
			`${ONCE}#2:step_started`,
			`${ONCE}#3:step_completed`,
			`${ONCE}#4:wait_started`,
			`${ONCE}#5:wait_ended`,
			`${ONCE}#6:step_started`,
			`${ONCE}#7:step_completed`,
			`${ONCE}#8:wait_started`,
			`${ONCE}#9:wait_ended`,
			`${ONCE}#10:flow_completed`,
			"Agent:a-1#1:agent_configured",
		]);
		expect(history.facts).toEqual([
			...(await run(store.load(ONCE))),
			...(await run(store.load("Agent:a-1"))),
		]);
		expect(
			(await run(store.load(inboxOf(ONCE)))).map((fact) => fact.kind),
		).toEqual(["message_received", "message_received"]);
		const both = flow(
			"both",
			() =>
				Effect.gen(function* () {
					yield* step(
						"read",
						Effect.succeed({ result: 1, reads: ["Agent:a-1"] }),
					);
					yield* step(
						"write",
						Effect.gen(function* () {
							yield* stage({
								entityId: "ticket-1",
								facts: [{ type: "noted" }],
							});
							return {
								result: 2,
								reads: ["ticket-1", "Agent:a-1"],
							};
						}),
					);
				}),
			{ version: "1", input: Schema.Struct({}) },
		);
		await run(runFlow(both, { store, id: "f:both", input: {}, worker: "w1" }));
		expect(show((await run(recordHistory(store, "f:both"))).facts)).toEqual([
			"f:both#1:flow_started",
			"f:both#2:step_started",
			"f:both#3:step_completed",
			"f:both#4:step_started",
			"f:both#5:step_completed",
			"f:both#6:flow_completed",
			"ticket-1#1:noted",
			"Agent:a-1#1:agent_configured",
		]);
	});

	it("the agent cut at its start passes under none, nothing differing, with no copy of its configuration anywhere but Agent:a-1; the same history without the entity, as recorded before, differs in six facts", async () => {
		const { history } = await recordOnce();
		const forward = models();
		const result = await run(
			evaluate({
				case: "recorded",
				name: "agent",
				history,
				flow: agent(forward),
				point: AFTER_START,
				change: "none",
				person: saying(["where is o-1", "bye"]),
				judge: counting,
			}),
		);
		expect(result).toMatchObject({
			cutAt: 1,
			verdict: "pass",
			score: 1,
			reason: "0 facts differ",
			differing: [],
		});
		expect(forward.fast.calls.map(userText)).toEqual([
			`${V1.persona}\n\nPerson: where is o-1`,
		]);
		const before: History = {
			id: history.id,
			facts: history.facts
				.filter((fact) => fact.entityId !== "Agent:a-1")
				.map((fact) => {
					const { reads: _, ...payload } = fact.payload;
					return { ...fact, payload };
				}),
		};
		const old = await run(
			evaluate({
				case: "recorded",
				name: "agent",
				history: before,
				flow: agent(models()),
				point: AFTER_START,
				change: "none",
				person: saying(["where is o-1", "bye"]),
				judge: counting,
			}),
		);
		expect(old).toMatchObject({
			cutAt: 1,
			verdict: "fail",
			score: 0,
			reason: "6 facts differ",
			differing: [
				{ seq: 3, recorded: "step_completed", replayed: "step_completed" },
				{ seq: 6, recorded: "step_started", replayed: "flow_completed" },
				{ seq: 7, recorded: "step_completed", replayed: null },
				{ seq: 8, recorded: "wait_started", replayed: null },
				{ seq: 9, recorded: "wait_ended", replayed: null },
				{ seq: 10, recorded: "flow_completed", replayed: null },
			],
		});
	});

	it("the limit, pinned: a configuration edited after the cut is still not reproduced, the fork keeping Agent:a-1's facts only as they stood at the cut's time: the run forward's second read takes v1 where the recorded run took v2", async () => {
		const recordedModels = models();
		const history = await run(
			Effect.gen(function* () {
				const store = memoryStore({ clock: ticking() });
				yield* configure(store, V1);
				yield* converse(store, agent(recordedModels, true), PER_TURN, [
					"first question",
					() => configure(store, V2),
					"second question",
					"bye",
				]);
				return yield* recordHistory(store, PER_TURN);
			}),
		);
		expect(
			history.facts
				.filter((fact) => fact.entityId === "Agent:a-1")
				.map((fact) => [fact.seq, fact.payload.persona]),
		).toEqual([
			[1, V1.persona],
			[2, V2.persona],
		]);
		expect(recordedModels.fast.calls.map(userText)).toEqual([
			`${V1.persona}\n\nPerson: first question`,
			`${V2.persona}\n\nPerson: second question`,
		]);
		const forward = models();
		const result = await run(
			evaluate({
				case: "recorded",
				name: "agent",
				history,
				flow: agent(forward, true),
				point: { name: "after-config", after: "config" },
				change: "none",
				person: saying(["first question", "second question", "bye"]),
				judge: counting,
			}),
		);
		expect(result).toMatchObject({
			cutAt: 3,
			verdict: "fail",
			score: 0,
			reason: "2 facts differ",
			differing: [
				{ seq: 11, recorded: "step_completed", replayed: "step_completed" },
				{ seq: 16, recorded: "flow_completed", replayed: "flow_completed" },
			],
		});
		expect(forward.fast.calls.map(userText)).toEqual([
			`${V1.persona}\n\nPerson: first question`,
			`${V1.persona}\n\nPerson: second question`,
		]);
	});

	it("a parent cut before its child's report waits for a wait answered flow, which only a child flow's report answers: the eval dies saying so, the person never asked", async () => {
		const child = flow(
			"child",
			(input) =>
				step(
					"report",
					Effect.as(
						reportTo(
							{
								name: "parent",
								waits: { report: { answer: "flow", payload: Schema.Unknown } },
							},
							input.parent,
							"report",
							{ done: true },
						),
						{ result: input.parent },
					),
				),
			{ version: "1", input: Schema.Struct({ parent: Schema.String }) },
		);
		const parent = flow(
			"parent",
			() =>
				Effect.gen(function* () {
					yield* step(
						"start",
						Effect.gen(function* () {
							yield* started(child, "child:1", { parent: "parent:1" });
							return { result: "child:1" };
						}),
					);
					return yield* waitFor("report");
				}),
			{
				version: "1",
				input: Schema.Undefined,
				waits: { report: { answer: "flow", payload: Schema.Unknown } },
			},
		);
		const history = await run(
			Effect.gen(function* () {
				const store = memoryStore({ clock: ticking() });
				const go = { store, id: "parent:1", input: undefined, worker: "w1" };
				yield* Effect.exit(runFlow(parent, go));
				yield* runFlow(child, {
					store,
					id: "child:1",
					input: { parent: "parent:1" },
					worker: "w1",
				});
				yield* runFlow(parent, go);
				return yield* recordHistory(store, "parent:1");
			}),
		);
		expect(show(history.facts)).toEqual([
			"parent:1#1:flow_started",
			"parent:1#2:step_started",
			"parent:1#3:step_completed",
			"parent:1#4:wait_started",
			"parent:1#5:wait_ended",
			"parent:1#6:flow_completed",
			"child:1#1:flow_started",
			"child:1#2:step_started",
			"child:1#3:step_completed",
			"child:1#4:flow_completed",
		]);
		const asked: Array<string> = [];
		await expect(
			run(
				evaluate({
					case: "recorded",
					name: "parent",
					history,
					flow: parent,
					point: AFTER_START,
					change: "none",
					person: (wait) => {
						asked.push(wait.name);
						return Effect.succeed({ done: true });
					},
					judge: counting,
				}),
			),
		).rejects.toThrow(
			"evaluate parent: the run waits for report, answered flow: only a child flow's report (reportTo) or end answers it, and an eval runs no child; next: cut the eval after a step the flow runs once report has ended",
		);
		expect(asked).toEqual([]);
	});
});

describe("evaluate a segment of a thread", () => {
	it("recordHistory of a thread's last segment, <id>#2, holds its journal alone, and evaluate cut after a step or a wait named in it passes under none, nothing differing; the first segment's history holds its journal and the next segment's, which its close names, and its run forward reaches its close and differs at the close's step_completed and at its end flow_closed by the fork's ids alone, <id>~eval#2 where the record holds <id>#2", async () => {
		const store = memoryStore();
		const chat = flow(
			"Order.chat",
			(input) =>
				Effect.gen(function* () {
					const message = yield* waitFor<string>("msg");
					const said = yield* step(
						"reply",
						Effect.succeed({ result: `${input.segment}:${message}` }),
					);
					if (input.segment >= 2) return { said };
					const next = yield* step(
						"close",
						continueAs({ segment: 2, summary: `after ${said}` }),
					);
					return { continued: next };
				}),
			{
				waits: { msg: { answer: "starter", payload: Schema.Unknown } },
				version: "1",
				input: Schema.Struct({
					segment: Schema.Number,
					summary: Schema.optional(Schema.String),
				}),
			},
		);
		await run(
			Effect.result(
				runFlow(chat, {
					store,
					id: "e",
					input: { segment: 1 },
					worker: "w",
					by: "user:u1",
				}),
			),
		);
		for (const message of ["one", "two"]) {
			const holder = await run(holderOf(store, "e"));
			await run(signal(store, chat, holder, "msg", message).pipe(sentBy("u1")));
			await run(
				runFlow(chat, {
					store,
					id: holder,
					input: { segment: 1 },
					worker: "w",
				}),
			);
		}
		const judge: Judge = () =>
			Effect.succeed({ score: 1, reason: "the same reply" });

		const last = await run(recordHistory(store, "e#2"));
		expect([...new Set(last.facts.map((fact) => fact.entityId))]).toEqual([
			"e#2",
		]);
		for (const point of [
			{ name: "after-reply", after: "reply" },
			{ name: "after-msg", after: "msg" },
		]) {
			const result = await run(
				evaluate({
					case: "recorded",
					name: "segment",
					history: last,
					flow: chat,
					point,
					change: "none",
					person: scriptedPerson({ msg: "two" }),
					judge,
				}),
			);
			expect(result, point.name).toMatchObject({
				verdict: "pass",
				differing: [],
			});
		}

		const closed = await run(recordHistory(store, "e"));
		expect([...new Set(closed.facts.map((fact) => fact.entityId))]).toEqual([
			"e",
			"e#2",
		]);
		const closes = (facts: ReadonlyArray<JournalFact>) =>
			facts
				.filter(
					(fact) =>
						fact.kind === "step_completed" && fact.payload.step === "close",
				)
				.map((fact) => [fact.payload.result, fact.payload.entities]);
		let graded: unknown;
		const across = await run(
			evaluate({
				case: "recorded",
				name: "segment",
				history: closed,
				flow: chat,
				point: { name: "after-msg", after: "msg" },
				change: "none",
				person: scriptedPerson({ msg: "one" }),
				judge: (one) => {
					graded = {
						recorded: closes(one.recorded),
						replayed: closes(one.replayed),
					};
					return Effect.succeed({ score: 1, reason: "the same reply" });
				},
			}),
		);
		expect(across).toMatchObject({
			verdict: "fail",
			differing: [
				{ seq: 7, recorded: "step_completed", replayed: "step_completed" },
				{ seq: 8, recorded: "flow_closed", replayed: "flow_closed" },
			],
		});
		expect(graded).toEqual({
			recorded: [["e#2", ["e#2"]]],
			replayed: [["e~eval#2", ["e~eval#2"]]],
		});
	});
});

describe("the swap check prices a cache read as ask does", () => {
	it("a recorded cache read is priced at each model's cachedInput, so a model dearer at input but cheaper at the cached rate is refused", async () => {
		const history = await run(
			recordRefund(
				scriptedModel(
					[
						{
							tool: { name: "lookup", input: INPUT },
							usage: { model: PREVIEW, ...USAGE, cached: 900 },
						},
					],
					{ id: PREVIEW },
				),
			),
		);
		const table = rates({
			[PREVIEW]: flatRate({ input: 0.5, output: 3 }),
			[LITE]: flatRate({ input: 0.6, output: 3, cachedInput: 0.06 }),
		});
		const judge = judging();
		const error = await run(
			Effect.flip(
				evaluate({
					case: "recorded",
					name: "refund",
					history,
					flow: refundFlow({
						model: choosing(LITE),
						rates: table,
					}),
					point: AFTER_START,
					change: "the model: flash-lite, cheaper at the cached rate",
					person: approving,
					judge: modelJudge(judge, RUBRIC),
				}),
			),
		);
		expect(error).toMatchObject({
			_tag: "CheaperModel",
			step: "triage",
			recorded: PREVIEW,
			candidate: LITE,
			recordedCredits: 0.0011,
			candidateCredits: 0.000714,
		});
		expect(judge.calls).toEqual([]);
	});
});

describe("the judge is shown an ask told nothing", () => {
	it('a history whose second ask, given no instructions after the first\'s, recorded instructions: null shows the judge "instructions":null at that step, on both sides, and passes under none', async () => {
		const asked = () =>
			scriptedModel(
				[
					{ text: "one", usage: { model: LITE, input: 400, output: 0 } },
					{ text: "two", usage: { model: LITE, input: 400, output: 0 } },
				],
				{ id: LITE },
			);
		const told = (model: Model) =>
			priced(
				offer(
					flow(
						"told",
						() =>
							Effect.gen(function* () {
								yield* ask("first", model, {
									instructions: "Be brief.",
									prompt: "p",
									tools: [],
								});
								return yield* ask("second", model, { prompt: "q", tools: [] });
							}),
						{ version: "1", input: Schema.Undefined },
					),
					[],
				),
				{ rates: TABLE },
			);
		const store = memoryStore({ clock: ticking() });
		await run(
			runFlow(told(asked()), { store, id: ID, input: undefined, worker: "w1" }),
		);
		const second = (await run(store.load(ID))).find(
			(fact) =>
				fact.kind === "step_completed" && fact.payload.step === "second",
		);
		expect(second?.payload).toHaveProperty("instructions", null);
		const history = await run(recordHistory(store, ID));
		const judge = judging();
		const result = await run(
			evaluate({
				case: "recorded",
				name: "told",
				history,
				flow: told(asked()),
				point: AFTER_START,
				change: "none",
				person: approving,
				judge: modelJudge(judge, RUBRIC),
			}),
		);
		expect(result.verdict).toBe("pass");
		const atSecond =
			'{"type":"step_completed","step":"second","result":{"type":"model_answered","text":"two"},"entities":[],"cost":{"model":"gemini-3.1-flash-lite","reason":"the one model given","answered":"gemini-3.1-flash-lite","input":400,"output":0,"credits":0.0001},"instructions":null}';
		expect((userText(judge.calls[0]) ?? "").split(atSecond)).toHaveLength(3);
	});
});

describe("an eval's change gives its listing and its cut", () => {
	it("changedStart makes the history's first fact again at the changed flow's version and listing and the change's cut, whatever version the history recorded, none among them; evaluate under a full listing lists every offered tool with its schema and no describe, under { flow, cut: [\"a\"] } a then describe, under none at version 2 a, b and describe with nothing differing; the refund history cut after triage under { flow, cut: [] } dies DefinitionDiffers, its recorded choice of lookup no longer offered", async () => {
		const a = tool({
			name: "a",
			description: "Tool a. More.",
			input: Schema.Struct({ x: Schema.String }),
			run: () => Effect.succeed(1),
		});
		const b = tool({
			name: "b",
			description: "Tool b. More.",
			input: Schema.Struct({ y: Schema.String }),
			run: () => Effect.succeed(2),
		});
		const agent = (model: Model, listing?: "full", version = "1") =>
			offer(
				flow(
					"P.agent",
					() =>
						Effect.gen(function* () {
							const answer = yield* ask("triage", model, {
								prompt: "help",
								tools: [a, b],
							});
							return answer.type;
						}),
					{ version, input: Schema.Struct({}) },
				),
				[a, b],
				listing === undefined ? undefined : { listing },
			);
		const store = memoryStore({ clock: ticking() });
		const id = "P.agent:t3";
		await run(
			runFlow(agent(scriptedModel([{ text: "ok" }])), {
				store,
				id,
				input: {},
				worker: "w1",
			}),
		);
		const history = await run(recordHistory(store, id));
		const recorded = history.facts.find(
			(fact) => fact.entityId === id && fact.kind === "flow_started",
		);
		if (recorded === undefined) throw new Error("no flow_started");
		expect(
			await run(changedStart(recorded, agent(scriptedModel([])), undefined)),
		).toEqual(recorded);
		const { version: _, ...unversioned } = recorded.payload;
		expect(
			JSON.stringify(
				(
					await run(
						changedStart(
							{ ...recorded, payload: unversioned as typeof recorded.payload },
							agent(scriptedModel([]), undefined, "2"),
							undefined,
						),
					)
				).payload,
			),
		).toBe('{"type":"flow_started","flow":"P.agent","input":{},"version":"2"}');
		expect(
			JSON.stringify(
				(
					await run(
						changedStart(recorded, agent(scriptedModel([]), "full"), undefined),
					)
				).payload,
			),
		).toBe(
			'{"type":"flow_started","flow":"P.agent","input":{},"version":"1","listing":"full"}',
		);
		expect(
			JSON.stringify(
				(await run(changedStart(recorded, agent(scriptedModel([])), ["a"])))
					.payload,
			),
		).toBe(
			'{"type":"flow_started","flow":"P.agent","input":{},"version":"1","cut":["a"]}',
		);
		const full = scriptedModel([{ text: "ok" }]);
		await run(
			evaluate({
				case: "recorded",
				name: "agent",
				history,
				flow: agent(full, "full"),
				point: AFTER_START,
				change: "full",
				person: approving,
				judge: modelJudge(judging(), RUBRIC),
			}),
		);
		expect(
			full.calls[0]?.tools.map((listed) => [
				listed.name,
				"inputSchema" in listed,
			]),
		).toEqual([
			["a", true],
			["b", true],
		]);
		const narrowed = scriptedModel([{ text: "ok" }]);
		await run(
			evaluate({
				case: "recorded",
				name: "agent",
				history,
				flow: { flow: agent(narrowed), cut: ["a"] },
				point: AFTER_START,
				change: "cut",
				person: approving,
				judge: modelJudge(judging(), RUBRIC),
			}),
		);
		expect(narrowed.calls[0]?.tools.map((listed) => listed.name)).toEqual([
			"a",
			"describe",
		]);
		const none = scriptedModel([{ text: "ok" }]);
		const result = await run(
			evaluate({
				case: "recorded",
				name: "agent",
				history,
				flow: agent(none, undefined, "2"),
				point: AFTER_START,
				change: "none",
				person: approving,
				judge: modelJudge(judging(), RUBRIC),
			}),
		);
		expect(none.calls[0]?.tools.map((listed) => listed.name)).toEqual([
			"a",
			"b",
			"describe",
		]);
		expect(result.differing).toEqual([]);
		const exit = await run(
			Effect.exit(
				evaluate({
					case: "recorded",
					name: "refund",
					history: await run(recordRefund()),
					flow: {
						flow: refundFlow({
							model: choosing(PREVIEW),
							rates: TABLE,
						}),
						cut: [],
					},
					point: { name: "after-triage", after: "triage" },
					change: "cut-none",
					person: approving,
					judge: modelJudge(judging(), RUBRIC),
				}),
			),
		);
		const died = Exit.isFailure(exit) ? Cause.squash(exit.cause) : exit.value;
		expect(died).toBeInstanceOf(DefinitionDiffers);
		expect(died).toMatchObject({
			step: "triage",
			tool: "lookup",
			reason: "not offered",
		});
	});
});

describe("the swap check sets a tool's run at another position against the same tool's run", () => {
	const KINDS = rates({
		"gemini-3.1-flash-lite": flatRate({ input: 0.25, output: 1.5 }),
		"gemini-embedding-001": flatRate({ input: 0.15, output: 0 }),
		"gemini-embedding-2": flatRate({ input: 0.2, output: 0 }),
	});
	const searchOn = (embedder: string) =>
		tool({
			name: "search",
			description: "Search the documents",
			input: Schema.Struct({ query: Schema.String }),
			run: ({ query }) =>
				Effect.succeed(
					answered(
						{ found: query },
						{
							cost: callCost(
								{ model: embedder, input: 20, output: 0 },
								{ reason: "the query", at: new Date(0), rates: KINDS },
							),
						},
					),
				),
		});
	const finding = (model: Model, embedder: string) => {
		const search = searchOn(embedder);
		return offer(
			flow(
				"finding",
				() =>
					ask("find", model, {
						prompt: "find the refund policy",
						tools: [search],
					}),
				{ version: "1", input: Schema.Undefined },
			),
			[search],
		);
	};
	const lite = (calls: number) =>
		scriptedModel(
			[
				calls === 1
					? {
							tool: { name: "search", input: { query: "refund" } },
							usage: { model: LITE, ...USAGE },
						}
					: {
							tools: Array.from({ length: calls }, (_, at) => ({
								name: "search",
								input: { query: `refund ${at + 1}` },
							})),
							usage: { model: LITE, ...USAGE },
						},
			],
			{ id: LITE },
		);
	const forward = (embedder: string) =>
		Effect.gen(function* () {
			const store = memoryStore({ clock: ticking() });
			yield* runFlow(finding(lite(1), "gemini-embedding-2"), {
				store,
				id: "f:finding-1",
				input: undefined,
				worker: "w1",
			});
			const history = yield* recordHistory(store, "f:finding-1");
			return yield* evaluate({
				case: "recorded",
				name: "finding",
				history,
				flow: finding(lite(2), embedder),
				point: AFTER_START,
				change: `two searches on ${embedder}`,
				person: approving,
				judge: modelJudge(judging(), RUBRIC),
				rates: KINDS,
			});
		});

	it("two runs on the recorded embedder pass; two on a cheaper one fail CheaperModel at find/search#1 against the recorded run, not the ask's model", async () => {
		const passed = await run(forward("gemini-embedding-2"));
		expect(passed.score).toBe(1);
		const failed = await run(Effect.flip(forward("gemini-embedding-001")));
		expect(failed).toMatchObject({
			_tag: "CheaperModel",
			step: "find/search#1",
			recorded: "gemini-embedding-2",
			candidate: "gemini-embedding-001",
		});
	});
});

describe("the person replayed, and a case's outcome", () => {
	const recordRefusal = Effect.gen(function* () {
		const store = memoryStore({ clock: ticking() });
		yield* runRefund(
			store,
			refundFlow({ model: choosing(PREVIEW), rates: TABLE }),
			false,
		);
		return yield* recordHistory(store, ID);
	});
	const OUTCOME = "The refund is approved.";

	it("the recorded person's answer is given back while the run asks what the recording asked; once a fact differs, the eval's person answers, shown the fork's journal from its start to the open wait; the result keeps who gave each signal the run took, by the wait_ended that took it, and a person written by hand as a script, no sight said", async () => {
		const history = await run(recordRefusal);
		const asked: Array<WaitAsked> = [];
		const shown: Array<ReadonlyArray<JournalFact>> = [];
		const person: Person = (wait, journal) =>
			Effect.sync(() => {
				asked.push(wait);
				shown.push(journal);
				return { approve: true };
			});
		const cell = {
			case: "refused",
			name: "refund",
			history,
			point: AFTER_START,
			person,
		};
		const same = await run(
			evaluate({
				...cell,
				flow: refundFlow({ model: choosing(PREVIEW), rates: TABLE }),
				change: "none",
				judge: modelJudge(judging(), RUBRIC),
			}),
		);
		expect(asked).toEqual([]);
		expect(same.differing).toEqual([]);
		expect(same.answers).toEqual([{ seq: 7, by: "recording" }]);
		expect(same.replayed.find((fact) => fact.seq === 7)?.kind).toBe(
			"wait_ended",
		);
		expect(same.person).toEqual({ model: false });
		const left = await run(
			evaluate({
				...cell,
				flow: offering(choosing(PREVIEW), []),
				change: "the tools removed",
				judge: modelJudge(judging(), RUBRIC),
			}),
		);
		expect(asked).toEqual([{ name: "approval", kind: "signal" }]);
		expect(
			shown.map((journal) => [
				journal[0]?.seq,
				journal[0]?.kind,
				journal.at(-1)?.kind,
				journal.at(-1)?.payload.name,
			]),
		).toEqual([[1, "flow_started", "wait_started", "approval"]]);
		const took = left.replayed.find((fact) => fact.kind === "wait_ended");
		expect(took?.payload.payload).toEqual({ approve: true });
		expect(took?.seq).toBe(5);
		expect(left.answers).toEqual([{ seq: 5, by: "person" }]);
	});

	it("an outcome is read beside its case and carried to its cells; the judge and the person are told it; it alone rules the verdict by the rule's score, the differing facts not counted, recorded by outcome; a rule naming no score dies", async () => {
		const history = await run(recordRefusal);
		const at = join(scratch(), "outcome");
		mkdirSync(join(at, "cases"), { recursive: true });
		writeFileSync(
			join(at, "cases", "refused.history.json"),
			historyText(history),
		);
		writeFileSync(join(at, "cases", "refused.outcome.md"), `${OUTCOME}\n`);
		const cases = await run(evalCases(at, () => Effect.succeed(history)));
		expect(cases.map((each) => [each.name, each.outcome])).toEqual([
			["recorded", undefined],
			["refused", OUTCOME],
		]);
		const [cell] = evalCells(
			"refund",
			cases,
			{ a: {} },
			{ none: 0 },
			{
				PSYTOGEN_EVAL_CASE: "refused",
			},
		).cells;
		expect(cell?.outcome).toBe(OUTCOME);
		const asked: Array<WaitAsked> = [];
		const judge = judging('{"score": 0.9, "reason": "approved"}');
		const fixed = {
			...(cell as NonNullable<typeof cell>),
			name: "refund",
			point: AFTER_START,
			flow: offering(choosing(PREVIEW), []),
			change: "the tools removed",
			person: ((wait) =>
				Effect.sync(() => {
					asked.push(wait);
					return { approve: true };
				})) satisfies Person,
		};
		const result = await run(
			evaluate({
				...fixed,
				pass: { differing: 0, score: 0.8 },
				judge: modelJudge(judge, RUBRIC),
			}),
		);
		expect(result).toMatchObject({
			verdict: "pass",
			by: "outcome",
			score: 0.9,
		});
		expect(result.differing.length).toBeGreaterThan(0);
		expect(asked).toEqual([
			{ name: "approval", kind: "signal", outcome: OUTCOME },
		]);
		expect(userText(judge.calls[0])).toContain(
			`The outcome the case wants, which the score rates the run under the change against: ${OUTCOME}`,
		);
		await expect(
			run(
				evaluate({
					...fixed,
					pass: { differing: 0 },
					judge: modelJudge(judging(), RUBRIC),
				}),
			),
		).rejects.toThrow(
			"evaluate refund: the case refused holds an outcome, which the judge's score alone rules, and the rule names no score; next: give pass a score",
		);
		expect(verdictBy({ differing: 0, score: 0.95 }, 0.9, 0, "outcome")).toBe(
			"fail",
		);
		expect(verdictBy({ differing: 0, score: 0.8 }, 0.9, 3)).toBe("fail");
		const empty = join(at, "cases", "refused.outcome.md");
		writeFileSync(empty, " \n");
		await expect(
			run(evalCases(at, () => Effect.succeed(history))),
		).rejects.toThrow(`eval: ${empty} is empty`);
	});

	it("what each agent spent is kept apart: the steps recorded and run forward, the person's calls and the judge's, each priced by the run's rates, unpriced where they price none; a recorded answer spends nothing", async () => {
		const history = await run(recordRefusal);
		const speaking = () =>
			scriptedModel([
				{
					text: '{"approve": true}',
					usage: { model: LITE, input: 300, output: 20 },
				},
			]);
		const grading = () =>
			scriptedModel([
				{
					text: '{"score": 1, "reason": "approved"}',
					usage: { model: PRO, input: 500, output: 40 },
				},
			]);
		const cell = {
			case: "refused",
			name: "refund",
			history,
			point: AFTER_START,
		};
		const left = await run(
			evaluate({
				...cell,
				flow: offering(choosing(PREVIEW), []),
				change: "the tools removed",
				person: modelPerson(speaking(), "the customer", "blind"),
				judge: modelJudge(grading(), RUBRIC),
			}),
		);
		expect(left.spend).toEqual({
			recorded: ONE_CHOICE,
			replayed: ONE_CHOICE,
			person: {
				calls: 1,
				unpriced: 0,
				credits: 0.000105,
				input: 300,
				output: 20,
			},
			judge: { calls: 1, unpriced: 1, credits: 0, input: 500, output: 40 },
		});
		expect(left.person).toEqual({ model: true, sight: "blind" });
		const unasked = speaking();
		const same = await run(
			evaluate({
				...cell,
				flow: refundFlow({ model: choosing(PREVIEW), rates: TABLE }),
				change: "none",
				person: modelPerson(unasked, "the customer", "blind"),
				judge: modelJudge(grading(), RUBRIC),
			}),
		);
		expect(unasked.calls).toEqual([]);
		expect(same.spend.person).toEqual(NONE);
	});

	it("a committed entry records by outcome after its verdict, and an entry by anything else is refused", async () => {
		const path = join(scratch(), "by", "refund.json");
		const entry = {
			case: "refused",
			point: "after-start",
			change: "none",
			cutAt: 1,
			verdict: "pass",
			by: "outcome",
			score: 0.9,
			reason: "approved",
			spend: NOTHING,
			differing: [],
		} as const;
		const names = {
			eval: "refund",
			flow: "refund",
			cases: ["refused"],
			points: ["after-start"],
			changes: ["none"],
		};
		await run(writeResults(path, names, [entry]));
		expect(readFileSync(path, "utf8")).toContain(
			'"verdict": "pass",\n\t\t\t"by": "outcome",\n\t\t\t"score": 0.9,',
		);
		expect(committedResults(path, "refund")).toEqual([entry]);
		writeFileSync(
			path,
			readFileSync(path, "utf8").replace('"outcome"', '"recording"'),
		);
		expect(() => committedResults(path, "refund")).toThrow(
			"is not a committed result of the eval refund",
		);
	});
});
