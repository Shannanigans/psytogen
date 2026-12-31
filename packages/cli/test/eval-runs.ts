import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	EVAL_RUNS_DIR,
	type EvalResult,
	type EvalRunKept,
	evaluate,
	flatRate,
	flow,
	flowOn,
	type History,
	historyAt,
	type JudgeCell,
	type Model,
	memoryStore,
	modelJudge,
	modelPerson,
	provideCaller,
	recordedRun,
	recordHistory,
	runFlow,
	scriptedPerson,
	signal,
	step,
	wait,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";

const NAME = "Order.fulfil";

const CASES = "backend/src/modules/Order/evals/fulfil/cases";

const fulfil = (
	pause: "1 millis" | "2 millis",
	reserve: boolean,
	{ declined = false, paying = false } = {},
) =>
	flow(
		NAME,
		(input, { waitFor }) =>
			Effect.gen(function* () {
				yield* step("create", Effect.succeed({ result: input.id }));
				if (reserve)
					yield* step("reserve", Effect.succeed({ result: input.id }));
				if (declined)
					yield* step(
						"charge",
						Effect.fail(new Error("the card was declined")),
						{
							attempts: 1,
							final: true,
						},
					);
				yield* wait("pause", pause);
				return yield* waitFor("paid");
			}),
		{
			version: "1",
			input: Schema.Struct({ id: Schema.String }),
			waits: {
				paid: paying
					? { answer: "anyone", payload: Schema.Unknown }
					: { answer: "anyone" },
				retry: { answer: "anyone" },
			},
		},
	);

const judge = (graded: JudgeCell) =>
	Effect.succeed({
		score: graded.differing.length === 0 ? 1 : 0.5,
		reason:
			graded.differing.length === 0
				? "no fact differs"
				: `${graded.differing.length} facts differ`,
	});

const CELLS = [
	{
		point: { name: "until-pause", until: "pause" },
		change: "pause-2ms",
		reserve: false,
	},
	{ point: { name: "after-start" }, change: "none", reserve: false },
	{
		point: { name: "until-pause", until: "pause" },
		change: "none",
		reserve: false,
	},
	{
		point: { name: "until-pause", until: "pause" },
		change: "none",
		reserve: true,
	},
] as const;

const RATES = { "demo-model": flatRate({ input: 0.3, output: 3 }) };

const answering = (text: string, input: number, output: number): Model => ({
	id: "demo-model",
	call: () =>
		Effect.succeed({ text, usage: { model: "demo-model", input, output } }),
});

const OUTCOME =
	"The customer's card is declined once. The order waits for the customer to pay again, and completes once they do; it never fails on the first decline.";

const recording = (key: string, declined: boolean) =>
	Effect.gen(function* () {
		const store = memoryStore();
		const id = flowOn(NAME, key);
		const options = {
			store,
			id,
			input: { id: key },
			worker: "eval",
		};
		const flowed = fulfil("1 millis", false, { declined, paying: true });
		yield* Effect.exit(runFlow(flowed, options));
		if (!declined) {
			yield* signal(store, flowed, id, "paid", { amount: 30 }).pipe(
				provideCaller({ source: "command", user: { id: "u-077" } }),
			);
			yield* Effect.exit(runFlow(flowed, options));
		}
		return yield* recordHistory(store, id);
	});

const caseAt = (
	root: string,
	name: string,
	record: () => Effect.Effect<History, unknown>,
) =>
	Effect.runPromise(
		historyAt(join(root, CASES, `${name}.history.json`), record).pipe(
			Effect.orDie,
		),
	);

export const seedEvalRuns = async (
	root: string,
): Promise<{ runs: string; cases: string[] }> => {
	const runs = join(root, EVAL_RUNS_DIR);
	const history = await caseAt(root, "recorded", () =>
		Effect.die(new Error("the fixture's history is missing")),
	);
	const run = <E>(
		c: { point: { name: string; until?: string }; change: string },
		caseName: string,
		evaluated: Effect.Effect<EvalResult & EvalRunKept, E>,
	) =>
		Effect.runPromise(
			recordedRun(
				runs,
				{
					eval: NAME,
					flow: NAME,
					case: caseName,
					point: c.point.name,
					change: c.change,
				},
				evaluated,
			).pipe(Effect.orDie),
		);
	for (const c of CELLS) {
		await run(
			c,
			"recorded",
			evaluate({
				case: "recorded",
				name: "fulfil",
				history,
				flow: fulfil(c.change === "none" ? "1 millis" : "2 millis", c.reserve),
				point: c.point,
				change: c.change,
				person: scriptedPerson({ paid: null }),
				judge,
			}),
		);
	}
	const late = await caseAt(root, "late-pay", () =>
		recording("Order-2", false),
	);
	const declined = await caseAt(root, "declined", () =>
		recording("Order-3", true),
	);
	const outcome = join(root, CASES, "declined.outcome.md");
	writeFileSync(outcome, `${OUTCOME}\n`);
	const start = { point: { name: "after-start" }, change: "none" };
	await run(
		start,
		"late-pay",
		evaluate({
			case: "late-pay",
			name: "fulfil",
			history: late,
			flow: fulfil("1 millis", false, { paying: true }),
			...start,
			person: scriptedPerson({ paid: { amount: 30 } }),
			judge,
		}),
	);
	await run(
		start,
		"declined",
		evaluate({
			case: "declined",
			name: "fulfil",
			...start,
			history: declined,
			outcome: OUTCOME,
			flow: fulfil("1 millis", false, { paying: true }),
			pass: { differing: 0, score: 0.8 },
			person: modelPerson(
				answering('{"amount": 30}', 2380, 26),
				"You are the customer of the order.",
				"informed",
			),
			judge: modelJudge(
				answering(
					'{"score": 0.86, "reason": "it waits for payment again and completes once paid"}',
					2840,
					96,
				),
				"Rate the run under the change against the outcome the case wants.",
			),
			rates: RATES,
		}),
	);
	return {
		runs: join(runs, NAME),
		cases: [
			join(root, CASES, "late-pay.history.json"),
			join(root, CASES, "declined.history.json"),
			outcome,
		],
	};
};
