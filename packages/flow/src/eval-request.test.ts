import { Cause, Effect, Exit, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { person as calling } from "../test/fixtures/callers.ts";
import { Caller, JournalStore } from "./door.js";
import type {
	EvalPoint,
	History,
	Judge,
	JudgeCell,
	Person,
	WaitAsked,
} from "./eval.js";
import {
	countCall,
	evaluate,
	modelPerson,
	recordHistory,
	scriptedPerson,
} from "./eval.js";
import { flow, runFlow, step } from "./flow.js";
import { requestAt, userParty } from "./id.js";
import type { JournalFact } from "./lifecycle.js";
import { memoryStore } from "./memory.js";
import { answerRequest, openRequest } from "./messages.js";
import { scriptedModel } from "./model.js";
import { REQUEST_WAIT, type RequestAddress } from "./request.js";
import {
	agentTool,
	inStep,
	type RoleOf,
	refuse,
	runService,
	service,
} from "./service.js";
import { offer, runGranted } from "./tool.js";

const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);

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
			return { id, by: caller.user.id };
		}),
});

const TOOLS = [agentTool(amend, roleOf, { approval: true })];

const answer = service({
	name: "answer",
	description: "Answers a request put to the signed-in person.",
	input: Schema.Struct({ request: Schema.String, granted: Schema.Boolean }),
	run: ({ request, granted }) =>
		answerRequest(
			request,
			granted ? { granted: true } : { granted: false, reason: "no" },
		),
});

const present = service({
	name: "present",
	description:
		"Answers any caller; asked as the flow's may, it reads the starter's role.",
	input: Schema.Struct({}),
	run: () => Effect.succeed(true),
});

const ID = "Note.ask:1";
const FORK = `${ID}~eval`;
const WHY = "ada asked to amend n";
const CALL = { name: "amend", input: { id: "n" } };

