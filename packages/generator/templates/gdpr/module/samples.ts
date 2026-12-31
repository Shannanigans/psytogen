import { type Command, decide } from "./decide.ts";
import type { Fact } from "./facts.ts";
import { initial } from "./state.ts";

export const sampleAccept = (person: string): Command => ({
	type: "accept",
	policy: "terms",
	version: 1,
	hash: "the hash of its text",
	at: "2026-01-02T00:00:00.000Z",
	person,
});

export const sampleDecline = (person: string): Command => ({
	type: "decline",
	policy: "news",
	version: 1,
	hash: "the hash of its text",
	at: "2026-01-02T00:00:00.000Z",
	person,
});

export const sampleFacts = (id: string, by: string = id): Fact[] =>
	[sampleAccept(by), sampleDecline(by)].flatMap((each) =>
		decide(initial, each),
	);
