import type { CostsRefolded, Refolded, WrongRow } from "@psytogen/flow";

const LISTED = 20;

const NOTHING_WRITTEN = "; nothing written, --apply corrects them";

export type RefoldAnswer = Refolded & { readonly costs: CostsRefolded };

export type RefoldData = {
	readonly applied: boolean;
	readonly read: number;
	readonly wrong: number;
	readonly correctable: number;
	readonly corrected: number;
	readonly rows: readonly WrongRow[];
	readonly costs: CostsRefolded;
};

const lineOf = (row: WrongRow, apply: boolean): string => {
	const verb = apply ? "" : "would be ";
	switch (row.found) {
		case "differs":
			return `${row.id} · ${verb}corrected: ${row.columns.join(", ")}`;
		case "no-row":
			return `${row.id} · ${verb}written: it had no row`;
		case "no-journal":
			return `${row.id} · ${verb}removed: no journal opens it`;
		case "unreadable":
			return `${row.id} · not corrected: ${row.problem}`;
	}
};

const sorted = (wrong: Refolded["wrong"]) => ({
	unread: wrong.filter(({ found }) => found === "unreadable"),
	cured: wrong.filter(({ found }) => found !== "unreadable"),
});

const correctedOf = (wrong: Refolded["wrong"], apply: boolean): number =>
	apply ? sorted(wrong).cured.length : 0;

export const refoldData = (
	{ read, wrong, costs }: RefoldAnswer,
	apply: boolean,
): RefoldData => ({
	applied: apply,
	read,
	wrong: wrong.length,
	correctable: sorted(wrong).cured.length,
	corrected: correctedOf(wrong, apply),
	rows: wrong,
	costs,
});

export const refoldText = (
	{ read, wrong, costs }: RefoldAnswer,
	apply: boolean,
): { readonly text: string; readonly code: 0 | 1 } => {
	const { unread, cured } = sorted(wrong);
	const more = cured.length - LISTED;
	const last = [
		`instances read: ${read}`,
		`rows wrong: ${wrong.length}`,
		`corrected: ${correctedOf(wrong, apply)}`,
	].join(" · ");
	return {
		text: [
			...cured.slice(0, LISTED).map((row) => lineOf(row, apply)),
			...(more > 0 ? [`and ${more} more ${more === 1 ? "row" : "rows"}`] : []),
			...unread.map((row) => lineOf(row, apply)),
			`${last}${!apply && cured.length > 0 ? NOTHING_WRITTEN : ""}`,
			`cost rows read: ${costs.read} · wrong: ${costs.wrong} · corrected: ${apply ? costs.wrong : 0}${!apply && costs.wrong > 0 ? NOTHING_WRITTEN : ""}`,
		].join("\n"),
		code:
			unread.length > 0 || (!apply && cured.length + costs.wrong > 0) ? 1 : 0,
	};
};
