import { type Command, decide } from "./decide.ts";
import type { Fact } from "./facts.ts";
import { initial } from "./state.ts";

export const sampleCreate = (id: string, by?: string): Command =>
	by === undefined ? { type: "create", id } : { type: "create", id, by };

export const sampleFacts = (id: string, by?: string): Fact[] =>
	decide(initial, sampleCreate(id, by));
