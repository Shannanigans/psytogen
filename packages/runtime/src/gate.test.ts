import {
	Acting,
	agentTool,
	FlowContext,
	memoryStore,
	type Refusal,
	StaleWrite,
	StoreError,
	service,
	tool,
	unavailable,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { afterEach, expect, test } from "vitest";
import { type Gate, gatedTool, throughGate, useGate } from "./gate.js";

const open = service({
	name: "open",
	description: "Open to whoever is stopped.",
	input: Schema.Struct({}),
	run: () => Effect.succeed("open"),
});

const sender = Effect.map(Acting, (acting) => acting?.sender ?? "nobody");

const told = (refused: boolean) =>
	tool({
		name: "told",
		description: "Says for whom it runs.",
		input: Schema.Struct({}),
		run: () =>
			Effect.map(sender, (party) =>
				refused ? unavailable("sign in", "sign in") : party,
			),
	});

const ran = (given: Parameters<typeof gatedTool>[0], acts = "sender") =>
	Effect.runPromise(
		gatedTool(given)
			.run({})
			.pipe(
				Effect.provideService(Acting, {
					agent: "helper",
					acts: acts as "sender" | "itself",
					roleOf: () => Effect.succeed(null),
					sender: "user:ada",
				}),
				Effect.provideService(FlowContext, {
					store: memoryStore(),
				} as unknown as FlowContext["Service"]),
			) as Effect.Effect<unknown>,
	);

afterEach(() => useGate([]));

const gate: Gate = {
	owes: (id) => Effect.succeed(id === "ada"),
	refusal: { reason: "terms are owed", next: "accept them", code: "OWED" },
	again: (entityId, id) => entityId === `answers:${id}`,
};

test("an agent's tool runs for nobody once the person it acts for is stopped, its refusal naming what they do, but for an open service's and an agent's acting for itself", async () => {
	expect(await ran(told(false))).toBe("user:ada");
	useGate([{ gate }, { ungated: [open] }]);
	expect(await ran(told(false))).toBe("nobody");
	expect(await ran(told(true))).toEqual(
		unavailable("sign in; terms are owed", "accept them"),
	);
	expect(await ran(told(false), "itself")).toBe("user:ada");
	const { name, description, input } = agentTool(open);
	const offered = { ...told(false), name, description, input } as never;
	expect(await ran(offered)).toBe("user:ada");
	expect(await ran({ ...told(false), input } as never)).toBe("nobody");
	expect(() => useGate([{ gate }, { gate }])).toThrow(/2 modules/);
});

test("a stopped person hears a store's failure as it is and a not found with the code; a commit stale on the caller's own answers alone is run again, and not for ever", async () => {
	useGate([{ gate }, { ungated: [open] }]);
	let runs = 0;
	const called = (failure: Refusal | StaleWrite | StoreError, id = "ada") => {
		runs = 0;
		return Effect.runPromise(
			Effect.flip(
				throughGate(
					open,
					{ source: "command", user: { id } },
					memoryStore(),
					false,
					(calling) =>
						Effect.andThen(
							Effect.isEffect(calling) ? calling : Effect.void,
							Effect.suspend(() => {
								runs++;
								return Effect.fail(failure);
							}),
						),
				),
			),
		);
	};
	const stale = (entityId: string) => new StaleWrite({ entityId, seq: 1 });
	expect(await called(stale("answers:ada"))).toBeInstanceOf(StaleWrite);
	expect(runs).toBe(11);
	await called(stale("answers:bob"));
	expect(runs).toBe(1);

	useGate([{ gate }]);
	const down = new StoreError({ cause: "the store is down" });
	expect(await called(down)).toBe(down);
	const hidden = {
		reason: "no such order",
		next: "ask for another",
		kind: "not found",
	} as const;
	expect(await called(hidden)).toEqual({ ...hidden, code: "OWED" });
	expect(await called(hidden, "bob")).toEqual(hidden);
	const { reason, next } = hidden;
	expect(await called({ reason, next })).toEqual(gate.refusal);
});

test("two services of one input are told apart: the one a registration names is open, and the other, or it under another name, is not", async () => {
	useGate([{ gate }, { ungated: [open] }]);
	const { name, description, input } = open;
	const who = (svc: Parameters<typeof throughGate>[0]) =>
		Effect.runPromise(
			throughGate(
				svc,
				{ source: "command", user: { id: "ada" } },
				memoryStore(),
				false,
				(calling) =>
					Effect.map(
						Effect.isEffect(calling) ? calling : Effect.succeed(calling),
						({ user }) => user?.id ?? "nobody",
					),
			),
		);
	expect(await who(open)).toBe("ada");
	expect(await who({ name: "other", description, input })).toBe("nobody");
	expect(await who({ name, description: "Another.", input })).toBe("nobody");
});
