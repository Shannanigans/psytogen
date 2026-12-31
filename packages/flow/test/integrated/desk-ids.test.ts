import { randomBytes } from "node:crypto";
import { Effect, Schema } from "effect";
import { describe, expect, test } from "vitest";
import {
	MOST_ENTITY_BYTES,
	MOST_FAMILY_BYTES,
	MOST_FLOW_NAME_BYTES,
} from "../../src/id.js";
import {
	flow,
	postgresStore,
	runFlow,
	started,
	step,
} from "../../src/index.js";
import { withTestDatabase } from "../database.js";

const outcome = <A, E>(effect: Effect.Effect<A, E>) =>
	Effect.match(effect, {
		onSuccess: () => "landed",
		onFailure: (error) =>
			`refused ${(error as { _tag?: string })._tag ?? String(error)}`,
	});

describe("a flow's name and the ended rows' index", () => {
	const noise = (bytes: number) =>
		randomBytes(bytes).toString("hex").slice(0, bytes);
	const named = (bytes: number) => `P.${noise(bytes - 2)}`;

	test("a flow named past the most bytes a name takes is refused where it is declared, one at the most taken", () => {
		const declared = (bytes: number) =>
			Effect.runSync(
				Effect.match(
					Effect.try(() =>
						flow(named(bytes), () => step("s", Effect.succeed({ result: 1 })), {
							version: "1",
							input: Schema.Null,
						}),
					),
					{ onSuccess: () => "declared", onFailure: () => "refused" },
				),
			);
		expect([
			declared(MOST_FLOW_NAME_BYTES),
			declared(MOST_FLOW_NAME_BYTES + 1),
		]).toEqual(["declared", "refused"]);
	});

	test("under the longest name a flow takes, a reaction's instance on the largest entity ends on Postgres, with 336 bytes to spare", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const name = named(MOST_FLOW_NAME_BYTES);
						const ends = (id: string) =>
							Effect.gen(function* () {
								yield* store.append([
									{
										entityId: id,
										facts: [
											{
												type: "flow_started",
												flow: name,
												input: null,
												version: "1",
											},
										],
										after: 0,
									},
								]);
								return yield* outcome(
									store.append([
										{
											entityId: id,
											facts: [{ type: "flow_completed", result: null }],
											after: 1,
										},
									]),
								);
							});
						const reactionId = `${name}:${noise(MOST_ENTITY_BYTES)}@1234567890`;
						const reaction = yield* ends(reactionId);
						let low = 0;
						let high = 2676;
						while (low < high) {
							const at = Math.ceil((low + high) / 2);
							const tail = noise(at - name.length - 1);
							if ((yield* ends(`${name}:${tail}`)) === "landed") low = at;
							else high = at - 1;
						}
						console.log(
							`longest id ending under a ${MOST_FLOW_NAME_BYTES}-byte flow: ${low} bytes`,
						);
						expect({ reaction, room: low - reactionId.length }).toEqual({
							reaction: "landed",
							room: 336,
						});
					}),
				),
			),
		);
	});

	test("a step's child whose id and its parent's take the most bytes together starts and ends on Postgres under the longest name; one byte more and the parent's run fails, no child started", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const child = flow(
							named(MOST_FLOW_NAME_BYTES),
							() => step("c", Effect.succeed({ result: 1 })),
							{ version: "1", input: Schema.Null },
						);
						const family = (bytes: number) =>
							Effect.gen(function* () {
								const parentId = `P.parent:${noise(1000)}`;
								const childId = `${parentId}~${noise(bytes - 2 * parentId.length - 1)}`;
								const parent = flow(
									"P.parent",
									() =>
										step(
											"start",
											Effect.as(started(child, childId, null), { result: 1 }),
										),
									{ version: "1", input: Schema.Null },
								);
								yield* store.append([
									{
										entityId: parentId,
										facts: [
											{
												type: "flow_started",
												flow: "P.parent",
												input: null,
												version: "1",
											},
										],
										after: 0,
									},
								]);
								const run = (id: string, definition: typeof parent) =>
									outcome(
										Effect.catchDefect(
											runFlow(definition, {
												store,
												id,
												input: null as never,
												worker: "w1",
											}),
											(defect) => Effect.fail(defect),
										),
									);
								const parentRun = yield* run(parentId, parent);
								const childRun =
									(yield* store.highest(childId)) === 0
										? "not started"
										: yield* run(childId, child as never);
								return { parentRun, childRun };
							});
						expect([
							yield* family(MOST_FAMILY_BYTES),
							yield* family(MOST_FAMILY_BYTES + 1),
						]).toEqual([
							{ parentRun: "landed", childRun: "landed" },
							{
								parentRun: expect.stringMatching(
									/^refused Error: step "start" of P\.parent starts a child at ".*", whose id and its parent's take 2514 bytes, and a step's child takes at most 2513 with its parent's; next: start the child at a shorter id$/,
								),
								childRun: "not started",
							},
						]);
					}),
				),
			),
		);
	});
});
