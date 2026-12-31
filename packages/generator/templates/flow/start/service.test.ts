import {
	type Calling,
	memoryStore,
	runService,
	type Store,
} from "@psytogen/flow";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { callerOn } from "../../../../test/callers.ts";
import { admittedRole } from "../../../../test/users.ts";
import { useFlows } from "../../../providers/offers/offers.ts";
import { entityId } from "../facts.ts";
import { NAME } from "../flows/{{flow}}.ts";
import { registration } from "../registration.ts";
import { mayCreate, mayStart, START_REFUSED } from "../rule.ts";
import { make } from "./make.ts";
import { {{flow}}Start } from "./{{flow}}Start.ts";

const ROLE = admittedRole((role) =>
	mayCreate({ source: "step", user: { id: "ada", role } }),
);

const as = (
	id: string,
	source: Calling["source"] = "trpc",
	role: string | null = null,
): Calling => callerOn(source, { id, role });

const payloads = async (store: Store, id: string) =>
	(await Effect.runPromise(store.load(id))).map((fact) => fact.payload);

const start = {{flow}}Start;

const ran = (store: Store, id: string, calling: Calling) =>
	Effect.runPromise(Effect.result(runService(start, { id }, calling, store)));

const made = (store: Store, id: string, calling: Calling) =>
	Effect.runPromise(runService(make, { id }, calling, store));

const begun = async (store: Store, id: string) =>
	Object.fromEntries(
		await Promise.all(
			registration.flows.map(
				async (each) =>
					[
						each.name,
						(await payloads(store, `${each.name}:${id}`)).length,
					] as const,
			),
		),
	);

beforeEach(() => useFlows(registration.flows));

afterEach(() => useFlows(undefined));

describe("the service {{flow}}Start", () => {
	test("an id no {{Module}} is created under is refused as another's is, or not found where the module's rule admits its caller to any, and nothing is written, no flow begun", async () => {
		const store = memoryStore();
		const none = await begun(store, "one");
		const calling = as("ada");
		expect(await ran(store, "one", calling)).toEqual(
			expect.objectContaining({
				failure: mayStart(calling, { owner: undefined })
					? {
							reason: "{{Module}} one is not created",
							next: "create it first",
							kind: "not found",
						}
					: { reason: START_REFUSED.reason("one"), next: START_REFUSED.next },
			}),
		);
		expect(await payloads(store, entityId("one"))).toEqual([]);
		expect(await begun(store, "one")).toEqual(none);
	});

	test("on a record its caller owns it begins this flow alone, for its caller, never the record's first flow; again, it begins nothing", async () => {
		const store = memoryStore();
		await made(store, "one", as("ada", "step", ROLE));
		const before = await begun(store, "one");
		expect(await ran(store, "one", as("ada"))).toMatchObject({
			success: { id: `${NAME}:one`, started: true },
		});
		expect(await begun(store, "one")).toEqual({ ...before, [NAME]: 1 });
		expect(await payloads(store, `${NAME}:one`)).toMatchObject([
			{
				type: "flow_started",
				flow: NAME,
				input: { id: "one" },
				by: "user:ada",
			},
		]);
		expect(await ran(store, "one", as("ada"))).toMatchObject({
			success: { id: `${NAME}:one`, started: false },
		});
		expect(await begun(store, "one")).toEqual({ ...before, [NAME]: 1 });
	});

	test("on another's {{Module}} it is refused as the module's rule says, an admin too, and nothing is written; its owner's start then begins it", async () => {
		const store = memoryStore();
		await made(store, "one", as("ada", "trpc", ROLE));
		const others = [as("bob"), as("root", "trpc", "admin")].filter(
			(calling) => !mayStart(calling, { owner: "ada" }),
		);
		for (const calling of others) {
			expect(await ran(store, "one", calling)).toMatchObject({
				failure: {
					reason: START_REFUSED.reason("one"),
					next: START_REFUSED.next,
				},
			});
		}
		expect(await payloads(store, `${NAME}:one`)).toEqual([]);
		expect(await ran(store, "one", as("ada"))).toMatchObject({
			success: { started: true },
		});
	});

	test("an id no flow may be started at is refused invalid, and nothing is written", async () => {
		const store = memoryStore();
		await made(store, "x/inbox", as("ada", "step", ROLE));
		expect(await ran(store, "x/inbox", as("ada"))).toMatchObject({
			failure: {
				next: "start it under an id of another form",
				kind: "invalid",
			},
		});
		expect(await payloads(store, `${NAME}:x/inbox`)).toEqual([]);
	});
});
