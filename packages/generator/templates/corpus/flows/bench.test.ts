import { memoryStore, runFlow, type Store, userParty } from "@psytogen/flow";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { useFlows } from "../../../providers/offers/offers.ts";
import { admittedRole, memoryUsers } from "../../../../test/users.ts";
import { testDeps } from "../deps.ts";
import { entityId } from "../facts.ts";
import { ingestedAsAdmin } from "../../../../test/{{Module}}.ingested.ts";
import { scriptedCorpus } from "../../../../test/{{Module}}.scripted.ts";
import { mayRead } from "../rule.ts";
import { scopeOf } from "../scope.ts";
import { definition, NAME } from "./bench.ts";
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
];
const IDS = DOCUMENTS.map((document) => document.id);

const RUNNER = "user";

const reach = (role: string | null) =>
	scopeOf(
		mayRead,
		{ source: "step", user: { id: RUNNER, role } },
		{ agent: false },
	);

const HELD = admittedRole((role) => reach(role).documents !== "none");

const ingested = async (store: Store) => {
	for (const document of DOCUMENTS) {
		await Effect.runPromise(
			ingestedAsAdmin(ingest(testDeps()), store, document, RUNNER).pipe(
				scriptedCorpus([]),
			),
		);
	}
};

beforeEach(() => useFlows([ingest(testDeps())]));

afterEach(() => useFlows(undefined));

describe(NAME, () => {
	test("the corpus read, then a step a query recording its sources and cost, no reads", async () => {
		const store = memoryStore();
		await ingested(store);
		const done = await Effect.runPromise(
			runFlow(definition(testDeps()), {
				store,
				id: `${NAME}:set-1`,
				input: {
					id: "set-1",
					documents: IDS,
					queries: [{ id: "a", text: DOCUMENTS[1]?.text ?? "" }],
					scope: reach(HELD),
				},
				worker: "test",
				by: userParty(RUNNER),
			}).pipe(scriptedCorpus(IDS), memoryUsers({ [RUNNER]: HELD })),
		);
		expect(done.found.a?.[0]).toBe(`${IDS[1]}#0`);
		const steps = (await Effect.runPromise(store.load(`${NAME}:set-1`))).filter(
			(fact) => fact.kind === "step_completed",
		);
		expect(steps.map((fact) => fact.payload.step)).toEqual([
			"corpus",
			"query-a",
		]);
		expect(steps[0]?.payload.reads).toEqual(IDS.map((id) => entityId(id)));
		expect(Object.hasOwn(steps[1]?.payload ?? {}, "reads")).toBe(false);
		expect(steps[1]?.payload.cost).toMatchObject({
			reason: "the query's embedding",
			input: 0,
		});
	});

	test("run for a person the module's rule does not admit, it reads nothing and ends refused, with what it had found; under a rule that admits everyone, it finds", async () => {
		const store = memoryStore();
		await ingested(store);
		const done = await Effect.runPromise(
			runFlow(definition(testDeps()), {
				store,
				id: `${NAME}:set-2`,
				input: {
					id: "set-2",
					documents: IDS,
					queries: [{ id: "a", text: DOCUMENTS[1]?.text ?? "" }],
					scope: reach(null),
				},
				worker: "test",
				by: userParty(RUNNER),
			}).pipe(scriptedCorpus(IDS), memoryUsers({ [RUNNER]: null })),
		);
		if (reach(null).documents === "none") {
			expect(done).toEqual({ found: {}, ended: "refused" });
		} else {
			expect(done).toMatchObject({ found: { a: expect.any(Array) } });
		}
	});
});
