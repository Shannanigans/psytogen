import {
	type Model,
	memoryStore,
	runFlow,
	type ScriptedModel,
	type Store,
	scriptedModel,
	userParty,
} from "@psytogen/flow";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { useFlows } from "../../../providers/offers/offers.ts";
import { testDeps } from "../deps.ts";
import { TEST_MODEL, withTestModel } from "../../../providers/models/models.ts";
import { admittedRole, memoryUsers } from "../../../../test/users.ts";
import { ingestedAsAdmin } from "../../../../test/{{Module}}.ingested.ts";
import { scriptedCorpus } from "../../../../test/{{Module}}.scripted.ts";
import { mayRead, QUERY_REFUSED, SCOPE_REFUSED } from "../rule.ts";
import { admits, covers, scopeOf } from "../scope.ts";
import { definition, K, type Limits, NAME } from "./answer.ts";
import { definition as ingest } from "./ingest.ts";

const DOCUMENTS = [
	{
		id: "{{Module}}-1",
		title: "Returns",
		text: "a refund is issued within fourteen days",
	},
	{
		id: "{{Module}}-2",
		title: "Couriers",
		text: "the courier scans every parcel at the door",
	},
	{
		id: "{{Module}}-3",
		title: "Stock",
		text: "stock is counted in the warehouse each night",
	},
];
const IDS = DOCUMENTS.map((document) => document.id);

const ASKER = "user";

const reach = (role: string | null) =>
	scopeOf(
		mayRead,
		{ source: "step", user: { id: ASKER, role } },
		{ agent: false },
	);

const HELD = admittedRole((role) => reach(role).documents !== "none");

const WIDE = admittedRole((role) => reach(role).documents === "all");

const NARROWER = admittedRole((role) => !covers(reach(role), reach(WIDE)));

const ingested = async (store: Store) => {
	for (const document of DOCUMENTS) {
		await Effect.runPromise(
			ingestedAsAdmin(ingest(testDeps()), store, document, ASKER).pipe(
				scriptedCorpus([]),
			),
		);
	}
};

beforeEach(() => useFlows([ingest(testDeps())]));

afterEach(() => useFlows(undefined));

const CAPS: Limits = { BUDGET: 1, OUTPUT_TOKENS: 512 };

const answer = (
	store: Store,
	model: ScriptedModel,
	question: string,
	caps: Limits = CAPS,
) =>
	Effect.runPromise(
		runFlow(definition(testDeps({ models: withTestModel(model) }), caps), {
			store,
			id: `${NAME}:q-1`,
			input: { id: "q-1", question, scope: reach(HELD) },
			worker: "test",
			by: userParty(ASKER),
		}).pipe(scriptedCorpus(IDS), memoryUsers({ [ASKER]: HELD })),
	);

const steps = async (store: Store) =>
	(await Effect.runPromise(store.load(`${NAME}:q-1`))).filter(
		(fact) => fact.kind === "step_completed",
	);

