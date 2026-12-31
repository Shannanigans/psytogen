import { join } from "node:path";
import { Effect } from "effect";
import { afterAll, expect, test } from "vitest";
import type {
	EvalChanges,
	EvalPass,
	EvalPoints,
	EvalResult,
} from "../../../src/eval.js";
import {
	agreement,
	committedResults,
	evalCases,
	evalCells,
	evaluate,
	modelJudge,
	recordHistory,
	reportRun,
	scriptedPerson,
	writeResults,
} from "../../../src/eval.js";
import {
	acceptRequested,
	evalRunsDir,
	recordedRun,
} from "../../../src/evalRuns.js";
import { runFlow, signal } from "../../../src/flow.js";
import { memoryStore } from "../../../src/memory.js";
import { scriptedModel } from "../../../src/model.js";
import { rates } from "../../../src/rate.js";
import { flatRate } from "../../../src/rate.ts";
import { sentBy } from "../../fixtures/callers.ts";
import { definition } from "../../fixtures/flows/refund.ts";

const MODULE = "flow";

const EVAL = "refund";

const ID = "f:refund-1";
const INPUT = { orderId: "o1" };

const TABLE = rates({
	"gemini-3.1-flash-lite": flatRate({ input: 0.25, output: 1.5 }),
	"gemini-3-flash-preview": flatRate({ input: 0.5, output: 3 }),
});
const MODEL = "gemini-3-flash-preview";

const choosing = () =>
	scriptedModel(
		[
			{
				tool: { name: "lookup", input: INPUT },
				usage: { model: MODEL, input: 1000, output: 200 },
			},
		],
		{ id: MODEL },
	);

const record = () =>
	Effect.gen(function* () {
		const store = memoryStore();
		const refund = definition({ model: choosing(), rates: TABLE });
		const options = { store, id: ID, input: INPUT, worker: "eval" };
		yield* Effect.exit(runFlow(refund, options));
		yield* signal(store, refund, ID, "approval", { approve: true }).pipe(
			sentBy(),
		);
		yield* runFlow(refund, options);
		return yield* recordHistory(store, ID);
	});

export const points = {
	"after-start": {},
	"until-approval": { until: "approval" },
} satisfies EvalPoints;

export const changes = {
	none: () => definition({ model: choosing(), rates: TABLE }),
	"brief-prompt": () =>
		definition({
			model: choosing(),
			rates: TABLE,
			prompt: "be brief about order",
		}),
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
	test(`${EVAL}, ${cell.case}, ${cell.point.name}, under ${cell.change}`, async () => {
		const result = await Effect.runPromise(
			recordedRun(
				runs,
				{
					eval: `${MODULE}.${EVAL}`,
					flow: "refund",
					case: cell.case,
					point: cell.point.name,
					change: cell.change,
				},
				evaluate({
					...cell,
					name: EVAL,
					flow: changes[cell.change as keyof typeof changes](),
					pass,
					person: scriptedPerson({ approval: { approve: true } }),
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
					flow: "refund",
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
