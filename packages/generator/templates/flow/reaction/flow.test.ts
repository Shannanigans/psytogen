import { memoryStore, reactionsOf, runFlow, type Store } from "@psytogen/flow";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { testDeps } from "../deps.ts";
import { definition, NAME } from "./{{flow}}.ts";

const KIND = "{{kind}}";
const ENTITY = "{{entity}}";

const subject = definition(testDeps());

const kinds = async (store: Store, id: string) =>
	(await Effect.runPromise(store.load(id))).map((fact) => fact.kind);

describe(NAME, () => {
	test("a fact of a kind it lists starts it once at <flow>:<entity>@<seq>, however often the fact is handed, and the run completes", async () => {
		const store = memoryStore();
		await Effect.runPromise(
			store.append([{ entityId: ENTITY, facts: [{ type: KIND }] }]),
		);
		const facts = await Effect.runPromise(store.load(ENTITY));
		const hand = () =>
			Effect.runPromise(
				Effect.forEach(reactionsOf(store, [subject]), (reaction) =>
					reaction.take(undefined as never, facts),
				),
			);
		await hand();
		await hand();
		const id = `${NAME}:${ENTITY}@1`;
		expect(await kinds(store, id)).toEqual(["flow_started"]);
		const input = { entityId: ENTITY, seq: 1, kind: KIND };
		expect(
			await Effect.runPromise(
				runFlow(subject, { store, id, input, worker: "test" }),
			),
		).toEqual(input);
		expect(await kinds(store, id)).toEqual([
			"flow_started",
			"step_started",
			"step_completed",
			"flow_completed",
		]);
	});
});
