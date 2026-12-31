import { Schema } from "effect";
import { describe, expect, test } from "vitest";
import { type Configure, decide } from "./decide.ts";
import { Fact } from "./facts.ts";
import { apply, initial, type State } from "./state.ts";

const configure: Configure = {
	type: "configure",
	id: "support",
	persona: "Answers customers.",
	model: "fast",
	tools: ["get", "refund"],
	callers: ["role:staff"],
	by: "user-1",
};

const configured = (command: Configure = configure): State =>
	decide(initial, command).reduce(apply, initial);

describe("an agent's core", () => {
	test("configure records AgentConfigured, and the state folds it", () => {
		const facts = decide(initial, configure);
		expect(facts).toEqual([
			{
				type: "AgentConfigured",
				id: "support",
				persona: "Answers customers.",
				model: "fast",
				tools: ["get", "refund"],
				callers: ["role:staff"],
				by: "user-1",
			},
		]);
		for (const fact of facts)
			expect(Schema.decodeUnknownSync(Fact)(fact)).toEqual(fact);
		expect(configured()).toEqual({
			...initial,
			id: "support",
			persona: "Answers customers.",
			model: "fast",
			tools: ["get", "refund"],
			callers: ["role:staff"],
			by: "user-1",
		});
	});

	test("retire records AgentRetired; a retired agent refuses configure and a second retire", () => {
		const facts = decide(configured(), {
			type: "retire",
			id: "support",
			by: "user-2",
		});
		expect(facts).toEqual([{ type: "AgentRetired", by: "user-2" }]);
		const retired = facts.reduce(apply, configured());
		expect(retired.retired).toBe(true);
		expect(retired.tools).toEqual(["get", "refund"]);
		expect(() => decide(retired, configure)).toThrow(
			"agent support is retired",
		);
		for (const [state, standing] of [
			[retired, "retired"],
			[initial, "unconfigured"],
		] as const) {
			expect(() =>
				decide(state, { type: "retire", id: "support", by: "user-2" }),
			).toThrow(`agent support is ${standing}`);
		}
	});

	test("a delegate that is not usable is refused, naming its standing, and so is a model the models given do not hold, naming it and them; one they hold is recorded, and with none given, as before an agent type, any model is", () => {
		const triage = configured({ ...configure, id: "triage", model: "deep" });
		const retired = decide(triage, {
			type: "retire",
			id: "triage",
			by: "user-1",
		}).reduce(apply, triage);
		for (const [delegate, models, model, refusal] of [
			[initial, undefined, "fast", "the delegate triage is unconfigured"],
			[retired, undefined, "fast", "the delegate triage is retired"],
			[triage, undefined, "fast", undefined],
			[triage, ["fast", "deep"], "fast", undefined],
			[
				triage,
				["default", "deep"],
				"fast",
				`agent support would be unmodelled: the model "fast" is not among the project's models (default, deep)`,
			],
			[triage, ["default"], "default", "the delegate triage is unmodelled"],
		] as const) {
			const naming = { ...configure, model, delegates: ["triage"] };
			const made = () =>
				decide(initial, naming, new Map([["triage", delegate]]), models);
			if (refusal === undefined) {
				expect(made()).toMatchObject([{ model, delegates: ["triage"] }]);
			} else expect(made, refusal).toThrow(refusal);
		}
	});

	test("a tool, a delegate or a caller named twice is refused, and so are no callers and a caller holding a space or an empty part", () => {
		expect(() =>
			decide(initial, { ...configure, tools: ["get", "get"] }),
		).toThrow("the tool get is named twice");
		expect(() =>
			decide(initial, { ...configure, delegates: ["a", "a"] }),
		).toThrow("the delegate a is named twice");
		expect(() =>
			decide(initial, { ...configure, callers: ["user:a", "user:a"] }),
		).toThrow("the caller user:a is named twice");
		expect(() => decide(initial, { ...configure, callers: [] })).toThrow(
			"agent support would answer no one: name its callers",
		);
		for (const caller of [" role:staff", "user:"]) {
			expect(() =>
				decide(initial, { ...configure, callers: [caller] }),
			).toThrow(
				`the caller ${JSON.stringify(caller)} holds a space or an empty part`,
			);
		}
	});
});
