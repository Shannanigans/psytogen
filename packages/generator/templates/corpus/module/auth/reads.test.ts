import {
	type Calling,
	memoryStore,
	runFlow,
	runService,
	type Store,
	scriptedModel,
	userParty,
} from "@psytogen/flow";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { called, callerOn } from "../../../test/callers.ts";
import { memoryUsers } from "../../../test/users.ts";
import { withTestModel } from "../../providers/models/models.ts";
import { useFlowStore, useFlows } from "../../providers/offers/offers.ts";
import { ADMIN } from "../../providers/procedures/roles.ts";
import { testDeps } from "./deps.ts";
import {
	NAME as ANSWER,
	K as ANSWER_K,
	definition as answer,
	type Limits,
} from "./flows/answer.ts";
import {
	NAME as BENCH,
	K as BENCH_K,
	definition as bench,
} from "./flows/bench.ts";
import { definition as ingest } from "./flows/ingest.ts";
import { registration } from "./registration.ts";
import { ingestedAsAdmin } from "../../../test/{{Module}}.ingested.ts";
import { scriptedCorpus } from "../../../test/{{Module}}.scripted.ts";
import { moduleRouter } from "./router.ts";
import { mayRead } from "./rule.ts";
import { admits, scopeOf } from "./scope.ts";
import { get } from "./services/get.ts";
import { search } from "./services/search.ts";

const DOCUMENTS = [
	{ id: "of-ada", title: "Ada", text: "vault combination seven", owner: "ada" },
	{ id: "of-bob", title: "Bob", text: "garden watering tuesday", owner: "bob" },
];
const IDS = DOCUMENTS.map((document) => document.id);

const CAPS: Limits = { BUDGET: 1, OUTPUT_TOKENS: 512 };

const ROLES: Readonly<Record<string, string>> = { carol: "staff", root: ADMIN };

const READERS: ReadonlyArray<{ label: string; by?: string; agent: boolean }> = [
	{ label: "ada", by: "ada", agent: false },
	{ label: "bob", by: "bob", agent: false },
	{ label: "carol", by: "carol", agent: false },
	{ label: "root", by: "root", agent: false },
	{ label: "ada-agent", by: "ada", agent: true },
	{ label: "bob-agent", by: "bob", agent: true },
	{ label: "nobody", agent: false },
];

const callerOf = (
	each: (typeof READERS)[number],
	source: Calling["source"],
): Calling =>
	callerOn(
		source,
		each.by === undefined
			? undefined
			: { id: each.by, role: ROLES[each.by] ?? null },
	);

const reach = (each: (typeof READERS)[number]) =>
	scopeOf(mayRead, callerOf(each, "step"), { agent: each.agent });

const readable = (each: (typeof READERS)[number]) =>
	DOCUMENTS.filter((document) => admits(reach(each), document.owner)).map(
		(document) => document.id,
	);

function signedIn(id: string, role: string | null) {
	return { user: { id, role } };
}

const named = (result: unknown): string[] =>
	(
		(result as { sources?: ReadonlyArray<{ document: string }> }).sources ?? []
	).map((source) => source.document);

const journal = async (store: Store, id: string) =>
	JSON.stringify(await Effect.runPromise(store.load(id)));

beforeEach(() => useFlows(registration.flows));

afterEach(() => {
	useFlowStore(undefined);
	useFlows(undefined);
});

