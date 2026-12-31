import { marksOf, person } from "@psytogen/flow/personal";
import { Schema } from "effect";

// A person's text is personal(…), so an erasure takes it; whose it is, person(…).
export const Created = Schema.Struct({
	type: Schema.Literal("{{Name}}Created"),
	id: Schema.String,
	by: Schema.optional(person(Schema.String)),
});

export const Fact = Schema.Union([Created]);

export type Fact = typeof Fact.Type;

export const marks = marksOf(Fact);

/** Never rewrite a fact: a changed shape bumps its kind's version here and adds an upcaster to `upcast`. */
export const versions = {
	{{Name}}Created: 1,
} as const satisfies { readonly [K in Fact["type"]]: number };

export const upcast = {} satisfies {
	readonly [step: `${Fact["type"]}@${number}`]: (payload: never) => unknown;
};

export const entityId = (id: string): string => `{{Name}}:${id}`;
