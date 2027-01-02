import { isDeepStrictEqual } from "node:util";
import type { Billed } from "./door.js";
import type { StepCost } from "./flow.js";
import type { PartyId } from "./id.js";
import { CORRECTED, type JournalFact, spendResumed } from "./lifecycle.js";
import type { Bound } from "./model.js";
import { tidyCredits } from "./rate.js";
import { COST_KINDS, MODEL_CALLED } from "./schema.js";
import { type Snapshot, type StepSpent, snapshotIn } from "./snapshot.js";
import type { Fact, NewFact } from "./store.js";

export type Cost = { readonly [key: string]: unknown };

type Spending = {
	readonly seq: number;
	readonly kind: string;
	readonly payload: { readonly [key: string]: unknown };
};

export type Carry = Pick<Snapshot, "spent" | "spentBy" | "unpriced">;

export { MODEL_CALLED };

export const COSTED: ReadonlySet<string> = new Set(COST_KINDS);

export const calledIn = (payload: {
	readonly [key: string]: unknown;
}): string => String(payload.step ?? payload.service);

export const creditsIn = (cost: unknown): number | undefined => {
	const credits = (cost as { readonly credits?: unknown } | null | undefined)
		?.credits;
	return typeof credits === "number" ? credits : undefined;
};

export const tokens = (count: unknown): number =>
	typeof count === "number" && Number.isFinite(count) ? count : 0;

export const unpricedIn = (cost: unknown): Bound | undefined =>
	creditsIn(cost) === undefined
		? (cost as { readonly bound?: Bound } | null | undefined)?.bound
		: undefined;

export interface Call<F> {
	readonly fact: F;
	readonly step: string;
	readonly cost: Cost;
	readonly corrected?: F;
}

/** Give it one journal: a seq names a call in its own journal alone. */
export const costed = <F extends Spending>(
	facts: ReadonlyArray<F>,
): ReadonlyArray<Call<F>> => {
	const latest = new Map<unknown, F>();
	for (const fact of facts) {
		if (fact.kind === CORRECTED && fact.payload.from === undefined) {
			latest.set(fact.payload.of, fact);
		}
	}
	return facts.flatMap((fact): ReadonlyArray<Call<F>> => {
		const { cost } = fact.payload;
		if (!COSTED.has(fact.kind) || typeof cost !== "object" || cost === null) {
			return [];
		}
		const corrected = latest.get(fact.seq);
		return [
			{
				fact,
				step: calledIn(fact.payload),
				...(corrected === undefined
					? { cost: cost as Cost }
					: {
							cost: { ...cost, credits: corrected.payload.credits },
							corrected,
						}),
			},
		];
	});
};

export const standingCosts = <F extends Spending>(
	facts: ReadonlyArray<F>,
): ReadonlyArray<F> => {
	const calls = new Map(costed(facts).map((call) => [call.fact, call.cost]));
	return facts.map((fact) => {
		const cost = calls.get(fact);
		return cost === undefined
			? fact
			: { ...fact, payload: { ...fact.payload, cost } };
	});
};

export const handedIn = (
	facts: ReadonlyArray<Pick<Fact, "kind" | "payload">>,
): Carry | undefined =>
	(facts.findLast(
		({ kind, payload }) => kind === CORRECTED && payload.handed !== undefined,
	)?.payload.handed as Carry | undefined) ??
	snapshotIn(facts) ??
	continuedIn(facts);

export const continuedIn = (
	facts: ReadonlyArray<Pick<Fact, "kind" | "payload">>,
): Carry | undefined =>
	facts.find(({ kind }) => kind === "flow_started")?.payload.handed as
		| Carry
		| undefined;

export const summed = (
	credits: ReadonlyArray<number | undefined>,
	before = 0,
): number =>
	tidyCredits(credits.reduce<number>((sum, each) => sum + (each ?? 0), before));

type Counted = Pick<Carry, "spent" | "unpriced">;

const counted = (
	calls: ReadonlyArray<Call<JournalFact>>,
	before = 0,
	handed?: Counted,
): Counted => {
	const spent = summed(
		calls.map(({ cost }) => creditsIn(cost)),
		before + (handed?.spent ?? 0),
	);
	const unpriced =
		calls.flatMap(({ cost }) => unpricedIn(cost) ?? [])[0]?.model ??
		handed?.unpriced;
	return unpriced === undefined ? { spent } : { spent, unpriced };
};

export const flowSpent = (facts: ReadonlyArray<JournalFact>): Counted => {
	const { seq } = spendResumed(facts);
	return seq > 0
		? counted(costed(facts).filter(({ fact }) => fact.seq > seq))
		: counted(costed(facts), 0, handedIn(facts));
};

