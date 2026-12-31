import { type Calling, partyKindOf } from "@psytogen/flow";
import type { HeldAsked, HeldItem, HeldPage } from "@psytogen/runtime";
import { Schema } from "effect";
import { PageInput, pageOf } from "../Journal/page.ts";

export const ExportInput = Schema.Struct({
	...PageInput.fields,
	before: Schema.optional(Schema.String.check(Schema.isMaxLength(3000))),
});

export type Exported = HeldItem & { readonly from: string };

export interface Exporting {
	readonly items: ReadonlyArray<Exported>;
	readonly limit: number;
	readonly from?:
		| { readonly name: string; readonly after?: string }
		| undefined;
	readonly reading: boolean;
	readonly after?: string | undefined;
	readonly next?: string | undefined;
}

export const isShared = ({ flow }: Calling): boolean =>
	partyKindOf(flow) === "agent";

export const SHARED_REFUSED = {
	reason:
		"an agent many people share is handed nobody's data: it would stay in a journal they share",
	next: "tell them to ask for it signed in themself, or in a conversation of their own",
};

export const NO_PAGE = {
	reason: "before is no page's next",
	next: "give the next a page answered, or none for the first",
};

export const exportedOf = (person: string, { items, next }: Exporting) => ({
	person,
	items,
	...(next === undefined ? {} : { next }),
});

export const begunAt = (
	{ before, limit }: typeof ExportInput.Type,
	names: ReadonlyArray<string>,
): Exporting | undefined => {
	const begun = {
		items: [],
		limit: pageOf({ limit }).limit,
		reading: false,
	};
	if (before === undefined) return begun;
	const at = before.indexOf(":");
	const name = at === -1 ? before : before.slice(0, at);
	return names.includes(name)
		? {
				...begun,
				from: { name, ...(at === -1 ? {} : { after: before.slice(at + 1) }) },
			}
		: undefined;
};

export const reached = (so: Exporting, name: string): Exporting => {
	const waits = so.from !== undefined && so.from.name !== name;
	const past = so.from?.name === name && so.from.after === undefined;
	return {
		...so,
		reading: so.next === undefined && !waits && !past,
		after: waits ? undefined : so.from?.after,
		from: waits ? so.from : undefined,
	};
};

export const askedOf = (
	{ after, limit, items }: Exporting,
	own: boolean,
): HeldAsked => ({
	after,
	limit: limit - items.length,
	own,
});

export const given = (
	so: Exporting,
	name: string,
	page: HeldPage,
): Exporting => {
	const items = [
		...so.items,
		...page.items.map((each) => ({ from: name, ...each })),
	];
	return {
		...so,
		items,
		next:
			page.next !== undefined
				? `${name}:${page.next}`
				: items.length >= so.limit
					? name
					: undefined,
	};
};
