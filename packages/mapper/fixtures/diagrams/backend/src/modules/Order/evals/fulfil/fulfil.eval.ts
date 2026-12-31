import { join } from "node:path";
import type {
	EvalChanges,
	EvalPass,
	EvalPoints,
	EvalResult,
	JudgeCell,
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
	recordedRun,
	recordHistory,
	reportRun,
	runFlow,
	scriptedPerson,
	writeResults,
} from "@psytogen/flow";
import { Effect } from "effect";
import { afterAll, expect, test } from "vitest";
import { definition, NAME } from "../../flows/fulfil.ts";

const MODULE = "Order";

const EVAL = "fulfil";

const ENTITY = `${MODULE}-1`;
const FLOW_ID = flowOn(NAME, ENTITY);

const record = () =>
	Effect.gen(function* () {
		const store = memoryStore();
		yield* runFlow(definition("1 millis"), {
			store,
			id: FLOW_ID,
			input: { id: ENTITY },
			worker: "eval",
		});
		return yield* recordHistory(store, FLOW_ID);
	});

export const points = {
	"after-start": {},
	"until-pause": { until: "pause" },
} satisfies EvalPoints;

export const changes = {
	none: () => definition("1 millis"),
	"pause-2ms": () => definition("2 millis"),
} satisfies EvalChanges<ReturnType<typeof definition>>;

export const pass: EvalPass = { differing: 0, score: 0.8 };

const judge = (graded: JudgeCell) =>
	Effect.succeed({
		score: graded.differing.length === 0 ? 1 : 0.5,
		reason:
			graded.differing.length === 0
				? "no fact differs"
				: `${graded.differing.length} facts differ`,
	});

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
					person: scriptedPerson({ paid: null }),
					judge,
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
