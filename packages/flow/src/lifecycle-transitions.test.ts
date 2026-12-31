import { expect, test } from "vitest";
import { lifecycleOf } from "./lifecycle.js";

type Given = readonly [kind: string, payload?: Record<string, unknown>];
type Case = readonly [string, ReadonlyArray<Given>, string, number | undefined];

const START: Given = ["flow_started"];
const COMPLETED: Given = ["flow_completed"];
const FAILED: Given = ["flow_failed"];
const OUTSIDE: Given = ["flow_failed", { error: "x", reason: "x" }];
const CLOSED: Given = ["flow_closed", { to: "f#2" }];
const HOLD: Given = ["flow_held"];
const RESUME: Given = ["flow_resumed"];
const FAILED_RUN: Given = ["run_failed"];
const STEP: Given = ["step_started", { step: "a" }];

const CASES: ReadonlyArray<Case> = [
	[
		"a failed end after a completed one leaves it completed",
		[START, COMPLETED, FAILED],
		"ended",
		1,
	],
	[
		"a completed end holds past a later close, hold, resume, failed run and step",
		[START, COMPLETED, CLOSED, HOLD, RESUME, FAILED_RUN, STEP],
		"ended",
		1,
	],
	[
		"a later completed end is the one named",
		[START, COMPLETED, COMPLETED],
		"ended",
		2,
	],
	[
		"a failed end holds past a later hold, resume, failed run and step",
		[START, FAILED, HOLD, RESUME, FAILED_RUN, STEP],
		"ended",
		1,
	],
	[
		"a completed end after a failed one is the one named",
		[START, FAILED, COMPLETED],
		"ended",
		2,
	],
	["a later failed end is the one named", [START, FAILED, FAILED], "ended", 2],
	[
		"an end from outside holds past a later hold, resume, failed run and step",
		[START, OUTSIDE, HOLD, RESUME, FAILED_RUN, STEP],
		"ended",
		1,
	],
	[
		"an end from outside after a completed one leaves it completed",
		[START, COMPLETED, OUTSIDE],
		"ended",
		1,
	],
	["an end from outside ends a held flow", [START, HOLD, OUTSIDE], "ended", 2],
	[
		"a close after a failed end is the one named",
		[START, FAILED, CLOSED],
		"ended",
		2,
	],
	[
		"a close holds past a later completed or failed end, hold, resume, failed run and step",
		[START, CLOSED, COMPLETED, FAILED, HOLD, RESUME, FAILED_RUN, STEP],
		"ended",
		1,
	],
	[
		"a later close is the one named",
		[START, CLOSED, ["flow_closed", { to: "f#3" }]],
		"ended",
		2,
	],
	[
		"a hold holds past a later failed run and step",
		[START, HOLD, FAILED_RUN, STEP],
		"held",
		1,
	],
	["a later hold is the one named", [START, HOLD, HOLD], "held", 2],
	["a close after a hold ends it", [START, HOLD, CLOSED], "ended", 2],
	["an end after a hold ends it", [START, HOLD, COMPLETED], "ended", 2],
	[
		"a completed end after a failed run ends it",
		[START, FAILED_RUN, COMPLETED],
		"ended",
		2,
	],
	[
		"a failed end after a failed run ends it",
		[START, FAILED_RUN, FAILED],
		"ended",
		2,
	],
	[
		"a close after a failed run ends it",
		[START, FAILED_RUN, CLOSED],
		"ended",
		2,
	],
	[
		"a resume after a failed run reads on",
		[START, FAILED_RUN, RESUME],
		"open",
		undefined,
	],
	["a resume with no hold reads on", [START, RESUME], "open", undefined],
	[
		"a wait started again over another is the latest",
		[
			START,
			["wait_started", { name: "w1" }],
			["wait_started", { name: "w2" }],
			["wait_started", { name: "w1" }],
		],
		"waiting",
		3,
	],
	[
		"a step started again over another is the latest",
		[START, STEP, ["step_started", { step: "b" }], STEP],
		"running",
		3,
	],
];

const named = (life: ReturnType<typeof lifecycleOf>) => {
	switch (life.state) {
		case "ended":
			return life.end;
		case "held":
			return life.hold;
		case "failing":
			return life.failed;
		case "waiting":
			return life.wait;
		case "running":
		case "retrying":
			return life.step;
		case "open":
			return undefined;
	}
};

test.each(CASES)("%s", (_, given, state, names) => {
	const facts = given.map(([kind, payload = {}], at) => ({
		seq: at + 1,
		kind,
		payload,
	}));
	const life = lifecycleOf(facts);
	expect(life.state).toBe(state);
	expect(named(life)).toBe(names === undefined ? undefined : facts[names]);
});
