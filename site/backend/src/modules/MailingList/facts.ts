import { marksOf } from "@psytogen/flow/personal";
import { Schema } from "effect";

// docs:fact
export const Asked = Schema.Struct({
	type: Schema.Literal("MailingListAsked"),
	id: Schema.String,
});

export const Confirmed = Schema.Struct({
	type: Schema.Literal("MailingListConfirmed"),
	id: Schema.String,
});

export const Why = Schema.Literals([
	"left",
	"unconfirmed",
	"unmailed",
	"refused",
]);
export type Why = typeof Why.Type;

export const Removed = Schema.Struct({
	type: Schema.Literal("MailingListRemoved"),
	id: Schema.String,
	why: Why,
});

export const Fact = Schema.Union([Asked, Confirmed, Removed]);

export type Fact = typeof Fact.Type;
// docs:end

export const marks = marksOf(Fact);

/** Never rewrite a fact: a changed shape bumps its kind's version here and adds an upcaster to `upcast`. */
export const versions = {
	MailingListAsked: 1,
	MailingListConfirmed: 1,
	MailingListRemoved: 1,
} as const satisfies { readonly [K in Fact["type"]]: number };

export const upcast = {} satisfies {
	readonly [step: `${Fact["type"]}@${number}`]: (payload: never) => unknown;
};

export const entityId = (id: string): string => `MailingList:${id}`;
