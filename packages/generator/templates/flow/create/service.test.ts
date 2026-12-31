import {
	type Calling,
	memoryStore,
	runService,
	type Store,
	startFlow,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { callerOn, TEST_ADDRESS } from "../../../../test/callers.ts";
import { admittedRole } from "../../../../test/users.ts";
import { registeredFlow, useFlows } from "../../../providers/offers/offers.ts";
import { entityId } from "../facts.ts";
import { NAME } from "../flows/{{flow}}.ts";
import { registration } from "../registration.ts";
import { mayCreate } from "../rule.ts";
import { sampleFacts } from "../samples.ts";
import { {{flow}}Start as start, TAKEN } from "./{{flow}}Start.ts";
import { make } from "./make.ts";

const ROLE = admittedRole((role) =>
	mayCreate({
		source: "trpc",
		address: TEST_ADDRESS,
		user: { id: "ada", role },
	}),
);

const as = (id: string, source: Calling["source"] = "trpc"): Calling => ({
	...callerOn(source, { id, role: ROLE }),
	...(source === "step" ? { flow: `${NAME}:one` } : {}),
});

const payloads = async (store: Store, id: string) =>
	(await Effect.runPromise(store.load(id))).map((fact) => fact.payload);

const ran = (store: Store, input: { readonly id: string }, calling: Calling) =>
	Effect.runPromise(Effect.result(runService(start, input, calling, store)));

const made = (store: Store, input: { readonly id: string }, calling: Calling) =>
	Effect.runPromise(Effect.result(runService(make, input, calling, store)));

const startedBy = (store: Store, by: `user:${string}`) =>
	Effect.runPromise(
		startFlow(store, {
			flow: registeredFlow(NAME),
			id: `${NAME}:one`,
			input: { id: "one" } as never,
			by,
		}),
	);

beforeEach(() => useFlows(registration.flows));

afterEach(() => useFlows(undefined));

describe("the service {{flow}}Start", () => {
	test("makes the {{Module}} for its caller and begins its flow for them at its registered version, both in one commit", async () => {
		const store = memoryStore();
		expect(await ran(store, { id: "one" }, as("ada"))).toMatchObject({
			success: sampleFacts("one").length,
		});
		expect(await payloads(store, entityId("one"))).toEqual(
			sampleFacts("one", "ada"),
		);
		expect(await payloads(store, `${NAME}:one`)).toMatchObject([
			{
				type: "flow_started",
				flow: NAME,
				input: { id: "one" },
				by: "user:ada",
				version: registration.flows.find((each) => each.name === NAME)?.version,
			},
		]);
	});

	test("an id taken is refused in the same words whoever asks, its owner too, nothing written, whether or not its flow is begun; an owner named in the input is never the owner", async () => {
		const store = memoryStore();
		await ran(store, { id: "one" }, as("ada"));
		for (const who of ["ada", "bob"]) {
			expect(await ran(store, { id: "one" }, as(who))).toMatchObject({
				failure: {
					reason: TAKEN.reason("one"),
					next: TAKEN.next,
					kind: "conflict",
				},
			});
		}
		expect(await payloads(store, entityId("one"))).toEqual(
			sampleFacts("one", "ada"),
		);
		expect(await payloads(store, `${NAME}:one`)).toHaveLength(1);
		await made(store, { id: "three" }, as("ada", "step"));
		expect(await ran(store, { id: "three" }, as("bob"))).toMatchObject({
			failure: {
				reason: TAKEN.reason("three"),
				next: TAKEN.next,
				kind: "conflict",
			},
		});
		expect(await payloads(store, `${NAME}:three`)).toEqual([]);
		const forged = { id: "two", by: "ada" };
		await ran(store, forged, as("bob"));
		expect(await payloads(store, entityId("two"))).toEqual(
			sampleFacts("two", "bob"),
		);
	});

	test("an id no flow may be started at is refused, named to its first 120 characters, and the {{Module}} is not written; an empty id does not decode", async () => {
		const store = memoryStore();
		expect(await ran(store, { id: "x/inbox" }, as("ada"))).toMatchObject({
			failure: {
				next: "create it under an id of another form",
				kind: "invalid",
			},
		});
		expect(await payloads(store, entityId("x/inbox"))).toEqual([]);
		expect(await ran(store, { id: "x".repeat(2000) }, as("ada"))).toMatchObject(
			{
				failure: {
					reason: expect.stringMatching(
						/^the id "x{120}…" cannot be a flow's: it is \d+ bytes long/,
					),
					kind: "invalid",
				},
			},
		);
		expect(Schema.decodeUnknownResult(start.input)({ id: "" })._tag).toBe(
			"Failure",
		);
	});

	test("an id whose flow is begun is refused, whoever began it, and nothing is written", async () => {
		for (const who of ["ada", "bob"]) {
			const store = memoryStore();
			await startedBy(store, `user:${who}`);
			expect(await ran(store, { id: "one" }, as("ada"))).toMatchObject({
				failure: {
					reason: TAKEN.reason("one"),
					next: TAKEN.next,
					kind: "conflict",
				},
			});
			expect(await payloads(store, entityId("one"))).toEqual([]);
			expect(await payloads(store, `${NAME}:one`)).toHaveLength(1);
		}
	});
});

describe("the service make, which the flow's first step runs", () => {
	test("makes the {{Module}} for its caller and begins nothing; run again, it stages nothing, whoever made it", async () => {
		const store = memoryStore();
		expect(await made(store, { id: "one" }, as("ada", "step"))).toMatchObject({
			success: sampleFacts("one").length,
		});
		expect(await payloads(store, entityId("one"))).toEqual(
			sampleFacts("one", "ada"),
		);
		expect(await payloads(store, `${NAME}:one`)).toEqual([]);
		for (const who of ["ada", "bob"]) {
			expect(await made(store, { id: "one" }, as(who, "step"))).toMatchObject({
				success: 0,
			});
		}
		expect(await payloads(store, entityId("one"))).toEqual(
			sampleFacts("one", "ada"),
		);
	});
});
