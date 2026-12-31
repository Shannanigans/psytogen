import { codeOf, unavailable } from "./live.ts";

export type Item = {
	readonly from: string;
	readonly id: string;
	readonly at?: string;
	readonly data?: unknown;
};

type Page = {
	readonly person: string;
	readonly items: readonly Item[];
	readonly next?: string;
};

/** Milliseconds before a page refused for too many requests is asked again: together past the minute they are counted over. */
const WAITS: readonly number[] = [10_000, 20_000, 40_000];

const pause = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function wholeExport(
	ask: (page: { before?: string; limit: number }) => Promise<Page>,
	wait: (ms: number) => Promise<void> = pause,
): Promise<{ person: string; items: readonly Item[] }> {
	const items: Item[] = [];
	let before: string | undefined;
	let waited = 0;
	for (;;) {
		try {
			const page = await ask({
				limit: 50,
				...(before === undefined ? {} : { before }),
			});
			waited = 0;
			items.push(...page.items);
			if (page.next === undefined) return { person: page.person, items };
			before = page.next;
		} catch (error) {
			const ms = WAITS[waited];
			if (codeOf(error) !== "TOO_MANY_REQUESTS" || ms === undefined) {
				throw error;
			}
			waited += 1;
			await wait(ms);
		}
	}
}

export type Kept = { readonly link: string; readonly size: number };

export const keptOf = (items: readonly Item[]): readonly Kept[] =>
	items.flatMap(({ from, data }) => {
		const file = data as { link?: unknown; size?: unknown } | null | undefined;
		return from === "files" && typeof file?.link === "string"
			? [{ link: new URL(file.link).pathname, size: Number(file.size) }]
			: [];
	});

export const unsavedOf = (error: unknown): string =>
	unavailable(error) ??
	(codeOf(error) === "FORBIDDEN"
		? "This account may not save its data from here, so nothing was saved. Sign in again, then try once more."
		: "Your data could not be collected, so nothing was saved. Try again later.");
