import { Schema } from "effect";

export const Counted = Schema.Struct({
	type: Schema.Literal("StockCounted"),
	id: Schema.String,
});

export const Fact = Schema.Union([Counted]);

export type Fact = typeof Fact.Type;

const base = { StockCounted: 2 } as const;

export const versions = { ...base };

export const upcast = {
	"StockCounted@1": (payload: { type: "StockCounted"; id: string }) => payload,
};
