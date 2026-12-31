import type { Fact } from "@psytogen/flow";
import { encode } from "@psytogen/runtime";
import { describe, expect, test } from "vitest";
import { decide } from "../decide.ts";
import { entityId, type Fact as Module } from "../facts.ts";
import { type Held, next } from "../repository.ts";
import { sampleReceive } from "../samples.ts";
import { split } from "../split.ts";
import { initial, type State } from "../state.ts";
import { chunkRows, row } from "./{{readModel}}.ts";

const stored = (): Fact[] => {
	const facts: Fact[] = [];
	let state: State = initial;
	let held: Held | undefined;
	const record = (command: Parameters<typeof decide>[1]) => {
		for (const fact of decide(state, command)) {
			const each = {
				entityId: entityId("one"),
				seq: facts.length + 1,
				kind: fact.type,
				payload: fact,
				version: 1,
				recordedAt: 0,
			} as unknown as Fact;
			facts.push(each);
			held = next(held, each);
			state = held?.state ?? state;
		}
	};
	record(sampleReceive("one", "a refund is issued", "ada"));
	const chunks = split(state.text);
	record({ type: "split", chunks });
	record({
		type: "embed",
		model: "scripted",
		dims: 2,
		vectors: chunks.map((c) => ({
			index: c.index,
			hash: c.hash,
			vector: encode([0.5, -0.25]),
		})),
	});
	record({ type: "index" });
	return facts;
};

describe("index, kept inline", () => {
	test("the document's row folds its facts, with the last seq, its owner, stage, title and model in columns", () => {
		let held: Held | undefined;
		for (const fact of stored()) held = next(held, fact);
		expect(held?.seq).toBe(4);
		expect(row(held as Held)).toMatchObject({
			id: entityId("one"),
			by: "ada",
			stage: "indexed",
			title: "one",
			model: "scripted",
		});
	});

	test("the chunk rows an embedding writes, none a replace leaves, every other fact leaving them as they are", () => {
		let held: Held | undefined;
		const facts = stored();
		const rows = facts.map((fact) => {
			held = next(held, fact);
			return chunkRows(held as Held, fact.payload as Module);
		});
		expect(rows).toEqual([
			undefined,
			undefined,
			[
				{
					document_id: entityId("one"),
					chunk: 0,
					text: "a refund is issued",
					embedding: "[0.5,-0.25]",
				},
			],
			undefined,
		]);
		const replaced = decide((held as Held).state, {
			type: "replace",
			title: "two",
			text: "another",
		});
		expect(chunkRows(held as Held, replaced[0] as Module)).toEqual([]);
	});

	test("another kind is passed over", () => {
		const other = {
			entityId: entityId("one"),
			seq: 1,
			kind: "Elsewhere",
			payload: { type: "Elsewhere" },
			version: 1,
			recordedAt: 0,
		} as unknown as Fact;
		expect(next(undefined, other)).toBeUndefined();
	});
});
