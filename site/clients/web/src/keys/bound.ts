import { useEffect, useSyncExternalStore } from "react";

export interface Bound {
	readonly press: string;
	readonly help: string;
	readonly run: () => void;
}

export interface Row {
	readonly group: string;
	readonly kind: string;
	readonly label: string;
	readonly hint: string;
	readonly run: () => void;
}

export interface Find {
	readonly placeholder: string;
	readonly rows: readonly Row[];
}

export interface PageKeys {
	readonly keys: readonly Bound[];
	readonly find?: Find;
}

const NONE: PageKeys = { keys: [] };
const parts = new Set<PageKeys>();
let held: PageKeys = NONE;
const told = new Set<() => void>();

function gather(): void {
	const all = [...parts];
	const find = all.find((part) => part.find !== undefined)?.find;
	held = {
		keys: all.flatMap(({ keys }) => keys),
		...(find === undefined ? {} : { find }),
	};
	for (const tell of told) tell();
}

/** The keys of one part of the page shown, held beside its other parts' for as long as it is. */
export function usePageKeys(keys: readonly Bound[], find?: Find): void {
	useEffect(() => {
		const mine = { keys, ...(find === undefined ? {} : { find }) };
		parts.add(mine);
		gather();
		return () => {
			parts.delete(mine);
			gather();
		};
	}, [keys, find]);
}

export function useHeldKeys(): PageKeys {
	return useSyncExternalStore(
		(tell) => {
			told.add(tell);
			return () => told.delete(tell);
		},
		() => held,
		() => NONE,
	);
}

export type Pressed = Pick<
	KeyboardEvent,
	"key" | "metaKey" | "ctrlKey" | "altKey"
>;

/** The key as the bar names it: a letter keeps its case, and ⌘ and ctrl are one. */
export function pressOf(event: Pressed): string | undefined {
	if (event.altKey) return undefined;
	const key = event.key.length > 1 ? event.key.toLowerCase() : event.key;
	return event.metaKey || event.ctrlKey ? `mod+${key.toLowerCase()}` : key;
}

export function matched(
	query: string,
	text: string,
): { readonly score: number; readonly at: readonly number[] } | undefined {
	const letters = text.toLowerCase();
	const at: number[] = [];
	let score = 0;
	let from = 0;
	for (const letter of query.toLowerCase().replaceAll(" ", "")) {
		const found = letters.indexOf(letter, from);
		if (found < 0) return undefined;
		score += found === (at.at(-1) ?? -2) + 1 ? 3 : 1;
		if (found === 0 || /[.:/ _-]/.test(letters[found - 1] ?? "")) score += 2;
		at.push(found);
		from = found + 1;
	}
	return { score: score - letters.length * 0.01, at };
}

const MOST = 60;

export function narrowed(rows: readonly Row[], query: string) {
	if (query.trim() === "")
		return {
			matching: rows.length,
			shown: rows.slice(0, MOST).map((row) => ({ row, at: [] as number[] })),
		};
	const found = rows
		.flatMap((row) => {
			const hit = matched(query, row.label);
			return hit === undefined ? [] : [{ row, ...hit }];
		})
		.sort((a, b) => b.score - a.score);
	return { matching: found.length, shown: found.slice(0, MOST) };
}
