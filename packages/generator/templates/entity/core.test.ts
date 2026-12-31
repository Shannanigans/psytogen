import { Schema } from "effect";
import { describe, expect, test } from "vitest";
import { decide } from "./decide.ts";
import { Fact } from "./facts.ts";
import { sampleCreate, sampleFacts } from "./samples.ts";
import { apply, initial } from "./state.ts";

describe("the entity's core", () => {
	test("create, then fold the facts: the state is the facts folded, and holds the id", () => {
		const state = sampleFacts("one").reduce(apply, initial);
		expect(state.id).toBe("one");
	});

	test("every fact decide gives parses as a fact", () => {
		for (const fact of sampleFacts("one")) {
			expect(Schema.decodeUnknownSync(Fact)(fact)).toEqual(fact);
		}
	});

	test("a second create is refused", () => {
		const state = sampleFacts("one").reduce(apply, initial);
		expect(() => decide(state, sampleCreate("two"))).toThrow();
	});
});
