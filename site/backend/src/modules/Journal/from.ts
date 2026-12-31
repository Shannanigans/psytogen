import { Schema } from "effect";
import { atMost, FROM_ENTITY, FROM_PAGE } from "./limits.ts";

export const startedFrom = Schema.optional(
	Schema.Struct({
		page: atMost(Schema.String, FROM_PAGE),
		entity: Schema.optional(atMost(Schema.String, FROM_ENTITY)),
	}),
);
