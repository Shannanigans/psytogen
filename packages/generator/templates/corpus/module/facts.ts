import { marksOf, person, personal } from "@psytogen/flow/personal";
import { Schema } from "effect";

export const Received = Schema.Struct({
	type: Schema.Literal("{{Module}}Received"),
	id: Schema.String,
	title: personal(Schema.String),
	text: personal(Schema.String),
	by: Schema.optional(person(Schema.String)),
});

export const Split = Schema.Struct({
	type: Schema.Literal("{{Module}}Split"),
	chunks: personal(
		Schema.Array(
			Schema.Struct({
				index: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
				start: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
				end: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
				hash: Schema.String,
				text: Schema.String,
			}),
		),
	),
});

export const Embedded = Schema.Struct({
	type: Schema.Literal("{{Module}}Embedded"),
	model: Schema.String,
	dims: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
	encoding: Schema.Literal("f16"),
	chunks: personal(
		Schema.Array(
			Schema.Struct({
				index: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
				hash: Schema.String,
				vector: Schema.NonEmptyString,
			}),
		),
	),
});

export const Indexed = Schema.Struct({
	type: Schema.Literal("{{Module}}Indexed"),
	chunks: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});

export const Replaced = Schema.Struct({
	type: Schema.Literal("{{Module}}Replaced"),
	title: personal(Schema.String),
	text: personal(Schema.String),
});

export const Withdrawn = Schema.Struct({
	type: Schema.Literal("{{Module}}Withdrawn"),
});

export const Fact = Schema.Union([
	Received,
	Split,
	Embedded,
	Indexed,
	Replaced,
	Withdrawn,
]);

export type Fact = typeof Fact.Type;

export const marks = marksOf(Fact);

/** Never rewrite a fact: a changed shape bumps its kind's version here and adds an upcaster to `upcast`. */
export const versions = {
	{{Module}}Received: 1,
	{{Module}}Split: 1,
	{{Module}}Embedded: 1,
	{{Module}}Indexed: 1,
	{{Module}}Replaced: 1,
	{{Module}}Withdrawn: 1,
} as const satisfies { readonly [K in Fact["type"]]: number };

export const upcast = {} satisfies {
	readonly [step: `${Fact["type"]}@${number}`]: (payload: never) => unknown;
};

export const entityId = (id: string): string => `{{Module}}:${id}`;

export const documentId = (stored: string): string =>
	stored.slice(entityId("").length);

const LATER = /^(.+)@([1-9][0-9]*)$/;

export const ingestionKey = (id: string, revision: number): string =>
	revision === 1 ? id : `${id}@${revision}`;

export const revisionOf = (
	key: string,
): { readonly id: string; readonly revision: number } => {
	const match = LATER.exec(key);
	const id = match?.[1];
	return id === undefined
		? { id: key, revision: 1 }
		: { id, revision: Number(match?.[2]) };
};