const asking = (
	key = 1,
	may: ReadonlyArray<RequestAddress> = [userParty("bob"), userParty("cy")],
	stated = false,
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
							notify: [userParty("bob")],
							why: WHY,
						}),
						{ key },
					);
					const woke = yield* waitFor("message", { or: [REQUEST_WAIT] });
					if ("timedOut" in woke) return "declined";
					const { request, granted } = woke.payload as {
						readonly request?: string;
						readonly granted?: boolean;
					};
					if (woke.took !== REQUEST_WAIT || granted !== true) {
						return "declined";
					}
					return yield* runGranted("access", String(request), {
						key,
						tools: TOOLS,
					});
				}),
			{
				version: "1",
				input: Schema.Struct({}),
				...(stated ? { may: () => inStep(present, {}, roleOf) } : {}),
				waits: {
					message: { answer: "flow", payload: Schema.Unknown },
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

const recorded = async (
	carried: boolean,
	granted = true,
	may?: ReadonlyArray<RequestAddress>,
	stated = false,
): Promise<History> => {
	const store = memoryStore();
	await run(
		store.append([
			{ entityId: "Role:bob", facts: [{ type: "RoleSet", role: "editor" }] },
			...(stated
				? [
						{
							entityId: "Role:ada",
							facts: [{ type: "RoleSet", role: "editor" }],
						},
					]
				: []),
		]),
	);
	const go = () =>
		run(
			Effect.result(
				runFlow(asking(undefined, may, stated), {
					store,
					id: ID,
					input: {},
					worker: "test",
					by: userParty("ada"),
				}),
			),
		);
	await go();
	await run(
		runService(
			answer,
			{ request: requestAt(ID, "access-1"), granted },
			calling("bob", may === undefined ? undefined : "editor"),
			store,
		),
	);
	expect((await go())._tag).toBe("Success");
	const history = await run(recordHistory(store, ID));
	const role = await run(store.load("Role:bob"));
	return carried ? { ...history, facts: [...history.facts, ...role] } : history;
};

const graded: Array<JudgeCell> = [];
const judge: Judge = (cell) => {
	graded.push(cell);
	return Effect.succeed({ score: 1, reason: "the test's" });
};

const evaluated = (
	history: History,
	point: EvalPoint,
	options: {
		readonly person?: Person;
		readonly judge?: Judge;
		readonly flow?: ReturnType<typeof asking>;
	} = {},
) =>
	run(
		evaluate({
			name: "ask",
			case: "recorded",
			history,
			flow: options.flow ?? asking(),
			point,
			change: "none",
			person:
				options.person ?? scriptedPerson({ message: { text: "the person's" } }),
			judge: options.judge ?? judge,
		}),
	);

const ended = (facts: ReadonlyArray<JournalFact>) =>
	facts.find((fact) => fact.kind === "wait_ended")?.payload;

const ran = (facts: ReadonlyArray<JournalFact>) =>
	facts.findLast((fact) => fact.kind === "step_completed")?.payload.result;

describe("an eval meets a request", () => {
	it("cut after the start: the recorded grant is written on the fork's own request by bob, its wake answers the wait, the call runs once under bob, and nothing differs", async () => {
		const history = await recorded(true);
		graded.length = 0;
		const result = await evaluated(history, { name: "after-start" });
		expect(result.differing).toEqual([]);
		expect(result.answers).toEqual([{ seq: 5, by: "recording" }]);
		const raw = graded[0]?.replayed ?? [];
		expect(ended(raw)).toMatchObject({
			took: REQUEST_WAIT,
			from: "user:bob",
			payload: { request: requestAt(FORK, "access-1"), granted: true },
		});
		expect(ran(raw)).toMatchObject({
			type: "tool_called",
			output: { id: "n", by: "bob" },
		});
		expect(ended(result.replayed)).toMatchObject({
			payload: { request: requestAt(ID, "access-1") },
		});
	});

	it("cut after the request opened: the fork holds it as its own, request:<fork>/access-1, answered there as recorded, and nothing differs", async () => {
		const history = await recorded(true);
		graded.length = 0;
		const result = await evaluated(history, {
			name: "after-open",
			after: "access-1",
		});
		expect(result.differing).toEqual([]);
		expect(result.answers).toEqual([{ seq: 5, by: "recording" }]);
		expect(ended(graded[0]?.replayed ?? [])).toMatchObject({
			payload: { request: requestAt(FORK, "access-1"), granted: true },
		});
	});

	it("a recorded decline: written on the fork's own request by bob as recorded, its wake the same, and nothing differs", async () => {
		graded.length = 0;
		const result = await evaluated(await recorded(true, false), {
			name: "after-start",
		});
		expect(result.differing).toEqual([]);
		expect(result.answers).toEqual([{ seq: 5, by: "recording" }]);
		expect(ended(graded[0]?.replayed ?? [])).toMatchObject({
			took: REQUEST_WAIT,
			from: "user:bob",
			payload: { request: requestAt(FORK, "access-1"), granted: false },
		});
	});

	it("a grant recorded by the role its rule names: written on the fork's own request by bob holding the role the recording shows, and nothing differs", async () => {
		const history = await recorded(false, true, ["role:editor"]);
		graded.length = 0;
		const result = await evaluated(
			history,
			{ name: "after-start" },
			{ flow: asking(undefined, ["role:editor"]) },
		);
		expect(result.differing).toEqual([]);
		expect(result.answers).toEqual([{ seq: 5, by: "recording" }]);
	});

	it("the history carrying no role table: the granted call runs under the role its recording ran it with, editor, never read on the eval's store, and nothing differs", async () => {
		const history = await recorded(false);
		expect(
			history.facts.some((fact) => fact.entityId.startsWith("Role:")),
		).toBe(false);
		expect(
			history.facts.findLast(
				(fact) => fact.entityId === requestAt(ID, "access-1"),
			)?.payload,
		).toEqual({ type: "request_ran", role: "editor" });
		const result = await evaluated(history, { name: "after-start" });
		expect(result.differing).toEqual([]);
		expect(ran(result.replayed)).toMatchObject({
			type: "tool_called",
			output: { id: "n", by: "bob" },
		});
	});

	it("a point naming request: the person is asked the request's call and why while nothing differs, declines, and the fork's request is declined by the first person it was put to", async () => {
		const history = await recorded(true);
		const asked: Array<WaitAsked> = [];
		const declining: Person = (wait) => {
			asked.push(wait);
			return Effect.succeed({ granted: false, reason: "not today" });
		};
		graded.length = 0;
		const result = await evaluated(
			history,
			{ name: "declined", person: [REQUEST_WAIT] },
			{ person: declining },
		);
		expect(asked).toEqual([
			{ name: REQUEST_WAIT, kind: "request", reason: WHY, call: CALL },
		]);
		expect(result.answers).toEqual([{ seq: 5, by: "person" }]);
		expect(ended(graded[0]?.replayed ?? [])).toMatchObject({
			from: "user:bob",
			payload: { request: requestAt(FORK, "access-1"), granted: false },
		});
		expect(result.differing.map((each) => each.seq)).toEqual([5, 6, 7, 8]);
		const exit = await Effect.runPromiseExit(
			evaluate({
				name: "ask",
				case: "recorded",
				history,
				flow: asking(),
				point: { name: "typo", person: ["requst"] },
				change: "none",
				person: declining,
				judge,
			}),
		);
		expect(Exit.isFailure(exit) && Cause.pretty(exit.cause)).toContain(
			"the point typo names requst for its person, which the flow's waits do not list (message, request)",
		);
	});

	it("past the recording: the fork's open request is the person's to answer at the wait, granted as the first person its rule names, and the call runs under the role the recording ran them with, no role table read", async () => {
		const history = await recorded(false);
		const asked: Array<WaitAsked> = [];
		const granting: Person = (wait) => {
			asked.push(wait);
			return Effect.succeed({ granted: true });
		};
		graded.length = 0;
		const result = await evaluated(
			history,
			{ name: "after-start" },
			{ person: granting, flow: asking(2) },
		);
		expect(asked.map((wait) => wait.kind)).toEqual(["request"]);
		expect(result.answers).toEqual([{ seq: 5, by: "person" }]);
		expect(result.unanswered).toBeUndefined();
		expect(ran(graded[0]?.replayed ?? [])).toMatchObject({
			type: "tool_called",
			output: { by: "bob" },
		});
	});

	it("past the recording, a request whose rule names roles alone, the case stating no role for its starter, stays open, the person never asked, the run forward stopped there and the result naming it", async () => {
		const history = await recorded(false, true, ["role:editor"]);
		const asked: Array<WaitAsked> = [];
		const granting: Person = (wait) => {
			asked.push(wait);
			return Effect.succeed({ granted: true });
		};
		graded.length = 0;
		const result = await evaluated(
			history,
			{ name: "after-start" },
			{ person: granting, flow: asking(2, ["role:editor"]) },
		);
		expect(result.unanswered).toEqual([requestAt(ID, "access-2")]);
		expect(asked).toEqual([]);
		expect(result.answers).toEqual([]);
		expect(
			(graded[0]?.replayed ?? []).some((fact) => fact.kind === "wait_ended"),
		).toBe(false);
	});

	it("past the recording, a request whose rule names roles alone, the case's steps recording its starter's role as one the rule names: the person answers as the starter under that role, and the call runs under it, no role table read", async () => {
		const history = await recorded(false, true, ["role:editor"], true);
		expect(
			history.facts.some((fact) => fact.entityId.startsWith("Role:")),
		).toBe(false);
		const asked: Array<WaitAsked> = [];
		const granting: Person = (wait) => {
			asked.push(wait);
			return Effect.succeed({ granted: true });
		};
		graded.length = 0;
		const result = await evaluated(
			history,
			{ name: "after-start" },
			{ person: granting, flow: asking(2, ["role:editor"], true) },
		);
		expect(result.unanswered).toBeUndefined();
		expect(asked.map((wait) => wait.kind)).toEqual(["request"]);
		expect(result.answers.map((each) => each.by)).toEqual(["person"]);
		const raw = graded[0]?.replayed ?? [];
		expect(ended(raw)).toMatchObject({
			took: REQUEST_WAIT,
			from: "user:ada",
			payload: { request: requestAt(FORK, "access-2"), granted: true },
		});
		expect(ran(raw)).toMatchObject({
			type: "tool_called",
			output: { id: "n", by: "ada" },
		});
	});

	it("a person and a judge written by hand count each call they report by countCall in the cell's spend", async () => {
		const usage = { model: "hand", input: 3, output: 2 };
		const person: Person = () =>
			Effect.gen(function* () {
				yield* countCall(usage);
				yield* countCall(usage);
				return { granted: true };
			});
		const counting: Judge = () =>
			Effect.gen(function* () {
				yield* countCall(usage);
				return { score: 1, reason: "counted" };
			});
		const result = await evaluated(
			await recorded(true),
			{ name: "asked", person: [REQUEST_WAIT] },
			{ person, judge: counting },
		);
		expect(result.spend.person).toMatchObject({
			calls: 2,
			input: 6,
			output: 4,
		});
		expect(result.spend.judge).toMatchObject({
			calls: 1,
			input: 3,
			output: 2,
		});
		await run(countCall(usage));
	});

	it("modelPerson asks its model for a request's answer, telling it the call and why, and reads its JSON", async () => {
		const model = scriptedModel([
			{ text: '{"granted": false, "reason": "not today"}' },
		]);
		const said = await run(
			modelPerson(
				model,
				"You guard notes.",
				"blind",
			)({ name: REQUEST_WAIT, kind: "request", reason: WHY, call: CALL }, []),
		);
		expect(said).toEqual({ granted: false, reason: "not today" });
		expect(model.calls).toEqual([
			{
				messages: [
					{
						role: "user",
						text: `You guard notes.\n\nThe flow asks you for the call ${JSON.stringify(CALL)} (${WHY}). Its journal so far: []\n\nAnswer only with JSON: {"granted": true} or {"granted": false, "reason": "<why not>"}.`,
					},
				],
				tools: [],
			},
		]);
	});
});
