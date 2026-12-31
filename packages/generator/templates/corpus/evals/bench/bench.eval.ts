import { readFileSync } from "node:fs";
import { join } from "node:path";
import type {
	EmbeddingModel,
	EvalChanges,
	EvalPass,
	EvalPoints,
	EvalResult,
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
	scriptedPerson,
	userParty,
	writeResults,
} from "@psytogen/flow";
import { keyed, nameIn } from "@psytogen/flow/separators";
import { Effect } from "effect";
import { afterAll, expect, test } from "vitest";
import { realHistory } from "../../../../providers/models/models.ts";
import { ADMIN } from "../../../../providers/procedures/roles.ts";
import { memoryUsers } from "../../../../../test/users.ts";
import { testDeps } from "../../deps.ts";
import { definition, K, NAME } from "../../flows/bench.ts";
import { definition as ingest } from "../../flows/ingest.ts";
import { useFlows } from "../../../../providers/offers/offers.ts";
import { ingestedAsAdmin } from "../../../../../test/{{Module}}.ingested.ts";
import { scriptedCorpus } from "../../../../../test/{{Module}}.scripted.ts";
import { ALL } from "../../scope.ts";

const MODULE = "{{Module}}";

const EVAL = "bench";

const READER = "eval";

const asReader = memoryUsers({ [READER]: ADMIN });

/** Not the corpus's `DIMS`: the labels hold at 768 values alone. */
const LABELLED_AT = 768;

const here = import.meta.dirname;
const corpus = JSON.parse(
	readFileSync(join(here, "bench.corpus.json"), "utf8"),
) as {
	readonly documents: ReadonlyArray<{
		id: string;
		title: string;
		text: string;
	}>;
	readonly queries: ReadonlyArray<{ id: string; text: string }>;
};
const qrels = JSON.parse(
	readFileSync(join(here, "bench.qrels.json"), "utf8"),
) as Readonly<Record<string, ReadonlyArray<string>>>;
const DOCUMENTS = corpus.documents.map((document) => document.id);
const FLOW_ID = flowOn(NAME, "set-1");

const cut = (embedder: EmbeddingModel, values: number): EmbeddingModel => ({
	...embedder,
	embed: (request) =>
		Effect.map(embedder.embed(request), (answer) => ({
			...answer,
			vectors: answer.vectors.map((vector) => vector.slice(0, values)),
		})),
});

const record = () =>
	Effect.gen(function* () {
		const store = memoryStore();
		useFlows([ingest(testDeps())]);
		for (const document of corpus.documents) {
			yield* ingestedAsAdmin(ingest(testDeps()), store, document, READER);
		}
		yield* runFlow(definition(testDeps()), {
			store,
			id: FLOW_ID,
			input: {
				id: "set-1",
				documents: DOCUMENTS,
				queries: corpus.queries,
				scope: ALL,
			},
			worker: "eval",
			by: userParty(READER),
		});
		return yield* recordHistory(store, FLOW_ID);
	}).pipe(scriptedCorpus(DOCUMENTS, scriptedEmbedder(LABELLED_AT)), asReader);

export const points = { "after-start": {} } satisfies EvalPoints;

export const changes = {
	none: () => definition(testDeps()),
	"dims-halved": () => definition(testDeps()),
} satisfies EvalChanges<ReturnType<typeof definition>>;

const EMBEDDERS = {
	none: () => scriptedEmbedder(LABELLED_AT),
	"dims-halved": () => cut(scriptedEmbedder(LABELLED_AT), LABELLED_AT / 2),
} satisfies Record<keyof typeof changes, () => EmbeddingModel>;

export const pass: EvalPass = { score: 0.8 };

const recall: Judge = (graded) =>
	Effect.sync(() => {
		const found = new Map<string, ReadonlyArray<string>>();
		for (const fact of graded.replayed) {
			const read = flowFactOf(fact);
			if (read?.kind !== "step_completed" || nameIn(read.step) !== "query")
				continue;
			const result = read.result as {
				readonly sources: ReadonlyArray<{ document: string; chunk: number }>;
			};
			found.set(
				read.step,
				result.sources.slice(0, K).map((s) => `${s.document}#${s.chunk}`),
			);
		}
		const per = Object.entries(qrels).map(([query, wanted]) => {
			const got = found.get(keyed("query", query)) ?? [];
			return (
				wanted.filter((chunk) => got.includes(chunk)).length / wanted.length
			);
		});
		const score =
			Math.round(
				(per.reduce((sum, each) => sum + each, 0) / per.length) * 1e6,
			) / 1e6;
		return {
			score,
			reason: `recall at ${K} ${score} over ${per.length} queries`,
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
					history: realHistory(cell.history),
					flow: changes[cell.change as keyof typeof changes](),
					pass,
					person: scriptedPerson({}),
					judge: recall,
				}).pipe(
					scriptedCorpus(
						DOCUMENTS,
						EMBEDDERS[cell.change as keyof typeof EMBEDDERS](),
					),
					asReader,
				),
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