describe("every reader of the corpus reads as its rule answers", () => {
	test("get, the answer's retrieve and search, and the bench, for each reader; a reader the rule admits to no document refused at the answer's and the bench's first step", async () => {
		const store = memoryStore();
		useFlowStore(store);
		for (const { owner, ...document } of DOCUMENTS) {
			await Effect.runPromise(
				ingestedAsAdmin(ingest(testDeps()), store, document, owner).pipe(
					scriptedCorpus([]),
				),
			);
		}
		for (const each of READERS) {
			const expected = readable(each);
			const kept = DOCUMENTS.filter(
				(document) => !expected.includes(document.id),
			);
			const options = {
				store,
				worker: "test",
				by: each.by === undefined ? undefined : userParty(each.by),
				...(each.agent ? { cut: ["search"] } : {}),
			};
			const model = scriptedModel([
				{ tool: { name: "search", input: { query: "vault garden", k: 2 } } },
				{ text: "done" },
			]);
			const asked = `${ANSWER}:q-${each.label}`;
			const answered = await Effect.runPromise(
				Effect.result(
					runFlow(answer(testDeps({ models: withTestModel(model) }), CAPS), {
						...options,
						id: asked,
						input: {
							id: `q-${each.label}`,
							question: "vault garden",
							scope: reach(each),
						},
					}).pipe(scriptedCorpus(IDS), memoryUsers(ROLES)),
				),
			);
			const benched = `${BENCH}:b-${each.label}`;
			const ran = await Effect.runPromise(
				Effect.result(
					runFlow(bench(testDeps()), {
						...options,
						id: benched,
						input: {
							id: `b-${each.label}`,
							documents: IDS,
							queries: [{ id: "a", text: "vault garden" }],
							scope: reach(each),
						},
					}).pipe(scriptedCorpus(IDS), memoryUsers(ROLES)),
				),
			);
			for (const document of kept) {
				for (const id of [asked, benched]) {
					expect(await journal(store, id), `${each.label} ${id}`).not.toContain(
						document.text,
					);
				}
			}
			const admitted = mayRead(callerOf(each, "step"), { owner: each.by });
			for (const [flow, run] of [
				[ANSWER, answered],
				[BENCH, ran],
			] as const) {
				expect(run, `${each.label} ${flow}`).toMatchObject(
					admitted
						? { _tag: "Success" }
						: { _tag: "Success", success: { ended: "refused" } },
				);
			}
			if (admitted) {
				const steps = (await Effect.runPromise(store.load(asked))).filter(
					(fact) => fact.kind === "step_completed",
				);
				const retrieved = named(
					steps.find((fact) => fact.payload.step === "retrieve")?.payload
						.result,
				);
				expect(
					retrieved.every((id) => expected.includes(id)),
					each.label,
				).toBe(true);
				expect(retrieved, each.label).toHaveLength(
					Math.min(ANSWER_K, expected.length),
				);
				const searched = steps.find((fact) =>
					String(fact.payload.step).endsWith("/search"),
				)?.payload.result as { output?: unknown } | undefined;
				expect(named(searched?.output).sort(), each.label).toEqual(
					[...expected].sort(),
				);
				const query = (await Effect.runPromise(store.load(benched))).find(
					(fact) =>
						fact.kind === "step_completed" && fact.payload.step === "query-a",
				);
				const benchedNames = named(query?.payload.result);
				expect(
					benchedNames.every((id) => expected.includes(id)),
					each.label,
				).toBe(true);
				expect(benchedNames, each.label).toHaveLength(
					Math.min(BENCH_K, expected.length),
				);
			} else {
				expect(model.calls, each.label).toEqual([]);
			}
			for (const document of DOCUMENTS) {
				const read = await Effect.runPromise(
					Effect.result(
						runService(
							get,
							{ id: document.id },
							{ ...callerOf(each, "agent"), flow: asked },
							store,
						),
					),
				);
				expect(read._tag, `${each.label} agent's get ${document.id}`).toBe(
					admits(
						scopeOf(mayRead, callerOf(each, "agent"), { agent: false }),
						document.owner,
					)
						? "Success"
						: "Failure",
				);
			}
			if (each.agent) continue;
			const direct = await Effect.runPromise(
				runService(
					search,
					{ query: "vault garden", k: 2 },
					callerOf(each, "trpc"),
					store,
				).pipe(scriptedCorpus(IDS)),
			);
			expect(named(direct).sort(), each.label).toEqual([...expected].sort());
			if (each.by === undefined) continue;
			const caller = moduleRouter.createCaller(
				called(signedIn(each.by, ROLES[each.by] ?? null)),
			);
			for (const document of DOCUMENTS) {
				const got = caller.get({ id: document.id });
				if (expected.includes(document.id)) {
					const answered = await got;
					expect(answered, `${each.label} ${document.id}`).toMatchObject({
						state: { text: document.text, stage: "indexed" },
					});
					expect(JSON.stringify(answered)).not.toMatch(/vector|embedding/);
				} else {
					await expect(
						got,
						`${each.label} ${document.id}`,
					).rejects.toMatchObject({
						code: "FORBIDDEN",
					});
				}
			}
		}
	});
});
