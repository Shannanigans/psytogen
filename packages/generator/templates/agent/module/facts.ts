import { marksOf, person } from "@psytogen/flow/personal";
import { Schema } from "effect";

export const Configured = Schema.Struct({
	type: Schema.Literal("AgentConfigured"),
	id: Schema.String,
	persona: Schema.String,
	model: Schema.String,
	tools: Schema.Array(Schema.String),
	delegates: Schema.optional(Schema.Array(Schema.String)),
	responsibilities: Schema.optional(Schema.String),
	role: Schema.optional(Schema.String),
	callers: Schema.optional(Schema.Array(Schema.String)),
	by: person(Schema.String),
});

export const Retired = Schema.Struct({
	type: Schema.Literal("AgentRetired"),
	by: person(Schema.String),
});

export const Fact = Schema.Union([Configured, Retired]);

export type Fact = typeof Fact.Type;

export const marks = marksOf(Fact);

/** Never rewrite a fact: a changed shape bumps its kind's version here and adds an upcaster to `upcast`. */
export const versions = {
	AgentConfigured: 1,
	AgentRetired: 1,
} as const satisfies { readonly [K in Fact["type"]]: number };

export const upcast = {} satisfies {
	readonly [step: `${Fact["type"]}@${number}`]: (payload: never) => unknown;
};

export const entityId = (id: string): string => `Agent:${id}`;
