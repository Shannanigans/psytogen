import { memoryStore, runService, type Store } from "@psytogen/flow";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { called } from "../../../test/callers.ts";
import { admittedRole } from "../../../test/users.ts";
import { useFlowStore, useFlows } from "../../providers/offers/offers.ts";
import { NAME } from "./flows/{{flow}}.ts";
import { registration } from "./registration.ts";
import { moduleRouter } from "./router.ts";
import { mayCreate } from "./rule.ts";
import { make } from "./services/make.ts";

const FLOW = "{{flow}}";

const START = `${FLOW}Start` as const;

type Session = Exclude<
	Parameters<typeof moduleRouter.createCaller>[0],
	(...args: never[]) => unknown
>["session"];

function signedIn(id = "user"): Session {
	return { user: { id, role: null } };
}

const ROLE = admittedRole((role) =>
	mayCreate({ source: "step", user: { id: "user", role } }),
);

const made = (store: Store, id: string, owner: string) =>
	Effect.runPromise(
		runService(
			make,
			{ id },
			{ source: "step", user: { id: owner, role: ROLE } },
			store,
		),
	);

beforeEach(() => useFlows(registration.flows));

afterEach(() => {
	useFlowStore(undefined);
	useFlows(undefined);
});

describe(`${NAME}'s start`, () => {
	test("on a record its caller owns, records the flow once, under its name and at its registered version, with the input given, its caller its starter, and refuses another user FORBIDDEN, nothing written", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await made(store, "one", "user");
		await made(store, "two", "user");
		const caller = moduleRouter.createCaller(called(signedIn()));
		const other = moduleRouter.createCaller(called(signedIn("other")));
		await caller[START]({ id: "one" });
		await caller[START]({ id: "one" });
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
		await expect(other[START]({ id: "two" })).rejects.toMatchObject({
			code: "FORBIDDEN",
		});
		expect(await Effect.runPromise(store.load(`${NAME}:two`))).toEqual([]);
	});
});
