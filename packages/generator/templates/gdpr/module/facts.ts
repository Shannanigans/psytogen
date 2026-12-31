import { marksOf, person } from "@psytogen/flow/personal";
import { Schema } from "effect";

export const Accepted = Schema.Struct({
	type: Schema.Literal("PolicyAccepted"),
	policy: Schema.String,
	version: Schema.Int,
	hash: Schema.String,
	at: Schema.String,
	person: person(Schema.String),
});

export const Withdrawn = Schema.Struct({
	type: Schema.Literal("ConsentWithdrawn"),
	policy: Schema.String,
	at: Schema.String,
	person: person(Schema.String),
});

export const Declined = Schema.Struct({
	type: Schema.Literal("ConsentDeclined"),
	policy: Schema.String,
	version: Schema.Int,
	hash: Schema.String,
	at: Schema.String,
	person: person(Schema.String),
});

export const Fact = Schema.Union([Accepted, Withdrawn, Declined]);

export type Fact = typeof Fact.Type;

export const marks = marksOf(Fact);

/** Never rewrite a fact: a changed shape bumps its kind's version here and adds an upcaster to `upcast`. */
export const versions = {
	PolicyAccepted: 1,
	ConsentWithdrawn: 1,
	ConsentDeclined: 1,
} as const satisfies { readonly [K in Fact["type"]]: number };

export const upcast = {} satisfies {
	readonly [step: `${Fact["type"]}@${number}`]: (payload: never) => unknown;
};

export const entityId = (id: string): string => `Acceptance:${id}`;
