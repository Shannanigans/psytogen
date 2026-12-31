import type { StepCost } from "./flow.js";
import type { Bound, Usage } from "./model.js";

export interface Counts {
	readonly input: number;
	readonly output: number;
	readonly cached?: number | undefined;
}

export type Rate = (usage: Counts, at: Date) => number;

export type Rates = Readonly<Record<string, Rate>>;

export interface PerMillion {
	readonly input: number;
	readonly output: number;
	readonly cachedInput?: number;
}

const PER = 1_000_000;

/** 15 significant digits: the most a double carries exactly. */
export const tidyCredits = (credits: number): number =>
	Number(credits.toPrecision(15));

export const credible = (value: number): boolean =>
	Number.isFinite(value) && value >= 0;

const stated = (where: string, per: PerMillion): PerMillion => {
	for (const side of ["input", "output", "cachedInput"] as const) {
		const value = per[side];
		if (value === undefined ? side !== "cachedInput" : !credible(value)) {
			throw new Error(
				`${where}: its ${side} must be a finite number of credits per 1M tokens of at least 0, not ${String(value)}; next: copy the rate from the provider's page`,
			);
		}
	}
	return per;
};

const perMillion = (per: PerMillion, usage: Counts): number => {
	const cached = per.cachedInput === undefined ? 0 : (usage.cached ?? 0);
	return (
		((usage.input - cached) * per.input +
			cached * (per.cachedInput ?? 0) +
			usage.output * per.output) /
		PER
	);
};

export const flatRate = (per: PerMillion): Rate => {
	stated("flatRate", per);
	return (usage) => perMillion(per, usage);
};

export const tieredRate = (
	first: PerMillion,
	...longer: ReadonlyArray<PerMillion & { readonly from: number }>
): Rate => {
	stated("tieredRate", first);
	let last = 0;
	for (const tier of longer) {
		stated("tieredRate", tier);
		if (!Number.isInteger(tier.from) || tier.from <= last) {
			throw new Error(
				`tieredRate: each from must be a whole number of prompt tokens over the one before it, not ${String(tier.from)}; next: give the tiers shortest prompt first`,
			);
		}
		last = tier.from;
	}
	return (usage) =>
		perMillion(
			longer.findLast(({ from }) => usage.input >= from) ?? first,
			usage,
		);
};

const ZONED =
	/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$/;

export const datedRate = (
	first: Rate,
	...later: ReadonlyArray<{ readonly from: string; readonly rate: Rate }>
): Rate => {
	const dates = later.map(({ from, rate }) => ({
		from: ZONED.test(from) ? Date.parse(from) : Number.NaN,
		rate,
	}));
	for (const [i, { from }] of dates.entries()) {
		if (!(from > (dates[i - 1]?.from ?? Number.NEGATIVE_INFINITY))) {
			throw new Error(
				`datedRate: each from must be a day, such as 2027-01-01, or an ISO 8601 time with its zone, after the one before it, not ${String(later[i]?.from)}; next: give the rates earliest first`,
			);
		}
	}
	return (usage, at) =>
		(dates.findLast(({ from }) => at.getTime() >= from)?.rate ?? first)(
			usage,
			at,
		);
};

export const rates = (table: Rates): Rates => {
	for (const [id, rate] of Object.entries(table)) {
		if (typeof rate !== "function") {
			throw new Error(
				`rates: ${id}'s rate must be a function of a call's usage and its instant, not ${JSON.stringify(rate)}; next: give flatRate({ input, output }), or a function of your own`,
			);
		}
	}
	return table;
};

const countOf = (count: number): number =>
	Number.isFinite(count) && count >= 0 ? count : 0;

export const clampOf = (usage: Counts): Counts => {
	const input = countOf(usage.input);
	const output = countOf(usage.output);
	return usage.cached === undefined
		? { input, output }
		: { input, output, cached: Math.min(countOf(usage.cached), input) };
};

export const priceOf = (
	usage: Counts,
	rate: Rate,
	at: Date,
): number | undefined => {
	try {
		const credits = rate(clampOf(usage), at);
		return credible(credits) ? tidyCredits(credits) : undefined;
	} catch {
		return undefined;
	}
};

export const costedAt = (
	usage: Usage,
	{
		model = usage.model,
		reason,
		at,
		bound,
		rate,
		failed,
	}: {
		readonly model?: string | undefined;
		readonly reason: string;
		readonly at: Date;
		readonly bound?: Bound | undefined;
		readonly rate?: Rate | undefined;
		readonly failed?: StepCost["failed"];
	},
): StepCost => {
	const counts = clampOf(usage);
	const credits = rate === undefined ? undefined : priceOf(usage, rate, at);
	const moved =
		counts.input !== usage.input ||
		counts.output !== usage.output ||
		counts.cached !== usage.cached;
	return {
		model,
		reason,
		answered: usage.model,
		at: at.toISOString(),
		...(bound === undefined ? {} : { bound }),
		input: counts.input,
		output: counts.output,
		...(counts.cached === undefined ? {} : { cached: counts.cached }),
		...(credits === undefined ? {} : { credits }),
		...(failed === undefined ? {} : { failed }),
		...(moved
			? {
					clamped: {
						input: usage.input,
						output: usage.output,
						...(usage.cached === undefined ? {} : { cached: usage.cached }),
					},
				}
			: {}),
	};
};

export const callCost = (
	usage: Usage,
	{
		rates,
		...options
	}: {
		readonly reason: string;
		readonly at: Date;
		readonly bound?: Bound | undefined;
		readonly rates?: Rates | undefined;
	},
): StepCost =>
	costedAt(usage, {
		...options,
		rate: rates?.[options.bound?.model ?? usage.model],
	});
