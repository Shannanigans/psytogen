import { Schema } from "effect";

export const Created = Schema.Struct({
	type: Schema.Literal("OrderCreated"),
	id: Schema.String,
	total: Schema.Number,
	currency: Schema.String,
});

export const Shipped = Schema.Struct({
	type: Schema.Literal("OrderShipped"),
	id: Schema.String,
	carrier: Schema.String,
});

export const Fact = Schema.Union([Created, Shipped]);

export type Fact = typeof Fact.Type;

export const versions = {
	OrderCreated: 3,
	OrderShipped: 2,
} as const satisfies { readonly [K in Fact["type"]]?: number };

export const upcast = {
	"OrderCreated@1": (payload: { type: "OrderCreated"; id: string }) => ({
		...payload,
		total: 0,
	}),
	"OrderShipped@1": (payload: { type: "OrderShipped"; id: string }) => ({
		...payload,
		carrier: "unknown",
	}),
} satisfies {
	readonly [step: `${Fact["type"]}@${number}`]: (payload: never) => unknown;
};
