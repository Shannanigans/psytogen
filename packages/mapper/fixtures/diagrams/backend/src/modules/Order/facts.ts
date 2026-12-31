import { Schema } from "effect";

export const Created = Schema.Struct({
	type: Schema.Literal("OrderCreated"),
	id: Schema.String,
});

export const Noted = Schema.Struct({
	type: Schema.Literal("OrderNoted"),
	id: Schema.String,
	text: Schema.String,
});

export const Fact = Schema.Union([Created, Noted]);

export type Fact = typeof Fact.Type;

export const versions = {
	OrderCreated: 1,
	OrderNoted: 1,
} as const satisfies { readonly [K in Fact["type"]]: number };

export const upcast = {} satisfies {
	readonly [step: `${Fact["type"]}@${number}`]: (payload: never) => unknown;
};

export const entityId = (id: string): string => `Order:${id}`;
