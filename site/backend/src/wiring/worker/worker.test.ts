import {
	flow,
	memoryStore,
	runService,
	service,
	waitFor,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { afterEach, expect, test } from "vitest";
import { TEST_ADDRESS } from "../../../test/callers.ts";
import { begin } from "../../modules/Journal/registry.ts";
import { registeredFlow, useFlows } from "../../providers/offers/offers.ts";

afterEach(() => {
	useFlows(undefined);
});

test("a start and a signal find a registered flow by name, and refuse one no registration lists, nothing recorded; a start whose input the flow does not take is refused invalid, naming the path, nothing recorded", async () => {
	const ship = flow("Order.ship", () => waitFor("review"), {
		version: "1",
		input: Schema.Struct({ id: Schema.String }),
		waits: {
			review: { answer: "anyone", payload: Schema.Unknown },
			retry: { answer: "anyone" },
		},
	});
	expect(() => registeredFlow("Order.ship")).toThrow(
		"no flow Order.ship is registered: list its module's registration in backend/src/wiring/worker/registrations.ts",
	);
	const pick = flow("Order.pick", () => Effect.void, {
		version: "1",
		input: Schema.Struct({ id: Schema.String, shelf: Schema.String }),
	});
	useFlows([ship, pick]);
	expect(registeredFlow("Order.ship")).toBe(ship);
	expect(() => registeredFlow("Order.pack")).toThrow(
		"no flow Order.pack is registered: list its module's registration in backend/src/wiring/worker/registrations.ts",
	);
	const store = memoryStore();
	const starting = (name: string) =>
		runService(
			service({
				name: "starting",
				description: "Begins a flow by its name.",
				input: Schema.Struct({ id: Schema.String }),
				run: ({ id }) => begin(name, { id }, undefined),
			}),
			{ id: "one" },
			{ source: "trpc", address: TEST_ADDRESS, user: undefined },
			store,
		);
	const start = (name: string) => Effect.runPromise(starting(name));
	await expect(start("Order.pack")).rejects.toThrow(
		"no flow Order.pack is registered: list its module's registration in backend/src/wiring/worker/registrations.ts",
	);
	expect(await Effect.runPromise(store.load("Order.pack:one"))).toEqual([]);
	await expect(start("Order.ship")).resolves.toBe(true);
	expect(
		await Effect.runPromise(Effect.flip(starting("Order.pick"))),
	).toMatchObject({
		kind: "invalid",
		reason:
			"the input Order.pick:one would start with is not one Order.pick takes: shelf: Missing key",
	});
	expect(await Effect.runPromise(store.load("Order.pick:one"))).toEqual([]);
});
