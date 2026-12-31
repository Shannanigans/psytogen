import { Schema } from "effect";
import { describe, expect, test } from "vitest";
import { decide } from "./decide.ts";
import { Fact, marks } from "./facts.ts";
import { sampleCreate, sampleFacts } from "./samples.ts";
import { apply, initial } from "./state.ts";

const ID = "0123456789abcdef0123456789abcdef";

describe("the entity's core", () => {
	test("a join, then fold the facts: the state's id is the entry's, and the fact holds nothing else", () => {
		const facts = sampleFacts(ID);
		expect(facts).toEqual([{ type: "WaitlistJoined", id: ID }]);
		expect(facts.reduce(apply, initial).id).toBe(ID);
	});

	test("every fact decide gives parses as a fact, and no field of one is a person's", () => {
		for (const fact of sampleFacts(ID)) {
			expect(Schema.decodeUnknownSync(Fact)(fact)).toEqual(fact);
		}
		expect(marks).toEqual([]);
	});

	test("a second join of an entry the state holds is refused", () => {
		const state = sampleFacts(ID).reduce(apply, initial);
		expect(() => decide(state, sampleCreate(ID))).toThrow();
	});
});
