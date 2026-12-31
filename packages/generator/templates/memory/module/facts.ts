import { marksOf, person, personal } from "@psytogen/flow/personal";
import { Schema } from "effect";

export const Kept = Schema.Struct({
	type: Schema.Literal("MemoryKept"),
	agent: Schema.String,
	party: person(Schema.String),
	day: Schema.String,
	flow: Schema.String,
	at: Schema.String,
	said: personal(
		Schema.Array(
			Schema.Struct({
				by: Schema.Literals(["person", "agent"]),
				text: Schema.String,
			}),
		),
	),
	calls: personal(
		Schema.Array(
			Schema.Struct({
				tool: Schema.String,
				input: Schema.Json,
				outcome: Schema.Literals([
					"ran",
					"unavailable",
					"refused",
					"requested",
				]),
			}),
		),
	),
});

export const Summarised = Schema.Struct({
	type: Schema.Literal("DaySummarised"),
	summary: personal(Schema.String),
});

export const Noted = Schema.Struct({
	type: Schema.Literal("NoteKept"),
	agent: Schema.String,
	party: person(Schema.String),
	day: Schema.String,
	flow: Schema.String,
	at: Schema.String,
	text: personal(Schema.String),
});

export const Indexed = Schema.Struct({
	type: Schema.Literal("MemoryIndexed"),
	agent: Schema.String,
	party: person(Schema.String),
	day: Schema.String,
	model: Schema.NullOr(Schema.String),
	dims: Schema.NullOr(Schema.Int),
	encoding: Schema.Literal("f16"),
	items: personal(
		Schema.Array(
			Schema.Struct({
				chunk: Schema.Int,
				by: Schema.Literals(["person", "agent", "note"]),
				text: Schema.String,
				vector: Schema.NullOr(Schema.NonEmptyString),
			}),
		),
	),
});

export const Fact = Schema.Union([Kept, Summarised, Noted, Indexed]);

export type Fact = typeof Fact.Type;

export const marks = marksOf(Fact);

/** Never rewrite a fact: a changed shape bumps its kind's version here and adds an upcaster to `upcast`. */
export const versions = {
	MemoryKept: 1,
	DaySummarised: 1,
	NoteKept: 1,
	MemoryIndexed: 1,
} as const satisfies { readonly [K in Fact["type"]]: number };

export const upcast = {} satisfies {
	readonly [step: `${Fact["type"]}@${number}`]: (payload: never) => unknown;
};

export const entityId = (id: string): string => `Memory:${id}`;
