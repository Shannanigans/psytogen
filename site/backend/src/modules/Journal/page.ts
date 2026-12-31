import { Schema } from "effect";

export const MOST = 50;

/** `before` is bounded as a key is: the journal's index takes an id of at most 2,676 bytes. */
export const PageInput = Schema.Struct({
	before: Schema.optional(Schema.String.check(Schema.isMaxLength(2676))),
	limit: Schema.optional(
		Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: MOST })),
	),
});

export interface Page {
	readonly before?: string | undefined;
	readonly limit: number;
}

export interface Paged<T> {
	readonly items: ReadonlyArray<T>;
	readonly next?: string;
}

export const pageOf = ({ before, limit }: typeof PageInput.Type): Page => ({
	before,
	limit: limit ?? 20,
});

export const nextOf = (
	rows: ReadonlyArray<{ readonly id: string }>,
	limit: number,
): { readonly next?: string } => {
	const last = rows.at(-1);
	return last !== undefined && rows.length === limit ? { next: last.id } : {};
};
