import { marksOf } from "@psytogen/flow/personal";
import { Schema } from "effect";

// docs:fact
export const Joined = Schema.Struct({
	type: Schema.Literal("WaitlistJoined"),
	id: Schema.String,
});

export const Fact = Schema.Union([Joined]);

export type Fact = typeof Fact.Type;
// docs:end

export const marks = marksOf(Fact);

/** Never rewrite a fact: a changed shape bumps its kind's version here and adds an upcaster to `upcast`. */
export const versions = {
	WaitlistJoined: 1,
} as const satisfies { readonly [K in Fact["type"]]: number };

export const upcast = {} satisfies {
	readonly [step: `${Fact["type"]}@${number}`]: (payload: never) => unknown;
};

export const entityId = (id: string): string => `Waitlist:${id}`;
