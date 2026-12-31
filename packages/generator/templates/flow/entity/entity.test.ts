import { MOST_SEQ, memoryStore } from "@psytogen/flow";
import { Effect } from "effect";
import { afterEach, describe, expect, test } from "vitest";
import { called } from "../../../test/callers.ts";
import { useFlowStore } from "../../providers/offers/offers.ts";
import { entityId, versions } from "./facts.ts";
import { moduleRouter } from "./router.ts";
import { sampleFacts } from "./samples.ts";
import { apply, initial } from "./state.ts";

const MODULE = "{{Module}}";

const CREATED = sampleFacts("one");

afterEach(() => useFlowStore(undefined));

describe(`${MODULE}'s get and follow`, () => {
	test("get answers the state folded from the entity's facts and its last seq; follow sends each fact after `after`, an `after` past the most a seq holds refused", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await Effect.runPromise(
			store.append([{ entityId: entityId("one"), facts: CREATED, versions }]),
		);
		const leave = new AbortController();
		const caller = moduleRouter.createCaller(called(), {
			signal: leave.signal,
		});
		await expect(caller.get({ id: "one" })).resolves.toEqual({
			state: CREATED.reduce(apply, initial),
			seq: CREATED.length,
		});
		await expect(
			caller.follow({ id: "one", after: MOST_SEQ + 1 }),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
		const seen: { seq: number; kind: string }[] = [];
		for await (const { data } of await caller.follow({
			id: "one",
			after: 0,
		})) {
			seen.push(data);
			if (seen.length === CREATED.length) leave.abort();
		}
		expect(seen).toEqual(
			CREATED.map((fact, index) => ({ seq: index + 1, kind: fact.type })),
		);
	});
});
