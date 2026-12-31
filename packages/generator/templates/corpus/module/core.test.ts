import { Schema } from "effect";
import { describe, expect, test } from "vitest";
import {
	type Command,
	decide,
	LIFECYCLE,
	STAGES,
	type Stage,
} from "./decide.ts";
import { Fact } from "./facts.ts";
import { sampleFacts, sampleReceive } from "./samples.ts";
import { CHUNK_SIZE, split } from "./split.ts";
import { apply, initial, type State } from "./state.ts";

const MODULE = "{{Module}}";

const after = (state: State, command: Parameters<typeof decide>[1]) =>
	decide(state, command).reduce(apply, state);

describe("the document's core", () => {
	test("the lifecycle: each stage takes the moves LIFECYCLE gives it, each leading where it says, and refuses every other command", () => {
		const received = after(initial, sampleReceive("one"));
		const chunks = split(received.text);
		const commands: ReadonlyArray<Command> = [
			sampleReceive("one"),
			{ type: "split", chunks },
			{
				type: "embed",
				model: "scripted",
				dims: 2,
				vectors: chunks.map((c) => ({
					index: c.index,
					hash: c.hash,
					vector: "AAA=",
				})),
			},
			{ type: "index" },
			{ type: "replace", title: "Two", text: "another text" },
			{ type: "withdraw" },
		];
		const at = new Map<Stage, State>([["receive", initial]]);
		for (const command of commands.slice(0, 4)) {
			const state = after([...at.values()].at(-1) ?? initial, command);
			at.set(state.stage, state);
		}
		at.set("withdrawn", after(received, { type: "withdraw" }));
		expect([...at.keys()].sort()).toEqual([...STAGES].sort());
		for (const [stage, state] of at) {
			const moves: Partial<Record<string, Stage>> = LIFECYCLE[stage].moves;
			for (const command of commands) {
				const to = moves[command.type];
				if (to === undefined) {
					expect(() => decide(state, command)).toThrow(
						`${MODULE} is at its ${stage} stage, not ${command.type}`,
					);
				} else {
					expect(after(state, command).stage).toBe(to);
				}
			}
		}
	});

	test("a replace is the next revision, its text and no chunk; a withdrawal keeps the id and its owner and no text", () => {
		const received = after(initial, sampleReceive("one", "x", "ada"));
		const indexed = [
			{ type: "split", chunks: split(received.text) },
			{ type: "embed", model: "scripted", dims: 2, vectors: [] },
			{ type: "index" },
		].reduce((state, command) => after(state, command as Command), received);
		expect(indexed).toMatchObject({ stage: "indexed", revision: 1 });
		const replaced = after(indexed, {
			type: "replace",
			title: "Two",
			text: "another",
		});
		expect(replaced).toMatchObject({
			title: "Two",
			text: "another",
			by: "ada",
			revision: 2,
			stage: "split",
			chunks: [],
			model: null,
		});
		expect(after(replaced, { type: "withdraw" })).toMatchObject({
			id: "one",
			by: "ada",
			title: "",
			text: "",
			chunks: [],
			stage: "withdrawn",
		});
	});

	test("every fact decide gives parses as a fact", () => {
		for (const fact of sampleFacts("one", "x")) {
			expect(Schema.decodeUnknownSync(Fact)(fact)).toEqual(fact);
		}
	});

	test("a command out of its stage is refused", () => {
		expect(() => decide(initial, { type: "index" })).toThrow(
			`${MODULE} is at its receive stage, not index`,
		);
	});

	test("the splitter: chunks of at most CHUNK_SIZE, overlapping, an empty text none", () => {
		const text = Array.from({ length: 400 }, (_, i) => `word${i}`).join(" ");
		const chunks = split(text);
		expect(chunks.length).toBeGreaterThan(1);
		for (const chunk of chunks) {
			expect(chunk.text.length).toBeLessThanOrEqual(CHUNK_SIZE);
		}
		expect(chunks[1]?.start).toBeLessThan(chunks[0]?.end ?? 0);
		expect(split("")).toEqual([]);
	});
});
