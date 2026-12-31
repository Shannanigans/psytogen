// `psytogen eval <Module>.<flow> --accept` writes the committed result beside this file; CI never
// accepts. A case is `cases/<case>.history.json`, from `psytogen history <flow id> --out`.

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
	provideCaller,
	recordedRun,
	recordHistory,
	reportRun,
	runFlow,
	runService,
	scriptedModel,
	scriptedPerson,
	signal,
	userParty,
	writeResults,
} from "@psytogen/flow";
import { Effect } from "effect";
import { afterAll, expect, test } from "vitest";
import { memoryUsers } from "../../../../../test/users.ts";
import {
	realHistory,
	TEST_MODEL,
	withTestModel,
} from "../../../../providers/models/models.ts";
import { entityId as agentId, versions } from "../../../Agent/facts.ts";
import { testDeps } from "../../deps.ts";
import { definition, NAME } from "../../flows/{{flow}}.ts";
import { {{flow}}Send } from "../../services/{{flow}}Send.ts";

const MODULE = "{{Module}}";

const EVAL = "{{flow}}";

const FLOW_ID = flowOn(NAME, "c-1");
const AGENT = "support";
const STARTER = "ada";

const PAGE = {
	name: "/chat/:id",
	path: "/chat/:id",
	reads: [],
	tools: ["get"],
};

const MESSAGE = { text: "Hi", from: { page: PAGE.name, entity: "c-1" } };

const agentTypeOf = (text: string) =>
	definition(
		testDeps({
			models: withTestModel(scriptedModel([{ text }])),
			pages: new Map([[PAGE.name, PAGE]]),
		}),
	);

const record = () =>
	Effect.gen(function* () {
		const store = memoryStore();
		yield* store.append([
			{
				entityId: agentId(AGENT),
				facts: [
					{
						type: "AgentConfigured",
						id: AGENT,
						persona: "You help.",
						model: TEST_MODEL,
						tools: ["get"],
						callers: ["signed-in"],
						by: "admin",
					},
				],
				versions,
			},
		]);
		const subject = agentTypeOf("Hello.");
		const run = runFlow(subject, {
			store,
			id: FLOW_ID,
			input: { id: "c-1", agent: AGENT },
			worker: "eval",
			by: userParty(STARTER),
		});
		yield* Effect.ignore(run);
		const caller = { source: "command", user: { id: STARTER } } as const;
		yield* runService(
			{{flow}}Send,
			{ id: "c-1", payload: MESSAGE },
			caller,
			store,
		);
		yield* signal(store, subject, FLOW_ID, "end", {}).pipe(
			provideCaller(caller),
		);
		yield* run;
		return yield* recordHistory(store, FLOW_ID);
	}).pipe(memoryUsers({}));

export const points = {
	"after-start": { until: "turn-1-1" },
	"after-configure": { after: "configure", until: "turn-1-1" },
} satisfies EvalPoints;

export const changes = {
	none: () => agentTypeOf("Hello."),
	"model-swapped": () => agentTypeOf("Hello."),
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
					history: realHistory(cell.history),
					flow: changes[cell.change as keyof typeof changes](),
					pass,
					person: scriptedPerson({ message: MESSAGE }),
					judge: judge(),
				}).pipe(memoryUsers({})),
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
