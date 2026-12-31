import { type Command, decide } from "./decide.ts";
import type { Fact } from "./facts.ts";
import { initial } from "./state.ts";

export const sampleDocument = (
	id: string,
	text = "a refund is issued within fourteen days",
) => ({ id, title: id, text });

export const sampleReceive = (
	id: string,
	text?: string,
	by?: string,
): Command => ({
	type: "receive",
	...sampleDocument(id, text),
	...(by === undefined ? {} : { by }),
});

export const sampleFacts = (id: string, text?: string, by?: string): Fact[] =>
	decide(initial, sampleReceive(id, text, by));
