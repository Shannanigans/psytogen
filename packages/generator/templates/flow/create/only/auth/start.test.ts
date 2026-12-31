import { memoryStore } from "@psytogen/flow";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { called, TEST_ADDRESS } from "../../../test/callers.ts";
import { admittedRole } from "../../../test/users.ts";
import { useFlowStore, useFlows } from "../../providers/offers/offers.ts";
import { NAME } from "./flows/{{flow}}.ts";
import { registration } from "./registration.ts";
import { moduleRouter } from "./router.ts";
import { mayCreate } from "./rule.ts";

const FLOW = "{{flow}}";

const START = `${FLOW}Start` as const;

type Session = Exclude<
	Parameters<typeof moduleRouter.createCaller>[0],
	(...args: never[]) => unknown
>["session"];

const ROLE = admittedRole((role) =>
	mayCreate({
		source: "trpc",
		address: TEST_ADDRESS,
		user: { id: "user", role },
	}),
);

function signedIn(id = "user"): Session {
	return { user: { id, role: ROLE } };
}

beforeEach(() => useFlows(registration.flows));

afterEach(() => {
	useFlowStore(undefined);
	useFlows(undefined);
});

describe(`${NAME}'s start`, () => {
	test("on an id nothing holds, records the flow once, under its name and at its registered version, with the input given, its caller its starter, and refuses the id again CONFLICT, its caller's or another user's, nothing more written", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const caller = moduleRouter.createCaller(called(signedIn()));
		const other = moduleRouter.createCaller(called(signedIn("other")));
		await caller[START]({ id: "one" });
		for (const again of [caller, other]) {
			await expect(again[START]({ id: "one" })).rejects.toMatchObject({
				code: "CONFLICT",
			});
		}
		const facts = await Effect.runPromise(store.load(`${NAME}:one`));
		expect(facts.map((fact) => fact.payload)).toMatchObject([
			{
				type: "flow_started",
				flow: NAME,
				input: { id: "one" },
				version: registration.flows.find((each) => each.name === NAME)?.version,
				by: "user:user",
			},
		]);
	});
});
