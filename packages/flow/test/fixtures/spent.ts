import { Effect } from "effect";
import { type Call, costed, stepSpent } from "../../src/cost.js";
import { type Engine, FlowContext } from "../../src/door.js";
import { costOfSteps } from "../../src/tool.js";

export const spentOf = (facts: Parameters<typeof costed>[0]): number =>
	costOfSteps(costed(facts) as ReadonlyArray<Call<unknown>>).credits;

export const spentBy = (
	step: string,
	before: number,
): Effect.Effect<number, never, Engine> =>
	Effect.map(
		FlowContext,
		({ journal }) => stepSpent(journal.facts, step, before).spent,
	);

const INSTANT = /"at":"([^"]+)",/g;

export const withoutInstants = (json: string): string =>
	json.replace(INSTANT, "");

export const instantIn = (facts: unknown): string | undefined =>
	[...JSON.stringify(facts).matchAll(INSTANT)][0]?.[1];
