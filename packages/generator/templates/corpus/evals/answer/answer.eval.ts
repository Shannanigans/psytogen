import { readFileSync } from "node:fs";
import { join } from "node:path";
import type {
	EvalChanges,
	EvalPass,
	EvalPoints,
	EvalResult,
	Fact,
	History,
	Judge,
} from "@psytogen/flow";
import {
	acceptRequested,
	agreement,
	committedResults,
	evalCases,
	evalCells,
	evalRunsDir,
	evaluate,
	flowFactOf,
	flowOn,
	memoryStore,
	recordedRun,
	recordHistory,
	reportRun,
	runFlow,
	scriptedEmbedder,
	scriptedModel,
	scriptedPerson,
	userParty,
	writeResults,
} from "@psytogen/flow";
import { Effect } from "effect";
import { afterAll, expect, test } from "vitest";
import { ADMIN } from "../../../../providers/procedures/roles.ts";
import { memoryUsers } from "../../../../../test/users.ts";
import { testDeps } from "../../deps.ts";
import { definition, NAME } from "../../flows/answer.ts";
import { definition as ingest } from "../../flows/ingest.ts";
import {
	realHistory,
	withTestModel,
} from "../../../../providers/models/models.ts";
import { useFlows } from "../../../../providers/offers/offers.ts";
import { ingestedAsAdmin } from "../../../../../test/{{Module}}.ingested.ts";
import { scriptedCorpus } from "../../../../../test/{{Module}}.scripted.ts";
import { ALL } from "../../scope.ts";

const MODULE = "{{Module}}";

const EVAL = "answer";

const READER = "eval";

const here = import.meta.dirname;
const corpus = JSON.parse(
	readFileSync(join(here, "../bench/bench.corpus.json"), "utf8"),
) as {
	readonly documents: ReadonlyArray<{
		id: string;
		title: string;
		text: string;
	}>;
};
const DOCUMENTS = corpus.documents.map((document) => document.id);
const QUESTION = "when is stock counted";
const FLOW_ID = flowOn(NAME, "q-1");

/** Not the corpus's `DIMS`: `CITED` holds at 768 values alone. */
const EMBEDDED_AT = 768;

const CITED = "Each night [{{Module}}-2#0].";

const answering = (text: string) =>
	definition(testDeps({ models: withTestModel(scriptedModel([{ text }])) }));

const scripted =
	() =>
	<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
		effect.pipe(
			scriptedCorpus(DOCUMENTS, scriptedEmbedder(EMBEDDED_AT)),
			memoryUsers({ [READER]: ADMIN }),
		);

const record = () =>
	Effect.gen(function* () {
		const store = memoryStore();
		useFlows([ingest(testDeps())]);
		for (const document of corpus.documents) {
			yield* ingestedAsAdmin(ingest(testDeps()), store, document, READER);
		}
		yield* runFlow(answering(CITED), {
			store,
			id: FLOW_ID,
			input: { id: "q-1", question: QUESTION, scope: ALL },
			worker: "eval",
			by: userParty(READER),
		});
		return yield* recordHistory(store, FLOW_ID);
	}).pipe(scripted());

export const points = {
	"after-retrieve": { after: "retrieve" },
} satisfies EvalPoints;

export const changes = {
	none: () => answering(CITED),
	uncited: () => answering("Each night."),
} satisfies EvalChanges<ReturnType<typeof definition>>;

export const pass: EvalPass = { score: 0.8 };

const completed = (facts: ReadonlyArray<Pick<Fact, "kind" | "payload">>) =>
	facts.flatMap((fact) => {
		const read = flowFactOf(fact);
		return read?.kind === "step_completed" ? [read] : [];
	});

const faithful =
	(history: History): Judge =>
	(graded) =>
		Effect.sync(() => {
			const retrieved = completed(history.facts).find(
				(fact) => fact.step === "retrieve",
			)?.result as
				| {
						readonly sources: ReadonlyArray<{
							document: string;
							chunk: number;
						}>;
				  }
				| undefined;
			const sources = new Set(
				(retrieved?.sources ?? []).map((s) => `${s.document}#${s.chunk}`),
			);
			const answer = completed(graded.replayed)
				.reverse()
				.find((fact) => fact.said !== undefined)?.said;
			const named = [...(answer ?? "").matchAll(/\[([^\]]+)\]/g)].map(
				(match) => match[1] as string,
			);
			const score =
				named.length === 0
					? 0
					: named.filter((each) => sources.has(each)).length / named.length;
			return {
				score,
				reason: `${named.length} sources named, ${score * named.length} retrieved`,
			};
		});

const RESULTS = join(here, `${EVAL}.json`);
const cases = await Effect.runPromise(evalCases(here, record));
const planned = evalCells(EVAL, cases, points, changes);
const accepted = acceptRequested();
const committed = committedResults(RESULTS, EVAL);
const runs = evalRunsDir();
const results: Array<EvalResult> = [];

for (const cell of planned.cells) {
	test(`${NAME}, ${cell.case}, ${cell.point.name}, under ${cell.change}`, async () => {
		const history = realHistory(cell.history);
		const result = await Effect.runPromise(
			recordedRun(
				runs,
				{
					eval: `${MODULE}.${EVAL}`,
					flow: NAME,
					case: cell.case,
					point: cell.point.name,
					change: cell.change,
				},
				evaluate({
					...cell,
					name: EVAL,
					history,
					flow: changes[cell.change as keyof typeof changes](),
					pass,
					person: scriptedPerson({}),
					judge: faithful(history),
				}).pipe(scripted()),
			),
		);
		results.push(result);
		if (!accepted) {
			expect(agreement(`${MODULE}.${EVAL}`, result, committed)).toBeUndefined();
		}
	});
}

afterAll(async () => {
	if (accepted) {
		await Effect.runPromise(
			writeResults(
				RESULTS,
				{
					eval: EVAL,
					flow: NAME,
					cases: cases.map((each) => each.name),
					points: Object.keys(points),
					changes: Object.keys(changes),
				},
				results,
			),
		);
	}
	await Effect.runPromise(
		reportRun(planned, results, {
			committed,
			accepted,
		}),
	);
});
