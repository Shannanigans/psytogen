import { type Command, decide } from "./decide.ts";
import type { Fact } from "./facts.ts";
import { initial } from "./state.ts";

export const sampleCreate = (id: string): Command => ({
	type: "join",
	id,
});

export const sampleFacts = (id: string): Fact[] =>
	decide(initial, sampleCreate(id));