export const stepSpent = (
	facts: ReadonlyArray<JournalFact>,
	name: string,
	before = 0,
): Omit<StepSpent, "step"> => {
	const from = spendResumed(facts).steps.get(name);
	const handed =
		from === undefined
			? handedIn(facts)?.spentBy?.find((each) => each.step === name)
			: undefined;
	const resumed = from !== undefined || handed?.resumed === true;
	const spent = counted(
		costed(facts).filter(
			({ fact, step }) =>
				step === name && (from === undefined || fact.seq > from),
		),
		resumed ? 0 : before,
		handed,
	);
	return resumed ? { ...spent, resumed } : spent;
};

export const stepsSpent = (
	facts: ReadonlyArray<JournalFact>,
	handing: Readonly<Record<string, number>>,
): ReadonlyArray<StepSpent> =>
	Object.entries(handing).map(([step, before]) => ({
		step,
		...stepSpent(facts, step, before),
	}));

const spentBySteps = (
	facts: ReadonlyArray<JournalFact>,
): Snapshot["spentBy"] => {
	const names = new Set([
		...(handedIn(facts)?.spentBy ?? []).map(({ step }) => step),
		...costed(facts).map(({ step }) => step),
		...spendResumed(facts).steps.keys(),
	]);
	const spends = [...names]
		.map((step): StepSpent => ({ step, ...stepSpent(facts, step) }))
		.filter(
			({ spent, resumed, unpriced }) =>
				spent > 0 || resumed || unpriced !== undefined,
		);
	return spends.length === 0 ? undefined : spends;
};

export const carryOf = (facts: ReadonlyArray<JournalFact>): Carry => ({
	...flowSpent(facts),
	spentBy: spentBySteps(facts),
});

export const handedOn = (
	later: ReadonlyArray<JournalFact>,
	was: ReadonlyArray<JournalFact>,
	now: ReadonlyArray<JournalFact>,
): Carry | undefined => {
	if (snapshotIn(later) !== undefined) return carryOf(now);
	if (continuedIn(later) === undefined) return undefined;
	const { spentBy = [] } = handedIn(later) as Carry;
	return {
		spent: 0,
		spentBy: spentBy.map(({ step, spent }) => {
			const own = stepSpent(now, step);
			const before = stepSpent(was, step).spent;
			return { step, ...own, spent: summed([spent, own.spent, -before]) };
		}),
	};
};

export const openedAgain = (
	opening: NewFact,
	was: ReadonlyArray<JournalFact>,
	now: ReadonlyArray<JournalFact>,
): NewFact => {
	const handed = handedOn(
		[{ kind: opening.type, payload: opening, seq: 1, at: 0 }],
		was,
		now,
	);
	return handed === undefined ? opening : { ...opening, handed };
};

export interface Correction {
	readonly of: number;
	readonly step: string;
	readonly credits: number;
	readonly reason: string;
	readonly by?: PartyId;
	readonly byHand?: true;
	readonly from?: string;
	readonly handed?: Carry;
}

export const costCorrected = (correction: Correction): NewFact => ({
	type: CORRECTED,
	...correction,
});

const sameUsage = (a: StepCost, b: StepCost): boolean =>
	a.answered === b.answered &&
	Object.is(a.input, b.input) &&
	Object.is(a.output, b.output) &&
	a.cached === b.cached;

const withinSum = (
	open: ReadonlyArray<Billed>,
	cost: StepCost,
): ReadonlyArray<Billed> => {
	let { input, output } = cost;
	const left = open.filter((call) => {
		const { cost: each, noted } = call;
		const within =
			noted === true &&
			each.answered === cost.answered &&
			each.input <= input &&
			each.output <= output;
		if (within) {
			input -= each.input;
			output -= each.output;
		}
		return !within;
	});
	if (left.length < open.length) return left;
	const last = open.findLastIndex(
		(call) => call.noted === true && call.cost.answered === cost.answered,
	);
	return last === -1 ? open : open.toSpliced(last, 1);
};

/** A cost that is no one call's is taken for a sum, of as many of its model's calls as its tokens cover. */
export const unreported = (
	open: ReadonlyArray<Billed>,
	cost: StepCost,
): ReadonlyArray<Billed> => {
	const at = [
		open.findLastIndex((call) => isDeepStrictEqual(call.cost, cost)),
		open.findLastIndex(
			(call) => call.noted === true && sameUsage(call.cost, cost),
		),
	].find((index) => index !== -1);
	return at === undefined ? withinSum(open, cost) : open.toSpliced(at, 1);
};
