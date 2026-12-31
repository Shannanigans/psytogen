// Run only when asked, by `pnpm evals` or `psytogen eval <Module>.<flow>`: each
// verdict must agree with the committed result beside this file, `<flow>.json`,
// which only `psytogen eval <Module>.<flow> --accept` writes; CI runs
// `pnpm evals` and never accepts. The flow waits for no person, so the person
// answers nothing; the judge is a scripted model until a model is given. Another point or change
// is another key of `points` or `changes`; another case is another
// `cases/<case>.history.json`, written by `psytogen history <flow id> --out`.

import { join } from "node:path";
import type {
	EvalChanges,
	EvalPass,
	EvalPoints,
	EvalResult,
} from "@psytogen/flow";
import {
	acceptRequested,
	agreement,
	committedResults,
	evalCases,
	evalCells,
	evalRunsDir,
	evaluate,
	flowOn,
	memoryStore,
	modelJudge,
	recordedRun,
	recordHistory,
	reportRun,
	runFlow,
	scriptedModel,
	scriptedPerson,
	writeResults,
} from "@psytogen/flow";
import { Effect } from "effect";
import { afterAll, expect, test } from "vitest";
import { testDeps } from "../../deps.ts";
import { definition, NAME } from "../../flows/{{flow}}.ts";

const MODULE = "{{Module}}";

const EVAL = "{{flow}}";

const ENTITY = `${MODULE}-1`;
const FLOW_ID = flowOn(NAME, ENTITY);

/** The flow's own run on the memory store, its wait a millisecond; then its history. */
const record = () =>
	Effect.gen(function* () {
		const store = memoryStore();
		yield* runFlow(definition(testDeps()), {
			store,
			id: FLOW_ID,
			input: { id: ENTITY },
			worker: "eval",
		});
		return yield* recordHistory(store, FLOW_ID);
	});

/** Where the history is cut: after the flow's start; and from it to the `pause` wait. */
export const points = {
	"after-start": {},
	"until-pause": { until: "pause" },
} satisfies EvalPoints;

/** The flow under each change, a flow of the same name: as recorded, and its wait longer. */
export const changes = {
	none: () => definition(testDeps()),
	"pause-2ms": () => definition(testDeps({ pause: "2 millis" })),
} satisfies EvalChanges<ReturnType<typeof definition>>;

export const pass: EvalPass = { differing: 0 };

const RUBRIC =
	"Score 1 when the run under the change does what the recorded run did, 0 when it does not.";
const judge = () =>
	modelJudge(
		scriptedModel([{ text: '{"score": 1, "reason": "the scripted judge"}' }]),
		RUBRIC,
	);

const here = import.meta.dirname;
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
					flow: changes[cell.change as keyof typeof changes](),
					pass,
					person: scriptedPerson({}),
					judge: judge(),
				}),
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
