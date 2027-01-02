import type { Reprice, Repriced, Unmoved } from "@psytogen/flow";
import type { Manifest } from "@psytogen/mapper";
import { oneLine } from "./text.js";

const LISTED = 20;

export type RepriceAsked = {
	readonly flowId?: string | undefined;
	readonly since?: string | undefined;
	readonly until?: string | undefined;
	readonly model?: string | undefined;
	readonly adapter?: string | undefined;
	readonly seq?: number | undefined;
	readonly credits?: number | undefined;
	readonly reason?: string | undefined;
	readonly by?: string | undefined;
};

type Left = { readonly count: number; readonly first: Reprice };

export type Tallied = {
	readonly listed: ReadonlyArray<Reprice>;
	readonly moved: number;
	readonly left: Readonly<Partial<Record<Unmoved, Left>>>;
	readonly priceless: number;
};

export type RepriceAnswer = Repriced & Tallied;

export const tally = () => {
	const listed: Array<Reprice> = [];
	const left: Partial<Record<Unmoved, Left>> = {};
	let moved = 0;
	let priceless = 0;
	return {
		add: (call: Reprice): void => {
			if ("now" in call.found) {
				moved += 1;
				if (listed.length < LISTED) listed.push(call);
				return;
			}
			const { not } = call.found;
			const { count = 0, first = call } = left[not] ?? {};
			left[not] = { count: count + 1, first };
			if (call.bound !== undefined && call.was === undefined) priceless += 1;
		},
		get held(): Tallied {
			return { listed, moved, left, priceless };
		},
	};
};

export const adaptersIn = (
	manifest: Manifest,
): Readonly<Record<string, string>> =>
	Object.fromEntries(
		manifest.modules
			.flatMap(({ ports = [] }) => ports)
			.flatMap((port) =>
				port.adapters.flatMap((adapter) =>
					adapter.rates === undefined
						? []
						: [[`${port.name}.${adapter.name}`, adapter.file]],
				),
			),
	);

const cr = (credits: number | undefined): string =>
	credits === undefined ? "unpriced" : String(credits);

const NOT = {
	unbound: "recorded with no adapter",
	uncounted: "whose tokens its provider did not report",
	unpriced: "whose adapter gives no price for it",
} as const;

const leftLine = (
	not: keyof typeof NOT,
	{ count, first: { id, seq } }: Left,
): string =>
	`not priced again: ${count} ${NOT[not]}, the first ${id} #${seq}; next: psytogen reprice ${id} --seq ${seq} --credits <n>`;

export const repriceText = (
	{ listed, moved, left, priceless, read, was, now, corrected }: RepriceAnswer,
	apply: boolean,
): { readonly text: string; readonly code: 0 | 1 } => {
	const more = moved - listed.length;
	const last = `calls read: ${read} · priced otherwise: ${moved} · credits: ${was} → ${now} · corrected: ${corrected}`;
	const undone = !apply && moved > 0;
	return {
		text: [
			...listed.map(({ id, seq, step, at, bound, was, found }) =>
				oneLine(
					[
						`${id} #${seq} ${step}`,
						at.toISOString(),
						...(bound === undefined ? [] : [`${bound.adapter} ${bound.model}`]),
						`${cr(was)} → ${cr("now" in found ? found.now : was)} credits`,
					].join(" · "),
				),
			),
			...(more > 0
				? [`and ${more} more ${more === 1 ? "call" : "calls"}`]
				: []),
			...(Object.keys(NOT) as Array<keyof typeof NOT>).flatMap((not) => {
				const own = left[not];
				return own === undefined ? [] : [leftLine(not, own)];
			}),
			...(left.byHand === undefined
				? []
				: [`corrected by hand: ${left.byHand.count}, left as they are`]),
			undone
				? `${last}; nothing written, --apply --reason <text> corrects them`
				: last,
		].join("\n"),
		code: undone || priceless > 0 ? 1 : 0,
	};
};
