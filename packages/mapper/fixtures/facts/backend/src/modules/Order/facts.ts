import { Schema } from "effect";

export const Placed = Schema.Struct({
	type: Schema.Literal("OrderPlaced"),
	id: Schema.String,
});

export const Fact = Schema.Union([
	Placed,
	Schema.Struct({ type: Schema.Literal("OrderShipped"), id: Schema.String }),
]);

export type Fact = typeof Fact.Type;