describe(NAME, () => {
	test("retrieve records the sources' text and the query's cost, no reads, the model shown them", async () => {
		const store = memoryStore();
		await ingested(store);
		const text = "Fourteen days [{{Module}}-1#0].";
		const model = scriptedModel([{ text }]);
		const done = await answer(store, model, DOCUMENTS[0]?.text ?? "");
		expect(done).toEqual({ question: DOCUMENTS[0]?.text, answer: text });
		const [retrieve] = await steps(store);
		expect(retrieve?.payload.step).toBe("retrieve");
		expect(Object.hasOwn(retrieve?.payload ?? {}, "reads")).toBe(false);
		expect(retrieve?.payload.cost).toEqual({
			model: "scripted",
			reason: "the query's embedding",
			answered: "scripted",
			at: expect.any(String),
			input: 0,
			output: 0,
		});
		const result = retrieve?.payload.result as {
			sources: {
				document: string;
				chunk: number;
				score: number;
				text: string;
			}[];
		};
		expect(result.sources).toHaveLength(Math.min(K, DOCUMENTS.length));
		if (K > 0) {
			expect(result.sources[0]).toMatchObject({
				document: "{{Module}}-1",
				chunk: 0,
				score: 1,
				text: DOCUMENTS[0]?.text,
			});
			expect(JSON.stringify(model.calls[0])).toContain(
				"[{{Module}}-1#0] a refund is issued within fourteen days",
			);
		}
	});

	test("the model's search runs as its own step, answered with its cost and no reads", async () => {
		const store = memoryStore();
		await ingested(store);
		const model = scriptedModel([
			{
				tool: {
					name: "search",
					input: { query: DOCUMENTS[1]?.text ?? "", k: 1 },
				},
			},
			{ text: "Scanned at the door [{{Module}}-2#0]." },
		]);
		await answer(store, model, "how are parcels handled");
		const run = (await steps(store)).find(
			(fact) => fact.payload.step === "answer-1/search",
		);
		expect(run?.payload.cost).toMatchObject({
			reason: "the query's embedding",
			input: 0,
		});
		expect(Object.hasOwn(run?.payload ?? {}, "reads")).toBe(false);
		const called = run?.payload.result as {
			type: string;
			output: { sources: readonly { text: string }[] };
		};
		expect(called.type).toBe("tool_called");
		expect(called.output.sources.map((source) => source.text)).toEqual([
			DOCUMENTS[1]?.text,
		]);
	});

	test("each ask is given OUTPUT_TOKENS and priced by the project's rates, its credits on its step; once BUDGET is spent the ask is refused, the model not asked, and the answer is none, ended budget", async () => {
		const store = memoryStore();
		await ingested(store);
		const model = scriptedModel([{ text: "Each night." }]);
		await answer(store, model, "when is stock counted");
		expect(model.calls.map((call) => call.maxOutputTokens)).toEqual([
			CAPS.OUTPUT_TOKENS,
		]);
		const asked = (await steps(store)).find(
			(fact) => fact.payload.step === "answer-1",
		);
		expect(asked?.payload.cost).toMatchObject({
			model: TEST_MODEL,
			credits: 0,
		});
		const spent = memoryStore();
		await ingested(spent);
		const refused = scriptedModel([{ text: "Each night." }]);
		expect(
			await answer(spent, refused, "when is stock counted", {
				...CAPS,
				BUDGET: 0,
			}),
		).toEqual({
			question: "when is stock counted",
			answer: null,
			ended: "budget",
		});
		expect(refused.calls).toEqual([]);
	});

	test("an answer reads no more than its start recorded: its asker given every document since, retrieve's and the tool's sources are those the recorded scope admits", async () => {
		const store = memoryStore();
		await ingested(store);
		const theirs = {
			id: "{{Module}}-4",
			title: "Payroll",
			text: "salaries are paid on the last friday",
		};
		await Effect.runPromise(
			ingestedAsAdmin(ingest(testDeps()), store, theirs, "someone-else").pipe(
				scriptedCorpus([]),
			),
		);
		const model = scriptedModel([
			{ tool: { name: "search", input: { query: theirs.text, k: 1 } } },
			{ text: "On the last friday." },
		]);
		await Effect.runPromise(
			runFlow(definition(testDeps({ models: withTestModel(model) }), CAPS), {
				store,
				id: `${NAME}:q-1`,
				input: { id: "q-1", question: theirs.text, scope: reach(HELD) },
				worker: "test",
				by: userParty(ASKER),
			}).pipe(
				scriptedCorpus([...IDS, theirs.id]),
				memoryUsers({ [ASKER]: WIDE }),
			),
		);
		const read = (await steps(store)).flatMap((fact) => {
			const result = (fact.payload.result ?? {}) as {
				sources?: readonly { document: string }[];
				output?: { sources?: readonly { document: string }[] };
			};
			return [...(result.sources ?? []), ...(result.output?.sources ?? [])].map(
				(source) => source.document,
			);
		});
		expect(read.length).toBeGreaterThan(0);
		expect(read.includes(theirs.id)).toBe(admits(reach(HELD), "someone-else"));
	});

	test("an answer run again after its asker's reach narrowed asks nothing: answer-1 refused, in QUERY_REFUSED's words where the rule admits them to nothing and SCOPE_REFUSED's where to less than its start recorded, the model not asked, the answer none, ended refused; under a rule that cannot narrow, answered", async () => {
		const store = memoryStore();
		await ingested(store);
		const script = scriptedModel([{ text: "Fourteen days." }]);
		let down = true;
		const model: Model<Error> = {
			id: script.id,
			call: (request) =>
				Effect.suspend(() => {
					if (!down) return script.call(request);
					down = false;
					return Effect.die(new Error("the provider is down"));
				}),
		};
		const run = (role: string | null) =>
			Effect.runPromise(
				Effect.result(
					runFlow(
						definition(testDeps({ models: withTestModel(model) }), CAPS),
						{
							store,
							id: `${NAME}:q-1`,
							input: {
								id: "q-1",
								question: DOCUMENTS[0]?.text ?? "",
								scope: reach(WIDE),
							},
							worker: "test",
							by: userParty(ASKER),
						},
					).pipe(scriptedCorpus(IDS), memoryUsers({ [ASKER]: role })),
				),
			);
		await expect(run(WIDE)).rejects.toThrow("the provider is down");
		const again = await run(NARROWER);
		const now = reach(NARROWER);
		if (covers(now, reach(WIDE))) {
			expect(again).toMatchObject({ _tag: "Success" });
			expect(script.calls).toHaveLength(1);
			return;
		}
		const refusal = now.documents === "none" ? QUERY_REFUSED : SCOPE_REFUSED;
		expect(again).toMatchObject({
			_tag: "Success",
			success: { answer: null, ended: "refused" },
		});
		expect(script.calls).toEqual([]);
		const refused = (await steps(store)).find(
			(fact) => fact.payload.step === "answer-1",
		);
		expect(refused?.payload.refused).toEqual(refusal);
	});
});
