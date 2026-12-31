// The facts recorded about the entity, in order. They are the truth; the
// state is derived from them. A fact is never rewritten: it is recorded at its
// kind's version in `versions`, and read from that version to the current one
// through `upcast`, so a changed shape bumps its kind's version here and adds
// one upcaster, which reads a fact of the version before as one of the next.

import { Schema } from "effect";

export const Created = Schema.Struct({
	type: Schema.Literal("OrderCreated"),
	id: Schema.String,
});

export const LineAdded = Schema.Struct({
	type: Schema.Literal("OrderLineAdded"),
	line: Schema.String,
	sku: Schema.String,
	quantity: Schema.Int,
});

export const Fact = Schema.Union([Created, LineAdded]);

export type Fact = typeof Fact.Type;

/** Every kind's current version, recorded beside each fact of it. */
export const versions = {
	OrderCreated: 1,
	OrderLineAdded: 1,
} as const satisfies { readonly [K in Fact["type"]]: number };

/** `"<kind>@<from>"`: a fact recorded at version `from` read as `from + 1`. */
export const upcast = {} satisfies {
	readonly [step: `${Fact["type"]}@${number}`]: (payload: never) => unknown;
};

/**
 * The id the facts of the entity `id` names are stored under: the entity's
 * name, then `:`, then `id`. Every read and write of this module's entity
 * forms it here, so the module's code reaches no other module's entity and
 * two modules' entities of one bare id keep two histories. `id` is the bare
 * id a client sends, which stays bare everywhere else; nothing reads it back.
 */
export const entityId = (id: string): string => `Order:${id}`;
