import type { Refolded, WrongRow } from "@psytogen/flow";

const LISTED = 20;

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

export const refoldText = (
	{ read, wrong }: Refolded,
	apply: boolean,
): { readonly text: string; readonly code: 0 | 1 } => {
	const unread = wrong.filter(({ found }) => found === "unreadable");
	const cured = wrong.filter(({ found }) => found !== "unreadable");
	const more = cured.length - LISTED;
	const last = [
		`instances read: ${read}`,
		`rows wrong: ${wrong.length}`,
		`corrected: ${apply ? cured.length : 0}`,
	].join(" · ");
	return {
		text: [
			...cured.slice(0, LISTED).map((row) => lineOf(row, apply)),
			...(more > 0 ? [`and ${more} more ${more === 1 ? "row" : "rows"}`] : []),
			...unread.map((row) => lineOf(row, apply)),
			!apply && cured.length > 0
				? `${last}; nothing written, --apply corrects them`
				: last,
		].join("\n"),
		code: unread.length > 0 || (!apply && cured.length > 0) ? 1 : 0,
	};
};
